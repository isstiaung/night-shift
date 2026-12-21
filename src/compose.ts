/** The composer: making a case, sharing it as a link, and opening the links other people send. */
import { $, COARSE, copyLink, esc, fmtPos } from './dom';
import type { LngLat } from './geo';
import type { StoryMap } from './map';
import { persist, save } from './save';
import { chapterSolvable, clueLines, decodeReply, decodeSignal, encodeSignal, MAX_SIGNAL_CHAPTERS, STATIONS, type Clue, type Signal, type SignalChapter } from './story';
import { rebuildUniverse, signalId } from './world';

interface Game {
  view: StoryMap;
  /** Leave whatever screen is up for this one. */
  enter(): void;
  showBoard(): void;
  openStory(id: string): void;
}
let game: Game;
export function initCompose(g: Game) {
  game = g;
}

const today = () => new Date().toISOString().slice(0, 10);
const blankChapter = (d = today()): SignalChapter => ({ t: '', i: '', w: '', p: [NaN, NaN], d, c: [] });
let draft: Signal = { t: '', f: '', by: '', ch: [blankChapter()] };
/** Which chapter of the draft the form is showing. */
let draftIdx = 0;
/** Code of this draft as last shared or tested, so an edited re-share replaces it. */
let draftCode: string | null = null;
/** You are trying out your own unshared draft: the composer keeps it for your return. */
let testing = false;
export const isTesting = () => testing;
const draftCh = () => draft.ch[draftIdx];
const cKind = $<HTMLSelectElement>('#c-kind');
const cStation = $<HTMLSelectElement>('#c-station');
const cTime = $<HTMLInputElement>('#c-time');
const field = (id: string) => $<HTMLInputElement>(`#${id}`);
cStation.innerHTML = STATIONS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');

export function showCompose(keep = false) {
  game.enter();
  game.view.clear();
  game.view.pinEnabled = true;
  if (!keep) {
    draft = { t: '', f: '', by: save.profile.callsign, ch: [blankChapter()] };
    draftIdx = 0;
    draftCode = null;
    shared = false;
  }
  field('c-title').value = keep ? draft.t : '';
  field('c-from').value = keep ? draft.f : '';
  field('c-voice').value = (keep && draft.v) || 'a';
  game.view.ready.then(() =>
    game.view.map.easeTo({
      zoom: innerWidth < 900 ? 0.9 : 1.6,
      duration: 1200,
      padding: innerWidth < 900 ? { top: 0, bottom: innerHeight * 0.56, left: 0, right: 0 } : { top: 0, bottom: 0, left: 420, right: 0 },
    }),
  );
  fillChapterForm();
  renderCompose();
}
const draftReady = () => draft.ch.every(chapterSolvable);

