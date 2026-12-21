/** The notebook: pinned lines, positions fixed so far, and the player's own notes. */
import { $, esc, fmtPos } from './dom';
import { toggleGuide } from './guide';
import { persist, save, type Pin } from './save';
import { isSolved, progress, universe } from './world';

let onUnpin: (gone: Pin) => void = () => {};
/** What to do about the open transcript when a line is unpinned from here. */
export const whenUnpinned = (f: (gone: Pin) => void) => (onUnpin = f);

export const notebook = $('#notebook');
const nbToggle = $('#nb-toggle');
const nbNotes = $<HTMLTextAreaElement>('#nb-notes');

export function renderNotebook() {
  if (document.activeElement !== nbNotes) nbNotes.value = save.notes;
  $('#nb-pin-count').textContent = save.pins.length ? `(${save.pins.length})` : '';
  $('#nb-pins').innerHTML = save.pins.length
    ? save.pins
        .map(
          (p, i) => `<li><span class="nb-src">${esc(p.src)}${p.label ? ` · ${esc(p.label)}` : ''}</span>${esc(p.text)}
            <button data-unpin="${i}" data-key="${esc(p.key)}" aria-label="Unpin">×</button></li>`,
        )
        .join('')
    : '<li class="nb-empty">Nothing pinned. Use the “pin” button on any radio message.</li>';
  // As it was when you fixed it: a case played again, or at another level, has moved since.
  const fixes = universe.flatMap((s) =>
    s.chapters.filter((c) => isSolved(s.id, c.n)).map((c) => ({ s, c, r: progress(s.id).results[c.n - 1] })),
  );
  $('#nb-fixes').innerHTML = fixes.length
    ? fixes
        .map(
          ({ s, c, r }) =>
            `<li><span class="nb-src">${esc(s.title)} · ch ${c.n} · ${esc(c.dateLabel)}</span><b>${esc(r?.name || c.fixName)}</b><code>${fmtPos(r?.at ?? c.truth)}</code></li>`,
        )
        .join('')
    : '<li class="nb-empty">True positions appear here after each transmission.</li>';
}
export function toggleNotebook(open = notebook.hidden) {
  if (open) toggleGuide(false);
  notebook.hidden = !open;
  nbToggle.setAttribute('aria-expanded', String(open));
  if (open) renderNotebook();
}
nbToggle.addEventListener('click', () => toggleNotebook());
$('#nb-close').addEventListener('click', () => toggleNotebook(false));
nbNotes.addEventListener('input', () => {
  save.notes = nbNotes.value;
  persist();
});
$('#nb-pins').addEventListener('click', (e) => {
  const x = (e.target as HTMLElement).closest<HTMLElement>('[data-unpin]');
  const at = x?.dataset.unpin;
  if (at === undefined) return;
  // Another tab may have changed the list since this one was drawn.
  if (save.pins[Number(at)]?.key !== x!.dataset.key) return renderNotebook();
  const [gone] = save.pins.splice(Number(at), 1);
  persist();
  renderNotebook();
  if (gone) onUnpin(gone);
});
