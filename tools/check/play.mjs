/**
 * Plays the game in a headless browser and reports what broke. Run before a release:
 *
 *   node tools/check/play.mjs            # starts its own dev server
 *
 * Needs playwright-core, which is not a dependency of the game. It is looked for in the project,
 * then at $PLAYWRIGHT_CORE (a folder to resolve it from), then in the Claude Code playwright skill.
 * Checks: every chapter of every case opens and shows its script with no page errors; the radio
 * check and the first Arctic chapter can be solved from the clues as spoken; the address follows
 * the screen; no base-map border is drawn inside Jammu and Kashmir or Arunachal Pradesh.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const roots = [import.meta.url, process.env.PLAYWRIGHT_CORE && process.env.PLAYWRIGHT_CORE + '/', homedir() + '/.claude/plugins/marketplaces/playwright-skill/skills/playwright-skill/'].filter(Boolean);
let chromium;
for (const r of roots) try { ({ chromium } = createRequire(r)('playwright-core')); break; } catch { /* try the next place */ }
if (!chromium) { console.error('playwright-core not found. Set PLAYWRIGHT_CORE to a folder that has it installed.'); process.exit(2); }

const PORT = 5197, URL = `http://localhost:${PORT}/`;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const stop = () => server.kill();
process.on('exit', stop);
for (let i = 0; i < 60; i++) { try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const R = (km, grade) => ({ km, grade });
const CASES = [['kestrel', 'hornbill', 6], ['marguerite', 'coral-star', 3], ['vega', 'himadri-drift', 3], ['numbers', 'numbers', 2], ['halcyon', 'marigold', 3]];
const save = (stories, profile = {}) => ({ v: 2, rev: 2, notes: '', pins: [], signals: [], mine: [], replies: [], watch: { level: 1, attempt: 0, streak: 0, best: 0, fixes: 0, total: 0 },
  profile: { callsign: '', level: 'apprentice', home: 'nicobar', why: '', sound: false, volVoice: 0.8, volFx: 0.8, toured: true, ...profile }, stories });
const allDone = () => Object.fromEntries([['drill', { chapter: 1, results: [R(10, 'fix')] }], ...CASES.map(([id, , n]) => [id, { chapter: n, results: Array(n).fill(R(40, 'fix')) }])]);
const fails = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${detail ? '  ' + detail : ''}`); if (!ok) fails.push(name); };
async function open(stories, hash = '', vp = { width: 1440, height: 900 }) {
  const page = await (await browser.newContext({ viewport: vp })).newPage(); page.errs = [];
  page.on('pageerror', (e) => page.errs.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && page.errs.push(m.text().slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  if (stories) await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('night-shift:v2', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(save(stories)));
  await page.goto(URL + hash, { waitUntil: 'commit' }); await page.waitForTimeout(2600);
  return page;
}
const showAll = async (p) => { await p.click('#all-btn').catch(() => {}); await p.waitForTimeout(350); };
const clickAt = async (p, lngLat, dx = 0, dy = 0) => { const pt = await p.evaluate((t) => { const s = window.__map.project(t); return [s.x, s.y]; }, lngLat); await p.mouse.click(pt[0] + dx, pt[1] + dy); };

// 1. every chapter opens
for (const [id, slug, n] of CASES) for (let ch = 0; ch < n; ch++) {
  const done = allDone(); done[id] = { chapter: ch, results: Array(ch).fill(R(40, 'fix')) };
  const p = await open(done, `#/case/${slug}`); await showAll(p);
  const lines = await p.locator('#script .line').count(); const title = (await p.textContent('#chap-no')) ?? '';
  check(`${slug} chapter ${ch + 1} opens`, lines >= 3 && title.includes(`chapter ${ch + 1}`) && !p.errs.length, `${lines} lines${p.errs.length ? ' ' + p.errs[0] : ''}`);
  await p.close();
}
// 2. the radio check, solved from what is said
{ const p = await open(null); await p.click('#start-btn'); await p.waitForTimeout(1500);
  for (let i = 0; i < 6 && (await p.isVisible('#tour-next').catch(() => false)); i++) { await p.click('#tour-next'); await p.waitForTimeout(250); }
  await p.waitForTimeout(600); for (let i = 0; i < 12 && (await p.locator('#script.revealing').count()); i++) { await p.click('#script', { position: { x: 200, y: 520 } }); await p.waitForTimeout(200); }
  const t = await p.locator('#script').innerText(); const b = [...t.matchAll(/(?:bearing of|Bearing) (\d{3})/g)].map((m) => m[1]);
  await p.selectOption('#b-from', { label: 'Andaman Radio' }); await p.fill('#b-deg', b[0]); await p.click('#b-add');
  await p.selectOption('#b-from', { label: 'Kochi' }); await p.fill('#b-deg', b[1]); await p.click('#b-add'); await p.waitForTimeout(500);
  await clickAt(p, [86, 17]); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1500);
  const v = (await p.locator('.verdict').innerText().catch(() => '')).replace(/\n/g, ' ');
  check('radio check solved from its two bearings', /Good fix/.test(v) && !p.errs.length, v + (p.errs[0] ?? '')); await p.close(); }
