/** The card of a goal. */
import { MAX_AMOUNT } from '../../../../model/shared/fields.mjs';
import { flag, formatDate, formatDecimal, html, raw, formatWeight } from '../core/format.mjs';
import { displayEntry, t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { noteBadges } from '../notes/notes.mjs';
import { actionAttributes, categoryBadge, statusBadge } from './entry-parts.mjs';
import { daysChip, editButton, entryDetails, entryTitle, importantFlag, milestoneSummary, miniProgress, sampleBadge } from './entry-rows.mjs';

/* ----- Goal cards ----- */

function goalMeter(goal) {
  const active = goal.activeMilestone;
  const milestone = active && goal.milestones[active.index];
  if (milestone?.days > 1) return { value: active.streak, max: milestone.days };
  const target = milestone?.target ?? goal.target;
  if (goal.direction !== 'decrease') return { value: Math.min(goal.progress, target), max: target };
  if (!milestone) return { value: goal.ratio, max: 1 };
  const range = goal.startValue - target;
  return { value: range > 0 ? Math.max(0, Math.min(1, (goal.startValue - goal.progress) / range)) : 0, max: 1 };
}

/** "Body weight" or "Squats" for the fitness value a goal follows. */
export function fitnessSourceLabel(data, source) {
  if (source.type === 'bodyweight') return t('Body weight', 'Körpergewicht');
  if (source.type === 'steps') return source.metric === 'best' ? t('Steps (best day)', 'Schritte (bester Tag)') : t('Steps (total)', 'Schritte (Summe)');
  const exercise = data.fitness?.plans.flatMap((plan) => plan.days.flatMap((day) => day.exercises)).find(({ id }) => id === source.id);
  return exercise?.name ?? t('Exercise', 'Übung');
}

export function goalCard(data, entry) {
  const goal = displayEntry(entry);
  const unit = goal.unit ? ' ' + goal.unit : '';
  const meter = goalMeter(goal);
  const milestone = goal.activeMilestone && goal.milestones[goal.activeMilestone.index];
  const number = goal.fitnessSource?.type === 'bodyweight' ? formatWeight : formatDecimal;
  const values = milestone?.days > 1 ? goal.activeMilestone.streak + '/' + milestone.days + ' ' + t('days', 'Tage') :
    goal.direction === 'decrease' ? number(goal.progress) + ' → ' + number(goal.currentTarget ?? goal.target) + unit :
    number(goal.progress) + '/' + number(goal.currentTarget ?? goal.target) + unit;
  const step = formatDecimal(goal.step ?? 1);
  const stepButton = (direction, label, disabled) => html`<button type="button" class="button secondary small"${actionAttributes('adjust', 'goal', goal.id)} data-direction="${direction}" aria-label="${label}"${flag('disabled', disabled)}>${(direction < 0 ? '−' : '+') + step}</button>`;
  const source = goal.linkedRoutineId && data.routines.find(({ id }) => id === goal.linkedRoutineId);
  const linked = source ? html`<span class="linked-source" title="${t('Progress comes from this routine', 'Der Fortschritt kommt aus dieser Routine')}">${raw(icon('routine'))}${displayEntry(source).title}</span>` : '';
  const fitnessSource = goal.fitnessSource ? html`<span class="linked-source" title="${t('Progress comes from Fitness', 'Der Fortschritt kommt aus Fitness')}">${raw(icon('dumbbell'))}${fitnessSourceLabel(data, goal.fitnessSource)}</span>` : '';
  const due = goal.date ? html`<span class="row-text">${t('By ', 'Bis ') + formatDate(goal.date) + (goal.dueTime ? ', ' + goal.dueTime : '')}</span>${raw(goal.status === 'done' ? '' : daysChip(data, goal, goal.date))}` : '';
  // A goal of one thing is done or not: a tick instead of -1 and +1.
  const single = goal.target === 1 && goal.direction !== 'decrease' && !goal.milestones?.length;
  const done = goal.progress >= 1;
  const check = html`<button type="button" class="button ${done ? 'primary' : 'secondary'} small goal-check"${actionAttributes('goal-check', 'goal', goal.id)} aria-pressed="${done}">${raw(icon('check'))}${done ? t('Done', 'Erledigt') : t('Tick off', 'Abhaken')}</button>`;
  return html`<article class="card goal-card${raw(goal.status === 'done' ? ' is-done' : '')}">
    <header class="goal-head">
      <span class="tile-icon goal">${raw(icon('goal'))}</span>
      <div class="goal-title">${raw(entryTitle(goal, 'goal', true))}<div class="row-meta">${raw(sampleBadge(goal))}${raw(importantFlag(goal))}${raw(statusBadge(goal.status))}${raw(due)}${raw(linked)}${raw(fitnessSource)}${raw(categoryBadge(data, goal))}${raw(noteBadges(data, 'goal', goal.id))}</div></div>
      ${raw(editButton(goal, 'goal'))}
    </header>
    <div class="goal-progress">
      ${raw(single ? check : miniProgress(meter.value, meter.max, values, t('Progress for ', 'Fortschritt für ') + goal.title) +
        stepButton(-1, t('Decrease by ', 'Senken um ') + step, goal.progress === 0) + stepButton(1, t('Increase by ', 'Erhöhen um ') + step, goal.progress >= MAX_AMOUNT))}
    </div>
    ${raw(milestoneSummary(goal))}
    ${raw(entryDetails(goal, 'goal', data.today))}
  </article>`;
}
