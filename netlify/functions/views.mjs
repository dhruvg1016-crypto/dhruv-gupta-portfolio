import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";

const allowedOrigins = new Set([
  "https://dhruv-gupta-portfolio-tr4t.netlify.app",
  "https://dhruvg1016-crypto.github.io"
]);

const corsHeaders = (origin) => ({
  "access-control-allow-origin": allowedOrigins.has(origin) ? origin : "https://dhruv-gupta-portfolio-tr4t.netlify.app",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "Content-Type",
  "vary": "Origin"
});

const json = (status, body, origin) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...corsHeaders(origin)
  }
});

export default async (request) => {
  const origin = request.headers.get("origin") || "";
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== "GET") return json(405, { error: "Method not allowed." }, origin);

  try {
    const visitorId = new URL(request.url).searchParams.get("visitorId") || "";
    if (!/^[a-f0-9-]{20,100}$/i.test(visitorId)) {
      return json(400, { error: "Invalid visitor token." }, origin);
    }

    const day = new Date().toISOString().slice(0, 10);
    const visitorHash = createHash("sha256").update(visitorId).digest("hex");
    const store = getStore("portfolio-views");
    await store.setJSON(`view-${day}-${visitorHash}`, {
      viewedAt: new Date().toISOString()
    }, { onlyIfNew: true });

    const { blobs } = await store.list({ prefix: "view-" });
    return json(200, { count: blobs.length }, origin);
  } catch (error) {
    console.error("Portfolio view counter error:", error);
    return json(500, { error: "View count is temporarily unavailable." }, origin);
  }
};
