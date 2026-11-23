/**
 * The game's states, said out loud.
 *
 * Each machine has named states and a table of which state may follow which. The current state is
 * mirrored onto <body data-...>, so three readers see the same thing: the stylesheet (which can style
 * by state), a test or an agent driving the page (which can wait for a state instead of guessing from
 * what is on screen), and a developer (who can read the table instead of tracing booleans).
 * docs/STATE.md lists them all.
 */
export interface Machine<S extends string> {
  /** The state now. */
  readonly is: S;
  /** Is it one of these? */
  in(...states: S[]): boolean;
  /** Move to a state. A move the table does not allow still happens, but is reported while developing. */
  to(next: S): void;
}

export function machine<S extends string>(name: string, start: S, moves: Record<S, readonly S[]>, onChange?: (to: S, from: S) => void): Machine<S> {
  let now = start;
  const show = () => {
    if (typeof document !== 'undefined') document.body.dataset[name] = now;
  };
  show();
  return {
    get is() {
      return now;
    },
    in: (...states) => states.includes(now),
    to(next) {
      if (next === now) return;
      if (!moves[now].includes(next) && import.meta.env?.DEV) console.warn(`[state] ${name}: ${now} → ${next} is not in the table`);
      const from = now;
      now = next;
      show();
      onChange?.(next, from);
    },
  };
}
