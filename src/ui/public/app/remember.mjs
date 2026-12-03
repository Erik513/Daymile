/**
 * The state of the views that should survive a reload (opened sections, chosen filters, modes and ranges),
 * kept in this browser only. Values are plain JSON.
 */
const STORAGE_KEY = 'daymile-view';

function readAll() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return stored && typeof stored === 'object' ? stored : {};
  } catch {
    return {};
  }
}

/** The remembered value of `name`, or `fallback`. */
export const remembered = (name, fallback) => readAll()[name] ?? fallback;

/** Remembers `value` under `name`. */
export function remember(name, value) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readAll(), [name]: value }));
  } catch { /* Without storage the views simply start fresh. */ }
}
