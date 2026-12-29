const BUCKET = "mr-light-x-telegram-media";

function unauthorized() {
  return new Response("Media link is invalid or expired.", {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
  });
}

async function verifySignature(secret, path, expires, supplied) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const normalized = supplied.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  let signature;
  try {
    const binary = atob(padded);
    signature = Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch { return false; }
  return crypto.subtle.verify("HMAC", key, signature, new TextEncoder().encode(path + "\n" + expires));
}

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed.", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return new Response("Media service is not configured.", { status: 503 });
  const parts = Array.isArray(params.path) ? params.path : [params.path];
  const path = parts.map(String).join("/");
  if (!/^telegram\/[0-9]+\/[a-f0-9-]+\.(jpg|png|webp|mp4)$/i.test(path)) return unauthorized();

  const url = new URL(request.url);
  const expires = url.searchParams.get("exp") || "";
  const signature = url.searchParams.get("sig") || "";
  const expiryNumber = Number(expires);
  const now = Math.floor(Date.now() / 1000);
  if (!/^\d{10}$/.test(expires) || !Number.isSafeInteger(expiryNumber) ||
      expiryNumber <= now || expiryNumber > now + 48 * 60 * 60 || !signature ||
      !(await verifySignature(env.SUPABASE_SERVICE_ROLE_KEY, path, expires, signature))) return unauthorized();

  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const source = env.SUPABASE_URL.replace(/\/+$/, "") + "/storage/v1/object/" + BUCKET + "/" + encoded;
  const upstreamHeaders = {};
  const range = request.headers.get("range");
  if (range) upstreamHeaders.range = range;
  const upstream = await fetch(source, {
    method: request.method,
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, ...upstreamHeaders }
  });
  if (!upstream.ok) return new Response(upstream.status === 404 ? "Media not found." : "Media could not be retrieved.", {
    status: upstream.status === 404 ? 404 : 502,
    headers: { "cache-control": "no-store" }
  });

  const responseHeaders = new Headers();
  for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  responseHeaders.set("cache-control", "private, no-store, max-age=0");
  responseHeaders.set("x-content-type-options", "nosniff");
  return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers: responseHeaders });
}
