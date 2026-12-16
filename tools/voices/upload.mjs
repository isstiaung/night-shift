#!/usr/bin/env node
/**
 * Puts the voice recordings online: uploads every MP3 in tools/voices/out/ that the
 * R2 bucket does not already have, or has with different contents.
 *
 *   node tools/voices/upload.mjs            # upload what changed
 *   node tools/voices/upload.mjs --dry-run  # only list it
 *
 * Needs `npx wrangler login` once. The files are served at
 * https://voice.nightshift.isstiaung.me/<key>.mp3 and cached for a day, so a
 * re-recorded line reaches players within a day.
 */
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const BUCKET = 'night-shift-voice';
const BASE = 'https://voice.nightshift.isstiaung.me/';
const OUT = new URL('./out/', import.meta.url).pathname;
const CACHE = 'public, max-age=86400';
const dry = process.argv.includes('--dry-run');

const files = readdirSync(OUT).filter((f) => f.endsWith('.mp3')).sort();
const todo = [];
let i = 0;
async function check() {
  while (i < files.length) {
    const f = files[i++];
    const md5 = createHash('md5').update(readFileSync(join(OUT, f))).digest('hex');
    const r = await fetch(BASE + f, { method: 'HEAD' });
    const etag = (r.headers.get('etag') || '').replace(/^W\//, '').replaceAll('"', '');
    if (!r.ok || etag !== md5 || r.headers.get('cache-control') !== CACHE) todo.push(f);
  }
}
await Promise.all(Array.from({ length: 16 }, check));
console.log(`${files.length} recordings, ${todo.length} to upload`);
if (dry) { for (const f of todo) console.log('  ' + f); process.exit(0); }

let n = 0, failed = [];
async function put() {
  while (todo.length) {
    const f = todo.shift();
    try {
      await run('npx', ['wrangler', 'r2', 'object', 'put', `${BUCKET}/${f}`, '--file', join(OUT, f), '--remote',
        '--content-type', 'audio/mpeg', '--cache-control', CACHE], { env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
      if (++n % 50 === 0) console.log(`  ${n} uploaded`);
    } catch { failed.push(f); }
  }
}
await Promise.all(Array.from({ length: 8 }, put));
console.log(`${n} uploaded${failed.length ? `, ${failed.length} failed: ${failed.join(' ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
