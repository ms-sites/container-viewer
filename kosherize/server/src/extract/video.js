// Read a cooking video itself: download it with yt-dlp, take the spoken words
// (platform captions, or Whisper on the audio) and a set of frames so Claude can
// see ingredients and on-screen text. Needs yt-dlp, ffmpeg and (for speech)
// python3 with faster-whisper; the Docker image has all three.
import { spawn, spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const config = () => ({
  ytdlp: process.env.YTDLP_BIN || 'yt-dlp',
  ffmpeg: process.env.FFMPEG_BIN || 'ffmpeg',
  python: process.env.WHISPER_PYTHON || 'python3',
  whisperScript: path.join(here, 'transcribe.py'),
  cookies: process.env.COOKIES_FILE || '',
  maxVideoSeconds: Number(process.env.VIDEO_MAX_SECONDS || 900),
  maxTranscribeSeconds: Number(process.env.TRANSCRIBE_MAX_SECONDS || 600),
  maxFrames: Number(process.env.VIDEO_MAX_FRAMES || 16),
  budgetMs: Number(process.env.VIDEO_BUDGET_MS || 60_000),
  concurrency: Number(process.env.VIDEO_CONCURRENCY || 2),
});

/** Platforms whose links are videos worth downloading. */
export const VIDEO_PLATFORMS = new Set(['youtube', 'tiktok', 'instagram', 'facebook', 'x', 'pinterest']);

export class VideoError extends Error {}

/** Run a command; resolves with stdout, rejects with a short reason. */
export function run(cmd, args, { timeoutMs = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new VideoError(`${path.basename(cmd)} timed out`)); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); reject(new VideoError(`${path.basename(cmd)} is not available (${e.code || e.message})`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new VideoError(lastErrorLine(err) || `${path.basename(cmd)} exited with ${code}`));
    });
  });
}

function lastErrorLine(stderr) {
  const lines = stderr.split('\n').map((l) => l.trim()).filter(Boolean);
  return (lines.reverse().find((l) => /ERROR/.test(l)) || lines[0] || '').replace(/^ERROR:\s*/, '').slice(0, 300);
}

let available;
/** True when yt-dlp and ffmpeg can be run here (checked once). */
export function videoReadingAvailable() {
  if (process.env.VIDEO_READING === 'off') return false;
  if (available === undefined) {
    const c = config();
    const ok = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore', timeout: 10_000 }).status === 0;
    available = ok(c.ytdlp, ['--version']) && ok(c.ffmpeg, ['-version']);
    if (!available) console.warn('Video reading is off: yt-dlp or ffmpeg is not installed.');
  }
  return available;
}

// ---------- Captions ----------

/** WebVTT (including YouTube's rolling auto-captions) to plain text without repeats. */
export function vttToText(vtt) {
  const lines = [];
  for (const raw of vtt.split('\n')) {
    const line = raw.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
    if (!line || line === 'WEBVTT' || /^\d+$/.test(line) || line.includes('-->') || /^(Kind|Language|NOTE|STYLE)\b/.test(line)) continue;
    if (lines[lines.length - 1] === line) continue;
    lines.push(line);
  }
  // Rolling captions repeat the previous line as the start of the next cue.
  const out = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    if (prev && line.startsWith(prev)) out[out.length - 1] = line;
    else if (!(prev && prev.endsWith(line))) out.push(line);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

function pickSubtitle(files, info) {
  const lang = (f) => f.split('.').slice(-2, -1)[0] || '';
  const manual = new Set(Object.keys(info.subtitles || {}));
  const score = (f) => (manual.has(lang(f)) ? 0 : 10) + (lang(f).startsWith('en') ? 0 : 1) + (lang(f).includes('-') && !lang(f).endsWith('orig') ? 2 : 0);
  return [...files].sort((a, b) => score(a) - score(b))[0];
}

// ---------- Frames ----------

/** Evenly spaced frames, small enough for Claude to read cheaply. */
async function grabFrames(video, duration, dir, c, timeoutMs) {
  const count = Math.max(4, Math.min(c.maxFrames, Math.round((duration || 30) / 4)));
  const fps = duration ? count / duration : 1 / 3;
  await run(c.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', video,
    '-vf', `fps=${fps.toFixed(4)},scale=w=768:h=1024:force_original_aspect_ratio=decrease`,
    '-frames:v', String(count), '-q:v', '5', path.join(dir, 'frame_%02d.jpg')], { timeoutMs });
  const names = (await readdir(dir)).filter((f) => /^frame_\d+\.jpg$/.test(f)).sort();
  return Promise.all(names.map(async (f, i) => ({
    at: Math.round(((i + 0.5) / fps) * 10) / 10,
    data: (await readFile(path.join(dir, f))).toString('base64'),
  })));
}

