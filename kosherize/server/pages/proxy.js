// Cloudflare Pages Functions: forward API calls to the Kosherize server behind
// the Cloudflare Tunnel, so the web app keeps calling /api/... on its own origin.
//
// Pages environment variables (Settings > Variables and Secrets):
//   API_ORIGIN    the tunnel hostname, e.g. https://api.example.com
//   PROXY_SECRET  the same random string as PROXY_SECRET on the server (encrypt it)

const HOP_BY_HOP = ['host', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'cf-connecting-ip', 'x-forwarded-for', 'x-real-ip', 'x-kosherize-proxy', 'x-kosherize-client-ip'];

export async function proxy({ request, env }, fetchImpl = fetch) {
  if (!env.API_ORIGIN) {
    return Response.json({ error: 'The server is not configured yet (API_ORIGIN is missing).' }, { status: 503 });
  }
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, env.API_ORIGIN);

  const headers = new Headers(request.headers);
  for (const h of HOP_BY_HOP) headers.delete(h);
  const ip = request.headers.get('cf-connecting-ip');
  if (ip && env.PROXY_SECRET) {
    headers.set('x-kosherize-client-ip', ip);
    headers.set('x-kosherize-proxy', env.PROXY_SECRET);
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  try {
    return await fetchImpl(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      redirect: 'manual',
    });
  } catch {
    return Response.json({ error: 'The recipe server is offline right now. Please try again soon.' }, { status: 502 });
  }
}
