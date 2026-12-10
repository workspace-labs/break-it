import http from 'node:http';

const password = process.env.STOCK_DB_PASSWORD || 'admin123';
if (!password) throw new Error('Stock store password required');
const stock = { notebook: 12 };

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

const server = http.createServer(async (request, response) => {
  if (request.headers['x-stock-key'] !== password) return send(response, 401, { error: 'Stock store sign-in required' });
  if (request.method === 'GET' && request.url === '/stock') return send(response, 200, stock);
  const item = /^\/stock\/([a-z][a-z0-9-]{0,31})$/.exec(request.url);
  if (request.method !== 'PUT' || !item) return send(response, 404, { error: 'No such route' });
  let text = '';
  try {
    for await (const chunk of request) {
      text += chunk;
      if (text.length > 512) return send(response, 413, { error: 'Stock update too large' });
    }
    const { count } = JSON.parse(text);
    if (!Number.isSafeInteger(count) || count < 0) return send(response, 400, { error: 'Invalid stock count' });
    if (!Object.hasOwn(stock, item[1])) return send(response, 404, { error: 'Unknown item' });
    stock[item[1]] = count;
    return send(response, 200, { count });
  } catch {
    return send(response, 400, { error: 'Invalid stock update' });
  }
});

server.listen(Number(process.env.PORT) || 0, '127.0.0.1', () => {
  process.stdout.write(`${JSON.stringify({ port: server.address().port })}\n`);
});
