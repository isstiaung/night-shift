/**
 * Plays the game at the old desk (?old) in a headless browser and reports what broke. Run before a release:
 *
 *   node tools/check/play.mjs            # starts its own dev server
 *
 * Needs a browser once: npx playwright-core install chromium
 * Checks: every chapter of every case opens and shows its script with no page errors; the radio
 * check and the first Arctic chapter can be solved from the clues as spoken; the address follows
 * the screen; no base-map border is drawn inside Jammu and Kashmir or Arunachal Pradesh.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

// The desk, where numbers are typed in, is at ?old. Playing by hand on the globe is checked by hands.mjs.
const PORT = 5197, URL = `http://localhost:${PORT}/?old`;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const stop = () => server.kill();
process.on('exit', stop);
for (let i = 0; i < 60; i++) { try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }

// A Mac draws the globe on its graphics chip. Elsewhere it is drawn on the processor, which one page alone can fill.
const mac = process.platform === 'darwin';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', ...(mac ? ['--use-angle=metal', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])] });
/** Each part opens its own pages, so several run at once: --jobs N, or fewer if they start to miss their moments. */
const parts = [];
const part = (run) => parts.push(run);
const JOBS = Number(process.argv[process.argv.indexOf('--jobs') + 1]) || (mac ? 4 : 1);
const R = (km, grade) => ({ km, grade });
const CASES = [['kestrel', 'hornbill', 6], ['marguerite', 'coral-star', 3], ['vega', 'himadri-drift', 3], ['numbers', 'numbers', 2], ['halcyon', 'marigold', 3], ['lamp', 'magpie', 3], ['meet', 'three-lights', 4], ['bottle', 'pelican-s-bell', 3]];
const save = (stories, profile = {}) => ({ v: 2, rev: 2, notes: '', pins: [], signals: [], mine: [], replies: [], watch: { level: 1, attempt: 0, streak: 0, best: 0, fixes: 0, total: 0 },
  profile: { callsign: '', level: 'apprentice', home: 'nicobar', why: '', sound: false, volVoice: 0.8, volFx: 0.8, toured: true, ...profile }, stories });
const allDone = () => Object.fromEntries([['drill', { chapter: 1, results: [R(10, 'fix')] }], ...CASES.map(([id, , n]) => [id, { chapter: n, results: Array(n).fill(R(40, 'fix')) }])]);
let fails = [];
/** The part that is running, so a failure is put down to the right one when several run at once. */
const running = new AsyncLocalStorage();
const again = new Set();
const check = (name, ok, detail = '') => {
  const first = running.getStore()?.shared;
  console.log(`${ok ? '  ok ' : first ? 'again' : 'FAIL '} ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) first ? again.add(running.getStore().run) : fails.push(name);
};
async function open(stories, hash = '', vp = { width: 1440, height: 900 }, profile = {}) {
  const page = await (await browser.newContext({ viewport: vp })).newPage(); page.errs = [];
  page.on('pageerror', (e) => page.errs.push((e.stack || String(e)).slice(0, 400)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && page.errs.push(`console: ${m.text().slice(0, 300)} at ${m.location().url}:${m.location().lineNumber}`));
  page.warns = []; page.on('console', (m) => m.type() === 'warning' && /^\[state\]/.test(m.text()) && page.warns.push(m.text()));
  page.on('dialog', (d) => d.accept());
  if (stories) await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('night-shift:v2', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(save(stories, profile)));
  await page.goto(URL + hash, { waitUntil: 'commit' });
  // The page has started and the globe has its style; then a moment for the first screen to settle.
  await page.waitForFunction(() => window.nightShift && !document.body.classList.contains('booting') && window.__map?.isStyleLoaded() !== undefined, null, { timeout: 60000, polling: 200 }); await page.waitForTimeout(2200);
  return page;
}
const showAll = async (p) => { await p.click('#all-btn').catch(() => {}); await p.waitForTimeout(350); };
const clickAt = async (p, lngLat, dx = 0, dy = 0) => { const pt = await p.evaluate((t) => { const s = window.__map.project(t); return [s.x, s.y]; }, lngLat); await p.mouse.click(pt[0] + dx, pt[1] + dy); };

// 1. every chapter opens, at each level in turn
let lv = 0;
for (const [id, slug, n] of CASES) for (let ch = 0; ch < n; ch++) { const level = ['operator', 'veteran', 'apprentice'][lv++ % 3]; part(async () => {
  const done = allDone(); done[id] = { chapter: ch, results: Array(ch).fill(R(40, 'fix')) };
  const p = await open(done, `#/case/${slug}`, undefined, { level }); await showAll(p);
  const lines = await p.locator('#script .line').count(); const title = (await p.textContent('#chap-no')) ?? '';
  check(`${slug} chapter ${ch + 1} opens`, lines >= 3 && title.includes(`chapter ${ch + 1}`) && !p.errs.length, `${lines} lines${p.errs.length ? ' ' + p.errs[0] : ''}`);
  await p.close();
}); }
// 1b. opened from a link with the sound on, a call rings until it is answered: browsers play nothing before the first touch
// (Playwright's own look at a page counts as a touch, so the page is told when it has really been touched.)
part(async () => { for (const hash of ['#/case/hornbill', '#/daily']) { const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.addInitScript((sv) => { localStorage.setItem('night-shift:v2', sv); let touched = false; addEventListener('keydown', () => (touched = true), true); Object.defineProperty(navigator, 'userActivation', { value: { get hasBeenActive() { return touched; }, get isActive() { return touched; } } }); }, JSON.stringify(save({ ...allDone(), kestrel: { chapter: 0, results: [] } }, { sound: true })));
  await p.goto(URL + hash, { waitUntil: 'commit' }); const rings = await p.waitForSelector('#answer-btn', { timeout: 60000 }).then(() => true, () => false);
  const before = await p.locator('#script .line').count(); await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
  check(`${hash} waits to be answered when sound is on`, rings && !before && (await p.locator('#script .line').count()) > 0 && !(await p.isVisible('#answer-btn')) && !errs.length, errs[0] ?? ''); await p.close(); } });
