/**
 * Entries whose progress was just changed keep their place for a while. Otherwise a task, routine or goal would
 * jump to the "done" part of the list the moment its target is reached, although the next portion is often still
 * to be added. A hold keeps the entry as it was before (`before`) for sorting and grouping; it is shown as it is now.
 * The hold lasts while changes keep coming and ends HOLD_MS after the last one.
 */
export const HOLD_MS = 60_000;

const holds = new Map();
let onRelease = () => {};

const keyOf = (kind, id) => kind + ':' + id;

/** Called when a hold has run out, so the page can put the entry where it belongs. */
export function onHoldRelease(listener) {
  onRelease = listener;
}

/** Starts or extends the hold of an entry; `before` is the entry as it was before the first change. */
export function holdEntry(kind, id, before) {
  const key = keyOf(kind, id);
  holds.set(key, { until: Date.now() + HOLD_MS, before: holds.get(key)?.before ?? before });
  setTimeout(release, HOLD_MS + 50);
}

function release() {
  const now = Date.now();
  let released = false;
  for (const [key, hold] of holds) {
    if (hold.until <= now) {
      holds.delete(key);
      released = true;
    }
  }
  if (released) onRelease();
}

/** The entry as it counts for sorting and grouping: as it was before while it is held, else as it is. */
export function placed(kind, entry) {
  const hold = holds.get(keyOf(kind, entry.id));
  return hold && hold.until > Date.now() && hold.before ? hold.before : entry;
}

/** Whether the entry is held right now. */
export const isHeld = (kind, entry) => placed(kind, entry) !== entry;
