const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });

export async function onRequest({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return json({ error: "Supabase is not configured yet." }, 503);
  }

  const authorization = request.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) {
    return json({ error: "Sign in is required." }, 401);
  }

  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const headers = {
    apikey: env.SUPABASE_ANON_KEY,
    authorization,
    "content-type": "application/json"
  };

  if (request.method === "GET") {
    const upstream = await fetch(
      base + "/rest/v1/tasks?select=id,title,instructions,category,status,created_at&order=created_at.desc&limit=50",
      { headers }
    );
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
    });
  }

  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405);
  }

  const length = Number(request.headers.get("content-length") || 0);
  if (length > 12000) return json({ error: "Request is too large." }, 413);

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: "A valid JSON body is required." }, 400);
  }

  const title = typeof input.title === "string" ? input.title.trim() : "";
  const instructions = typeof input.instructions === "string" ? input.instructions.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim().slice(0, 60) : "general";

  if (!title || title.length > 180 || !instructions || instructions.length > 5000) {
    return json({ error: "Provide a title (1–180 characters) and instructions (1–5000 characters)." }, 400);
  }

  const upstream = await fetch(base + "/rest/v1/tasks", {
    method: "POST",
    headers: { ...headers, Prefer: "return=representation" },
    body: JSON.stringify({ title, instructions, category, status: "queued" })
  });

  const responseText = await upstream.text();
  return new Response(responseText, {
    status: upstream.status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}
