/**
 * Plays the game by hand on the globe, in a headless browser: every chapter at every level is solved by
 * pulling lines, rings, the sun, the sextant and the Pole Star to the numbers that are said in it.
 *
 *   node tools/check/hands.mjs                 # everything, one page at a time
 *   node tools/check/hands.mjs --shard 1/8     # an eighth of it
 *   node tools/check/hands.mjs --only daily    # just the parts with that in their name (or several: 'a|b')
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 5196, URL = `http://localhost:${PORT}/`;
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : '');
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const mac = process.platform === 'darwin';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', ...(mac ? ['--use-angle=metal', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])] });

const CASES = { kestrel: ['hornbill', 6], marguerite: ['coral-star', 3], vega: ['himadri-drift', 3], numbers: ['numbers', 2], halcyon: ['marigold', 3], lamp: ['magpie', 3], meet: ['three-lights', 4], bottle: ['pelican-s-bell', 3] };
const FIX = { km: 40, grade: 'fix', level: 'operator' };

async function open({ id = 'kestrel', ch = 0, level = 'operator', hash, phone = false }) {
  const c = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } });
  const p = await c.newPage();
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push((e.stack || String(e)).slice(0, 300)));
  const stories = { drill: { chapter: 1, results: [FIX] } };
  for (const [k, [, n]] of Object.entries(CASES)) stories[k] = { chapter: n, results: Array(n).fill(FIX) };
  stories[id] = { chapter: ch, results: Array(ch).fill(FIX) };
  const save = { v: 2, rev: 2, route: 0, notes: '', pins: [], signals: [], mine: [], replies: [], watch: { level: 1, attempt: 0, streak: 0, best: 0, fixes: 0, total: 0 }, profile: { callsign: '', level, toured: true, home: 'nicobar', why: 'sea', sound: false }, stories };
  await p.addInitScript((s) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('night-shift:v2', s); } }, JSON.stringify(save));
  await p.goto(URL + (hash ?? `#/case/${CASES[id][0]}`), { waitUntil: 'commit' });
  await p.waitForFunction(() => window.nightShift && document.body.dataset.phase === 'play', null, { timeout: 90000, polling: 200 });
  // The camera settles on the chapter, then the rest of the call is shown at once.
  await p.waitForTimeout(2600);
  await p.waitForFunction(() => { document.querySelector('#all-btn')?.click(); return document.querySelectorAll('#script [data-line]').length >= window.__nightShift.chapter().script.length && document.body.dataset.call === 'heard' && !window.__map.isMoving(); }, null, { timeout: 60000, polling: 300 });
  await p.waitForTimeout(400);
  return p;
}
const centre = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(sel); const r = e?.getBoundingClientRect(); return r?.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; }, sel);
const station = (p, id) => centre(p, `[data-place="${id}"] .place-dot`);
const reading = (p) => p.evaluate(() => { const e = document.querySelector('.hand-read'); return e.hidden ? { big: '', hit: false } : { big: e.firstElementChild.textContent, small: e.lastElementChild.textContent, hit: e.classList.contains('hit') }; });
/** The number, once it has stopped changing: a slow machine is behind the hand. */
const settled = async (p) => { let a = await reading(p); for (let i = 0; i < 20; i++) { await p.waitForTimeout(120); const b = await reading(p); if (b.big && b.big === a.big) return b; a = b; } return a; };
/** Press, move, look at the number, let go. */
async function pull(p, from, to) {
  await p.mouse.move(...from);
  await p.mouse.down();
  for (let i = 1; i <= 8; i++) { await p.mouse.move(from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8); await p.waitForTimeout(20); }
  const r = await settled(p);
  await p.mouse.up();
  await p.waitForTimeout(200);
  return r;
}
const GRIP = { t: '.grip-dusk', dawn: '.grip-dawn', time: '.grip-noon', z: '.grip-noon', n: '.grip-noon', p: '.grip-star', x: '.grip-sight[data-minute=""]' };
/** Where on the open part of the screen a clue is true, or null if nowhere that shows. */
const spot = (p, m) => p.evaluate(async (m) => {
  const g = await import('/src/geo.ts');
  const map = window.__map, ch = window.__nightShift.chapter();
  const left = innerWidth < 900 ? 10 : 430, low = innerHeight - (innerWidth < 900 ? 190 : 60);
  const from = ch.places.find((q) => q.id === m.from), home = from && map.project(from.at);
  const at = (q) => { const s = map.project(q), k = map.unproject(s); return g.distanceKm([k.lng, k.lat], q) < 60 && s.x > left && s.x < innerWidth - 10 && s.y > 20 && s.y < low && (!home || Math.hypot(s.x - home.x, s.y - home.y) > 55) ? [s.x, s.y] : null; };
  if (home && !(home.x > left && home.x < innerWidth && home.y > 0 && home.y < innerHeight)) return null;
  const when = new Date(ch.day.getTime() + (m.minute ?? 0) * 6e4), sun = g.sunPosition(when);
  if (m.k === 't') {
    const q = g.darknessPolygon(when, 0).slice(0, -3).sort((a, b) => g.distanceKm(a, ch.truth) - g.distanceKm(b, ch.truth)).map(at).find(Boolean);
    return q ? { to: q, dawn: g.sunAltitude(new Date(when.getTime() + 3e5), ch.truth) > g.sunAltitude(when, ch.truth) } : null;
  }
  if (m.k === 'time' || m.k === 'n') {
    // The sun can be pulled anywhere along its meridian: take the part where a minute is widest.
    const all = [];
    for (let lat = -75; lat < 88; lat++) { const s = at([sun.lng, lat]); if (s) { const k = map.project([sun.lng + 0.25, lat]); all.push([Math.hypot(k.x - s[0], k.y - s[1]), s]); } }
    all.sort((a, b) => b[0] - a[0]);
    return all.length ? { to: all[0][1] } : null;
  }
  const c = [];
  if (m.k === 'b') for (let km = 9000; km > 100; km -= 50) c.push(g.destination(from.at, m.deg, km));
  if (m.k === 'r') for (let d = 0; d < 360; d += 3) c.push(g.destination(from.at, d, m.km));
  if (m.k === 'z') c.push(ch.truth);
  if (m.k === 'x' || m.k === 'p') for (let d = 0; d < 360; d++) c.push(g.destination(m.k === 'p' ? [0, 90] : [sun.lng, sun.lat], d, ((90 - m.alt) * Math.PI * g.R_KM) / 180));
  const q = c.map(at).filter(Boolean);
  return q.length ? { to: m.k === 'b' ? q[0] : q[Math.floor(q.length / 2)] } : null;
}, m);
const value = (s) => { const t = /^(\d\d):(\d\d)$/.exec(s); return t ? t[1] * 60 + +t[2] : parseFloat(s.replace(/,/g, '')); };
const want = (m) => (m.k === 'b' ? m.deg : m.k === 'r' ? m.km : 'alt' in m ? m.alt : m.minute);
const slack = (m) => (m.k === 'b' ? 1 : m.k === 'r' ? Math.max(10, m.km * 0.02) : 'alt' in m ? 0.35 : 3);
/** The clues of a chapter, in the order hands take them: the time before each height of the sun, a sunset last. */
const clues = async (p) => (await p.evaluate(() => window.__nightShift.chapter().script.flatMap((l) => l.marks ?? []))).filter((m) => !m.lie)
  .flatMap((m) => (m.k === 'x' ? [{ k: 'time', minute: m.minute }, m] : [m])).sort((a, b) => (a.k === 't') - (b.k === 't'));
