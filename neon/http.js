import { Readable } from 'node:stream';
import vercel from '../vercel.json' with { type: 'json' };

const securityHeaders = vercel.headers.find(rule => rule.source === '/(.*)').headers;
const defaults = Object.fromEntries(securityHeaders.map(({ key, value }) => [key, value]));
defaults['Cache-Control'] = 'private, no-store';

// The original API starts writing SSE before its handler resolves.
function callApi(request, handler) {
  const headers = new Headers(defaults);
  const ready = Promise.withResolvers();
  let controller;
  let closed = false;
  const output = new ReadableStream({
    start(stream) { controller = stream; },
    cancel() { closed = true; },
  });
  const input = {
    url: request.url,
    method: request.method,
    headers: Object.fromEntries(request.headers),
    async *[Symbol.asyncIterator]() {
      if (request.body) yield* Readable.fromWeb(request.body, { encoding: 'utf8' });
    },
  };
  const response = {
    statusCode: 200,
    headersSent: false,
    setHeader(name, value) { headers.set(name, value); },
    writeHead(status, values) {
      this.statusCode = status;
      for (const [name, value] of Object.entries(values)) headers.set(name, value);
      this.flushHeaders();
    },
    flushHeaders() {
      if (this.headersSent) return;
      const hasBody = request.method !== 'HEAD' && ![204, 205, 304].includes(this.statusCode);
      const result = new Response(hasBody ? output : null, { status: this.statusCode, headers });
      this.headersSent = true;
      ready.resolve(result);
    },
    write(chunk) {
      this.flushHeaders();
      if (!closed) controller.enqueue(Buffer.from(chunk));
    },
    end(chunk) {
      this.flushHeaders();
      if (closed) return;
      if (chunk !== undefined) this.write(chunk);
      controller.close();
      closed = true;
    },
  };

  Promise.resolve().then(() => handler(input, response)).catch(() => {
    if (!response.headersSent) {
      response.writeHead(503, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'Jeff Electric AI is unavailable.' }));
    } else if (!closed) {
      controller.error(new Error('Response interrupted.'));
      closed = true;
    }
  });
  return ready.promise;
}

export function createFetchHandler(handler, assets) {
  return function fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/app') return callApi(request, handler);
    const headers = new Headers(defaults);
    const asset = assets.get(pathname);
    if (!asset) return new Response(null, { status: 404, headers });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      headers.set('Allow', 'GET, HEAD');
      return new Response(null, { status: 405, headers });
    }
    headers.set('Content-Type', asset.type);
    return new Response(request.method === 'HEAD' ? null : asset.body, { headers });
  };
}
