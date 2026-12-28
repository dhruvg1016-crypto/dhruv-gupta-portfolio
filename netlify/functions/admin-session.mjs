import { createHmac, timingSafeEqual } from "node:crypto";
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
export default async (request) => {
  if (request.method !== "GET") return json(405, { authenticated: false });
  const secret = process.env.SESSION_SECRET;
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(/(?:^|;\\s*)dg_admin_session=([0-9]+)\\.([a-f0-9]{64})(?:;|$)/);
  if (!secret || !match) return json(200, { authenticated: false });
  const expires = Number(match[1]);
  const expected = createHmac("sha256", secret).update(String(expires)).digest("hex");
  const a = Buffer.from(match[2]); const b = Buffer.from(expected);
  const valid = expires > Math.floor(Date.now() / 1000) && a.length === b.length && timingSafeEqual(a, b);
  return json(200, { authenticated: valid });
};