// 2. the radio check, solved from what is said
part(async () => { const p = await open(null, '#/radio-check'); await p.waitForTimeout(1500);
  for (let i = 0; i < 6 && (await p.isVisible('#tour-next').catch(() => false)); i++) { await p.click('#tour-next'); await p.waitForTimeout(250); }
  await p.waitForTimeout(600); for (let i = 0; i < 12 && (await p.locator('#script.revealing').count()); i++) { await p.click('#script', { position: { x: 200, y: 520 } }); await p.waitForTimeout(200); }
  const t = await p.locator('#script').innerText(); const b = [...t.matchAll(/(?:bearing of|Bearing) (\d{3})/g)].map((m) => m[1]);
  await p.selectOption('#b-from', { label: 'Andaman Radio' }); await p.fill('#b-deg', b[0]); await p.click('#b-add');
  await p.selectOption('#b-from', { label: 'Kochi' }); await p.fill('#b-deg', b[1]); await p.click('#b-add'); await p.waitForTimeout(500);
  await clickAt(p, [86, 17]); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1500);
  const v = (await p.locator('.verdict').innerText().catch(() => '')).replace(/\n/g, ' ');
  check('radio check solved from its two bearings', /Good fix/.test(v) && !p.errs.length, v + (p.errs[0] ?? '')); await p.close(); });
// 3. the first Arctic chapter: a bearing and a sun height at midnight, drawn past 85 degrees north
part(async () => { const done = allDone(); done.vega = { chapter: 0, results: [] }; const p = await open(done, '#/case/himadri-drift'); await showAll(p);
  const t = await p.locator('#script').innerText(); const brg = t.match(/Bearing (\d{3})/)?.[1]; const alt = t.match(/stood ([\d.]+) degrees/)?.[1];
  await p.selectOption('#b-from', { label: 'Longyearbyen' }); await p.fill('#b-deg', brg ?? ''); await p.click('#b-add');
  await p.evaluate(() => { const s = document.querySelector('#s-time'); s.value = '0'; s.dispatchEvent(new Event('input', { bubbles: true })); }); await p.fill('#x-alt', alt ?? ''); await p.click('#x-add'); await p.waitForTimeout(1500);
  const drawn = await p.locator('.polar-overlay path').count();
  await clickAt(p, [80, 86.5], 8, 6); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1500);
  const v = (await p.locator('.verdict').innerText().catch(() => '')).replace(/\n/g, ' ');
  check('Arctic chapter solved; lines drawn near the pole', /Good fix/.test(v) && drawn > 0 && !p.errs.length, `${v} | polar paths ${drawn} ${p.errs[0] ?? ''}`); await p.close(); });
// 4. the address
part(async () => { const p = await open(allDone(), '#/board'); const at = () => p.evaluate(() => `${location.hash}|${document.body.dataset.phase}`);
  check('link to the board', (await at()) === '#/board|board', await at());
  await p.click('#watch-btn'); await p.waitForTimeout(800); check('opening The Watch sets the address', (await at()) === '#/watch|play', await at());
  await p.goBack(); await p.waitForTimeout(800); check('Back returns to the board', (await at()) === '#/board|board', await at());
  await p.evaluate(() => { location.hash = '#/nonsense'; }); await p.waitForTimeout(800); check('a made-up address opens the board', (await at()) === '#/board|board', await at());
  check('no page errors while moving around', !p.errs.length, p.errs[0] ?? ''); await p.close(); });