async function solve(p, { id, ch, level }) {
  const wrong = [], seen = new Set();
  let base = null;
  for (const m of await clues(p)) {
    const key = JSON.stringify([m.k, m.from, m.minute, m.alt]);
    if (seen.has(key)) continue;
    seen.add(key);
    let s = await spot(p, m);
    // Too small or too far off to see: a player would zoom.
    for (const z of [1, 2, 3.5, -1, -2]) {
      if (s) break;
      base ??= await p.evaluate(() => window.__map.getZoom());
      await p.evaluate(([z, from]) => { const c = window.__nightShift.chapter(); window.__map.jumpTo({ zoom: z, center: c.places.find((q) => q.id === from)?.at ?? c.truth }); }, [base + z, m.from]);
      await p.waitForTimeout(350);
      s = await spot(p, m);
    }
    if (!s) { wrong.push(`nowhere to take ${key}`); continue; }
    const from = m.k === 'b' ? await station(p, m.from) : await centre(p, m.k === 'r' ? `[data-place="${m.from}"] .grip-ring` : s.dawn ? GRIP.dawn : GRIP[m.k]);
    if (!from) { wrong.push(`no handle for ${key}`); continue; }
    const r = await pull(p, from, s.to);
    if (!(Math.abs(value(r.big) - want(m)) <= (level === 'apprentice' ? 0.05 : slack(m)))) wrong.push(`${key} read ${r.big || 'nothing'}`);
    if (level !== 'apprentice' && r.hit) wrong.push(`${key} was given away`);
  }
  await p.evaluate((moved) => { const map = window.__map, t = window.__nightShift.chapter().truth, s = map.project(t); if (moved || s.x < 460 || s.x > innerWidth - 60 || s.y < 60 || s.y > innerHeight - 200) map.jumpTo({ center: t }); }, base !== null);
  await p.waitForTimeout(350);
  const t = await p.evaluate(() => { const s = window.__map.project(window.__nightShift.chapter().truth); return [s.x, s.y]; });
  await p.mouse.click(t[0] + 3, t[1] + 2);
  await p.waitForTimeout(350);
  await send(p);
  const got = await p.evaluate(([id, ch]) => [document.body.dataset.phase, JSON.parse(localStorage['night-shift:v2']).stories[id].results[ch]?.grade].join(), [id, ch]);
  if (got !== 'result,fix') wrong.push(`ended ${got}, with ${await p.evaluate(([x, y]) => document.elementsFromPoint(x, y).slice(0, 3).map((e) => e.className || e.tagName).join(' / '), [t[0] + 3, t[1] + 2])} under the tap, marked ${await p.evaluate(() => window.nightShift.state().marked)}`);
  return wrong;
}
async function send(p) {
  const h = await centre(p, '.pin-send');
  if (!h) return;
  await p.mouse.move(...h);
  await p.mouse.down();
  await p.waitForTimeout(1200);
  await p.mouse.up();
  await p.waitForTimeout(800);
}

