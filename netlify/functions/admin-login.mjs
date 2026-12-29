import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
const safeEqual = (a, b) => {
  const x = createHash("sha256").update(String(a)).digest();
  const y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y);
};
const attemptsStore = () => getStore({ name: "admin-login-guard", consistency: "strong" });

export default async (request) => {
  if (request.method !== "POST") return json(405, { error: "Method not allowed" }, { allow: "POST" });
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  try {
    if (!origin || !host || new URL(origin).host !== host) return json(403, { error: "Invalid request origin" });
  } catch {
    return json(403, { error: "Invalid request origin" });
  }

  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!username || !password || !secret) return json(503, { error: "Admin login is not configured. Set the required Netlify environment variables." });

  const ip = request.headers.get("x-nf-client-connection-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const attemptKey = "ip-" + createHash("sha256").update(ip).digest("hex");
  const now = Date.now();
  let store;
  let attempt = { count: 0, resetAt: now + 15 * 60 * 1000 };
  try {
    store = await attemptsStore();
    attempt = await store.get(attemptKey, "json") || attempt;
    if (attempt.resetAt <= now) attempt = { count: 0, resetAt: now + 15 * 60 * 1000 };
  } catch {
    return json(503, { error: "Login protection is temporarily unavailable. Please try again later." });
  }
  if (attempt.count >= 5) {
    return json(429, { error: "Too many unsuccessful attempts. Please try again in 15 minutes." }, { "retry-after": String(Math.max(1, Math.ceil((attempt.resetAt - now) / 1000))) });
  }

  let body;
  try { body = await request.json(); } catch { return json(400, { error: "Invalid request" }); }
  const suppliedUser = String(body.username || "");
  const suppliedPass = String(body.password || "");
  if (suppliedUser.length > 256 || suppliedPass.length > 256 || !safeEqual(suppliedUser, username) || !safeEqual(suppliedPass, password)) {
    attempt.count += 1;
    try { await store.setJSON(attemptKey, attempt); } catch {
      return json(503, { error: "Login protection is temporarily unavailable. Please try again later." });
    }
    return json(401, { error: "Incorrect username or password" });
  }

  try { await store.delete(attemptKey); } catch {}
  const expires = Math.floor(Date.now() / 1000) + 8 * 60 * 60;
  const signature = createHmac("sha256", secret).update(String(expires)).digest("hex");
  return json(200, { authenticated: true }, {
    "set-cookie": `dg_admin_session=${expires}.${signature}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`
  });
};