// 5. borders: nothing from the base map inside the two regions, at several distances, those between the map's own zoom steps too
part(async () => { const p = await open(null); const left = [];
  for (const [center, zoom, box] of [[[76.5, 34.6], 1.5, [73.6, 33.0, 79.8, 36.3]], [[76.5, 34.6], 3, [73.6, 33.0, 79.8, 36.3]], [[76.5, 34.6], 4.5, [73.6, 33.0, 79.8, 36.3]], [[76.5, 34.6], 5.4, [73.6, 33.0, 79.8, 36.3]], [[76.5, 34.6], 7, [73.6, 33.0, 79.8, 36.3]], [[94.5, 28], 3, [92.2, 27.2, 96.6, 28.6]], [[94.5, 28], 5.4, [92.2, 27.2, 96.6, 28.6]], [[94.5, 28], 6, [92.2, 27.2, 96.6, 28.6]]]) {
    await p.evaluate(([c, z]) => window.__map.jumpTo({ center: c, zoom: z, padding: { top: 0, bottom: 0, left: 0, right: 0 } }), [center, zoom]); await p.waitForTimeout(3500);
    left.push(...await p.evaluate((bx) => { const m = window.__map; const L = m.getStyle().layers.filter((l) => l.type === 'line' && l['source-layer'] === 'boundary' && !/"admin_level"\],4/.test(JSON.stringify(l.filter)));
      const a = m.project([bx[0], bx[3]]), c = m.project([bx[2], bx[1]]); return m.queryRenderedFeatures([[a.x, a.y], [c.x, c.y]], { layers: L.map((l) => l.id) }).map((f) => { const cs = f.geometry.coordinates.flat(f.geometry.type === 'MultiLineString' ? 1 : 0), xs = cs.map((q) => q[0]), ys = cs.map((q) => q[1]), o = m.getCenter();
        return `${f.layer.id} ${JSON.stringify(f.properties)} lng ${Math.min(...xs).toFixed(2)} to ${Math.max(...xs).toFixed(2)}, lat ${Math.min(...ys).toFixed(2)} to ${Math.max(...ys).toFixed(2)}, seen from ${o.lng.toFixed(1)},${o.lat.toFixed(1)} zoom ${m.getZoom().toFixed(2)}, tiles ${m.areTilesLoaded() ? 'loaded' : 'loading'}`; }); }, box)); }
  check('no base-map border inside Jammu and Kashmir or Arunachal Pradesh', !left.length, `${left.length} found ${left.slice(0, 3).join(' | ')}`);
  check('the India-view border layers are present', await p.evaluate(() => !!window.__map.getLayer('india-view') && !!window.__map.getLayer('borders-world'))); await p.close(); });

// 6. the desk: rough bearings, crossing dots, ruler, grid, hints, hear again, the clock, rescue, playing again
part(async () => { const done = allDone(); done.kestrel = { chapter: 4, results: Array(4).fill(R(40, 'fix')) };
  const p = await open(done, '#/case/hornbill', undefined, { level: 'operator' }); await showAll(p);
  check('a clock starts once the call is heard (operator)', await p.isVisible('#clock'), await p.textContent('#clock'));
  check('spoken lines can be heard again', (await p.locator('#script .say-btn').count()) >= 3);
  const t = await p.locator('#script').innerText(); const mum = t.match(/Bearing (\d{3}), give or take/)?.[1]; const koc = t.match(/We make it (\d{3})/)?.[1];
  await p.selectOption('#b-from', { label: 'Mumbai' }); await p.fill('#b-deg', mum ?? ''); await p.fill('#b-spread', '3'); await p.click('#b-add');
  await p.selectOption('#b-from', { label: 'Kochi' }); await p.fill('#b-deg', koc ?? ''); await p.click('#b-add'); await p.waitForTimeout(900);
  const st = await p.evaluate(() => { const m = window.__map; const f = m.getSource('plots').serialize().data.features; return { edges: f.filter((x) => x.properties.edge).length, dots: m.getSource('cross').serialize().data.features.map((x) => x.geometry.coordinates), storm: m.getSource('weather').serialize().data.features.length }; });
  check('a rough bearing is drawn as a wedge', st.edges === 2 && /± 3/.test(await p.locator('#plots').innerText()), `${st.edges} edge lines`);
  check('a dot marks where the two lines cross', st.dots.length === 1, JSON.stringify(st.dots));
  check('the storm is drawn in the storm chapter', st.storm > 0);
  await p.click('#hint-btn'); await p.waitForTimeout(200); check('a hint appears when asked for', (await p.locator('#script .note.hint').count()) === 1);
  await p.click('#ruler-btn'); await clickAt(p, [72.88, 19.08]); await clickAt(p, [76.27, 9.93]); await p.waitForTimeout(300);
  const ruler = await p.textContent('#ruler-out'); check('the ruler measures Mumbai to Kochi', /1,0\d\d km/.test(ruler ?? ''), ruler); await p.click('#ruler-btn');
  await p.check('#grid-on'); await p.waitForTimeout(300); check('the grid switches on', await p.evaluate(() => window.__map.getLayoutProperty('grid', 'visibility') === 'visible')); await p.uncheck('#grid-on');
  if (st.dots[0]) await clickAt(p, st.dots[0], 7, 5); await p.waitForTimeout(300);
  const snapped = await p.evaluate(() => document.querySelector('#fix-read').textContent); const want = st.dots[0] ? `${Math.abs(st.dots[0][1]).toFixed(1)}` : 'x';
  check('a click near the dot snaps the mark onto it', (snapped ?? '').includes(want), `${snapped} vs dot at ${want}`);
  await p.click('#send-btn'); await p.waitForTimeout(3200);
  check('the hint is charged for', /plus 30 km for a hint/.test(await p.locator('.verdict').innerText()), (await p.locator('.verdict').innerText()).replace(/\n/g, ' '));
  check('she flies on after the result', (await p.locator('.goer').count()) === 1);
  check('no page errors at the desk', !p.errs.length, p.errs[0] ?? ''); await p.close(); });
