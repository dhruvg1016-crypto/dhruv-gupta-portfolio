/**
 * DataFlow Studio AI assistant — Cloudflare Worker
 *
 * Deploy this file as the Worker entry point and configure OPENAI_API_KEY
 * as a Worker secret. The browser sends schema and aggregate profiles only;
 * do not add raw dataset rows or cell values to this request.
 */
const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const MODEL = "gpt-4.1-mini";
const MAX_BODY_BYTES = 120_000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "cache-control": "no-store"
    }
  });
}

function validPlan(plan) {
  return !!plan &&
    typeof plan === "object" &&
    Array.isArray(plan.changes) &&
    Array.isArray(plan.questions) &&
    Array.isArray(plan.guidance);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return json({ ok: true });
    if (url.pathname === "/api/data-assistant/status" && request.method === "GET") {
      return json({ ok: true, service: "DataFlow AI assistant", configured: !!env.OPENAI_API_KEY });
    }
    if (url.pathname !== "/api/data-assistant") return json({ error: "Not found." }, 404);
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    if (!env.OPENAI_API_KEY) return json({ error: "The Worker is missing its OPENAI_API_KEY secret. Add it in Worker Settings → Variables and Secrets." }, 503);

    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_BODY_BYTES) return json({ error: "Request is too large." }, 413);

    let input;
    try {
      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) return json({ error: "Request is too large." }, 413);
      input = JSON.parse(raw);
    } catch {
      return json({ error: "Request body must be valid JSON." }, 400);
    }

    const stage = input && input.stage;
    if (!["cleaning", "transformation"].includes(stage)) {
      return json({ error: "Unsupported assistant stage." }, 400);
    }
    if (!input || typeof input.prompt !== "string" || !input.prompt.trim()) {
      return json({ error: "A task prompt is required." }, 400);
    }

    // Only aggregate metadata is sent to the model. Raw records are intentionally
    // not accepted as a request field and should never be added by the frontend.
    const context = {
      stage,
      rowCount: Number.isFinite(Number(input.rowCount)) ? Number(input.rowCount) : null,
      schema: input.schema || {},
      aggregateQualityProfile: input.profile || {},
      approvedBusinessDefinitions: Array.isArray(input.businessKnowledge) ? input.businessKnowledge.slice(0, 50) : []
    };

    const system = [
      "You are DataFlow Studio, a careful data-cleaning and data-transformation assistant for learners and analysts.",
      "Return only a JSON object with exactly these top-level fields: reply (string), summary (string), changes (array), questions (array of strings), guidance (array).",
      "Each change must be an object with operation (snake_case string), label (string), explanation (string), and optional column (string).",
      "Each guidance item must be an object with title (string), risk (low, medium, high, or review), recommendation (string), and optional reason (string) and requiresApproval (boolean).",
      "Do not invent column names, data values, counts, or findings. Use only supplied schema and aggregate profile.",
      "Never claim that a transformation has been applied. Recommend and preview only; the browser applies supported operations only after user approval.",
      "Never recommend deleting non-empty rows or changing IDs, keys, phone numbers, postal codes, account numbers, emails, or other identifiers.",
      "Do not infer ambiguous date order, impute missing values without explicit user authorization, remove duplicates without a stated business key, or change outliers automatically.",
      "If evidence is insufficient, ask a concise question and explain the risk. Keep language beginner-friendly and practical.",
      "For a basic request, focus on low-risk, clearly evidenced fixes. For an advanced request, provide a deeper quality assessment and carefully scoped transformation recommendations."
    ].join(" ");

    let upstream;
    try {
      upstream = await fetch(OPENAI_URL, {
        method: "POST",
        headers: {
          "authorization": "Bearer " + env.OPENAI_API_KEY,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          model: MODEL,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: JSON.stringify({ task: input.prompt, context }) }
          ]
        })
      });
    } catch {
      return json({ error: "Could not connect to the OpenAI API. Check the Worker network and try again." }, 502);
    }

    const result = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      const message = result && result.error && result.error.message;
      return json({ error: message || "The OpenAI API request failed. Check the API key, project access, and billing." }, upstream.status === 429 ? 429 : 502);
    }

    let plan;
    try {
      const text = result && result.choices && result.choices[0] && result.choices[0].message && result.choices[0].message.content;
      plan = JSON.parse(text || "null");
    } catch {
      return json({ error: "The AI returned an unreadable plan. Please run the scan again." }, 502);
    }
    if (!validPlan(plan)) return json({ error: "The AI returned an incomplete plan. Please run the scan again." }, 502);

    return json({
      plan: {
        reply: String(plan.reply || "AI assessment completed."),
        summary: String(plan.summary || ""),
        changes: plan.changes.slice(0, 20),
        questions: plan.questions.slice(0, 8).map(String),
        guidance: plan.guidance.slice(0, 20)
      }
    });
  }
};
