/**
 * Levels of a goal or measured routine (its milestones below the final target): which one is current, and
 * buttons that switch to the level below or above with one tap. Used in lists, goal cards and Fitness alike.
 */
import { formatDecimal, html, raw } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';

/**
 * `milestones` and `active` as in the snapshot (`active` undefined: the final target applies), `final` the final
 * target in display units, `unit` with a leading space or empty, `routine` for "occurrences" instead of "days".
 */
export function levelSwitch({ kind, id, milestones, active, final, unit = '', decrease = false, routine = false }) {
  if (!milestones?.length) return '';
  const values = [...milestones.map(({ target }) => target), final];
  const index = active ? active.index : milestones.length;
  const level = milestones[index];
  const bound = decrease ? '≤ ' : '≥ ';
  const streak = level?.days > 1 ? ' · ' + active.streak + '/' + level.days + ' ' +
    (routine ? t('in a row', 'in Folge') : t('days in a row', 'Tage in Folge')) : '';
  const button = (direction, target) => {
    const label = target === undefined ? '' : (direction === 'up' ? t('Raise to ', 'Steigern auf ') : t('Back to ', 'Zurück auf ')) + formatDecimal(target) + unit;
    return html`<button type="button" class="button secondary small level-button" data-action="shift-level" data-kind="${kind}" data-id="${id}" data-direction="${direction}" data-value="${target === undefined ? '' : formatDecimal(target) + unit}"${raw(target === undefined ? ' disabled' : '')} aria-label="${label || (direction === 'up' ? t('Highest level', 'Höchste Stufe') : t('Lowest level', 'Niedrigste Stufe'))}" title="${label}">${raw(icon(direction))}${target === undefined ? '–' : formatDecimal(target)}</button>`;
  };
  return html`<div class="level-switch">
    <span class="level-text">${raw(icon('goal'))}<strong>${t('Level ', 'Stufe ') + (index + 1) + ' ' + t('of', 'von') + ' ' + values.length}</strong><span>${bound + formatDecimal(values[index]) + unit + streak}</span></span>
    <span class="level-buttons">${raw(button('down', values[index - 1]))}${raw(button('up', values[index + 1]))}</span>
  </div>`;
}
