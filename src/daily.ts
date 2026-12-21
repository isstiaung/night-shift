/** The daily signal's tally: one position a day, the run of days, and what the board and a friend are told. */
import { esc, GRADE_LABEL } from './dom';
import { fmtKm } from './geo';
import { persist, save } from './save';
import { dailyNumber, dailyTier, type Grade } from './story';

/** Today, by the player's own calendar. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dailyDone = () => !!save.daily?.total && save.daily.day === localDay();
/** The run still stands if the last one was today or yesterday. */
const dailyStreak = () => {
  const d = save.daily;
  return d && dailyNumber(localDay()) - dailyNumber(d.day) <= 1 ? d.streak : 0;
};
/** Put a sent position in the tally. */
export function recordDaily(day: string, km: number, grade: Grade, questions: number) {
  const d = save.daily!;
  // A run is days in a row with nobody lost. A missed day ends it too.
  const running = d.total && dailyNumber(day) - dailyNumber(d.day) === 1 ? d.streak : 0;
  const streak = grade === 'lost' ? 0 : running + 1;
  save.daily = { day, km: Math.round(km), grade, questions, streak, best: Math.max(d.best, streak), fixes: d.fixes + (grade === 'fix' ? 1 : 0), total: d.total + 1 };
  persist();
}
export function dailyBrag(): string {
  const d = save.daily!;
  return `The Night Shift · signal ${dailyNumber(d.day)}\n${GRADE_LABEL[d.grade]} · ${fmtKm(d.km)} off · ${d.questions} ${d.questions === 1 ? 'question' : 'questions'}${d.streak > 1 ? ` · ${d.streak} days running` : ''}\nSame caller for everyone today: ${location.origin}${location.pathname}#/daily`;
}
export function dailyCard(): string {
  const d = save.daily;
  const done = dailyDone();
  const run = dailyStreak();
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  const hours = Math.ceil((midnight.getTime() - Date.now()) / 36e5);
  return `<button class="case daily-card ${done ? 'done' : ''}" id="daily-btn">
      <span class="case-dates">Today · signal ${dailyNumber(localDay())}</span>
      <span class="case-title">Daily signal</span>
      <span class="case-tag">${done ? `${GRADE_LABEL[d!.grade]}, ${fmtKm(d!.km)} off. The next call comes in ${hours} ${hours === 1 ? 'hour' : 'hours'}.` : `One stranger a day, the same for everyone. Today: ${esc(dailyTier(localDay()).toLowerCase())}.`}</span>
      <span class="case-foot"><span class="case-status">${run ? `${run} ${run === 1 ? 'day' : 'days'} running` : ''}</span><span class="case-status daily-do">${done ? 'Copy my result' : 'Answer'}</span></span>
    </button>`;
}