part(async () => { const done = allDone(); done.vega = { chapter: 0, results: [] }; const p = await open(done, '#/case/himadri-drift'); await showAll(p); await p.waitForTimeout(2500);
  check('sea ice is drawn in the Arctic case', (await p.locator('.polar-overlay .ice, .polar-overlay .ice-edge').count()) > 0); check('no clock for an apprentice', await p.isHidden('#clock')); await p.close(); });
part(async () => { const p = await open(allDone(), '#/case/hornbill'); await p.waitForTimeout(600); await p.click('#end-log [data-again] >> nth=0'); await p.waitForTimeout(900); await showAll(p);
  check('a finished chapter can be played again', ((await p.textContent('#chap-no')) ?? '').includes('chapter 1'));
  await clickAt(p, [-36.5, 52]); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(900);
  check('and the way out is back to the ending', (await p.textContent('#next-btn')) === 'Back to the ending');
  const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('night-shift:v2')).stories.kestrel.results[0].km); check('the better result is kept', kept < 40, `${kept.toFixed(1)} km`);
  check('no page errors playing again', !p.errs.length, p.errs[0] ?? ''); await p.close(); });

// 7. levels, lit-up clues, the Pole Star, routes
part(async () => { const done = allDone(); done.lamp = { chapter: 0, results: [] };
  const p = await open(done, '#/case/magpie', undefined, { level: 'apprentice' }); await showAll(p);
  const marks = await p.locator('#script .mark').count(); check('an apprentice sees the clues lit up', marks >= 3, `${marks} lit`);
  check('the Pole Star tool is on the desk', await p.isVisible('#tool-star'));
  const star = p.locator('#script .mark', { hasText: /^\d{1,2}(\.\d)?$/ }).first(); await star.click(); await p.waitForTimeout(300);
  check('tapping a lit clue loads the instrument, without plotting', (await p.inputValue('#p-alt')) !== '' && (await p.locator('#plots li').count()) === 0, await p.inputValue('#p-alt'));
  await p.click('#p-add');
  for (const m of await p.locator('#script .mark', { hasText: /^\d{3}$/ }).all()) { await m.click(); await p.waitForTimeout(150); await p.click('#b-add'); await p.waitForTimeout(150); }
  await p.waitForTimeout(900);
  const dots = await p.evaluate(() => window.__map.getSource('cross').serialize().data.features.map((x) => x.geometry.coordinates));
  check('the star line and two bearings meet at one place', dots.length >= 1 && dots.length <= 3, `${dots.length} crossing dots`);
  if (dots[0]) await clickAt(p, dots[0]); await p.waitForTimeout(300); await p.click('#hint-btn'); await p.waitForTimeout(200); await p.click('#send-btn'); await p.waitForTimeout(1500);
  const v = (await p.locator('.verdict').innerText().catch(() => '')).replace(/\n/g, ' ');
  check('the chase, chapter 1, solved from its lit clues; the hint is free', /Good fix/.test(v) && !/plus/.test(v) && !p.errs.length, v + (p.errs[0] ?? ''));
  check('the level is saved with the result', await p.evaluate(() => JSON.parse(localStorage.getItem('night-shift:v2')).stories.lamp.results[0].level === 'apprentice'));
  await p.close(); });
part(async () => { const done = allDone(); done.kestrel = { chapter: 0, results: [] }; const text = {};
  for (const level of ['operator', 'veteran']) { const p = await open(done, '#/case/hornbill', undefined, { level }); await showAll(p); text[level] = await p.locator('#script').innerText();
    if (level === 'veteran') { check('a veteran is offered no hint', (await p.locator('#hint-btn').count()) === 0); check('a veteran has every instrument', await p.isVisible('#tool-sextant')); check('a veteran sees no lit clues', (await p.locator('#script .mark').count()) === 0); }
    await p.close(); }
  check('a veteran hears different clues', /Reykjavík|REYKJAVÍK/i.test(text.operator) && /420 kilometres an hour/.test(text.veteran) && !/420 kilometres an hour/.test(text.operator)); });
part(async () => { const p = await open(allDone(), '#/case/hornbill'); await p.waitForTimeout(600); const lisbon = async () => ((await p.locator('#script').innerText()).match(/Weak but readable\. Bearing (\d{3})/) ?? [])[1];
  await p.click('#end-log [data-again] >> nth=0'); await p.waitForTimeout(900); await showAll(p); const first = await lisbon();
  const turnNow = () => p.evaluate(() => JSON.parse(localStorage.getItem('night-shift:v2')).stories.kestrel.turn ?? 0);
  await p.click('#back-btn'); await p.waitForTimeout(500); check('backing out of a replay does not move the case on', (await turnNow()) === 0);
  await p.evaluate(() => { location.hash = '#/case/hornbill'; }); await p.waitForTimeout(900);
  await p.click('#end-log [data-again] >> nth=0'); await p.waitForTimeout(900); await showAll(p); const same = await lisbon();
  await clickAt(p, [-36.5, 52]); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(900); await p.click('#next-btn'); await p.waitForTimeout(700);
  await p.click('#end-log [data-again] >> nth=0'); await p.waitForTimeout(900); await showAll(p); const second = await lisbon();
  check('played again, a chapter takes a new route', first && second && first === same && first !== second, `${first}, ${same}, then ${second}`);
  const nb = await p.evaluate(() => [...document.querySelectorAll('#nb-fixes li')].find((l) => /Hornbill · ch 1/.test(l.textContent))?.textContent ?? '');
  check('the notebook keeps the position that was fixed, not the one being replayed', /36\.5°W|32\.5°W|40\.0°W/.test(nb), nb.slice(0, 90)); await p.close(); });