/** Each part returns what was wrong; nothing is a pass. */
const parts = [];
const part = (name, opts, run) => parts.push({ name, opts, run });
for (const level of ['operator', 'apprentice', 'veteran']) for (const [id, [slug, n]] of Object.entries(CASES)) for (let ch = 0; ch < n; ch++) part(`${slug} ${ch + 1} solved by hand, ${level}`, { id, ch, level }, (p) => solve(p, { id, ch, level }));

const loose = (p) => p.evaluate(() => (window.__map.dragPan.isEnabled() && !document.body.classList.contains('holding') && document.querySelector('.hand-read').hidden ? [] : ['something is still held']));
const plots = (p) => p.evaluate(() => window.nightShift.state().plots);
const grab = async (p, s) => { await p.mouse.move(...s); await p.mouse.down(); await p.mouse.move(s[0] - 100, s[1] - 50, { steps: 4 }); };
part('quick grabs and drops leave nothing stuck', {}, async (p) => { const s = await station(p, 'lis'); for (let i = 0; i < 80; i++) { await p.mouse.move(...s); await p.mouse.down(); await p.mouse.move(s[0] - 40 - (i % 90) * 4, s[1] - (i % 70) * 5); await p.mouse.up(); } await p.waitForTimeout(500); return [...(await loose(p)), ...((await plots(p)).length === 1 ? [] : ['not one line'])]; });
part('letting go off the globe and outside the window', {}, async (p) => { for (const to of [[1430, 890], [200, 500], [-50, -50], [1500, 400]]) await pull(p, await station(p, 'lis'), to); return [...(await loose(p)), ...(await plots(p)).filter((x) => /NaN/.test(x))]; });
part('the window losing focus lets go', {}, async (p) => { await grab(p, await station(p, 'lis')); await p.evaluate(() => window.dispatchEvent(new Event('blur'))); await p.waitForTimeout(150); const r = await loose(p); await p.mouse.up(); return r; });
part('leaving for the board mid-pull', {}, async (p) => { const s = await station(p, 'lis'); await grab(p, s); await p.evaluate(() => { location.hash = '#/board'; }); await p.waitForTimeout(900); await p.mouse.move(s[0] - 160, s[1] - 90, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(300); return loose(p); });
part('the globe stays still under a pull, and leaves no mark', {}, async (p) => { const cam = () => p.evaluate(() => JSON.stringify(window.__map.getCenter())); const a = await cam(); await pull(p, await station(p, 'lis'), [800, 300]); return [...(a === (await cam()) ? [] : ['it turned']), ...((await p.evaluate(() => window.nightShift.state().marked)) ? ['it marked'] : [])]; });
part('a short press on send does nothing', {}, async (p) => { await p.mouse.click(900, 420); await p.waitForTimeout(300); const h = await centre(p, '.pin-send'); await p.mouse.move(...h); await p.mouse.down(); await p.waitForTimeout(250); await p.mouse.up(); await p.waitForTimeout(1100); return (await p.evaluate(() => document.body.dataset.phase)) === 'play' ? [] : ['it was sent']; });
part('dragging a line home clears it', {}, async (p) => { const s = await station(p, 'lis'); await pull(p, s, [s[0] - 150, s[1] - 80]); await grab(p, s); await p.mouse.move(s[0] + 3, s[1] + 3, { steps: 4 }); await p.waitForTimeout(100); await p.mouse.up(); await p.waitForTimeout(200); return (await plots(p)).length ? ['still there'] : []; });
for (const level of ['operator', 'apprentice']) part(`sweeping right round ${level === 'operator' ? 'gives nothing away' : 'catches'}, ${level}`, { level }, async (p) => {
  const s = await station(p, 'lis'); let hits = 0; await p.mouse.move(...s); await p.mouse.down();
  for (let a = 0; a < 360; a += 2) { await p.mouse.move(s[0] + 170 * Math.cos(a / 57.3), s[1] + 170 * Math.sin(a / 57.3)); await p.waitForTimeout(30); if ((await reading(p)).hit) hits++; }
  await p.mouse.up(); return (level === 'operator') === !hits ? [] : [`${hits} catches`]; });
part('daily: tapping a station asks it, once', { hash: '#/daily' }, async (p) => { const id = await p.evaluate(() => window.__nightShift.chapter().asks.options.flatMap((o) => o.answer.marks ?? []).find((m) => m.k === 'b').from); const n = () => p.locator('#script [data-line]').count(); const a = await n(); const s = await station(p, id); await p.mouse.click(...s); await p.waitForTimeout(900); const b = await n(); await p.mouse.click(...s); await p.waitForTimeout(900); return b > a && (await n()) === b ? [] : [`${a}, ${b}, ${await n()} lines`]; });
part('the calculator', { id: 'kestrel', ch: 2 }, async (p) => { await p.click('.hand-calc button'); await p.fill('#hc-v', '460'); await p.fill('#hc-h', '4'); await p.fill('#hc-m', '30'); const t = await p.locator('.hand-calc output').innerText(); return t.includes('2,070 km') ? [] : [t]; });
part('left alone, the globe rests', {}, async (p) => { await p.waitForTimeout(2500); const n = await p.evaluate(() => new Promise((r) => { let n = 0; const m = window.__map, c = () => n++; m.on('render', c); setTimeout(() => (m.off('render', c), r(n / 5)), 5000); })); return n < 15 ? [] : [`${n} redraws a second`]; });
part('?old has the desk, and each links to the other', {}, async (p) => {
  const link = () => p.evaluate(() => { const a = document.querySelector('#guide .g-know li a'); a.addEventListener('click', (e) => e.preventDefault()); a.click(); return a.getAttribute('href'); });
  const desk = () => p.isVisible('#desk'); const wrong = (await desk()) ? ['the desk shows on the globe version'] : []; const to = await link(); if (!to.includes('?old') || !to.includes('#/case/hornbill')) wrong.push(`link to ${to}`);
  await p.goto(`${URL}?old#/case/hornbill`); await p.waitForFunction(() => document.body.dataset.phase === 'play', null, { timeout: 90000 }); await p.waitForTimeout(1500); if (!(await desk())) wrong.push('no desk at ?old'); if ((await link()).includes('old')) wrong.push('no way back'); return wrong; });

// Things players do that are not solving.
const marked = (p) => p.evaluate(() => window.nightShift.state().marked);
const phase = (p) => p.evaluate(() => document.body.dataset.phase);
part('tapping a station first does not put the mark in its way', {}, async (p) => { const s = await station(p, 'lis'); await p.mouse.click(...s); await p.waitForTimeout(300); const m = await marked(p); const r = await pull(p, s, [s[0] - 200, s[1] - 120]); return [...(m ? ['it marked'] : []), ...(r.big ? [] : ['no line came out'])]; });
part('the mark can be put right with a tap close by, and dragged', {}, async (p) => {
  const wrong = [], pin = () => centre(p, '.pin-send'), off = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  await p.mouse.click(900, 420); await p.waitForTimeout(300); const a = await pin();
  await p.mouse.click(925, 430); await p.waitForTimeout(300); const b = await pin(); if (Math.abs(off(a, b) - 27) > 6) wrong.push(`a tap moved it ${off(a, b).toFixed(0)}px`);
  await p.mouse.move(...b); await p.mouse.down(); await p.mouse.move(b[0] + 120, b[1] - 60, { steps: 8 }); await p.waitForTimeout(1100); await p.mouse.up(); await p.waitForTimeout(300);
  if ((await phase(p)) !== 'play') return [...wrong, 'dragging it sent it']; const c = await pin(); if (Math.abs(off(b, c) - 134) > 10) wrong.push(`a drag moved it ${off(b, c).toFixed(0)}px`);
  await p.mouse.move(...c); await p.mouse.down({ button: 'right' }); await p.waitForTimeout(1100); await p.mouse.up({ button: 'right' }); if ((await phase(p)) !== 'play') wrong.push('the right button sent it'); return wrong; });
part('daily: Enter on a station asks, and never sends', { hash: '#/daily' }, async (p) => { const id = await p.evaluate(() => window.__nightShift.chapter().asks.options.flatMap((o) => o.answer.marks ?? []).find((m) => m.k === 'b').from); await p.mouse.click(900, 200); await p.waitForTimeout(300); const a = await p.locator('#script [data-line]').count(), m = await marked(p); await p.evaluate((id) => document.querySelector(`[data-place="${id}"]`).focus(), id); await p.keyboard.press('Enter'); await p.waitForTimeout(900); return [...(m ? [] : ['no mark to begin with']), ...((await phase(p)) === 'play' ? [] : ['it was sent']), ...((await p.locator('#script [data-line]').count()) > a ? [] : ['it did not ask'])]; });
part('a second finger does not steer the line', { phone: true }, async (p) => { await p.locator('.to-globe').scrollIntoViewIfNeeded(); await p.locator('.to-globe').tap(); await p.waitForTimeout(1000); const cdp = await p.context().newCDPSession(p), s = await station(p, 'lis'); const t = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) }); const one = [s[0] - 100, s[1] - 60];
  await t('touchStart', s); await t('touchMove', [s[0] - 50, s[1] - 30]); await t('touchMove', one); const a = await settled(p); await t('touchStart', one, [60, 650]); await t('touchMove', one, [80, 600]); const b = await settled(p); await t('touchEnd'); await p.waitForTimeout(300); return a.big && a.big === b.big ? loose(p) : [`${a.big} became ${b.big}`]; });
