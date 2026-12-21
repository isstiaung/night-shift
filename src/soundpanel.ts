/** The sound button and its faders. Importing it wires them up. */
import { $ } from './dom';
import { persist, save } from './save';
import * as sound from './sound';

const sndBtn = $('#snd-toggle');
const sndPanel = $('#snd-panel');
const sndMute = $<HTMLInputElement>('#snd-mute');
const sndFaders: [sound.Channel, 'volVoice' | 'volFx', HTMLInputElement][] = [
  ['voice', 'volVoice', $<HTMLInputElement>('#snd-voice')],
  ['fx', 'volFx', $<HTMLInputElement>('#snd-fx')],
];
/** Saved levels come from localStorage, so never trust them to be numbers in range. */
function level(v: unknown): number {
  return typeof v === 'number' && isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.8;
}
function renderSound() {
  const on = save.profile.sound;
  sndBtn.textContent = on ? 'Sound' : 'Sound off';
  sndMute.checked = !on;
  sound.setEnabled(on);
  for (const [ch, key, input] of sndFaders) {
    const v = level(save.profile[key]);
    input.value = String(Math.round(v * 100));
    input.disabled = !on;
    sound.setVolume(ch, v);
  }
}
function toggleSoundPanel(open = sndPanel.hidden) {
  sndPanel.hidden = !open;
  sndBtn.setAttribute('aria-expanded', String(open));
  if (open) sndMute.focus();
}
sndBtn.addEventListener('click', () => {
  sound.unlock();
  toggleSoundPanel();
});
sndMute.addEventListener('change', () => {
  save.profile.sound = !sndMute.checked;
  persist();
  renderSound();
  sound.unlock();
});
for (const [ch, key, input] of sndFaders) {
  input.addEventListener('input', () => {
    save.profile[key] = level(Number(input.value) / 100);
    sound.setVolume(ch, save.profile[key]);
    persist();
  });
  // A sample of what the fader controls, once the thumb is let go.
  input.addEventListener('change', () => {
    // A real recording, so the level heard is the level the story will have. Not over someone talking.
    if (ch === 'voice' && !sound.talking()) sound.line('station', 'RADIO CHECK', 'We hear them. Bearing 219 from us.');
    else sound.plot();
  });
}
// Click away or press Escape to close.
document.addEventListener('pointerdown', (e) => {
  const t = e.target as Node;
  if (!sndPanel.hidden && !sndPanel.contains(t) && !sndBtn.contains(t)) toggleSoundPanel(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sndPanel.hidden) {
    toggleSoundPanel(false);
    sndBtn.focus();
  }
});
renderSound();
// Browsers only start audio from a click or tap; the first one anywhere will do.
document.addEventListener('pointerdown', () => sound.unlock(), { once: true });
export const closeSoundPanel = () => {
  if (!sndPanel.hidden) toggleSoundPanel(false);
};
