import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { vttToText, readVideo } from '../src/extract/video.js';
import { _internal } from '../src/extract/llm.js';

test('rolling auto-captions become plain text without repeats', () => {
  const vtt = `WEBVTT
Kind: captions
Language: en

00:00:00.000 --> 00:00:02.000
first add<00:00:01.000><c> two cups</c>

00:00:02.000 --> 00:00:02.010
first add two cups

00:00:02.010 --> 00:00:04.000
first add two cups
of flour and one egg

00:00:04.000 --> 00:00:06.000
of flour and one egg
then mix &amp; bake`;
  assert.equal(vttToText(vtt), 'first add two cups of flour and one egg then mix & bake');
});

test('frames go to Claude as labelled images before the text', () => {
  const content = _internal.buildContent({ platform: 'tiktok', url: 'u', transcript: 'hi', transcriptSource: 'speech', frames: [{ at: 65, data: 'QUJD' }] });
  assert.equal(content[0].text, 'Frame at 1:05');
  assert.equal(content[1].type, 'image');
  assert.equal(content[1].source.data, 'QUJD');
  assert.match(content[2].text, /transcribed automatically from the audio/);
  assert.match(content[2].text, /frames from the video/);
  assert.equal(typeof _internal.buildContent({ platform: 'web', url: 'u' }), 'string');
});

// Runs the real yt-dlp and ffmpeg on a generated clip when both are installed.
const ytdlp = process.env.YTDLP_BIN || 'yt-dlp';
const haveTools = (() => { try { execFileSync(ytdlp, ['--version']); execFileSync('ffmpeg', ['-version']); return true; } catch { return false; } })();

test('downloads a video, grabs frames and transcribes speech', { skip: !haveTools && 'yt-dlp or ffmpeg not installed' }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kz-video-'));
  const clip = path.join(dir, 'clip.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=25:duration=12',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  const fakeWhisper = path.join(dir, 'whisper.mjs');
  writeFileSync(fakeWhisper, `import fs from 'node:fs'; if (!fs.existsSync(process.argv[2])) process.exit(1); console.log(JSON.stringify({ text: 'two cups of flour', language: 'en' }));`);
  chmodSync(fakeWhisper, 0o755);

  const v = await readVideo(`file://${clip}`, { ytdlp, python: process.execPath, whisperScript: fakeWhisper, extraArgs: ['--enable-file-urls'] });
  assert.ok(v.frames.length >= 3 && v.frames.length <= 16, `frames: ${v.frames.length}`);
  assert.ok(Buffer.from(v.frames[0].data, 'base64').subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), 'frames are JPEG');
  assert.equal(v.transcript, 'two cups of flour');
  assert.equal(v.transcriptSource, 'speech');
  assert.ok(existsSync(dir));
});