// A phone calls a long press a right click after half a second, and a thumb is never quite still.
for (const [how, drift] of [['still', 0], ['with a thumb that wobbles', 14]]) part(`holding to send works on a phone, ${how}`, { phone: true }, async (p) => { await p.locator('.to-globe').scrollIntoViewIfNeeded(); await p.locator('.to-globe').tap(); await p.waitForTimeout(1000); await p.touchscreen.tap(200, 420); await p.waitForTimeout(500);
  const h = await centre(p, '.pin-send'); if (!h) return ['no mark']; const cdp = await p.context().newCDPSession(p); const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y }] : [] });
  await t('touchStart', ...h); for (let i = 1; i <= 5; i++) { await p.waitForTimeout(100); await t('touchMove', h[0] + (drift * i) / 5, h[1]); }
  const menu = await p.evaluate(([x, y]) => document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'touch', clientX: x, clientY: y })), h);
  await p.waitForTimeout(700); await t('touchEnd'); await p.waitForTimeout(600); return [...((await phase(p)) === 'result' ? [] : ['it was not sent']), ...(menu ? ['the phone would open a menu'] : [])]; });
part('two heights of the sun: arrow keys stay on the one they are on', { id: 'vega', ch: 2 }, async (p) => { const x = (await clues(p)).filter((m) => m.k === 'x'); if (x.length < 2) return ['this chapter no longer has two']; for (const m of x) for (const k of [{ k: 'time', minute: m.minute }, m]) { const s = await spot(p, k), g = await centre(p, GRIP[k.k]); if (!s || !g) return [`no way to take ${k.k}`]; await pull(p, g, s.to); }
  const all = () => p.evaluate(() => [...document.querySelectorAll('.grip-sight')].map((e) => e.dataset.minute).filter(Boolean).join()); const a = await all(); await p.evaluate(() => document.querySelector('.grip-sight[data-minute]:not([data-minute=""])').focus()); const on = () => p.evaluate(() => document.activeElement.dataset.minute), first = await on(); for (let i = 0; i < 4; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(80); if ((await on()) !== first) return [`it went from ${first} to ${await on()}`]; } await p.waitForTimeout(1100); return (await all()) === a ? [] : [`${a} became ${await all()}`]; });
