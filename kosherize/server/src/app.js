import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { hashPassword, verifyPassword, makeTokenService } from './auth.js';
import { fetchSource, hasEnoughText, findUrl, UserError } from './extract/sources.js';
import { extractRecipe as claudeExtract } from './extract/llm.js';
import { structuredToRecipe } from './extract/structured.js';
import { readVideo as readVideoFile, videoReadingAvailable, VIDEO_PLATFORMS } from './extract/video.js';
import { kosherize, KOSHER_OPTIONS, MEAL_TYPES, DEFAULT_SETTINGS } from '../public/shared/kosher.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The visitor's IP. Behind the Cloudflare Pages proxy every request arrives from
 * Cloudflare, so the proxy passes the real address in x-kosherize-client-ip and
 * proves it with the shared PROXY_SECRET; without a matching secret the header is ignored.
 */
export function clientIp(req, proxySecret) {
  const given = req.get('x-kosherize-proxy');
  const ip = req.get('x-kosherize-client-ip');
  if (proxySecret && given && ip) {
    const a = Buffer.from(given), b = Buffer.from(proxySecret);
    if (a.length === b.length && timingSafeEqual(a, b)) return ip;
  }
  return req.ip;
}

/** Simple fixed-window rate limiter: extraction costs money, so cap it per IP. */
function rateLimit({ windowMs, max, keyOf = (req) => req.ip }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = keyOf(req);
    const entry = hits.get(key);
    if (!entry || entry.reset < now) hits.set(key, { count: 1, reset: now + windowMs });
    else if (++entry.count > max) return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes.' });
    if (hits.size > 50_000) hits.clear();
    next();
  };
}

/** Read the video itself and merge it into what the page gave us. Failures only log. */
async function addVideo(src, url, readVideo) {
  try {
    const v = await readVideo(src.url || url);
    src.title ||= v.title;
    src.author ||= v.author;
    src.thumbnail ||= v.thumbnail;
    if ((v.description || '').length > (src.description || '').length) src.description = v.description;
    if (v.transcript && v.transcript.length >= (src.transcript || '').length) {
      src.transcript = v.transcript;
      src.transcriptSource = v.transcriptSource;
    }
    src.frames = v.frames || [];
  } catch (err) {
    console.warn(`video read failed for ${src.platform}: ${err.message}`);
  }
}

function cleanSettings(input) {
  const out = { ...DEFAULT_SETTINGS };
  for (const o of KOSHER_OPTIONS) if (input && typeof input[o.id] === 'boolean') out[o.id] = input[o.id];
  if (MEAL_TYPES.some((m) => m.id === input?.mealType)) out.mealType = input.mealType;
  return out;
}

function validRecipe(r) {
  return r && typeof r === 'object' && typeof r.title === 'string' && Array.isArray(r.ingredients) && Array.isArray(r.steps)
    && r.ingredients.length <= 200 && r.steps.length <= 200;
}

/**
 * @param {object} [opts]
 * @param {string} [opts.dbFile]
 * @param {string} [opts.authSecret]
 * @param {Function} [opts.extract]  override recipe extraction (tests)
 * @param {Function} [opts.fetchSource]  override link fetching (tests)
 * @param {Function|null} [opts.readVideo]  override video reading (tests); null turns it off
 * @param {string} [opts.proxySecret]  shared secret of the Cloudflare Pages proxy
 */
