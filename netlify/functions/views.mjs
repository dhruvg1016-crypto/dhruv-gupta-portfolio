import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export default async (request) => {
  if (request.method !== "GET") return json(405, { error: "Method not allowed." });
  try {
    const visitorId = new URL(request.url).searchParams.get("visitorId") || "";
    if (!/^[a-f0-9-]{20,100}$/i.test(visitorId)) {
      return json(400, { error: "Invalid visitor token." });
    }

    const day = new Date().toISOString().slice(0, 10);
    const visitorHash = createHash("sha256").update(visitorId).digest("hex");
    const store = getStore("portfolio-views");
    await store.setJSON(`view-${day}-${visitorHash}`, {
      viewedAt: new Date().toISOString()
    }, { onlyIfNew: true });

    const { blobs } = await store.list({ prefix: "view-" });
    return json(200, { count: blobs.length });
  } catch (error) {
    console.error("Portfolio view counter error:", error);
    return json(500, { error: "View count is temporarily unavailable." });
  }
};
