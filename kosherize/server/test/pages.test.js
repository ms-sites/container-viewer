import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proxy } from '../pages/proxy.js';
import { clientIp } from '../src/app.js';

function capture() {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url: String(url), init }); return new Response('{"ok":true}', { status: 200 }); };
  return { calls, fetchImpl };
}

test('Pages proxy forwards path, query, method and body to the tunnel', async () => {
  const { calls, fetchImpl } = capture();
  const request = new Request('https://kosher.example.com/api/extract?x=1', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer t', 'cf-connecting-ip': '198.51.100.7', 'x-kosherize-client-ip': '6.6.6.6' },
    body: JSON.stringify({ url: 'https://youtu.be/a' }),
  });
  const res = await proxy({ request, env: { API_ORIGIN: 'https://api.example.com', PROXY_SECRET: 's3cret' } }, fetchImpl);
  assert.equal(res.status, 200);
  const { url, init } = calls[0];
  assert.equal(url, 'https://api.example.com/api/extract?x=1');
  assert.equal(init.method, 'POST');
  assert.equal(new TextDecoder().decode(init.body), '{"url":"https://youtu.be/a"}');
  assert.equal(init.headers.get('authorization'), 'Bearer t');
  assert.equal(init.headers.get('x-kosherize-client-ip'), '198.51.100.7');
  assert.equal(init.headers.get('x-kosherize-proxy'), 's3cret');
  assert.equal(init.headers.get('host'), null);
});

test('Pages proxy explains a missing API_ORIGIN and an offline server', async () => {
  const request = new Request('https://kosher.example.com/api/config');
  assert.equal((await proxy({ request, env: {} })).status, 503);
  const res = await proxy({ request, env: { API_ORIGIN: 'https://api.example.com' } }, async () => { throw new Error('down'); });
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /offline/);
});

test('client IP header is trusted only with the proxy secret', () => {
  const req = (h) => ({ ip: '10.0.0.1', get: (k) => h[k] });
  assert.equal(clientIp(req({ 'x-kosherize-proxy': 's3cret', 'x-kosherize-client-ip': '198.51.100.7' }), 's3cret'), '198.51.100.7');
  assert.equal(clientIp(req({ 'x-kosherize-proxy': 'wrong!', 'x-kosherize-client-ip': '198.51.100.7' }), 's3cret'), '10.0.0.1');
  assert.equal(clientIp(req({ 'x-kosherize-client-ip': '198.51.100.7' }), 's3cret'), '10.0.0.1');
  assert.equal(clientIp(req({ 'x-kosherize-proxy': 's3cret', 'x-kosherize-client-ip': '198.51.100.7' }), undefined), '10.0.0.1');
});
