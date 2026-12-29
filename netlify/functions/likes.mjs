import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

const allowedOrigins = new Set([
  "https://dhruv-gupta-portfolio-tr4t.netlify.app",
  "https://dhruvg1016-crypto.github.io"
]);
const corsHeaders = (origin) => {
  const headers = { "vary": "Origin" };
  if (allowedOrigins.has(origin)) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-methods"] = "GET, POST, OPTIONS";
    headers["access-control-allow-headers"] = "Content-Type";
  }
  return headers;
};
const json = (status, body, origin = "") => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...corsHeaders(origin)
  }
});

function isAdmin(request) {
  const secret = process.env.SESSION_SECRET;
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(/(?:^|;\s*)dg_admin_session=([0-9]+)\.([a-f0-9]{64})(?:;|$)/);
  if (!secret || !match) return false;
  const expires = Number(match[1]);
  const expected = createHmac("sha256", secret).update(String(expires)).digest("hex");
  const a = Buffer.from(match[2]);
  const b = Buffer.from(expected);
  return expires > Math.floor(Date.now() / 1000) && a.length === b.length && timingSafeEqual(a, b);
}

export default async (request) => {
  const origin = request.headers.get("origin") || "";
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (origin && !allowedOrigins.has(origin)) {
    return json(403, { error: "Origin not allowed." });
  }
  try {
    const store = getStore("portfolio-likes");
    if (request.method === "GET") {
      const { blobs } = await store.list({ prefix: "visitor-" });
      const wantsAdmin = new URL(request.url).searchParams.get("admin") === "1";
      if (wantsAdmin) {
        if (!isAdmin(request)) return json(401, { error: "Admin authentication required." }, origin);
        const likes = [];
        for (const blob of blobs) {
          const entry = await store.get(blob.key, { type: "json", consistency: "strong" });
          if (entry) likes.push({ name: entry.name, createdAt: entry.createdAt });
        }
        likes.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        return json(200, { count: blobs.length, likes }, origin);
      }
      return json(200, { count: blobs.length }, origin);
    }

    if (request.method !== "POST") return json(405, { error: "Method not allowed." }, origin);
    let body;
    try { body = await request.json(); } catch { return json(400, { error: "Invalid request." }, origin); }
    const name = String(body.name || "").trim().replace(/\s+/g, " ");
    const visitorId = String(body.visitorId || "");
    if (name.length < 1 || name.length > 60) return json(400, { error: "Enter a name between 1 and 60 characters." }, origin);
    if (!/^[a-f0-9-]{20,100}$/i.test(visitorId)) return json(400, { error: "Invalid visitor token. Refresh the page and try again." }, origin);

    const key = "visitor-" + createHash("sha256").update(visitorId).digest("hex");
    const { modified } = await store.setJSON(key, {
      name,
      createdAt: new Date().toISOString()
    }, { onlyIfNew: true });

    if (!modified) return json(200, { saved: true, alreadyLiked: true }, origin);
    return json(201, { saved: true, alreadyLiked: false }, origin);
  } catch (error) {
    console.error("Portfolio likes error:", error);
    return json(500, { error: "Likes are temporarily unavailable. Please try again later." }, origin);
  }
};