// 3. the first Arctic chapter: a bearing and a sun height at midnight, drawn past 85 degrees north
{ const done = allDone(); done.vega = { chapter: 0, results: [] }; const p = await open(done, '#/case/himadri-drift'); await showAll(p);
  const t = await p.locator('#script').innerText(); const brg = t.match(/Bearing (\d{3})/)?.[1]; const alt = t.match(/stood ([\d.]+) degrees/)?.[1];
  await p.selectOption('#b-from', { label: 'Longyearbyen' }); await p.fill('#b-deg', brg ?? ''); await p.click('#b-add');
  await p.evaluate(() => { const s = document.querySelector('#s-time'); s.value = '0'; s.dispatchEvent(new Event('input', { bubbles: true })); }); await p.fill('#x-alt', alt ?? ''); await p.click('#x-add'); await p.waitForTimeout(1500);
  const drawn = await p.locator('.polar-overlay path').count();
  await clickAt(p, [80, 86.5], 8, 6); await p.waitForTimeout(300); await p.click('#send-btn'); await p.waitForTimeout(1500);
  const v = (await p.locator('.verdict').innerText().catch(() => '')).replace(/\n/g, ' ');
  check('Arctic chapter solved; lines drawn near the pole', /Good fix/.test(v) && drawn > 0 && !p.errs.length, `${v} | polar paths ${drawn} ${p.errs[0] ?? ''}`); await p.close(); }
// 4. the address
{ const p = await open(allDone(), '#/board'); const at = () => p.evaluate(() => `${location.hash}|${document.body.dataset.phase}`);
  check('link to the board', (await at()) === '#/board|board', await at());
  await p.click('#watch-btn'); await p.waitForTimeout(800); check('opening The Watch sets the address', (await at()) === '#/watch|play', await at());
  await p.goBack(); await p.waitForTimeout(800); check('Back returns to the board', (await at()) === '#/board|board', await at());
  await p.evaluate(() => { location.hash = '#/nonsense'; }); await p.waitForTimeout(800); check('a made-up address opens the board', (await at()) === '#/board|board', await at());
  check('no page errors while moving around', !p.errs.length, p.errs[0] ?? ''); await p.close(); }
// 5. borders: nothing from the base map inside the two regions, at four distances
{ const p = await open(null); let left = 0;
  for (const [center, zoom, box] of [[[76.5, 34.6], 1.5, [73.6, 33.0, 79.8, 36.3]], [[76.5, 34.6], 3, [73.6, 33.0, 79.8, 36.3]], [[76.5, 34.6], 4.5, [73.6, 33.0, 79.8, 36.3]], [[76.5, 34.6], 7, [73.6, 33.0, 79.8, 36.3]], [[94.5, 28], 3, [92.2, 27.2, 96.6, 28.6]], [[94.5, 28], 6, [92.2, 27.2, 96.6, 28.6]]]) {
    await p.evaluate(([c, z]) => window.__map.jumpTo({ center: c, zoom: z, padding: { top: 0, bottom: 0, left: 0, right: 0 } }), [center, zoom]); await p.waitForTimeout(3500);
    left += await p.evaluate((bx) => { const m = window.__map; const L = m.getStyle().layers.filter((l) => l.type === 'line' && l['source-layer'] === 'boundary' && !/"admin_level"\],4/.test(JSON.stringify(l.filter)));
      const a = m.project([bx[0], bx[3]]), c = m.project([bx[2], bx[1]]); return m.queryRenderedFeatures([[a.x, a.y], [c.x, c.y]], { layers: L.map((l) => l.id) }).length; }, box); }
  check('no base-map border inside Jammu and Kashmir or Arunachal Pradesh', left === 0, `${left} found`);
  check('the India-view border layers are present', await p.evaluate(() => !!window.__map.getLayer('india-view') && !!window.__map.getLayer('borders-world'))); await p.close(); }

await browser.close(); stop();
console.log(fails.length ? `\n${fails.length} failed: ${fails.join('; ')}` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