part('a sextant reading at the wrong time is put right by moving the sun', { id: 'halcyon', ch: 1 }, async (p) => { const x = (await clues(p)).find((m) => m.k === 'x'); const take = async (k) => { const s = await spot(p, k), g = await centre(p, k.k === 'x' ? '.grip-sight' : GRIP[k.k]); if (!s || !g) throw new Error(`no way to take ${k.k}`); return pull(p, g, s.to); };
  await take({ k: 'time', minute: x.minute - 60 }); await take({ ...x, minute: x.minute - 60 }); await take({ k: 'time', minute: x.minute }); const tip = await p.locator('.hand-tip').innerText(); await take(x); const got = await p.evaluate(() => [...document.querySelectorAll('.grip-sight')].map((e) => e.dataset.minute).filter(Boolean)); return got.length === 1 && Math.abs(got[0] - x.minute) <= 3 ? (tip.includes('sun has moved') ? [] : [`tip: ${tip}`]) : [`measured at ${got}, not ${x.minute}`]; });
part('the next chapter starts with nothing from the last', { id: 'kestrel', ch: 1 }, async (p) => { await p.mouse.click(900, 300); await p.waitForTimeout(300); await send(p); await p.evaluate(() => { new MutationObserver(() => { if (document.body.dataset.phase === 'play' && !document.querySelectorAll('#script [data-line]').length && document.querySelector('#s-on')?.checked) window.early = 1; }).observe(document.body, { attributes: true, childList: true, subtree: true }); }); await p.click('#next-btn'); await p.waitForTimeout(2500); return [...((await phase(p)) === 'play' ? [] : [`phase ${await phase(p)}`]), ...((await p.evaluate(() => window.early)) ? ['the sun was on before anything was said'] : [])]; });