// ---------- Speech ----------

async function transcribe(video, dir, c, timeoutMs) {
  const audio = path.join(dir, 'audio.wav');
  await run(c.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', video, '-t', String(c.maxTranscribeSeconds),
    '-vn', '-ac', '1', '-ar', '16000', audio], { timeoutMs: Math.min(timeoutMs, 30_000) });
  const out = await run(c.python, [c.whisperScript, audio], { timeoutMs });
  const { text = '', language = '' } = JSON.parse(out.trim().split('\n').pop() || '{}');
  return { text: text.trim(), language };
}

// ---------- Queue ----------

let active = 0;
const waiting = [];
async function withSlot(limit, fn) {
  if (active >= limit) await new Promise((r) => waiting.push(r));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}

/**
 * Download and read a video.
 * @returns {Promise<{title?:string, description?:string, author?:string, thumbnail?:string, duration?:number,
 *   transcript:string, transcriptSource:'captions'|'speech'|'', language?:string, frames:{at:number,data:string}[]}>}
 */
export function readVideo(url, overrides = {}) {
  const c = { ...config(), ...overrides };
  return withSlot(c.concurrency, () => readVideoNow(url, c));
}

async function readVideoNow(url, c) {
  const started = Date.now();
  const left = () => Math.max(5_000, c.budgetMs - (Date.now() - started));
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kosherize-'));
  // yt-dlp writes back to its cookie file, so give it a private copy.
  const cookies = c.cookies && existsSync(c.cookies) ? path.join(dir, 'cookies.txt') : '';
  if (cookies) await copyFile(c.cookies, cookies);
  const base = ['--no-playlist', '--no-warnings', '--js-runtimes', 'node', ...(cookies ? ['--cookies', cookies] : []), ...(c.extraArgs || [])];
  try {
    const info = JSON.parse(await run(c.ytdlp, [...base, '-J', url], { timeoutMs: Math.min(left(), 25_000) }));
    const infoFile = path.join(dir, 'info.json');
    await writeFile(infoFile, JSON.stringify(info));
    const result = {
      title: info.title || info.fulltitle,
      description: info.description || '',
      author: info.uploader || info.channel || info.creator,
      thumbnail: info.thumbnail,
      duration: info.duration,
      transcript: '', transcriptSource: '', frames: [],
    };

    const fromFile = ['--load-info-json', infoFile];
    const subs = run(c.ytdlp, [...base, ...fromFile, '--skip-download', '--write-subs', '--write-auto-subs',
      '--sub-langs', 'en.*,he.*,iw.*,.*-orig', '--sub-format', 'vtt', '-o', path.join(dir, 'subs')], { timeoutMs: Math.min(left(), 20_000) })
      .catch(() => null);
    const tooLong = info.duration && info.duration > c.maxVideoSeconds;
    const download = tooLong ? Promise.resolve(null) : run(c.ytdlp, [...base, ...fromFile, '-S', 'res:480', '-f', 'bv*+ba/b',
      '--merge-output-format', 'mp4', '--max-filesize', '300M', '-o', path.join(dir, 'video.%(ext)s')], { timeoutMs: Math.min(left(), 45_000) })
      .catch((e) => { result.downloadError = e.message; return null; });
    await Promise.all([subs, download]);

    const files = await readdir(dir);
    const vtts = files.filter((f) => f.endsWith('.vtt'));
    if (vtts.length) {
      const text = vttToText(await readFile(path.join(dir, pickSubtitle(vtts, info)), 'utf8'));
      if (text.length >= 40) Object.assign(result, { transcript: text, transcriptSource: 'captions' });
    }

    const videoFile = files.find((f) => /^video\.(mp4|mkv|webm|mov)$/.test(f));
    if (videoFile) {
      const video = path.join(dir, videoFile);
      const hasAudio = info.acodec !== 'none';
      const [frames, speech] = await Promise.all([
        grabFrames(video, info.duration, dir, c, Math.min(left(), 30_000)).catch(() => []),
        !result.transcript && hasAudio ? transcribe(video, dir, c, left()).catch((e) => { result.speechError = e.message; return null; }) : null,
      ]);
      result.frames = frames;
      if (speech?.text) Object.assign(result, { transcript: speech.text, transcriptSource: 'speech', language: speech.language });
    }
    if (!result.frames.length && !result.transcript && result.downloadError) throw new VideoError(result.downloadError);
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
