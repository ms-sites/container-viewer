// Pull whatever text a shared link exposes: title, caption/description,
// spoken transcript (YouTube captions), thumbnail, and schema.org Recipe data.
import dns from 'node:dns/promises';
import net from 'node:net';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** Share sheets often send "Check out this video! https://..." — pull out the URL. */
export function findUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[).,!?]+$/, '') : null;
}

export function detectPlatform(url) {
  const host = new URL(url).hostname.replace(/^www\.|^m\./, '');
  if (/(^|\.)youtube\.com$|^youtu\.be$/.test(host)) return 'youtube';
  if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  if (/(^|\.)instagram\.com$/.test(host)) return 'instagram';
  if (/(^|\.)facebook\.com$|^fb\.watch$/.test(host)) return 'facebook';
  if (/(^|\.)pinterest\.[a-z.]+$|^pin\.it$/.test(host)) return 'pinterest';
  if (/^(x|twitter)\.com$/.test(host)) return 'x';
  return 'web';
}

export function youtubeId(url) {
  const u = new URL(url);
  if (u.hostname.endsWith('youtu.be')) return u.pathname.slice(1).split('/')[0] || null;
  const m = u.pathname.match(/\/(shorts|embed|live|v)\/([\w-]{6,})/);
  if (m) return m[2];
  return u.searchParams.get('v');
}

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80') || v6.startsWith('::ffff:127.')
    || v6.startsWith('::ffff:10.') || v6.startsWith('::ffff:192.168.');
}

/** Refuse links that point into our own network (SSRF protection). */
export async function assertPublicUrl(url) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) throw new UserError('Only web links are supported.');
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true });
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new UserError('That link is not allowed.');
}

export class UserError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

async function get(url, { ua = UA, headers = {}, timeoutMs = 12000, maxRedirects = 5 } = {}) {
  let current = url;
  for (let i = 0; i <= maxRedirects; i++) {
    await assertPublicUrl(current);
    const res = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': ua, 'accept-language': 'en-US,en;q=0.9', ...headers },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location'), current).toString();
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new UserError('Too many redirects.');
}

async function getText(url, opts) {
  const { res, finalUrl } = await get(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const text = await res.text();
  return { text: text.slice(0, 3_000_000), finalUrl };
}

async function getJson(url, opts) {
  const { res } = await get(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

const decodeEntities = (s) => String(s || '')
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

export function metaTags(html) {
  const meta = {};
  for (const m of html.matchAll(/<meta\s+[^>]*>/gi)) {
    const tag = m[0];
    const key = (tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const content = (tag.match(/content\s*=\s*["']([^"']*)["']/i) || [])[1];
    if (key && content !== undefined && !(key.toLowerCase() in meta)) meta[key.toLowerCase()] = decodeEntities(content);
  }
  const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1];
  if (title) meta.title = decodeEntities(title.trim());
  return meta;
}

/** Find a schema.org Recipe in JSON-LD (most recipe blogs have one). */
export function findJsonLdRecipe(html) {
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const stack = [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) { stack.push(...node); continue; }
      const type = [].concat(node['@type'] || []);
      if (type.includes('Recipe')) return node;
      if (node['@graph']) stack.push(node['@graph']);
    }
  }
  return null;
}

function flattenInstructions(inst) {
  const out = [];
  const walk = (x) => {
    if (!x) return;
    if (typeof x === 'string') { out.push(decodeEntities(x.replace(/<[^>]+>/g, '').trim())); return; }
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x.itemListElement) { walk(x.itemListElement); return; }
    if (x.text) out.push(decodeEntities(String(x.text).replace(/<[^>]+>/g, '').trim()));
  };
  walk(inst);
  return out.filter(Boolean);
}

function imageOf(img) {
  if (!img) return null;
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return imageOf(img[0]);
  return img.url || null;
}

/** Turn schema.org Recipe JSON-LD into raw text for the parser. */
export function jsonLdToSource(r) {
  return {
    title: decodeEntities(r.name || ''),
    author: decodeEntities([].concat(r.author || [])[0]?.name || ''),
    description: decodeEntities(r.description || ''),
    ingredientLines: [].concat(r.recipeIngredient || r.ingredients || []).map((x) => decodeEntities(String(x))),
    instructionLines: flattenInstructions(r.recipeInstructions),
    servings: [].concat(r.recipeYield || [])[0] ? String([].concat(r.recipeYield)[0]) : '',
    thumbnail: imageOf(r.image),
  };
}

