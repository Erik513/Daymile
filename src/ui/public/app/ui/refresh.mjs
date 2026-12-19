/**
 * Reloading the app. An installed app has no reload button of the browser, so Daymile has its own beside search and
 * settings, on computers and phones alike; on touch screens pulling down at the top of a page does the same.
 * The service worker fetches pages from the network first, so a reload also
 * brings the latest version when the device is online.
 */
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';

const THRESHOLD = 70;
const MAX_PULL = 110;

export const reloadApp = () => location.reload();

/** Pull down at the top of `scroller` (touch only) and release to reload. */
export function setupPullToRefresh(scroller) {
  const indicator = document.createElement('div');
  indicator.className = 'pull-refresh';
  indicator.setAttribute('aria-hidden', 'true');
  indicator.innerHTML = icon('refresh') + '<span></span>';
  document.body.append(indicator);
  const label = indicator.querySelector('span');

  let startY = null;
  let pull = 0;
  const reset = () => {
    startY = null;
    pull = 0;
    indicator.classList.remove('visible', 'ready');
    indicator.style.removeProperty('--pull');
  };

  scroller.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1 || scroller.scrollTop > 0 || document.querySelector('dialog[open]')) return;
    startY = event.touches[0].clientY;
  }, { passive: true });

  scroller.addEventListener('touchmove', (event) => {
    if (startY === null) return;
    const distance = event.touches[0].clientY - startY;
    if (distance <= 0 || scroller.scrollTop > 0) {
      reset();
      return;
    }
    pull = Math.min(MAX_PULL, distance * 0.5);
    const ready = pull >= THRESHOLD;
    indicator.style.setProperty('--pull', pull + 'px');
    indicator.classList.add('visible');
    indicator.classList.toggle('ready', ready);
    label.textContent = ready ? t('Release to refresh', 'Loslassen zum Aktualisieren') : t('Pull to refresh', 'Zum Aktualisieren ziehen');
  }, { passive: true });

  scroller.addEventListener('touchend', () => {
    if (pull >= THRESHOLD) {
      indicator.classList.add('loading');
      label.textContent = t('Refreshing…', 'Wird aktualisiert…');
      reloadApp();
      return;
    }
    reset();
  });
  scroller.addEventListener('touchcancel', reset);
}
