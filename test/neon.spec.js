import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createFetchHandler } from '../neon/http.js';
import production from '../dist/neon/index.mjs';

const origin = 'https://fictional.example';

test('the deployable artifact serves the app shell and bundled brand icon', async () => {
  for (const [path, mime] of [['/', 'text/html'], ['/app.js', 'text/javascript'], ['/app.css', 'text/css']]) {
    const result = await production.fetch(new Request(origin + path));
    assert.equal(result.status, 200);
    assert.ok(result.headers.get('content-type').startsWith(mime));
    assert.match(result.headers.get('content-security-policy'), /frame-ancestors https:\/\/servicem8\.com/);
    assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
    assert.match(result.headers.get('cache-control'), /no-store/);
    assert.ok((await result.text()).length > 100);
  }
  const page = await production.fetch(new Request(origin + '/'));
  assert.match(await page.text(), /rel="icon"[^>]+href="\/favicon\.png"/);
  const icon = await production.fetch(new Request(origin + '/favicon.png'));
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await icon.arrayBuffer()), await readFile(new URL('../public/favicon.png', import.meta.url)));
  assert.equal(await (await production.fetch(new Request(origin + '/', { method: 'HEAD' }))).text(), '');
  assert.equal((await production.fetch(new Request(origin + '/', { method: 'POST' }))).status, 405);
  assert.equal((await production.fetch(new Request(origin + '/lib/schema.sql'))).status, 404);
});

test('the artifact refuses a database owner, and its configured API still checks launch authentication', async t => {
  const restricted = 'postgresql://jeff_ai_app:fixture@db.example.invalid/db';
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unauthenticated launch attempted an external request'));
  const saved = process.env;
  process.env = { DATABASE_URL: restricted, DATABASE_URL_UNPOOLED: 'postgresql://owner@db.example.invalid/db' };
  t.after(() => { process.env = saved; });
  const request = () => new Request(origin + '/api/app?op=launch', { method: 'POST' });
  assert.equal((await production.fetch(request())).status, 503);
  process.env.DATABASE_URL_UNPOOLED = restricted;
  process.env.ENCRYPTION_KEY = '01'.repeat(32);
  process.env.SM8_ACCOUNT_UUID = '10000000-0000-4000-8000-000000000001';
  const staff = ['AdminOne', 'AdminTwo', 'AdminThree', 'AdminFour'].map((name, i) => [name, '20000000-0000-4000-8000-00000000000' + i]);
  process.env.LEADERSHIP_JSON = JSON.stringify(Object.fromEntries(staff));
  const denied = await production.fetch(request());
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: 'Access denied.' });
});

test('the Fetch adapter preserves a split UTF-8 input and emits the first SSE event before completion', async () => {
  const finish = Promise.withResolvers();
  const handle = createFetchHandler(async (request, response) => {
    let received = '';
    for await (const chunk of request) received += chunk;
    assert.equal(received, 'José');
    response.setHeader('Content-Type', 'text/event-stream');
    response.flushHeaders();
    response.write('data: first\n\n');
    await finish.promise;
    response.end('data: last\n\n');
  }, new Map());
  const bytes = Buffer.from('José');
  const body = new ReadableStream({ start(controller) {
    controller.enqueue(bytes.subarray(0, 4));
    controller.enqueue(bytes.subarray(4));
    controller.close();
  } });
  const result = await handle(new Request(origin + '/api/app', { method: 'POST', body, duplex: 'half' }));
  assert.equal(result.headers.get('content-type'), 'text/event-stream');
  const reader = result.body.getReader();
  try {
    assert.equal(Buffer.from((await reader.read()).value).toString(), 'data: first\n\n');
  } finally {
    finish.resolve();
  }
  assert.equal(Buffer.from((await reader.read()).value).toString(), 'data: last\n\n');
  assert.equal((await reader.read()).done, true);
});
