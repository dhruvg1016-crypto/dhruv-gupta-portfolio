export default async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new Response("Forbidden", { status: 403 });
  return new Response(JSON.stringify({ loggedOut: true }), {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "no-store", "set-cookie": "dg_admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0" }
  });
};
