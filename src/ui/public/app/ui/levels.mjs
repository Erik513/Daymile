/**
 * Levels of a goal or measured routine (its milestones and the final target, from easy to hard): which one applies
 * now, and buttons that switch to the easier or the harder level with one tap. With "Decrease", harder means a
 * lower value (1400 kcal after 1500), so the arrows follow the value. Used in lists, goal cards and Fitness alike.
 */
import { formatDecimal, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';

/**
 * `milestones` and `active` as in the snapshot (`active` undefined: the final target applies), `final` the final
 * target in display units, `unit` with a leading space or empty, `routine` for "in a row" instead of "days in a row".
 */
export function levelSwitch({ kind, id, milestones, active, final, unit = '', decrease = false, routine = false }) {
  if (!milestones?.length) return '';
  const values = [...milestones.map(({ target }) => target), final];
  const index = active ? active.index : milestones.length;
  const level = milestones[index];
  const bound = decrease ? '≤ ' : '≥ ';
  const streak = level?.days > 1 ? ' · ' + active.streak + '/' + level.days + ' ' +
    (routine ? t('in a row', 'in Folge') : t('days in a row', 'Tage in Folge')) : '';
  // `harder`: one level on ('up'), else one back ('down'); the arrow shows whether the value rises or falls.
  const button = (harder, target) => {
    const direction = harder ? 'up' : 'down';
    const arrow = harder !== decrease ? 'up' : 'down';
    const label = target === undefined ? (harder ? t('Hardest level', 'Höchste Stufe') : t('Easiest level', 'Niedrigste Stufe')) :
      (harder ? t('Next level: ', 'Nächste Stufe: ') : t('Previous level: ', 'Vorige Stufe: ')) + formatDecimal(target) + unit;
    return html`<button type="button" class="button secondary small level-button" data-action="shift-level" data-kind="${kind}" data-id="${id}" data-direction="${direction}" data-value="${target === undefined ? '' : formatDecimal(target) + unit}"${raw(target === undefined ? ' disabled' : '')} aria-label="${label}" title="${label}">${raw(icon(arrow))}${target === undefined ? '–' : formatDecimal(target)}</button>`;
  };
  return html`<div class="level-switch">
    <span class="level-text">${raw(icon('goal'))}<strong>${t('Level ', 'Stufe ') + (index + 1) + ' ' + t('of', 'von') + ' ' + values.length}</strong><span>${bound + formatDecimal(values[index]) + unit + streak}</span></span>
    <span class="level-buttons">${raw(button(false, values[index - 1]))}${raw(button(true, values[index + 1]))}</span>
  </div>`;
}