// By keyboard and nothing else.
for (const [id, ch] of [['kestrel', 0], ['kestrel', 2], ['halcyon', 1], ['lamp', 0]]) part(`${CASES[id][0]} ${ch + 1} solved from the keyboard`, { id, ch }, async (p) => {
  const tab = async (sel) => { for (let i = 0; i < 120; i++) { await p.keyboard.press('Tab'); if (await p.evaluate((s) => document.activeElement?.matches(s), sel)) return; } throw new Error(`Tab never reached ${sel}`); };
  await p.evaluate(() => document.activeElement?.blur());
  for (const m of await clues(p)) {
    await tab(m.k === 'b' ? `[data-place="${m.from}"]` : m.k === 'r' ? `[data-place="${m.from}"] .grip-ring` : m.k === 't' ? '.grip-dawn, .grip-dusk' : m.k === 'x' ? '.grip-sight' : GRIP[m.k]);
    await p.keyboard.press('ArrowRight');
    const step = m.k === 'r' ? 10 : 'alt' in m ? 0.1 : 1;
    for (let i = 0; i < 400; i++) { const d = Math.round((want(m) - value((await reading(p)).big)) / step); if (!d) break; await p.keyboard.press(`${Math.abs(d) >= 10 ? 'Shift+' : ''}${d > 0 ? 'ArrowRight' : 'ArrowLeft'}`); }
    await p.waitForTimeout(1100);
  }
  await p.evaluate(() => document.activeElement?.blur());
  for (let i = 0; i < 8; i++) { await p.keyboard.press('x'); await p.waitForTimeout(200); if (await p.evaluate(async () => { const g = await import('/src/geo.ts'), q = window.nightShift.state().marked; return !!q && g.distanceKm(q, window.__nightShift.chapter().truth) < 150; })) break; }
  await p.keyboard.press('Enter');
  await p.waitForTimeout(1200);
  const got = await p.evaluate(([id, ch]) => JSON.parse(localStorage['night-shift:v2']).stories[id].results[ch]?.grade, [id, ch]);
  return got === 'fix' ? [] : [`ended ${got}`]; });