// 8. the clock at zero with nothing marked; the Pole Star line
part(async () => { const done = allDone(); done.kestrel = { chapter: 4, results: Array(4).fill(R(40, 'fix')) };
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e)));
  await p.addInitScript((sv) => localStorage.setItem('night-shift:v2', sv), JSON.stringify({ ...save(done, { level: 'operator' }), sits: { 'kestrel:5:operator:0': { hints: 1, secs: 12 } } }));
  await p.goto(URL + '#/case/hornbill', { waitUntil: 'commit' }); await p.waitForTimeout(2600); await showAll(p);
  check('time left and hints taken survive leaving the chapter', /· 0:(0[1-9]|1[0-2])$/.test((await p.textContent('#clock')) ?? '') && (await p.locator('#script .note.hint').count()) === 1, await p.textContent('#clock'));
  await p.waitForTimeout(6500);
  const v = (await p.locator('.verdict').innerText().catch(() => '')).replace(/\n/g, ' ');
  check('at zero with nothing marked, the chart centre is sent', v.length > 0 && (await p.evaluate(() => document.body.dataset.phase)) === 'result' && !p.errs.length, v || 'no verdict'); await p.close(); });
part(async () => { const done = allDone(); done.lamp = { chapter: 0, results: [] }; const p = await open(done, '#/case/magpie', undefined, { level: 'operator' }); await showAll(p);
  const t = await p.locator('#script').innerText(); const star = t.match(/sitting ([\d.]+) degrees/)?.[1]; const cpt = t.match(/seaplane\. Bearing (\d{3})/)?.[1];
  await p.fill('#p-alt', star ?? ''); await p.click('#p-add'); await p.selectOption('#b-from', { label: 'Cape Town' }); await p.fill('#b-deg', cpt ?? ''); await p.click('#b-add'); await p.waitForTimeout(900);
  const st = await p.evaluate(() => { const m = window.__map; const pts = m.getSource('plots').serialize().data.features[0].geometry.coordinates.flat(); return { dots: m.getSource('cross').serialize().data.features.map((x) => x.geometry.coordinates), lats: [Math.min(...pts.map((c) => c[1])), Math.max(...pts.map((c) => c[1]))], n: pts.length }; });
  check('the Pole Star line is one level line right round the globe', st.n > 300 && Math.abs(st.lats[0] - +star) < 0.01 && Math.abs(st.lats[1] - +star) < 0.01, `${st.n} points, latitude ${st.lats.map((x) => x.toFixed(2)).join(' to ')}`);
  check('and it crosses the bearing at a dot', st.dots.length === 1 && Math.abs(st.dots[0][1] - +star) < 0.05, JSON.stringify(st.dots)); await p.close(); });

// 9. the states are readable from the page
part(async () => { const done = allDone(); done.kestrel = { chapter: 4, results: Array(4).fill(R(40, 'fix')) }; const p = await open(done, '#/case/hornbill', undefined, { level: 'operator' });
  const body = () => p.evaluate(() => ({ ...document.body.dataset })); const st = () => p.evaluate(() => window.nightShift.state());
  let b = await body(); check('while the call is being spoken the page says so', b.phase === 'play' && b.call === 'speaking' && b.clock === 'off', JSON.stringify(b));
  await showAll(p); b = await body(); check('once heard, the call is heard and the clock is running', b.call === 'heard' && b.clock === 'running' && b.level === 'operator' && b.replay === 'no' && b.mode === 'mark', JSON.stringify(b));
  await p.click('#ruler-btn'); check('measuring is a mode', (await body()).mode === 'measure'); await p.click('#ruler-btn');
  let s = await st(); check('one read gives the whole state', s.story === 'kestrel' && s.chapter === 5 && s.secondsLeft > 200 && Array.isArray(s.plots) && s.marked === null, JSON.stringify(s).slice(0, 160));
  await clickAt(p, [71.6, 15]); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(900); b = await body();
  check('a result follows play, and the clock is off', b.phase === 'result' && b.clock === 'off', JSON.stringify(b));
  await p.click('#back-btn'); await p.waitForTimeout(600); b = await body(); check('back on the board nothing is on the air', b.phase === 'board' && b.call === 'silent', JSON.stringify(b));
  check('no state moved in a way the tables do not allow', !p.warns.length, p.warns[0] ?? ''); await p.close(); });

// 10. things that move
part(async () => { const done = allDone(); done.meet = { chapter: 3, results: Array(3).fill(R(40, 'fix')) }; const p = await open(done, '#/case/three-lights', undefined, { level: 'operator' }); await showAll(p);
  await clickAt(p, [86.5, 11]); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1500);
  check('in the meeting, all three craft set out for the mark', (await p.locator('.goer').count()) === 3 && !p.errs.length, `${await p.locator('.goer').count()} moving ${p.errs[0] ?? ''}`); await p.close(); });
