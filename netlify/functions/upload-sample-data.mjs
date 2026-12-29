import { createHmac, timingSafeEqual } from "node:crypto";

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function validAdmin(request) {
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
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  try {
    if (!origin || !host || new URL(origin).host !== host) return json(403, { error: "Invalid request origin" });
  } catch {
    return json(403, { error: "Invalid request origin" });
  }
  if (!validAdmin(request)) return json(401, { error: "Please sign in as admin first." });

  const token = process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY || "dhruvg1016-crypto/dhruv-gupta-portfolio";
  const branch = process.env.GITHUB_BRANCH || "main";
  if (!token) return json(503, { error: "Upload storage is not configured yet. The site administrator must add GITHUB_TOKEN in Netlify environment variables." });

  let form;
  try { form = await request.formData(); } catch { return json(400, { error: "Please select a valid file." }); }
  const file = form.get("dataset");
  if (!file || typeof file.arrayBuffer !== "function") return json(400, { error: "Choose a dataset file first." });
  if (file.size < 1 || file.size > 8 * 1024 * 1024) return json(413, { error: "Files must be between 1 byte and 8 MB." });

  const original = String(file.name || "dataset").normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^[-.]+/, "");
  const ext = original.split(".").pop().toLowerCase();
  if (!["csv", "xlsx", "xls", "json", "txt", "pdf"].includes(ext)) return json(400, { error: "Allowed formats: CSV, XLSX, XLS, JSON, TXT and PDF." });
  const filename = Date.now() + "-" + original.slice(-100);
  const bytes = Buffer.from(await file.arrayBuffer());
  const url = "https://api.github.com/repos/" + repository + "/contents/sample-data/" + encodeURIComponent(filename);
  const response = await fetch(url, {
    method: "PUT",
    headers: {
      "authorization": "Bearer " + token,
      "accept": "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json"
    },
    body: JSON.stringify({
      message: "Upload sample dataset: " + filename,
      branch,
      content: bytes.toString("base64")
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) return json(response.status, { error: result.message || "Could not save the dataset to the repository." });
  return json(200, {
    uploaded: true,
    name: filename,
    url: "https://github.com/" + repository + "/raw/refs/heads/" + branch + "/sample-data/" + encodeURIComponent(filename)
  });
};