// ---------------- YouTube ----------------

function extractJsonAfter(html, marker) {
  const i = html.indexOf(marker);
  if (i < 0) return null;
  const start = html.indexOf('{', i);
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let j = start; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try { return JSON.parse(html.slice(start, j + 1)); } catch { return null; }
    }
  }
  return null;
}

async function youtubeTranscript(tracks) {
  if (!tracks?.length) return '';
  const track = tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr')
    || tracks.find((t) => t.languageCode?.startsWith('en'))
    || tracks[0];
  try {
    const data = await getJson(`${track.baseUrl}&fmt=json3`, { ua: DESKTOP_UA });
    return (data.events || [])
      .flatMap((e) => (e.segs || []).map((s) => s.utf8))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

async function fromYouTube(url) {
  const id = youtubeId(url);
  if (!id) throw new UserError('Could not read that YouTube link.');
  const src = { platform: 'youtube', url: `https://www.youtube.com/shorts/${id}`, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
  try {
    const { text: html } = await getText(`https://www.youtube.com/watch?v=${id}&hl=en`, {
      ua: DESKTOP_UA, headers: { cookie: 'CONSENT=YES+1; SOCS=CAI' },
    });
    const player = extractJsonAfter(html, 'ytInitialPlayerResponse');
    const details = player?.videoDetails || {};
    src.title = details.title;
    src.author = details.author;
    src.description = details.shortDescription || metaTags(html)['og:description'] || '';
    src.transcript = await youtubeTranscript(player?.captions?.playerCaptionsTracklistRenderer?.captionTracks);
  } catch (err) {
    src.fetchError = String(err.message || err);
  }
  if (!src.title) {
    try {
      const o = await getJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(src.url)}`);
      src.title = o.title;
      src.author = o.author_name;
    } catch { /* keep going with what we have */ }
  }
  return src;
}

// ---------------- TikTok ----------------

async function fromTikTok(url) {
  const src = { platform: 'tiktok', url };
  try {
    const o = await getJson(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`);
    // TikTok puts the whole caption (often the full recipe) in "title".
    src.description = o.title;
    src.title = (o.title || '').split('\n')[0].slice(0, 120);
    src.author = o.author_name;
    src.thumbnail = o.thumbnail_url;
  } catch (err) {
    src.fetchError = String(err.message || err);
  }
  if (!src.description) Object.assign(src, await fromWeb(url, 'tiktok'));
  return src;
}

// ---------------- Everything else ----------------

async function fromWeb(url, platform = 'web') {
  const { text: html, finalUrl } = await getText(url);
  const meta = metaTags(html);
  const ld = findJsonLdRecipe(html);
  const src = {
    platform,
    url: finalUrl,
    title: meta['og:title'] || meta['twitter:title'] || meta.title,
    description: meta['og:description'] || meta.description || meta['twitter:description'],
    author: meta['author'] || meta['og:site_name'],
    thumbnail: meta['og:image'] || meta['twitter:image'],
  };
  if (ld) {
    const r = jsonLdToSource(ld);
    Object.assign(src, { title: r.title || src.title, structured: r, thumbnail: r.thumbnail || src.thumbnail });
  }
  return src;
}

/**
 * Collect source text for a link. Never throws for "nothing found"; callers
 * check hasEnoughText() and ask the user to paste the caption if needed.
 */
export async function fetchSource(rawUrl) {
  const url = findUrl(rawUrl) || rawUrl;
  let parsed;
  try { parsed = new URL(url); } catch { throw new UserError('That does not look like a link.'); }
  const platform = detectPlatform(parsed.toString());
  try {
    if (platform === 'youtube') return await fromYouTube(url);
    if (platform === 'tiktok') return await fromTikTok(url);
    return await fromWeb(url, platform);
  } catch (err) {
    if (err instanceof UserError) throw err;
    return { platform, url, fetchError: String(err.message || err) };
  }
}

export function hasEnoughText(src) {
  if (src.structured?.ingredientLines?.length) return true;
  if (src.frames?.length) return true;
  const text = `${src.description || ''} ${src.transcript || ''} ${src.pastedText || ''}`;
  return text.replace(/\s+/g, ' ').trim().length >= 60;
}
