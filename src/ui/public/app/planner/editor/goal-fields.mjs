/** What an entry measures: amounts, levels, the routine or fitness value a goal follows, and its period. */
import { dateFields } from '../../ui/date-dialog.mjs';
import { unitName } from '../../fitness/units.mjs';
import { openWeightGoal } from '../../../../../model/planner/goals.mjs';
import { flag, formatWeight, html, raw } from '../../core/format.mjs';
import { displayEntry, t } from '../../core/i18n.mjs';
import { icon } from '../../core/icons.mjs';
import { store } from '../../core/store.mjs';
import { decimalInput, optional, optionRow } from './parts.mjs';
import { fitnessSourceLabel } from '../goal-card.mjs';
import { toggle } from '../../ui/blocks.mjs';

export function measurementOption(measurement, milestones = '', followSteps = '') {
  const off = !measurement;
  const number = (name, label, value) => html`<label class="field">${label}<input name="${name}" type="number" min="0.001" max="100000000" step="0.001" inputmode="decimal" value="${value}" required${flag('disabled', off)}></label>`;
  return optionRow('measurement', 'gauge', t('Track an amount', 'Menge erfassen'), html`
    ${raw(toggle({ attributes: 'name="trackQuantity"', checked: measurement, text: t('On', 'Aktiv') }))}
    <p class="hint">${t('Log progress in portions, e.g. 2 L of water or 6000 steps. Use either this, several times or steps.', 'Fortschritt in Portionen erfassen, z. B. 2 l Wasser oder 6000 Schritte. Entweder Menge, mehrere Uhrzeiten oder Zwischenschritte.')}</p>
    <div id="measurement-fields" class="stack"${flag('hidden', off)}>
      <div class="grid-pair">
        ${raw(number('targetAmount', t('Target', 'Ziel'), (measurement?.target ?? 1000) / 1000))}
        ${raw(number('stepAmount', t('Step', 'Schritt'), (measurement?.step ?? 1000) / 1000))}
        <label class="field">${t('Unit', 'Einheit')}${raw(optional())}<input name="measurementUnit" maxlength="25" placeholder="${t('e.g. km', 'z. B. km')}" value="${measurement?.unit ?? ''}"${flag('disabled', off)}></label>
      </div>
      ${raw(followSteps)}
      ${raw(milestones)}
    </div>`);
}

/** A routine can take its daily amount from the steps of Fitness (and give it back); only one routine does. */
function followStepsField(entry) {
  const taken = store.data.routines.some((other) => other.id !== entry?.id && other.fitnessSource?.type === 'steps');
  if (taken) return html`<p class="hint">${t('Another routine already follows the steps from Fitness.', 'Eine andere Routine folgt schon den Schritten aus Fitness.')}</p>`;
  return toggle({ attributes: 'name="followSteps"', checked: entry?.fitnessSource?.type === 'steps', text: t('Take the steps from Fitness', 'Schritte aus Fitness übernehmen') }) + html`
    <p class="hint">${t('The steps you log in Fitness set this amount, and the amount you enter here is logged as steps.', 'Die Schritte aus Fitness setzen diese Menge, und die hier eingetragene Menge zählt als Schritte.')}</p>`;
}

/**
 * The levels of an entry as they are entered: the value that applies now (shown as the target) and the others,
 * easier or harder, from easy to hard. `final` is the stored final target (the hardest level).
 */
export function levelsOf(entry, final) {
  const milestones = entry?.milestones ?? [];
  const all = [...milestones.map(({ target }) => target), final];
  const open = milestones.findIndex(({ reachedOn }) => !reachedOn);
  const current = open < 0 ? all.length - 1 : open;
  return { current: all[current], others: all.filter((_, index) => index !== current), days: milestones.find(({ days }) => days)?.days ?? 0 };
}

/** One more value to switch to: higher or lower than the target, in any order. */
export function milestoneRow(value) {
  return html`<div class="milestone-row">
    <label class="field">${t('Value', 'Wert')}${raw(decimalInput('milestoneTarget', value, ' required'))}</label>
    <button type="button" class="icon-button" data-remove-milestone aria-label="${t('Remove level', 'Stufe entfernen')}">${raw(icon('remove'))}</button>
  </div>`;
}