/** Put the current chapter's saved values into the form (when switching chapters). */
function fillChapterForm() {
  const ch = draftCh();
  field('c-ctitle').value = ch.t;
  field('c-intro').value = ch.i;
  field('c-win').value = ch.w;
  field('c-date').value = ch.d;
  cKind.value = 'b';
  syncClueInputs();
}
/** Read the form back into the draft. */
function readDraft() {
  const ch = draftCh();
  draft.t = field('c-title').value.trim() || 'Untitled signal';
  draft.f = field('c-from').value.trim();
  draft.v = field('c-voice').value === 'b' ? 'b' : 'a';
  draft.by = save.profile.callsign;
  ch.t = field('c-ctitle').value.trim();
  ch.i = field('c-intro').value.trim();
  ch.w = field('c-win').value.trim();
  ch.d = /^\d{4}-\d\d-\d\d$/.test(field('c-date').value) ? field('c-date').value : today();
}
function syncClueInputs() {
  // "Course from last position" only makes sense after the first chapter.
  cKind.querySelector<HTMLOptionElement>('option[value="d"]')!.hidden = draftIdx === 0;
  if (draftIdx === 0 && cKind.value === 'd') cKind.value = 'b';
  cStation.hidden = !(cKind.value === 'b' || cKind.value === 'r');
  cTime.hidden = cKind.value !== 'x';
}
function renderCompose() {
  readDraft();
  const ch = draftCh();
  const prev = draft.ch[draftIdx - 1];
  const hasTruth = Number.isFinite(ch.p[0]);
  $('#c-tabs').innerHTML =
    draft.ch
      .map(
        (c, i) =>
          `<button class="tab ${i === draftIdx ? 'on' : ''} ${chapterSolvable(c, i) ? 'ok' : ''}" data-tab="${i}" aria-pressed="${i === draftIdx}">${i + 1}</button>`,
      )
      .join('') +
    (draft.ch.length < MAX_SIGNAL_CHAPTERS ? '<button class="tab add" data-tab="add" title="Add a chapter">+</button>' : '') +
    (draft.ch.length > 1 ? '<button class="tab del" data-tab="del">remove this chapter</button>' : '');
  $('#c-ch-label').textContent = draft.ch.length > 1 ? `Chapter ${draftIdx + 1} of ${draft.ch.length}` : 'One chapter. Add more with +';

  const used = ch.c.flatMap((c) => (c.k === 'b' || c.k === 'r' ? [c.s] : []));
  game.view.showPlaces([
    ...STATIONS.filter((s) => used.includes(s.id)),
    ...(prev && Number.isFinite(prev.p[0]) ? [{ id: 'prev', name: `Chapter ${draftIdx} position`, kind: 'place' as const, at: prev.p }] : []),
  ]);
  game.view.setPin(hasTruth ? ch.p : null);
  $('#c-truth').textContent = hasTruth ? `They are at ${fmtPos(ch.p)}. ${COARSE ? 'Tap' : 'Click'} or drag to move.` : `${COARSE ? 'Tap' : 'Click'} the globe to choose where they really are`;
  $('#c-truth').classList.toggle('has', hasTruth);
  const lines = hasTruth ? clueLines(draft, draftIdx) : [];
  $('#c-preview').innerHTML = ch.c.length
    ? ch.c
        .map((_, i) => {
          const l = lines[i];
          return `<p class="line line-${l?.who ?? 'you'}"><span class="who">${esc(l?.label ?? 'CLUE')}<button class="pin-btn on" data-rm-clue="${i}">remove</button></span>${esc(l?.text ?? 'Pick a position to see this clue.')}</p>`;
        })
        .join('')
    : `<p class="c-hint">${draftIdx ? 'Add a heading from the last position, or any two other clues.' : 'Add at least two clues. Two lines that cross make a position; one line never does.'}</p>`;
  $<HTMLButtonElement>('#c-share').disabled = $<HTMLButtonElement>('#c-test').disabled = !draftReady();
}
/** The globe was clicked, or its pin dragged: this is where they really are. */
export function placeCaller(p: LngLat) {
  draftCh().p = [+p[0].toFixed(3), +p[1].toFixed(3)];
  renderCompose();
}
$('#c-tabs').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab;
  if (t === undefined) return;
  readDraft();
  if (t === 'add') {
    draft.ch.push(blankChapter(draftCh().d));
    draftIdx = draft.ch.length - 1;
  } else if (t === 'del') {
    draft.ch.splice(draftIdx, 1);
    draftIdx = Math.min(draftIdx, draft.ch.length - 1);
    // The new first chapter has no "last position" to reckon from.
    draft.ch[0].c = draft.ch[0].c.filter((c) => c.k !== 'd');
  } else draftIdx = Number(t);
  fillChapterForm();
  renderCompose();
});
cKind.addEventListener('change', syncClueInputs);
$('#c-add-btn').addEventListener('click', () => {
  const ch = draftCh();
  if (ch.c.length >= 8) return;
  const k = cKind.value;
  let clue: Clue;
  if (k === 'b' || k === 'r') clue = { k, s: cStation.value };
  else if (k === 'd') clue = { k: 'd' };
  else if (k === 'x') {
    const [h, m] = (cTime.value || '12:00').split(':').map(Number);
    clue = { k: 'x', m: h * 60 + m };
  } else clue = { k: 's', w: k as 'rise' | 'set' };
  ch.c.push(clue);
  renderCompose();
});
$('#c-preview').addEventListener('click', (e) => {
  const i = (e.target as HTMLElement).closest<HTMLElement>('[data-rm-clue]')?.dataset.rmClue;
  if (i === undefined) return;
  draftCh().c.splice(Number(i), 1);
  renderCompose();
});
$('#compose').addEventListener('input', renderCompose);
$('#c-back').addEventListener('click', () => {
  readDraft();
  const started = draft.ch.some((ch) => ch.c.length || ch.i || ch.t) || field('c-title').value.trim() || draft.f;
  if (started && !shared && !confirm('Leave without copying the share link? This draft will be lost.')) return;
  testing = false;
  game.showBoard();
});
/** The draft as it stands has had its link copied. */
let shared = false;

/** Add a signal to this player's board; returns its case id. */
function keepSignal(code: string, mine = false): string | null {
  if (!decodeSignal(code)) return null;
  const id = signalId(code);
  if (mine) {
    if (draftCode && draftCode !== code) {
      // Someone may still answer the link you sent before the edit.
      const old = signalId(draftCode);
      const was = (save.was ??= {});
      for (const k of Object.keys(was)) if (was[k] === old) was[k] = id;
      was[old] = id;
      forgetSignal(draftCode);
    }
    draftCode = code;
  }
  if (!save.signals.includes(code)) save.signals.push(code);
  if (mine && !save.mine.includes(id)) save.mine.push(id);
  persist();
  rebuildUniverse();
  return id;
}
/** Take a signal off this player's board, with its progress. */
export function forgetSignal(code: string) {
  const id = signalId(code);
  save.signals = save.signals.filter((c) => c !== code);
  save.mine = save.mine.filter((m) => m !== id);
  delete save.stories[id];
  persist();
  rebuildUniverse();
}

$('#c-share').addEventListener('click', () => {
  readDraft();
  const code = encodeSignal(draft);
  keepSignal(code, true);
  shared = true;
  testing = false;
  copyLink(`#signal=${code}`, $('#c-share'), 'Copy share link');
});
$('#c-test').addEventListener('click', () => {
  readDraft();
  const id = keepSignal(encodeSignal(draft), true);
  if (!id) return;
  testing = !shared;
  save.stories[id] = { chapter: 0, results: [] }; // testing your own signal always starts clean
  persist();
  game.openStory(id);
});

/** Handle a #signal=… (a case for you) or #reply=… (someone's result on yours) link. */
export function openSharedLink(): boolean {
  const m = location.hash.match(/^#(signal|reply)=([\w-]+)$/);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  // A link pasted mid-shift: leave Open water properly first, so its clock, sound and map handlers stop.
  if (document.body.dataset.phase === 'live') $('#lv-back').click();
  if (m[1] === 'signal') {
    const id = keepSignal(m[2]);
    if (!id) {
      alert('That link is damaged or incomplete, so there is no signal to open.');
      return false;
    }
    game.openStory(id);
    return true;
  }
  if (!decodeReply(m[2])) return false;
  if (!save.replies.includes(m[2])) save.replies.push(m[2]);
  persist();
  game.showBoard();
  $('#signals').scrollIntoView({ block: 'center' });
  return true;
}