part(async () => { const done = allDone(); done.lamp = { chapter: 2, results: Array(2).fill(R(40, 'fix')) }; const p = await open(done, '#/case/magpie', undefined, { level: 'operator' }); await showAll(p);
  await clickAt(p, [60, -5]); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1500);
  check('a chase that misses shows the ship going one way and the seaplane flying on', (await p.locator('.goer').count()) === 2 && !p.errs.length, `${await p.locator('.goer').count()} moving ${p.errs[0] ?? ''}`); await p.close(); });
part(async () => { const done = allDone(); done.kestrel = { chapter: 4, results: Array(4).fill(R(40, 'fix')) }; const p = await open(done, '#/case/hornbill', undefined, { level: 'operator' });
  await p.waitForTimeout(500); for (let i = 0; i < 3; i++) { await p.click('#script', { position: { x: 200, y: 520 } }); await p.waitForTimeout(300); }
  check('a station that is speaking sends rings out on the map, and the caller’s come in', (await p.locator('.place.air-out, .place.air-in').count()) >= 1);
  await showAll(p); await p.waitForTimeout(900); const arms = () => p.evaluate(() => JSON.stringify(window.__map.getSource('arms').serialize().data.features.map((f) => f.geometry.coordinates[5])));
  const a1 = await arms(); let a2 = a1; for (let i = 0; i < 20 && a2 === a1; i++) { await p.waitForTimeout(600); a2 = await arms(); } // a slow machine may not draw a frame in 600 ms
  check('the cyclone has arms, and they turn', JSON.parse(a1).length === 3 && a1 !== a2);
  const dusk = () => p.evaluate(() => window.__map.getSource('dusk').serialize().data.features.length);
  const before = await dusk(); await p.evaluate(() => { const s = document.querySelector('#s-time'); s.value = '840'; s.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(1200);
  check('the soft night appears once the sun clock is set, not before', before === 0 && (await dusk()) === 3, `${before} then ${await dusk()}`);
  await p.click('#back-btn'); await p.waitForTimeout(4000); check('the board shows the real night', (await dusk()) === 3); check('no page errors with things moving', !p.errs.length, p.errs[0] ?? ''); await p.close(); });

// 11. nothing on the desk hangs outside its card, at any width
for (const [w, h] of [[1024, 700], [1280, 800], [1440, 900], [1920, 1080], [390, 844], [768, 1024]]) part(async () => {
  const done = allDone(); done.lamp = { chapter: 0, results: [] };
  const p = await open(done, '#/case/magpie', { width: w, height: h }, { level: 'veteran' }); await showAll(p);
  if (w < 900) { await p.click('#mtabs [data-m="desk"]'); await p.waitForTimeout(400); }
  await p.fill('#b-deg', '310');
  const out = await p.evaluate(() => [...document.querySelectorAll('#desk .tool:not([hidden])')].flatMap((tool) => { const box = tool.getBoundingClientRect();
    return [...tool.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > box.right + 0.5 || r.left < box.left - 0.5); }).map((e) => `${tool.id} ${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} by ${Math.round(e.getBoundingClientRect().right - box.right)}px`); })
    .concat((() => { const d = document.querySelector('#desk').getBoundingClientRect(); return [...document.querySelectorAll('#desk .tool:not([hidden]), #desk .btn')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > d.right + 0.5; }).map((e) => `desk ${e.id || e.className}`); })())
    .concat((() => { const cut = [...document.querySelectorAll('#desk .tool:not([hidden]) select')].filter((s) => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(s).font; const cs = getComputedStyle(s); return c.measureText(s.selectedOptions[0]?.textContent ?? '').width > s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 14; }); return cut.map((s) => `the name in #${s.id} is cut off`); })()));
  check(`at ${w} wide, every control sits inside its card`, out.length === 0, out.slice(0, 3).join('; '));
  if (w >= 900) for (const short of [620, 720]) { await p.setViewportSize({ width: w, height: short }); await p.waitForTimeout(250);
    const b = await p.evaluate(() => { const r = document.querySelector('#send-btn').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight]; });
    check(`at ${w} by ${short}, Transmit is on screen without scrolling`, b[0] > 0 && b[1] <= b[2], b.join(' ')); }
  await p.close(); });

