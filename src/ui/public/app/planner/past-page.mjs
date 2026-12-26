/** Catching up: what was to do on one of the last days, to tick off or correct what was forgotten. */
import { actionAttributes, expandedAttributes, isExpanded, todayDisclosure } from './entry-parts.mjs';
import { entryTitle, kindIcon, measuredProgress, miniProgress } from './entry-rows.mjs';
import { pastDay } from '../../../../model/planner/past-day.mjs';
import { addDays } from '../../../../model/shared/calendar.mjs';
import { flag, formatAmount, formatDate, formatDecimal, html, intervalLabel, raw } from '../core/format.mjs';
import { displayEntry, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';

/** How far back one can go. */
export const PAST_DAYS = 7;

const tick = (kind, entry, done) => html`<button type="button" class="check${raw(done ? ' is-done' : '')}" data-action="past-tick" data-kind="${kind}" data-id="${entry.id}" aria-pressed="${done}" aria-label="${entry.title + ': ' + t('done', 'erledigt')}"><span class="check-box">${raw(done ? icon('check') : '')}</span></button>`;

/** With an amount the circle only shows whether the target was reached: a tap must not overwrite what was entered. */
const reached = (done) => html`<span class="check readonly${raw(done ? ' is-done' : '')}" aria-hidden="true"><span class="check-box">${raw(done ? icon('check') : '')}</span></span>`;

/** One entry, drawn like its row on Today, without what counts from today (badges, days, actions). */
function item(kind, stored, done, value, target) {
  const entry = displayEntry(stored);
  const measured = Boolean(entry.measurement);
  const open = measured && isExpanded(kind, entry.id);
  const box = html`<span class="check-box">${raw(done ? icon('check') : measured ? icon('plus') : '')}</span>`;
  const check = html`<button type="button" class="check${raw(done ? ' is-done' : '')}"${actionAttributes(measured ? 'expand' : 'past-tick', kind, entry.id)} data-control="check" aria-label="${(measured ? t('Progress for ', 'Fortschritt für ') : '') + entry.title + (measured ? '' : ': ' + t('done', 'erledigt'))}"${raw(measured ? expandedAttributes(kind, entry.id) : ' aria-pressed="' + done + '"')}>${raw(box)}</button>`;
  const amount = measured ? miniProgress(value, target, formatDecimal(value / 1000) + '/' + formatAmount(target, entry.measurement.unit), t('Progress for ', 'Fortschritt für ') + entry.title) : '';
  return html`<li class="row${raw(done ? ' is-done' : '')}">
    ${raw(check)}
    <div class="row-body">
      ${raw(entryTitle(entry, kind, measured))}
      <div class="row-meta">${raw(kindIcon(kind))}${raw(kind === 'routine' ? html`<span class="row-text">${intervalLabel(entry)}</span>` : '')}</div>
      ${raw(amount)}
    </div>
    ${raw(open ? html`<div class="entry-details" id="details-${entry.id}">${raw(measuredProgress(entry, kind, { amount: value, past: true }))}</div>` : '')}
  </li>`;
}

export function pastPage(data, back) {
  const date = addDays(data.today, -back);
  const { routines, tasks } = pastDay(data, date);
  const { early } = pastDay(data, date);
  const listed = (day) => day.routines.map(({ routine, value, target, done }) => item('routine', routine, done, value, target))
    .concat(day.tasks.map(({ task, done }) => item('task', task, done, task.measurement?.amount, task.measurement?.target)));
  const rows = listed({ routines, tasks });
  const nav = (step, symbol, name, disabled) => html`<button type="button" class="icon-button" data-action="past-day" data-back="${back + step}" aria-label="${name}"${flag('disabled', disabled)}>${raw(icon(symbol))}</button>`;
  return html`<section class="card past-day">
    <header class="review-head"><h2>${t('Catch up', 'Nachtragen')}</h2>
      <div class="review-nav">${raw(nav(1, 'left', t('Day before', 'Tag davor'), back >= PAST_DAYS))}<span>${back === 1 ? t('Yesterday', 'Gestern') : formatDate(date)}</span>${raw(nav(-1, 'right', t('Day after', 'Tag danach'), back <= 1))}</div></header>
    ${raw(rows.length ? '<ul class="rows">' + rows.join('') + '</ul>' : html`<p class="hint">${t('Nothing was due on this day.', 'An diesem Tag stand nichts an.')}</p>`)}
    <p class="hint">${t('Weight, steps and trainings are added in Fitness.', 'Gewicht, Schritte und Trainings trägst du in Fitness nach.')}</p>
  </section>` +
    // Done ahead of time: what was open then but not due yet.
    todayDisclosure('early', t('Not due yet', 'Noch nicht fällig'), listed(early));
}