// By touch, on a phone.
for (const [id, ch] of [['kestrel', 0], ['kestrel', 2], ['halcyon', 1]]) part(`${CASES[id][0]} ${ch + 1} solved by touch on a phone`, { id, ch, phone: true }, async (p) => {
  const cdp = await p.context().newCDPSession(p), wrong = []; const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  await p.locator('.to-globe').scrollIntoViewIfNeeded(); await p.locator('.to-globe').tap(); await p.waitForTimeout(1000);
  for (const m of await clues(p)) {
    const s = await spot(p, m); if (!s) { wrong.push(`nowhere to take ${m.k}`); continue; }
    const a = m.k === 'b' ? await station(p, m.from) : await centre(p, m.k === 'r' ? `[data-place="${m.from}"] .grip-ring` : s.dawn ? GRIP.dawn : GRIP[m.k]); if (!a) { wrong.push(`no handle for ${m.k}`); continue; }
    await touch('touchStart', a); for (let i = 1; i <= 8; i++) { await touch('touchMove', [a[0] + ((s.to[0] - a[0]) * i) / 8, a[1] + ((s.to[1] - a[1]) * i) / 8]); await p.waitForTimeout(25); }
    const r = await settled(p); if (!(Math.abs(value(r.big) - want(m)) <= slack(m) * 2)) wrong.push(`${m.k} read ${r.big || 'nothing'}`); await touch('touchEnd'); await p.waitForTimeout(250);
  }
  const t = await p.evaluate(() => { const s = window.__map.project(window.__nightShift.chapter().truth); return [s.x, s.y]; }); await p.touchscreen.tap(...t); await p.waitForTimeout(500);
  const h = await centre(p, '.pin-send'); if (!h) return [...wrong, 'no mark']; await touch('touchStart', h); await p.waitForTimeout(1200); await touch('touchEnd'); await p.waitForTimeout(800);
  return (await p.evaluate(() => document.body.dataset.phase)) === 'result' ? wrong : [...wrong, 'it was not sent']; });

const only = arg('--only'), [shard, shards] = (arg('--shard') || '1/1').split('/').map(Number);
const mine = parts.filter((x) => only.split('|').some((o) => x.name.includes(o))).filter((_, i) => i % shards === shard - 1);
if (!mine.length) { console.log('no parts to play'); process.exit(1); }
async function play({ opts, run }) {
  let p;
  try { p = await open(opts); return [...(await run(p)), ...p.errs]; } catch (e) { return [`stopped: ${String(e).split('\n')[0]}`, ...(p?.errs ?? [])]; } finally { await p?.context().close(); }
}
const failed = [];
for (const x of mine) {
  let wrong = await play(x);
  // The game runs in real time, and a busy machine can miss its moment. A second failure counts.
  if (wrong.length) { console.log(`again ${x.name}  ${wrong.join('; ')}`); wrong = await play(x); }
  console.log(`${wrong.length ? 'FAIL ' : '  ok '} ${x.name}${wrong.length ? `  ${wrong.join('; ')}` : ''}`);
  if (wrong.length) failed.push(x.name);
}
await browser.close();
console.log(failed.length ? `\n${failed.length} failed: ${failed.join('; ')}` : `\nall ${mine.length} passed`);
process.exit(failed.length ? 1 : 0);
