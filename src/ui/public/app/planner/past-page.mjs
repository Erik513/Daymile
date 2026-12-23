/** Catching up: what was to do on one of the last days, to tick off or correct what was forgotten. */
import { pastDay } from '../../../../model/planner/past-day.mjs';
import { addDays } from '../../../../model/shared/calendar.mjs';
import { flag, formatDate, formatDecimal, html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';

/** How far back one can go. */
export const PAST_DAYS = 7;

const tick = (kind, entry, done) => html`<button type="button" class="check${raw(done ? ' is-done' : '')}" data-action="past-tick" data-kind="${kind}" data-id="${entry.id}" aria-pressed="${done}" aria-label="${entry.title + ': ' + t('done', 'erledigt')}"><span class="check-box">${raw(done ? icon('check') : '')}</span></button>`;

function routineItem({ routine, value, target, done }) {
  const unit = routine.measurement?.unit;
  const amount = routine.measurement ? html`<label class="past-amount"><input type="text" inputmode="decimal" autocomplete="off" data-past-amount="${routine.id}" value="${value ? formatDecimal(value / 1000) : ''}" placeholder="0" aria-label="${routine.title + ': ' + t('Amount', 'Menge')}"><span>/ ${formatDecimal(target / 1000) + (unit ? ' ' + unit : '')}</span></label>` : '';
  return html`<li class="past-row" data-done="${done}">${raw(tick('routine', routine, done))}<span class="past-title">${routine.title}</span>${raw(amount)}</li>`;
}

export function pastPage(data, back) {
  const date = addDays(data.today, -back);
  const { routines, tasks } = pastDay(data, date);
  const rows = routines.map(routineItem).concat(tasks.map(({ task, done }) => html`<li class="past-row" data-done="${done}">${raw(tick('task', task, done))}<span class="past-title">${task.title}</span></li>`));
  const nav = (step, symbol, name, disabled) => html`<button type="button" class="icon-button" data-action="past-day" data-back="${back + step}" aria-label="${name}"${flag('disabled', disabled)}>${raw(icon(symbol))}</button>`;
  return html`<section class="card past-day">
    <header class="review-head"><h2>${t('Catch up', 'Nachtragen')}</h2>
      <div class="review-nav">${raw(nav(1, 'left', t('Day before', 'Tag davor'), back >= PAST_DAYS))}<span>${back === 1 ? t('Yesterday', 'Gestern') : formatDate(date)}</span>${raw(nav(-1, 'right', t('Day after', 'Tag danach'), back <= 1))}</div></header>
    ${raw(rows.length ? '<ul class="past-rows">' + rows.join('') + '</ul>' : html`<p class="hint">${t('Nothing was due on this day.', 'An diesem Tag stand nichts an.')}</p>`)}
    <p class="hint">${t('Weight, steps and trainings are added in Fitness.', 'Gewicht, Schritte und Trainings trägst du in Fitness nach.')}</p>
  </section>`;
}
