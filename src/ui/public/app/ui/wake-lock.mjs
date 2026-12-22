/**
 * Keeps the screen on while it is wanted (the shopping list in the shop). Browsers without the Wake Lock API, or
 * that refuse it (battery saver), simply go on as before. The lock is lost when the app is hidden and asked for
 * again when it comes back.
 */
let wanted = false;
let lock;
let asking = false;

export async function keepAwake(on) {
  wanted = on;
  if (!on) {
    lock?.release().catch(() => {});
    lock = undefined;
    return;
  }
  if (lock || asking || document.hidden || !navigator.wakeLock) return;
  asking = true;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = undefined; });
  } catch { /* The screen then goes off as usual. */ }
  asking = false;
  // It may no longer be wanted by the time it arrives.
  if (!wanted) keepAwake(false);
}

document.addEventListener('visibilitychange', () => {
  if (wanted && !document.hidden) keepAwake(true);
});