export function createApp(opts = {}) {
  const db = openDb(opts.dbFile);
  const tokens = makeTokenService(opts.authSecret || process.env.AUTH_SECRET);
  const extract = opts.extract || claudeExtract;
  const getSource = opts.fetchSource || fetchSource;
  const readVideo = opts.readVideo !== undefined ? opts.readVideo : (videoReadingAvailable() ? readVideoFile : null);
  const proxySecret = opts.proxySecret ?? process.env.PROXY_SECRET;
  const keyOf = (req) => clientIp(req, proxySecret);
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  const auth = (required) => (req, res, next) => {
    const header = req.get('authorization') || '';
    const userId = tokens.verify(header.replace(/^Bearer\s+/i, ''));
    if (!userId && required) return res.status(401).json({ error: 'Please sign in.' });
    req.userId = userId;
    next();
  };

  // ---------- Public config (options shown on screen, ad settings) ----------
  app.get('/api/config', (req, res) => {
    res.json({
      options: KOSHER_OPTIONS,
      mealTypes: MEAL_TYPES,
      defaults: DEFAULT_SETTINGS,
      ads: process.env.ADSENSE_CLIENT
        ? { provider: 'adsense', client: process.env.ADSENSE_CLIENT, slots: { top: process.env.ADSENSE_SLOT_TOP, inline: process.env.ADSENSE_SLOT_INLINE } }
        : { provider: 'house' },
    });
  });

  // ---------- Extract a recipe from a shared link (no account needed) ----------
  app.post('/api/extract', rateLimit({ windowMs: 10 * 60_000, max: Number(process.env.EXTRACT_RATE_LIMIT || 20), keyOf }), async (req, res) => {
    try {
      const url = findUrl(req.body?.url);
      const pastedText = typeof req.body?.text === 'string' ? req.body.text.slice(0, 20_000).trim() : '';
      if (!url && !pastedText) throw new UserError('Paste a link to a video or recipe.');

      if (url && !pastedText) {
        const cached = db.prepare('SELECT recipe FROM extraction_cache WHERE url = ?').get(url);
        if (cached) return res.json({ recipe: JSON.parse(cached.recipe), cached: true });
      }

      const src = url ? await getSource(url) : { platform: 'text', url: null };
      if (pastedText) src.pastedText = pastedText;
      if (url && readVideo && VIDEO_PLATFORMS.has(src.platform)) await addVideo(src, url, readVideo);
      if (!hasEnoughText(src)) {
        return res.status(422).json({
          error: 'We couldn’t read the recipe from that link. Paste the video’s caption or description below and we’ll do the rest.',
          needsText: true,
          source: { title: src.title || null, thumbnail: src.thumbnail || null, platform: src.platform },
        });
      }

      // Recipe sites publish schema.org data we can read directly; without a Claude
      // key configured we use it as-is, otherwise Claude cleans it up.
      const parsed = src.structured && !src.pastedText && !opts.extract && !process.env.ANTHROPIC_API_KEY
        ? structuredToRecipe(src.structured)
        : await extract(src);
      if (!parsed.isRecipe || !parsed.ingredients.length) {
        return res.status(422).json({ error: 'We couldn’t find a recipe in that post. Paste the ingredients below instead.', needsText: true });
      }
      const recipe = {
        ...parsed,
        source: { url: src.url, platform: src.platform, author: src.author || null, thumbnail: src.thumbnail || null },
      };
      if (url && !pastedText) {
        db.prepare('INSERT OR REPLACE INTO extraction_cache (url, recipe) VALUES (?, ?)').run(url, JSON.stringify(recipe));
      }
      res.json({ recipe });
    } catch (err) {
      const status = err.status && err.status < 500 ? err.status : 500;
      if (status === 500) console.error('extract failed:', err);
      res.status(status).json({ error: status === 500 ? 'Something went wrong reading that link. Please try again.' : err.message });
    }
  });

  // ---------- Apply kosher settings (the app/browser can also do this locally) ----------
  app.post('/api/kosherize', (req, res) => {
    if (!validRecipe(req.body?.recipe)) return res.status(400).json({ error: 'Invalid recipe.' });
    res.json(kosherize(req.body.recipe, cleanSettings(req.body.settings)));
  });

  // ---------- Accounts (optional) ----------
  app.post('/api/auth/signup', rateLimit({ windowMs: 60 * 60_000, max: 20, keyOf }), (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email.' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'An account with that email already exists.' });
    const settings = JSON.stringify(cleanSettings(req.body?.settings));
    const { lastInsertRowid } = db.prepare('INSERT INTO users (email, password_hash, settings) VALUES (?, ?, ?)').run(email, hashPassword(password), settings);
    res.status(201).json({ token: tokens.issue(Number(lastInsertRowid)), email, settings: JSON.parse(settings) });
  });

  app.post('/api/auth/login', rateLimit({ windowMs: 15 * 60_000, max: 30, keyOf }), (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const user = db.prepare('SELECT id, password_hash, settings FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(String(req.body?.password || ''), user.password_hash)) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    res.json({ token: tokens.issue(Number(user.id)), email, settings: JSON.parse(user.settings) });
  });

  app.get('/api/me', auth(true), (req, res) => {
    const user = db.prepare('SELECT email, settings FROM users WHERE id = ?').get(req.userId);
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    res.json({ email: user.email, settings: JSON.parse(user.settings) });
  });

  app.delete('/api/me', auth(true), (req, res) => {
    db.prepare('DELETE FROM saved_recipes WHERE user_id = ?').run(req.userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(req.userId);
    res.status(204).end();
  });

  app.put('/api/me/settings', auth(true), (req, res) => {
    const settings = cleanSettings(req.body);
    db.prepare('UPDATE users SET settings = ? WHERE id = ?').run(JSON.stringify(settings), req.userId);
    res.json(settings);
  });

  app.get('/api/me/recipes', auth(true), (req, res) => {
    const rows = db.prepare('SELECT id, title, source_url, recipe, settings, created_at FROM saved_recipes WHERE user_id = ? ORDER BY id DESC').all(req.userId);
    res.json(rows.map((r) => ({ id: r.id, title: r.title, sourceUrl: r.source_url, recipe: JSON.parse(r.recipe), settings: JSON.parse(r.settings), createdAt: r.created_at })));
  });

  app.post('/api/me/recipes', auth(true), (req, res) => {
    const { recipe, settings } = req.body || {};
    if (!validRecipe(recipe)) return res.status(400).json({ error: 'Invalid recipe.' });
    const count = db.prepare('SELECT COUNT(*) AS n FROM saved_recipes WHERE user_id = ?').get(req.userId).n;
    if (count >= 1000) return res.status(400).json({ error: 'You have reached the limit of saved recipes.' });
    const { lastInsertRowid } = db.prepare('INSERT INTO saved_recipes (user_id, source_url, title, recipe, settings) VALUES (?, ?, ?, ?, ?)')
      .run(req.userId, recipe.source?.url || null, recipe.title.slice(0, 300), JSON.stringify(recipe), JSON.stringify(cleanSettings(settings)));
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  app.delete('/api/me/recipes/:id', auth(true), (req, res) => {
    const { changes } = db.prepare('DELETE FROM saved_recipes WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.userId);
    if (!changes) return res.status(404).json({ error: 'Not found.' });
    res.status(204).end();
  });

  // ---------- Ads ----------
  app.get('/ads.txt', (req, res) => {
    if (!process.env.ADSENSE_CLIENT) return res.status(404).end();
    res.type('text/plain').send(`google.com, ${process.env.ADSENSE_CLIENT.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
  });

  // ---------- Web app ----------
  app.use(express.static(path.join(here, '..', 'public'), { extensions: ['html'] }));
  // /share?url=... and /r?url=... land on the app, which reads the query string.
  app.get(['/share', '/r'], (req, res) => res.sendFile(path.join(here, '..', 'public', 'index.html')));

  app.locals.db = db;
  return app;
}