export function milestoneBody(levels, routine, shown = (value) => value) {
  return html`<p class="hint">${routine ?
      t('More amounts to switch to later: higher ones to raise, lower ones to step back, e.g. 8000 and 12000 around a target of 10000. The target above applies now; on the entry, one tap switches to the next level or back.',
        'Weitere Mengen zum späteren Wechseln: höhere zum Steigern, niedrigere zum Zurückstellen, z. B. 8000 und 12000 bei einem Ziel von 10000. Das Ziel oben gilt jetzt; am Eintrag wechselst du mit einem Tipp zur nächsten Stufe oder zurück.') :
      t('More values to switch to later: harder ones to raise the goal, easier ones to step back (with “Decrease”, harder means lower, e.g. 1400 kcal after 1500). The target applies now; on the goal, one tap switches to the next level or back.',
        'Weitere Werte zum späteren Wechseln: schwerere zum Steigern, leichtere zum Zurückstellen (bei „Senken“ ist schwerer niedriger, z. B. 1400 kcal nach 1500). Der Zielwert gilt jetzt; am Ziel wechselst du mit einem Tipp zur nächsten Stufe oder zurück.')}</p>
    <div class="milestone-rows">${raw(levels.others.map((value) => milestoneRow(shown(value))).join(''))}</div>
    <button type="button" class="add-row" data-add-milestone>${raw(icon('plus'))}${t('Add level', 'Stufe hinzufügen')}</button>
    <label class="field">${routine ? t('Raise by itself after … in a row', 'Selbst steigern nach … in Folge') : t('Raise by itself after … days in a row', 'Selbst steigern nach … Tagen in Folge')}${raw(optional())}
      <input name="levelDays" type="number" min="1" max="365" step="1" inputmode="numeric" value="${levels.days || ''}" placeholder="${t('only by hand', 'nur von Hand')}"></label>`;
}

/** Routine levels live inside "Track an amount", as a small sub-section. */
const routineMilestones = (levels) => html`<fieldset class="field sub-section"><legend>${t('Levels', 'Stufen')}${raw(optional())}</legend>${raw(milestoneBody(levels, true))}</fieldset>`;

export function linkedRoutineOption(entry) {
  const routines = store.data.routines.filter((routine) => routine.measurement);
  const options = routines.map((routine) => html`<option value="${routine.id}"${flag('selected', routine.id === entry?.linkedRoutineId)}>${displayEntry(routine).title + (routine.measurement.unit ? ' (' + routine.measurement.unit + ')' : '')}</option>`).join('');
  const option = optionRow('link', 'routine', t('Progress from a routine', 'Fortschritt aus Routine'), html`
    <select name="linkedRoutineId" aria-label="${t('Routine', 'Routine')}"${flag('disabled', !routines.length || entry?.direction === 'decrease')}>
      <option value="">${routines.length ? t('Enter progress myself', 'Fortschritt selbst eintragen') : t('No routine tracks an amount yet', 'Noch keine Routine erfasst eine Menge')}</option>${raw(options)}
    </select>
    <p class="hint">${t('Every amount you log on the routine is added to this goal, e.g. km run toward 100 km.', 'Jede bei der Routine eingetragene Menge zählt auf dieses Ziel, z. B. gelaufene km auf 100 km.')}</p>`, 'goal-link');
  return entry?.direction === 'decrease' ? option.replace('<details ', '<details hidden ') : option;
}

/** The fitness values a goal can follow: the body weight and every exercise of the training plans. */
function fitnessSources(current, goalId) {
  const exercises = store.data.fitness.plans.flatMap((plan) => plan.days.flatMap((day) => day.exercises));
  // Only one open goal can follow the body weight; the option stays for the goal that already does.
  const weightTaken = current?.type !== 'bodyweight' && Boolean(openWeightGoal(store.data.goals, goalId));
  const sources = [...(weightTaken ? [] : [{ source: { type: 'bodyweight' }, label: t('Body weight', 'Körpergewicht') }]),
    { source: { type: 'steps', metric: 'total' }, label: t('Steps (total)', 'Schritte (Summe)') },
    { source: { type: 'steps', metric: 'best' }, label: t('Steps (best day)', 'Schritte (bester Tag)') },
    ...exercises.map((exercise) => ({ source: { type: 'exercise', id: exercise.id, metric: exercise.weight > 0 ? 'weight' : 'reps' },
      label: exercise.name + ' (' + (exercise.weight > 0 ? t('weight', 'Gewicht') : unitName(exercise.unit)) + ')' }))];
  const same = ({ source }) => source.type === current?.type && source.id === current?.id && (source.type !== 'steps' || source.metric === current?.metric);
  if (current && !sources.some(same)) sources.push({ source: current, label: fitnessSourceLabel(store.data, current) });
  return { sources, same };
}

