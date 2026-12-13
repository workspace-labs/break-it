import http from 'node:http';
import { readFile } from 'node:fs/promises';

const survivesBackendLoss = false;
const proxyTimeout = false;
const backend = new URL(process.env.BACKEND_URL);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(backend.origin) || backend.username || backend.password) {
  throw new Error('The shop needs a local backend');
}
const client = await readFile(new URL('./public/app.js', import.meta.url));

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (request.method === 'GET' && url.pathname === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end('<!doctype html><title>Shop</title><script src="/app.js" type="module"></script>');
  }
  if (request.method === 'GET' && url.pathname === '/app.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
    return response.end(client);
  }
  if (!/^\/api\/(?:stock(?:\/[a-z][a-z0-9-]{0,31})?|orders\/1|wishlist)$/.test(url.pathname) ||
      !['GET', 'PUT'].includes(request.method)) {
    response.writeHead(404);
    return response.end('No such route');
  }
  const target = new URL(backend);
  target.pathname = url.pathname.slice(4);
  if (url.searchParams.get('refresh') === '1') target.searchParams.set('refresh', '1');
  let body;
  if (request.method === 'PUT') {
    body = '';
    for await (const part of request) {
      body += part;
      if (body.length > 512) {
        response.writeHead(413);
        return response.end('Stock update too large');
      }
    }
  }
  const signal = proxyTimeout ? AbortSignal.timeout(3000) : undefined;
  try {
    const result = await fetch(target, { method: request.method, body, signal, redirect: 'manual',
      // A connection pooled before a long pause can expire before the backend resumes.
      headers: { Connection: 'close', ...(request.headers.cookie ? { Cookie: request.headers.cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) } });
    const payload = await result.text();
    response.writeHead(result.status, { 'Content-Type': result.headers.get('Content-Type') ?? 'text/plain' });
    return response.end(payload);
  } catch {
    if (!survivesBackendLoss && !signal?.aborted) {
      process.exitCode = 1;
      server.close();
      response.destroy();
      server.closeAllConnections?.();
      return;
    }
    response.writeHead(signal?.aborted ? 504 : 502);
    return response.end(signal?.aborted ? 'The shop took too long to answer' : 'The shop is not reachable right now');
  }
});

server.listen(Number(process.env.PORT) || 0, '127.0.0.1', () => {
  process.stdout.write(`${JSON.stringify({ port: server.address().port })}\n`);
});
