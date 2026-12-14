import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

let base;
let server;
let extractCalls = 0;
let lastSource;
const fakeRecipe = {
  isRecipe: true, title: 'Creamy chicken pasta', description: '', servings: '4', totalTime: '30 min',
  ingredients: [{ name: 'chicken breast', quantity: '2', unit: '', notes: '', estimated: false },
    { name: 'heavy cream', quantity: '1', unit: 'cup', notes: '', estimated: true }],
  steps: ['Cook chicken.', 'Add heavy cream.'], tips: [],
};

before(async () => {
  const app = createApp({
    dbFile: ':memory:',
    authSecret: 'test-secret',
    fetchSource: async (url) => (url.includes('empty') || url.includes('videoonly')
      ? { platform: 'instagram', url, title: 'Reel' }
      : { platform: 'tiktok', url, title: 'Pasta', description: 'Creamy chicken pasta with heavy cream and parmesan, so good!' }),
    readVideo: async (url) => {
      if (!url.includes('videoonly')) throw new Error('no video here');
      return { title: 'Shakshuka', author: 'chef', transcript: 'crack four eggs into the tomato sauce', transcriptSource: 'speech', frames: [{ at: 1.5, data: 'AAAA' }] };
    },
    extract: async (src) => { extractCalls++; lastSource = src; return { ...fakeRecipe, title: src.pastedText ? 'From text' : fakeRecipe.title }; },
  });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: res.status === 204 ? null : await res.json() };
};

test('extract works without an account, accepts share text, and caches', async () => {
  const a = await call('/api/extract', { method: 'POST', body: { url: 'Check this out! https://www.tiktok.com/@c/video/1 #food' } });
  assert.equal(a.status, 200);
  assert.equal(a.data.recipe.title, 'Creamy chicken pasta');
  assert.equal(a.data.recipe.source.url, 'https://www.tiktok.com/@c/video/1');
  const b = await call('/api/extract', { method: 'POST', body: { url: 'https://www.tiktok.com/@c/video/1' } });
  assert.equal(b.data.cached, true);
  assert.equal(extractCalls, 1);
});

test('asks for pasted text when a link has no readable caption', async () => {
  const r = await call('/api/extract', { method: 'POST', body: { url: 'https://www.instagram.com/reel/empty' } });
  assert.equal(r.status, 422);
  assert.equal(r.data.needsText, true);
  const r2 = await call('/api/extract', { method: 'POST', body: { url: 'https://www.instagram.com/reel/empty', text: '2 cups flour, 1 egg, mix and bake at 350 for 20 minutes until golden' } });
  assert.equal(r2.status, 200);
  assert.equal(r2.data.recipe.title, 'From text');
});

test('reads the video itself when the post has no caption', async () => {
  const r = await call('/api/extract', { method: 'POST', body: { url: 'https://www.instagram.com/reel/videoonly' } });
  assert.equal(r.status, 200);
  assert.equal(lastSource.transcript, 'crack four eggs into the tomato sauce');
  assert.equal(lastSource.transcriptSource, 'speech');
  assert.equal(lastSource.frames.length, 1);
  assert.equal(lastSource.title, 'Reel');
  assert.equal(r.data.recipe.source.author, 'chef');
});

test('kosherize endpoint', async () => {
  const r = await call('/api/kosherize', { method: 'POST', body: { recipe: fakeRecipe, settings: { glatt: true, bogus: 1 } } });
  assert.equal(r.status, 200);
  assert.equal(r.data.mealType, 'meat');
  assert.match(r.data.recipe.ingredients[1].name, /coconut cream/);
});

test('account: signup keeps settings, saves recipes, other users cannot see them', async () => {
  const s = await call('/api/auth/signup', { method: 'POST', body: { email: 'A@x.com', password: 'longenough', settings: { chalavYisrael: true } } });
  assert.equal(s.status, 201);
  assert.equal(s.data.settings.chalavYisrael, true);
  const token = s.data.token;

  assert.equal((await call('/api/auth/signup', { method: 'POST', body: { email: 'a@x.com', password: 'longenough' } })).status, 409);
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'a@x.com', password: 'wrongpass' } })).status, 401);
  const login = await call('/api/auth/login', { method: 'POST', body: { email: 'a@x.com', password: 'longenough' } });
  assert.equal(login.status, 200);

  const put = await call('/api/me/settings', { method: 'PUT', token, body: { pesach: true, mealType: 'dairy' } });
  assert.equal(put.data.pesach, true);
  assert.equal((await call('/api/me', { token })).data.settings.mealType, 'dairy');

  const saved = await call('/api/me/recipes', { method: 'POST', token, body: { recipe: fakeRecipe, settings: {} } });
  assert.equal(saved.status, 201);
  assert.equal((await call('/api/me/recipes', { token })).data.length, 1);

  const other = (await call('/api/auth/signup', { method: 'POST', body: { email: 'b@x.com', password: 'longenough' } })).data.token;
  assert.equal((await call('/api/me/recipes', { token: other })).data.length, 0);
  assert.equal((await call(`/api/me/recipes/${saved.data.id}`, { method: 'DELETE', token: other })).status, 404);

  assert.equal((await call('/api/me/recipes')).status, 401);
  assert.equal((await call('/api/me/recipes', { token: token + 'x' })).status, 401);

  assert.equal((await call('/api/me', { method: 'DELETE', token })).status, 204);
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'a@x.com', password: 'longenough' } })).status, 401);
});