// 12. Open water: a walkthrough the first time
part(async () => { const p = await open({ drill: { chapter: 1, results: [R(10, 'fix')] } }, '#/open-water'); await p.waitForTimeout(1500);
  check('the first visit to Open water is a walkthrough', await p.isVisible('#lv-coach') && /Step 1 of 6/.test((await p.textContent('#lv-coach-step')) ?? ''), await p.textContent('#lv-coach-step'));
  // The shift moves at most half a second a frame, so on a machine that draws slowly it takes longer than it says.
  for (let i = 0; i < 300 && !/Step 2/.test((await p.textContent('#lv-coach-step')) ?? ''); i++) await p.waitForTimeout(500);
  check('when the ship goes quiet the coach says to pick a station', /Pick a station/.test((await p.textContent('#lv-coach-title')) ?? ''), await p.textContent('#lv-coach-title'));
  const batt = () => p.evaluate(() => window.__live.ships.find((s) => s.state === 'quiet')?.battery); const b1 = await batt(); await p.waitForTimeout(1500);
  check('in the walkthrough the battery does not run down', b1 !== undefined && (await batt()) === b1, `${b1} then ${await batt()}`);
  await p.click('#lv-coach-skip'); await p.waitForTimeout(1200);
  check('skipping starts a real shift and is remembered', (await p.isHidden('#lv-coach')) && (await p.evaluate(() => JSON.parse(localStorage.getItem('night-shift:v2')).live?.trained)) === true);
  await p.click('#lv-learn'); await p.waitForTimeout(1200); check('the walkthrough can be run again', await p.isVisible('#lv-coach'));
  check('no page errors in the walkthrough', !p.errs.length, p.errs[0] ?? ''); await p.close(); });

// 13. a first visit starts in the middle of it
part(async () => { const p = await open(null); 
  check('someone new is shown one signal and one button', /signal is coming in/i.test((await p.textContent('#title-kicker')) ?? '') && (await p.textContent('#start-btn')) === 'Answer the call' && (await p.isHidden('#title-lede')));
  await p.click('#start-btn'); await p.waitForTimeout(1800);
  check('answering goes straight to the call, with her voice first', (await p.evaluate(() => document.body.dataset.phase)) === 'play' && /Any station/.test(await p.locator('#script .line').first().innerText()) && (await p.isHidden('#tour')));
  check('who is calling is on screen', /Meera/.test((await p.textContent('#chap-who')) ?? ''));
  check('the coach walks a newcomer through it', await p.isVisible('#coach'));
  await showAll(p); check('the clock is her fuel', /^Fuel · \d:\d\d$/.test(((await p.textContent('#clock')) ?? '').trim()), await p.textContent('#clock'));
  check('no field note while the coach is talking', (await p.locator('#script .note:not(.hint)').count()) === 0);
  const t = await p.locator('#script').innerText(); const rey = t.match(/Bearing (\d{3}) degrees/)?.[1], lis = t.match(/readable\. Bearing (\d{3})/)?.[1];
  await p.selectOption('#b-from', { label: 'Reykjavík' }); await p.fill('#b-deg', rey ?? ''); await p.click('#b-add'); await p.waitForTimeout(400);
  check('she speaks up when a line is plotted', (await p.locator('#script .line.aside').count()) === 1);
  await p.selectOption('#b-from', { label: 'Lisbon' }); await p.fill('#b-deg', lis ?? ''); await p.click('#b-add'); await p.waitForTimeout(700);
  await clickAt(p, [-4, 40]); await p.waitForTimeout(400); check('a mark on dry land gets an answer', /no land under me/.test(await p.locator('#script').innerText()));
  const dot = await p.evaluate(() => window.__map.getSource('cross').serialize().data.features[0]?.geometry.coordinates); await clickAt(p, dot); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1500);
  const v = (await p.locator('.verdict').innerText()).replace(/\n/g, ' | ');
  check('the result is what happened, with the distance as small print', /^She made Ireland \| Good fix/.test(v) && /thank you/i.test(await p.locator('#script').innerText()) && !p.errs.length, v + (p.errs[0] ?? '')); await p.close(); });

// 14. the daily signal: one a day, the same for everyone, open to all, and a result to share
// The caller's battery holds until the first question, and a call that once ran out with nothing asked can still be played.
part(async () => { const p = await open({ drill: { chapter: 1, results: [R(10, 'fix')] } }, '#/daily'); const bar = () => p.evaluate(() => parseFloat(document.querySelector('#asks-bar')?.style.width ?? '-1'));
  await showAll(p); await p.waitForSelector('.ask'); await p.waitForTimeout(4000); const idle = await bar(); check('the battery holds until the first question', idle === 100, `${idle}%`);
  const day = await p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  await p.addInitScript((key) => { const sv = JSON.parse(localStorage.getItem('night-shift:v2')); if (sv.daily?.ask?.asked.length) return; sv.daily = { day: '', km: 0, grade: 'lost', questions: 0, streak: 0, best: 0, fixes: 0, total: 0, ask: { key, asked: [], secs: 0 } }; localStorage.setItem('night-shift:v2', JSON.stringify(sv)); }, `daily-${day}`);
  await p.reload(); await p.waitForFunction(() => document.body.dataset.phase === 'play', null, { timeout: 60000 }); await showAll(p); await p.waitForTimeout(500);
  check('a call that ran out with nothing asked can be played after all', (await p.locator('.ask').count()) >= 3 && (await bar()) === 100, `${await p.locator('.ask').count()} questions, ${await bar()}%`);
  await p.click('.ask >> nth=0'); let now = 100; for (let i = 0; i < 20 && now === 100; i++) { await p.waitForTimeout(600); now = await bar(); }
  check('and drains once one is asked', now < 100 && now > 0 && !p.errs.length, `${now}% ${p.errs[0] ?? ''}`); await p.close(); });
