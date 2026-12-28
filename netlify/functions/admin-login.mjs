import { createHash, createHmac, pbkdf2Sync, timingSafeEqual } from "node:crypto";

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
export default async (request) => {
  if (request.method !== "POST") return json(405, { error: "Method not allowed" }, { allow: "POST" });
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return json(403, { error: "Invalid request origin" });
  const username = process.env.ADMIN_USERNAME;
  const passwordHash = process.env.ADMIN_PASSWORD_HASH || "";
  const secret = process.env.SESSION_SECRET;
  if (!username || !passwordHash || !secret) return json(503, { error: "Admin login is not configured. Set the required Netlify environment variables." });
  let body;
  try { body = await request.json(); } catch { return json(400, { error: "Invalid request" }); }
  const suppliedUser = String(body.username || "");
  const suppliedPass = String(body.password || "");
  const parts = passwordHash.split(":");
  if (parts.length !== 2 || !/^[a-f0-9]{32,}$/i.test(parts[0]) || !/^[a-f0-9]{64}$/i.test(parts[1])) {
    return json(503, { error: "Admin password hash is not configured correctly." });
  }
  const calculated = pbkdf2Sync(suppliedPass, Buffer.from(parts[0], "hex"), 310000, 32, "sha256").toString("hex");
  if (!safeEqual(suppliedUser, username) || !safeEqual(calculated, parts[1].toLowerCase())) {
    return json(401, { error: "Incorrect username or password" });
  }
  const expires = Math.floor(Date.now() / 1000) + 8 * 60 * 60;
  const signature = createHmac("sha256", secret).update(String(expires)).digest("hex");
  return json(200, { authenticated: true }, {
    "set-cookie": `dg_admin_session=${expires}.${signature}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`
  });
};
