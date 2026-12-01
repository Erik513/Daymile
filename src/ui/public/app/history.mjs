/** History views: recent routine dates, goal progress over time and a weekly summary. */
import { routineHistory } from '../../../model/routines.mjs';
import { addDaysTo, formatAmount, formatDate, formatDecimal, html, raw } from './format.mjs';
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';

const STATE_LABELS = () => ({
  done: t('done', 'erledigt'), partial: t('partly done', 'teilweise'), missed: t('missed', 'verpasst'),
  open: t('still open', 'noch offen'), unknown: t('before recording began', 'vor Beginn der Aufzeichnung')
});

function routineStats(routine, history) {
  const counted = history.filter(({ state }) => state !== 'open' && state !== 'unknown');
  const done = counted.filter(({ state }) => state === 'done').length;
  let streak = 0;
  for (const { state } of history) {
    if (state === 'open') continue;
    if (state !== 'done') break;
    streak++;
  }
  const stats = [
    html`<span class="stat-chip"><strong>${streak}</strong> ${t('in a row', 'in Folge')}</span>`,
    counted.length ? html`<span class="stat-chip"><strong>${done}/${counted.length}</strong> ${t('done', 'erledigt')} (${Math.round(done / counted.length * 100)} %)</span>` : ''
  ];
  if (routine.measurement) {
    const logged = history.filter(({ state }) => state !== 'unknown' && state !== 'open');
    if (logged.length) {
      const average = logged.reduce((sum, { value }) => sum + value, 0) / logged.length;
      stats.push(html`<span class="stat-chip">Ø <strong>${formatAmount(Math.round(average), routine.measurement.unit)}</strong></span>`);
    }
  }
  return stats.join('');
}

/** The last dates of a routine as coloured squares (oldest left) plus streak, rate and average. */
export function routineHistorySection(routine, today) {
  const history = routineHistory(routine, today, 14);
  if (!history.length) return '';
  const labels = STATE_LABELS();
  const squares = [...history].reverse().map(({ date, state, value }) => {
    const amount = routine.measurement && value ? ' · ' + formatAmount(value, routine.measurement.unit) : '';
    return html`<span class="history-day" data-state="${state}" title="${formatDate(date) + ': ' + labels[state] + amount}"></span>`;
  }).join('');
  return html`<section class="action-section">
    <h3>${raw(icon('clock'))}${t('History', 'Verlauf')}</h3>
    <div class="history-days" role="img" aria-label="${t('Last dates', 'Letzte Termine')}">${raw(squares)}</div>
    <div class="history-legend">${raw(['done', 'partial', 'missed', 'unknown'].map((state) => html`<span><i class="history-day" data-state="${state}"></i>${labels[state]}</span>`).join(''))}</div>
    <div class="stat-chips">${raw(routineStats(routine, history))}</div>
  </section>`;
}

/** A small line chart of the goal value over the logged days. */
export function goalHistorySection(goal) {
  const points = Object.entries(goal.log ?? {}).sort(([a], [b]) => a.localeCompare(b)).slice(-30);
  if (points.length < 2) {
    return html`<section class="action-section"><h3>${raw(icon('clock'))}${t('History', 'Verlauf')}</h3>
      <p class="hint">${t('The history grows with every new value you enter.', 'Der Verlauf wächst mit jedem neuen Wert, den du einträgst.')}</p></section>`;
  }
  const values = points.map(([, value]) => value);
  const low = Math.min(...values, goal.direction === 'decrease' ? goal.target : 0);
  const high = Math.max(...values, goal.direction === 'decrease' ? Math.max(...values) : goal.target);
  const span = high - low || 1;
  const x = (index) => (index / (points.length - 1)) * 300;
  const y = (value) => 70 - ((value - low) / span) * 64;
  const line = points.map(([, value], index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const targetY = y(goal.target).toFixed(1);
  const change = values.at(-1) - values[0];
  const unit = goal.unit ? ' ' + goal.unit : '';
  return html`<section class="action-section">
    <h3>${raw(icon('clock'))}${t('History', 'Verlauf')}</h3>
    <svg class="goal-chart" viewBox="0 0 300 76" preserveAspectRatio="none" role="img" aria-label="${t('Progress over time', 'Fortschritt über die Zeit')}">
      <line x1="0" x2="300" y1="${targetY}" y2="${targetY}" class="goal-chart-target"></line>
      <polyline points="${line}" class="goal-chart-line"></polyline>
    </svg>
    <div class="stat-chips">
      <span class="stat-chip">${t('Since ', 'Seit ') + formatDate(points[0][0])}: <strong>${(change > 0 ? '+' : '') + formatDecimal(change) + unit}</strong></span>
      <span class="stat-chip">${t('Target', 'Ziel')}: <strong>${formatDecimal(goal.target) + unit}</strong></span>
    </div>
  </section>`;
}

/** Tasks finished and routine dates kept over the last seven days. */
export function weekSummary(data) {
  const from = addDaysTo(data.today, -6);
  const tasksDone = data.tasks.filter(({ completedOn }) => completedOn && completedOn >= from).length;
  let kept = 0;
  let total = 0;
  for (const routine of data.routines) {
    for (const { date, state } of routineHistory(routine, data.today, 14)) {
      if (date < from || state === 'unknown' || state === 'open') continue;
      total++;
      if (state === 'done') kept++;
    }
  }
  const rate = total ? Math.round(kept / total * 100) + ' %' : '–';
  return html`<section class="card week-summary">
    <h2>${t('Last 7 days', 'Letzte 7 Tage')}</h2>
    <div class="stat-chips">
      <span class="stat-chip"><strong>${tasksDone}</strong> ${tasksDone === 1 ? t('task done', 'Aufgabe erledigt') : t('tasks done', 'Aufgaben erledigt')}</span>
      <span class="stat-chip"><strong>${kept}/${total}</strong> ${t('routine dates kept', 'Routinen-Termine eingehalten')} (${rate})</span>
    </div>
  </section>`;
}