/** Lets a goal follow the body weight or an exercise from Fitness. */
export function fitnessOption(entry) {
  const { sources, same } = fitnessSources(entry?.fitnessSource, entry?.id);
  const options = sources.map((item) => html`<option value="${JSON.stringify(item.source)}"${flag('selected', same(item))}>${item.label}</option>`).join('');
  return optionRow('fitness', 'dumbbell', t('Progress from Fitness', 'Fortschritt aus Fitness'), html`
    <select name="fitnessSource" aria-label="${t('Fitness value', 'Fitness-Wert')}"><option value="">${t('Enter progress myself', 'Fortschritt selbst eintragen')}</option>${raw(options)}</select>
    <p class="hint">${t('The goal follows every new value of your body weight or an exercise. Choosing one replaces the current value.', 'Das Ziel folgt jedem neuen Wert deines Körpergewichts oder einer Übung. Die Auswahl ersetzt den aktuellen Stand.')}</p>`, 'goal-fitness');
}

/** The values of a goal that follows the body weight are written like every body weight. */
export const goalNumber = (entry) => (value) => entry?.fitnessSource?.type === 'bodyweight' && value != null ? formatWeight(value) : value;

export function goalValueFields(entry) {
  const shown = goalNumber(entry);
  const decreasing = entry?.direction === 'decrease';
  // Always two to a row, in the same places: the value now and where it should go, then the unit and the direction, then the steps of + / −.
  return html`<div class="grid-pair">
      <label class="field">${t('Current value', 'Aktuell')}${raw(decimalInput('progress', shown(entry?.progress ?? 0), ' required'))}</label>
      <label class="field">${t('Target', 'Ziel')}${raw(decimalInput('target', shown(entry ? levelsOf(entry, entry.target).current : 1), ' required'))}</label>
      <label class="field">${t('Unit', 'Einheit')}${raw(optional())}<input name="unit" maxlength="25" placeholder="${t('e.g. km', 'z. B. km')}" value="${entry?.unit ?? ''}"></label>
      <div class="field"><label for="goal-direction">${t('Direction', 'Richtung')}</label>
        <select id="goal-direction" name="direction"><option value="increase">${t('Increase', 'Steigern')}</option>
          <option value="decrease"${flag('selected', decreasing)}>${t('Decrease', 'Senken')}</option></select></div>
      <label class="field" title="${t('How much one tap on + or − changes the value', 'Um wie viel ein Tipp auf + oder − den Wert ändert')}">${t('Step (+ / −)', 'Schritt (+ / −)')}${raw(decimalInput('step', entry?.step ?? 1, ' required'))}</label>
      <label class="field" id="goal-baseline"${raw(decreasing ? '' : ' hidden')}>${t('Starting value', 'Startwert')}${raw(optional())}
        ${raw(decimalInput('startValue', shown(entry?.startValue), decreasing ? '' : ' disabled'))}</label>
    </div>`;
}

/**
 * When a goal runs: start and target date side by side, right below the title. The times are
 * rarely needed and fold away below.
 */
export function goalPeriodFields(entry) {
  const start = entry ? entry.start ?? '' : store.data.today;
  return dateFields({
    title: t('Start and target date', 'Start und Zieldatum'), names: ['start', 'date'], start, end: entry?.date ?? '',
    sides: [{ label: t('Start', 'Start'), empty: t('No start', 'Ohne Start') }, { label: t('Target date', 'Zieldatum'), empty: t('No target date', 'Ohne Zieldatum') }]
  });
}

export function goalTimesOption(entry) {
  return optionRow('goaltimes', 'clock', t('Times', 'Uhrzeiten'), html`<div class="grid-pair">
      <label class="field">${t('Start time', 'Startzeit')}${raw(optional())}<input name="startTime" type="time" value="${entry?.startTime ?? ''}"${flag('disabled', !(entry ? entry.start : store.data.today))}></label>
      <label class="field">${t('Target time', 'Zielzeit')}${raw(optional())}<input name="dueTime" type="time" value="${entry?.dueTime ?? ''}"${flag('disabled', !entry?.date)}></label>
    </div>`);
}

/** "Track an amount" of a routine: its target is the level that applies now, the other levels below it. */
export function routineMeasurement(entry) {
  const levels = levelsOf(entry, (entry?.measurement?.target ?? 1000) / 1000);
  const measurement = entry?.measurement && { ...entry.measurement, target: levels.current * 1000 };
  return measurementOption(measurement, routineMilestones(levels), followStepsField(entry));
}
