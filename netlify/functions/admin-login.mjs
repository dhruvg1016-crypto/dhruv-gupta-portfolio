import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
const safeEqual = (a, b) => {
  const x = createHash("sha256").update(String(a)).digest();
  const y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y);
};
export default async (request) => {
  if (request.method !== "POST") return json(405, { error: "Method not allowed" }, { allow: "POST" });
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return json(403, { error: "Invalid request origin" });
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!username || !password || !secret) return json(503, { error: "Admin login is not configured. Set the required Netlify environment variables." });
  let body;
  try { body = await request.json(); } catch { return json(400, { error: "Invalid request" }); }
  const suppliedUser = String(body.username || "");
  const suppliedPass = String(body.password || "");
  if (!safeEqual(suppliedUser, username) || !safeEqual(suppliedPass, password)) {
    return json(401, { error: "Incorrect username or password" });
  }
  const expires = Math.floor(Date.now() / 1000) + 8 * 60 * 60;
  const signature = createHmac("sha256", secret).update(String(expires)).digest("hex");
  return json(200, { authenticated: true }, {
    "set-cookie": `dg_admin_session=${expires}.${signature}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`
  });
};
