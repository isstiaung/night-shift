/** Small helpers for reading and writing the page. */
import type { LngLat } from './geo';
import type { Grade } from './story';

export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const fmtPos = ([lng, lat]: LngLat) =>
  `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lng).toFixed(1)}°${lng >= 0 ? 'E' : 'W'}`;
export const GRADE_LABEL: Record<Grade, string> = { fix: 'Good fix', near: 'Near miss', lost: 'Wrong water' };
export const COARSE = matchMedia('(pointer: coarse)').matches;

export const copyLink = (hash: string, btn: HTMLElement, label: string) =>
  copyText(`${location.origin}${location.pathname}${hash}`, btn, label, 'Link copied');
export async function copyText(text: string, btn: HTMLElement, label: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = done;
  } catch {
    prompt('Copy this:', text);
  }
  setTimeout(() => (btn.textContent = label), 1800);
}
