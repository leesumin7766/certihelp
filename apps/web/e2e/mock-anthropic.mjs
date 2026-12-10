// Minimal stand-in for the Anthropic Messages API, used by the BYOK E2E tests.
// Tests configure the reply with POST /__set and read what the server received with GET /__last.
import { createServer } from 'node:http';

const PORT = Number(process.env.MOCK_ANTHROPIC_PORT ?? 3199);

let reply = { status: 200, text: '[]' };
let last = null;

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  const url = new URL(req.url ?? '/', 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/__health') return send(res, 200, { ok: true });

  if (req.method === 'POST' && url.pathname === '/__set') {
    const next = JSON.parse(raw || '{}');
    reply = { status: next.status ?? 200, text: next.text ?? '[]' };
    last = null;
    return send(res, 200, reply);
  }

  if (req.method === 'GET' && url.pathname === '/__last') return send(res, 200, last);

  if (req.method === 'POST' && url.pathname === '/v1/messages') {
    last = {
      path: url.pathname,
      headers: {
        'x-api-key': req.headers['x-api-key'] ?? null,
        'anthropic-version': req.headers['anthropic-version'] ?? null,
        'content-type': req.headers['content-type'] ?? null,
      },
      body: JSON.parse(raw || '{}'),
    };
    if (reply.status !== 200) {
      return send(res, reply.status, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    }
    return send(res, 200, {
      id: 'msg_mock',
      type: 'message',
      role: 'assistant',
      model: last.body.model,
      content: [{ type: 'text', text: reply.text }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  }

  send(res, 404, { error: 'not found' });
});

server.listen(PORT, () => console.log(`[mock-anthropic] listening on ${PORT}`));