part(async () => { const p = await open(null, '#/daily'); const nums = async () => { await p.waitForTimeout(300); return (await p.locator('#chap-title').textContent()); };
  await p.waitForSelector('#tour-next', { state: 'visible' });
  for (let i = 0; i < 12 && (await p.isVisible('#tour-next').catch(() => false)); i++) { await p.click('#tour-next'); await p.waitForTimeout(250); }
  await showAll(p); check('a stranger to the game can open the daily signal from a link', /Signal \d+/.test(await nums()) && (await p.locator('.ask').count()) >= 3, await nums());
  const seen = await p.evaluate(() => window.nightShift.state().level ?? document.body.dataset.level); check('everyone plays it at the same level', seen === 'operator', seen);
  await p.click('.ask >> nth=0'); await p.waitForTimeout(300); await clickAt(p, await p.evaluate(() => { const c = window.__map.getCenter(); return [c.lng, c.lat]; })); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(900);
  const d = await p.evaluate(() => JSON.parse(localStorage.getItem('night-shift:v2')).daily); check('the result is kept, with the one question asked', d.total === 1 && d.questions === 1 && ['fix', 'near', 'lost'].includes(d.grade), JSON.stringify(d));
  check('and can be copied', await p.isVisible('#brag-btn')); await p.click('#next-btn'); await p.waitForTimeout(700);
  check('the board says it is done for today', /next call comes in/.test(await p.locator('#daily-btn').innerText()));
  await p.evaluate(() => { location.hash = '#/daily'; }); await p.waitForTimeout(800); check('it cannot be sent twice', (await p.evaluate(() => document.body.dataset.phase)) === 'board' && !p.errs.length, p.errs[0] ?? ''); await p.close(); });

// 15. after a miss, the lines the clues gave are drawn and the slip is named; after a good fix they are not
part(async () => { const p = await open({ drill: { chapter: 1, results: [R(10, 'fix')] } }, '#/case/hornbill', undefined, { level: 'operator' }); await showAll(p);
  const [rey, lis] = await p.evaluate(() => { const at = (n) => [...document.querySelectorAll('#b-from option')].find((o) => o.textContent.startsWith(n)).value; return [at('Reykjav'), at('Lisbon')]; });
  const said = await p.evaluate(() => [...document.querySelectorAll('#script .line-station')].map((l) => l.textContent.match(/\b(\d{3})\b/)?.[1]).filter(Boolean).map(Number));
  await p.selectOption('#b-from', rey); await p.fill('#b-deg', String((said[0] + 180) % 360)); await p.click('#b-add'); await p.selectOption('#b-from', lis); await p.fill('#b-deg', String(said[1])); await p.click('#b-add');
  await clickAt(p, [20, 0]); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1200);
  const rows = await p.locator('.working li').allInnerTexts(); check('after a miss, the slip is named', rows.length === 2 && /opposite way/.test(rows[0]) && !/\n/.test(rows[1]), rows.join(' | ').replace(/\n/g, ' '));
  check('and the true lines are on the map', (await p.evaluate(() => window.__map.getSource('working').serialize().data.features?.length)) === 2 && !p.errs.length, p.errs[0] ?? ''); await p.close(); });
part(async () => { const p = await open({ drill: { chapter: 1, results: [R(10, 'fix')] } }, '#/daily'); await showAll(p); await p.click('.ask >> nth=0'); await p.waitForTimeout(400);
  check('the caller answers for themselves after the first question', (await p.locator('#script .line-voice').count()) >= 2);
  const truth = await p.evaluate(() => window.__nightShift.chapter().truth); await clickAt(p, truth); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1200);
  check('after a good fix there is nothing to explain, and they are heard', (await p.locator('.verdict.v-fix').count()) === 1 && !(await p.locator('.working').count()) && (await p.locator('#script .line-voice.aside').count()) === 1 && !p.errs.length, p.errs[0] ?? ''); await p.close(); });

/** --only WORD: just the parts whose code mentions it. */
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
if (only) parts.splice(0, parts.length, ...parts.filter((run) => String(run).includes(only)));
/** --shard 2/6: every sixth part, from the second. The six together are the whole check. */
const [shard, shards] = (process.argv.includes('--shard') ? process.argv[process.argv.indexOf('--shard') + 1] : '1/1').split('/').map(Number);
if (shards > 1) parts.splice(0, parts.length, ...parts.filter((_, i) => i % shards === shard - 1));
if (!parts.length) { console.log('no parts to play'); await browser.close(); stop(); process.exit(1); }
const go = (run, shared) => running.run({ run, shared }, async () => {
  try { await run(); } catch (e) { check('a part of the check ran to its end', false, `${String(e).split('\n')[0]} at line ${e.stack.match(/play\.mjs:(\d+)/)?.[1]}`); }
});
let at = 0;
await Promise.all(Array.from({ length: JOBS }, async () => { while (at < parts.length) await go(parts[at++], JOBS > 1); }));
// The game runs in real time, and pages sharing a busy machine can miss their moment. Whatever failed is
// played again with the machine to itself, and that is the result that counts.
if (again.size) console.log(`\n${again.size} part${again.size === 1 ? '' : 's'} to play again, one at a time`);
for (const run of again) await go(run, false);
await browser.close(); stop();
console.log(fails.length ? `\n${fails.length} failed: ${fails.join('; ')}` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
