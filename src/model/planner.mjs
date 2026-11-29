const dayInMs = 86_400_000;
const defaultDayStart = '00:00';
const defaultDueSoon = 25;
const maxTaskRetentionDays = 3650;
export const maxMilestones = 12;
const quantityScale = 1000;
const maxQuantity = 100_000 * quantityScale;
const plannerClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const collections = { task: 'tasks', routine: 'routines', goal: 'goals' };

export class PlannerError extends Error {
  constructor(message, germanMessage, status = 400) {
    super(message);
    this.germanMessage = germanMessage;
    this.status = status;
  }
}

function dayNumber(date) {
  return Math.floor(Date.parse(date + 'T00:00:00Z') / dayInMs);
}

function addDays(date, days) {
  return new Date((dayNumber(date) + days) * dayInMs).toISOString().slice(0, 10);
}

function localClock(now) {
  const parts = Object.fromEntries(plannerClock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: [parts.year, parts.month, parts.day].join('-'), time: parts.hour + ':' + parts.minute };
}

function wallMinute(instant) {
  const { date, time } = localClock(new Date(instant));
  return Date.parse(date + 'T' + time + ':00Z');
}

function clockInstant(date, time) {
  const wallStart = Date.parse(date + 'T' + time + ':00Z');
  const before = wallStart - dayInMs / 2;
  const after = wallStart + dayInMs / 2;
  const beforeOffset = wallMinute(before) - before;
  const afterOffset = wallMinute(after) - after;
  let start = wallStart - beforeOffset;
  // Use the first occurrence at a repeated time. During a gap, shift the
  // cutoff forward by the size of the gap if neither offset maps to it.
  if (beforeOffset !== afterOffset && wallMinute(start) !== wallStart) {
    const other = wallStart - afterOffset;
    if (wallMinute(other) === wallStart) start = other;
  }
  return start;
}

function plannerToday(now, dayStart = defaultDayStart) {
  const { date } = localClock(now);
  if (dayStart === defaultDayStart) return date;
  return now.getTime() < clockInstant(date, dayStart) ? addDays(date, -1) : date;
}

function timeInPlannerDay(date, time, dayStart) {
  return clockInstant(time < dayStart ? addDays(date, 1) : date, time);
}

function dueInstant(date, time, dayStart) {
  return time ? timeInPlannerDay(date, time, dayStart) : clockInstant(addDays(date, 1), dayStart);
}

function statusForWindow(now, start, end, dueSoon) {
  const remaining = end - now;
  if (remaining <= 0) return 'overdue';
  return remaining * 100 <= (end - start) * dueSoon ? 'dueSoon' : 'open';
}

function datedStatus(entry, done, now, dayStart, dueSoon) {
  if (done) return 'done';
  if (!entry.date) return 'open';
  const start = timeInPlannerDay(entry.start || entry.date, entry.startTime || dayStart, dayStart);
  return statusForWindow(now, start, dueInstant(entry.date, entry.dueTime, dayStart), dueSoon);
}

function routineStatus(routine, schedule, now, dayStart, dueSoon) {
  if (schedule.ended) return routineSchedule(routine, schedule.endedOn ?? routine.end).done ? 'done' : 'overdue';
  if (schedule.done) return 'done';
  if (!schedule.current) return 'open';
  const time = routine.dueTime === dayStart ? '' : routine.dueTime;
  return statusForWindow(now, clockInstant(schedule.current, dayStart), dueInstant(schedule.dueOn, time, dayStart), dueSoon);
}

function goalValueReached(goal, target = goal.target) {
  return goal.direction === 'decrease' ? goal.progress <= target : goal.progress >= target;
}

function goalReached(goal) {
  return goalValueReached(goal) && (goal.milestones ?? []).every((milestone) => milestone.reachedOn);
}

function milestoneProgress(milestones, current, previous, keepReachedForOccurrence = false) {
  const index = milestones?.findIndex(({ reachedOn }) => !reachedOn || (keepReachedForOccurrence && reachedOn === current)) ?? -1;
  if (index < 0) return null;
  const { lastQualifiedOn, streak } = milestones[index];
  const recent = lastQualifiedOn === current || lastQualifiedOn === previous;
  return { index, streak: recent ? streak : 0 };
}

function recordMilestone(milestone, current, previous, streak, reached) {
  if (milestone.reachedOn) return;
  if (!reached) {
    if (milestone.lastQualifiedOn === current) {
      milestone.streak--;
      milestone.lastQualifiedOn = milestone.streak ? previous : null;
    }
    return;
  }
  if (milestone.lastQualifiedOn === current) return;
  milestone.streak = streak + 1;
  milestone.lastQualifiedOn = current;
  if (milestone.streak === milestone.days) milestone.reachedOn = current;
}

function activeGoalMilestone(goal, today) {
  return goal.milestones?.length ? milestoneProgress(goal.milestones, today, addDays(today, -1)) : null;
}

function recordGoalMilestone(goal, today) {
  const active = activeGoalMilestone(goal, today);
  if (!active) return;
  const milestone = goal.milestones[active.index];
  recordMilestone(milestone, today, addDays(today, -1), active.streak, goalValueReached(goal, milestone.target));
}

function goalRatio(goal, reached) {
  if (reached) return 1;
  if (goal.direction !== 'decrease') return Math.min(1, goal.progress / goal.target);
  const range = goal.startValue - goal.target;
  return range > 0 ? Math.max(0, (goal.startValue - goal.progress) / range) : 0;
}

function fieldText(value, max, [english, german], required = false) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new PlannerError(
      english + ' must contain ' + (required ? '1 to ' : 'at most ') + max + ' characters.',
      german + ' darf ' + (required ? '1 bis ' : 'höchstens ') + max + ' Zeichen haben.');
  }
  return value.trim();
}

function fieldDate(value, [english, german], required = false) {
  if (value === '' && !required) return '';
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(dayNumber(value)) || addDays(value, 0) !== value) {
    throw new PlannerError(english + ' is invalid.', german + ' ist ungültig.');
  }
  return value;
}

function fieldTime(value, [english, german], required = false) {
  if (value === '' && !required) return '';
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new PlannerError(english + ' is invalid.', german + ' ist ungültig.');
  }
  return value;
}

function fieldNumber(value, min, max, [english, german]) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new PlannerError(english + ' must be between ' + min + ' and ' + max + '.',
      german + ' muss zwischen ' + min + ' und ' + max + ' liegen.');
  }
  return value;
}

function fieldQuantity(value, [english, german], minimum = 1) {
  const scaled = typeof value === 'number' ? Math.round(value * quantityScale) : NaN;
  if (!Number.isInteger(scaled) || scaled < minimum || scaled > maxQuantity || scaled / quantityScale !== value) {
    const englishMin = minimum === 0 ? '0' : '0.001';
    const germanMin = minimum === 0 ? '0' : '0,001';
    throw new PlannerError(english + ' must be between ' + englishMin + ' and 100,000, with up to three decimal places.',
      german + ' muss zwischen ' + germanMin + ' und 100.000 liegen und darf bis zu drei Nachkommastellen haben.');
  }
  return scaled;
}

function nearestWeekday(weekdays, date, direction = 1) {
  const weekday = (((dayNumber(date) + 3) % 7) + 7) % 7 + 1;
  const offset = Math.min(...weekdays.map((day) => (7 + (day - weekday) * direction) % 7));
  return addDays(date, offset * direction);
}

function waitingForRoutine(next) {
  return { current: null, next, done: false, completedOn: null };
}

function routineIntervalDays(routine) {
  return routine.every * (routine.unit === 'weeks' ? 7 : 1);
}

function previousRoutineOccurrence(routine, current) {
  return routine.weekdays?.length ? nearestWeekday(routine.weekdays, addDays(current, -1), -1) :
    addDays(current, -routineIntervalDays(routine));
}

function activeRoutineMilestone(routine, current) {
  return routine.milestones?.length ?
    milestoneProgress(routine.milestones, current, previousRoutineOccurrence(routine, current), true) : null;
}

function routineTarget(routine, active) {
  return active ? Math.round(routine.milestones[active.index].target * quantityScale) : routine.measurement.target;
}

function activeOccurrence(routine, current, next) {
  const done = routine.lastDone === current;
  const following = routine.end && next > routine.end ? null : next;
  const schedule = {
    current, next: following,
    dueOn: routine.weekdays?.length ? current : following ? addDays(following, -1) : routine.end,
    done,
    completedOn: done ? (routine.completedOn ?? routine.lastDone) : null
  };
  if (routine.measurement) {
    schedule.amount = routine.measurement.occurrence === current ? routine.measurement.amount : 0;
    if (routine.milestones?.length) {
      schedule.activeMilestone = activeRoutineMilestone(routine, current);
      schedule.target = routineTarget(routine, schedule.activeMilestone);
    }
  }
  return schedule;
}

function routineSchedule(routine, today) {
  if (routine.weekdays?.length) {
    const last = routine.end && nearestWeekday(routine.weekdays, routine.end, -1);
    if (last && today > last) return { ...waitingForRoutine(null), ended: true, endedOn: last };
    const selected = nearestWeekday(routine.weekdays, today < routine.start ? routine.start : today);
    if (selected !== today) return waitingForRoutine(selected);
    return activeOccurrence(routine, today, nearestWeekday(routine.weekdays, addDays(today, 1)));
  }
  if (routine.end && today > routine.end) return { ...waitingForRoutine(null), ended: true };
  const daysSinceStart = dayNumber(today) - dayNumber(routine.start);
  if (daysSinceStart < 0) return waitingForRoutine(routine.start);
  const step = routineIntervalDays(routine);
  const current = addDays(routine.start, Math.floor(daysSinceStart / step) * step);
  return activeOccurrence(routine, current, addDays(current, step));
}

function fieldWeekdays(value) {
  if (value === null) return null;
  if (!Array.isArray(value) || !value.length || value.length > 7 ||
    value.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    throw new PlannerError('Choose at least one valid weekday.', 'Wähle mindestens einen gültigen Wochentag.');
  }
  return [...new Set(value)].sort((a, b) => a - b);
}

function examples(today) {
  const sample = (fields) => ({ id: crypto.randomUUID(), sample: true, ...fields });
  const task = (title, date, notes, completedOn = null) => sample({ title, date, notes, completedOn });
  const routine = (title, start, every, unit, lastDone = null) => sample({
    title, start, every, unit, notes: '', lastDone
  });
  return {
    categories: [],
    tasks: [
      task('Wochenplanung vorbereiten', today, 'Termine und Prioritäten durchgehen'),
      task('Rechnung prüfen', today, ''),
      task('Ideen für Dezember sammeln', today, ''),
      task('Schreibtisch aufräumen', today, '', today),
      task('Termin beim Fahrradservice vereinbaren', addDays(today, 2), '')
    ],
    routines: [
      routine('10 Minuten lesen', today, 1, 'days', today),
      routine('Spazieren gehen', today, 1, 'days'),
      routine('Pflanzen gießen', today, 2, 'weeks'),
      routine('Wochenrückblick schreiben', addDays(today, 3), 1, 'weeks')
    ],
    goals: [
      sample({ title: '12 Bücher lesen', notes: '', date: '', target: 12, progress: 5, unit: 'Bücher' }),
      sample({ title: '100 km spazieren', notes: '', date: '', target: 100, progress: 32, unit: 'km' })
    ]
  };
}

function snapshot(workspace, now) {
  const { dayStart = defaultDayStart, dueSoon = defaultDueSoon, taskRetentionDays = 0,
    categories = [], tasks, routines, goals } = workspace.content;
  const today = plannerToday(now, dayStart);
  const instant = now.getTime();
  return {
    revision: workspace.revision,
    today,
    dayStart,
    dueSoon,
    taskRetentionDays,
    categories,
    tasks: tasks.map((task) => ({ ...task, status: datedStatus(task, task.completedOn, instant, dayStart, dueSoon) })),
    routines: routines.map((routine) => {
      const schedule = routineSchedule(routine, today);
      return { ...routine, schedule, status: routineStatus(routine, schedule, instant, dayStart, dueSoon) };
    }),
    goals: goals.map((goal) => {
      const reached = goalReached(goal);
      return { ...goal, activeMilestone: activeGoalMilestone(goal, today), ratio: goalRatio(goal, reached),
        status: datedStatus(goal, reached, instant, dayStart, dueSoon) };
    })
  };
}

function updateRoutineCompletion(routine, schedule, today) {
  if (routine.measurement.occurrence !== schedule.current || !schedule.current) return;
  const active = activeRoutineMilestone(routine, schedule.current);
  const reached = routine.measurement.amount >= routineTarget(routine, active);
  if (active) {
    recordMilestone(routine.milestones[active.index], schedule.current, previousRoutineOccurrence(routine, schedule.current),
      active.streak, reached);
  }
  if (reached) {
    routine.lastDone = schedule.current;
    routine.completedOn = schedule.completedOn ?? today;
  } else if (schedule.done) {
    routine.lastDone = null;
    routine.completedOn = null;
  }
}

function measurementConfig(input, previous) {
  const supplied = Object.hasOwn(input, 'measurement');
  const requested = input.measurement;
  if ((!supplied && !previous) || requested === null) return null;
  if (supplied && (!requested || typeof requested !== 'object')) {
    throw new PlannerError('Enter the measurement settings.', 'Gib die Einstellungen zur Mengenerfassung ein.');
  }
  return supplied ? {
    target: fieldQuantity(requested.target, ['The target amount', 'Die Zielmenge']),
    step: fieldQuantity(requested.step, ['The step size', 'Die Schrittgröße']),
    unit: fieldText(requested.unit ?? '', 25, ['The unit', 'Die Einheit'])
  } : { target: previous.target, step: previous.step, unit: previous.unit };
}

function updateTaskCompletion(task, today) {
  task.completedOn = task.measurement.amount >= task.measurement.target ? (task.completedOn ?? today) : null;
}

function configureTaskMeasurement(task, input, entry, today) {
  const previous = entry?.measurement;
  const config = measurementConfig(input, previous);
  if (!config) return;
  task.measurement = { ...config, amount: previous?.amount ?? (task.completedOn ? config.target : 0) };
  updateTaskCompletion(task, today);
}

function configureRoutineMeasurement(routine, input, entry, sameSchedule, today) {
  const previous = entry?.measurement;
  const config = measurementConfig(input, previous);
  if (!config) return;
  const milestones = configureMilestones(input, entry, { direction: 'increase', target: config.target / quantityScale },
    sameSchedule);
  if (milestones.length) routine.milestones = milestones;
  const schedule = routineSchedule(routine, today);
  const retained = sameSchedule ? previous : null;
  routine.measurement = {
    ...config,
    occurrence: retained?.occurrence ?? (schedule.done ? schedule.current : null),
    amount: retained?.amount ?? (schedule.done ? config.target : 0)
  };
  updateRoutineCompletion(routine, schedule, today);
}

function adjustedAmount(current, command) {
  if (command.direction !== 1 && command.direction !== -1) {
    throw new PlannerError('Choose whether to add or subtract.', 'Wähle, ob du die Menge hinzufügen oder abziehen willst.');
  }
  const amount = fieldQuantity(command.amount, ['The amount', 'Die Menge']);
  return Math.min(maxQuantity, Math.max(0, current + amount * command.direction));
}

function enteredValue(input, entry, key) {
  return Object.hasOwn(input, key) ? input[key] : (entry?.[key] ?? '');
}

function saveDates(input, entry, dayStart, dateLabel) {
  const date = fieldDate(input.date, dateLabel);
  const start = fieldDate(enteredValue(input, entry, 'start'), ['The start date', 'Das Startdatum']);
  const startTime = start ? fieldTime(enteredValue(input, entry, 'startTime'), ['The start time', 'Die Startzeit']) : '';
  const dueTime = date ? fieldTime(enteredValue(input, entry, 'dueTime'), ['The due time', 'Die Fälligkeitszeit']) : '';
  if (start && date && (start > date ||
    timeInPlannerDay(start, startTime || dayStart, dayStart) >= dueInstant(date, dueTime, dayStart))) {
    throw new PlannerError('The deadline must be after the start.', 'Die Fälligkeit muss nach dem Start liegen.');
  }
  return { date, start, startTime, dueTime };
}

function configureMilestones(input, entry, goal, keepProgress) {
  const previous = entry?.milestones ?? [];
  const configured = Object.hasOwn(input, 'milestones') ? input.milestones : previous;
  if (!Array.isArray(configured) || configured.length > maxMilestones) {
    throw new PlannerError('You can add up to ' + maxMilestones + ' milestones.',
      'Du kannst bis zu ' + maxMilestones + ' Zwischenziele eintragen.');
  }
  const decreasing = goal.direction === 'decrease';
  let lastTarget = decreasing ? goal.startValue : 0;
  let preserve = keepProgress;
  return configured.map((item, index) => {
    const target = fieldQuantity(item?.target, ['The milestone value', 'Der Wert des Zwischenziels'], 0) / quantityScale;
    const days = fieldNumber(item?.days ?? 1, 1, 365,
      ['The number of consecutive completions', 'Die Anzahl aufeinanderfolgender Erledigungen']);
    if (decreasing ? target >= lastTarget || target <= goal.target : target <= lastTarget || target >= goal.target) {
      throw new PlannerError('Milestone values must move in order toward the final target.',
        'Die Werte der Zwischenziele müssen der Reihe nach zum Zielwert führen.');
    }
    lastTarget = target;
    const existing = previous[index];
    preserve = preserve && existing?.target === target && existing.days === days;
    return preserve ? { ...existing } : { target, days, streak: 0, lastQualifiedOn: null, reachedOn: null };
  });
}

function goalFields(input, entry, today) {
  const direction = Object.hasOwn(input, 'direction') ? input.direction : (entry?.direction ?? 'increase');
  if (direction !== 'increase' && direction !== 'decrease') {
    throw new PlannerError('Choose whether to increase or decrease the value.', 'Wähle, ob du den Wert steigern oder senken willst.');
  }
  const target = fieldQuantity(input.target, ['The target', 'Der Zielwert'], direction === 'decrease' ? 0 : 1) / quantityScale;
  const progress = fieldQuantity(input.progress, ['The current value', 'Der aktuelle Stand'], 0) / quantityScale;
  const stepValue = enteredValue(input, entry, 'step');
  const step = stepValue === '' ? 1 : fieldQuantity(stepValue, ['The step size', 'Die Schrittgröße']) / quantityScale;
  const fields = { direction, target, progress, step, unit: fieldText(input.unit ?? '', 25, ['The unit', 'Die Einheit']) };
  if (direction === 'decrease') {
    const value = enteredValue(input, entry, 'startValue');
    fields.startValue = value === '' ? (entry?.startValue ?? progress) :
      fieldQuantity(value, ['The starting value', 'Der Startwert'], 0) / quantityScale;
    if (fields.startValue < target) {
      throw new PlannerError('The starting value must be at least as high as the target.',
        'Der Startwert muss mindestens so hoch wie der Zielwert sein.');
    }
  }
  fields.milestones = configureMilestones(input, entry, fields, (entry?.direction ?? 'increase') === fields.direction);
  if (!entry || progress !== entry.progress) recordGoalMilestone(fields, today);
  return fields;
}

function saveFields(kind, input, entry, today, dayStart) {
  const common = {
    id: entry?.id ?? crypto.randomUUID(),
    title: fieldText(input.title, 110, ['The title', 'Der Titel'], true),
    notes: fieldText(input.notes ?? '', 1000, ['The note', 'Die Notiz'])
  };
  if (kind === 'task') {
    const task = { ...common, ...saveDates(input, entry, dayStart, ['The due date', 'Das Fälligkeitsdatum']),
      completedOn: entry?.completedOn ?? null };
    configureTaskMeasurement(task, input, entry, today);
    return task;
  }
  if (kind === 'routine') {
    const weekdays = fieldWeekdays(Object.hasOwn(input, 'weekdays') ? input.weekdays : (entry?.weekdays ?? null));
    const every = weekdays ? 1 : fieldNumber(input.every === '' || input.every === undefined ? 1 : input.every,
      1, 365, ['The interval', 'Das Intervall']);
    const unit = weekdays ? 'days' : input.unit;
    if (!['days', 'weeks'].includes(unit)) {
      throw new PlannerError('Choose days or weeks for the interval.', 'Wähle Tage oder Wochen als Intervall.');
    }
    const start = fieldDate(input.start, ['The start date', 'Das Startdatum'], true);
    const dueTime = fieldTime(enteredValue(input, entry, 'dueTime'), ['The due time', 'Die Fälligkeitszeit']);
    const end = fieldDate(Object.hasOwn(input, 'end') ? input.end : (entry?.end ?? ''),
      ['The end date', 'Das Enddatum']);
    if (end && end < start) {
      throw new PlannerError('The end date must be on or after the start date.',
        'Das Enddatum muss am oder nach dem Startdatum liegen.');
    }
    if (weekdays && end && nearestWeekday(weekdays, start) > end) {
      throw new PlannerError('There are no selected weekdays between the start and end dates.',
        'Zwischen Start und Ende liegt keiner der ausgewählten Wochentage.');
    }
    const sameSchedule = entry?.every === every && entry.unit === unit && entry.start === start &&
      (entry.weekdays ?? []).join(',') === (weekdays ?? []).join(',');
    const routine = {
      ...common, every, unit, weekdays, start, end, dueTime,
      lastDone: sameSchedule ? entry.lastDone : null,
      completedOn: sameSchedule ? entry.completedOn : null
    };
    configureRoutineMeasurement(routine, input, entry, sameSchedule, today);
    return routine;
  }
  return {
    ...common,
    ...saveDates(input, entry, dayStart, ['The target date', 'Das Zieldatum']),
    ...goalFields(input, entry, today)
  };
}

function keepExampleText(entry) {
  if (entry.sample) {
    entry.sampleCopy = true;
    delete entry.sample;
  }
}

function missingCategory() {
  return new PlannerError('This category no longer exists.', 'Diese Kategorie gibt es nicht mehr.', 404);
}

function categoryName(value) {
  return fieldText(value, 48, ['The category name', 'Der Kategoriename'], true).normalize('NFC');
}

function matchingCategory(categories, name) {
  return categories.find((category) => category.name.toLowerCase() === name.toLowerCase());
}

function addCategory(categories, name) {
  if (categories.length >= 100) {
    throw new PlannerError('You can create up to 100 categories.', 'Du kannst bis zu 100 Kategorien anlegen.');
  }
  const category = { id: crypto.randomUUID(), name };
  categories.push(category);
  return category;
}

function categoryForEntry(categories, input, entry) {
  if (Object.hasOwn(input, 'newCategoryName')) {
    const name = categoryName(input.newCategoryName);
    return (matchingCategory(categories, name) ?? addCategory(categories, name)).id;
  }
  const id = Object.hasOwn(input, 'categoryId') ? input.categoryId : entry?.categoryId ?? '';
  if (id !== '' && !categories.some((category) => category.id === id)) throw missingCategory();
  return id;
}

function applyCategoryChange(state, command) {
  const { categories } = state;
  const category = categories.find(({ id }) => id === command.id);
  if (command.action === 'deleteCategory') {
    if (!category) throw missingCategory();
    categories.splice(categories.indexOf(category), 1);
    for (const collection of Object.values(collections)) {
      for (const entry of state[collection]) {
        if (entry.categoryId === category.id) delete entry.categoryId;
      }
    }
    return;
  }
  if (command.id && !category) throw missingCategory();
  const name = categoryName(command.name);
  const existing = matchingCategory(categories, name);
  if (existing && existing !== category) {
    throw new PlannerError('A category with that name already exists.',
      'Eine Kategorie mit diesem Namen gibt es bereits.', 409);
  }
  if (category) category.name = name;
  else addCategory(categories, name);
}

function removeExpiredTasks(state, today) {
  const days = state.taskRetentionDays;
  if (!Number.isInteger(days) || days < 1 || days > maxTaskRetentionDays) return false;
  const cutoff = addDays(today, -days);
  const remaining = state.tasks.filter(({ completedOn }) => !completedOn || completedOn > cutoff);
  if (remaining.length === state.tasks.length) return false;
  state.tasks = remaining;
  return true;
}

function applyChange(state, command, today) {
  if (!command || typeof command !== 'object') throw new PlannerError('Invalid change.', 'Ungültige Änderung.');
  if (command.action === 'saveDayStart') {
    state.dayStart = fieldTime(command.dayStart, ['The day start', 'Die Uhrzeit für den Tageswechsel'], true);
    return;
  }
  if (command.action === 'saveDueSoon') {
    state.dueSoon = fieldNumber(command.dueSoon, 1, 99, ['The remaining-time threshold', 'Der Schwellenwert für die Restzeit']);
    return;
  }
  if (command.action === 'saveTaskRetention') {
    state.taskRetentionDays = fieldNumber(command.taskRetentionDays, 0, maxTaskRetentionDays,
      ['The retention period', 'Die Aufbewahrungsdauer']);
    removeExpiredTasks(state, today);
    return;
  }
  state.categories ??= [];
  if (command.action === 'saveCategory' || command.action === 'deleteCategory') {
    applyCategoryChange(state, command);
    return;
  }
  if (command.action === 'clearExamples') {
    for (const collection of Object.values(collections)) {
      state[collection] = state[collection].filter((entry) => !entry.sample);
    }
    return;
  }
  const collection = Object.hasOwn(collections, command.kind) && collections[command.kind];
  if (!collection) throw new PlannerError('Invalid entry type.', 'Ungültiger Eintragstyp.');
  const entries = state[collection];
  const index = entries.findIndex((entry) => entry.id === command.id);
  const entry = entries[index];
  if (!entry && (command.id || command.action !== 'save')) {
    throw new PlannerError('This entry has already been removed.', 'Dieser Eintrag wurde bereits entfernt.', 404);
  }
  if (command.action === 'save') {
    if (!entry && entries.length >= 100) {
      throw new PlannerError('Each entry type is limited to 100 entries.', 'Pro Eintragstyp sind bis zu 100 Einträge möglich.');
    }
    if (!command.fields || typeof command.fields !== 'object') {
      throw new PlannerError('The entry details are missing.', 'Die Angaben fehlen.');
    }
    const next = saveFields(command.kind, command.fields, entry, today, state.dayStart ?? defaultDayStart);
    const categoryId = categoryForEntry(state.categories, command.fields, entry);
    if (categoryId) next.categoryId = categoryId;
    if (entry) entries[index] = next;
    else entries.push(next);
    return;
  }
  if (command.action === 'delete') {
    entries.splice(index, 1);
    return;
  }
  if (command.action === 'adjustTask' && command.kind === 'task') {
    if (!entry.measurement) {
      throw new PlannerError('This task changed. Open its progress again.',
        'Diese Aufgabe wurde geändert. Öffne ihren Fortschritt erneut.', 409);
    }
    entry.measurement.amount = adjustedAmount(entry.measurement.amount, command);
    updateTaskCompletion(entry, today);
    keepExampleText(entry);
    return;
  }
  if (command.action === 'adjustRoutine' && command.kind === 'routine') {
    const schedule = routineSchedule(entry, today);
    if (!entry.measurement || !schedule.current || schedule.current !== command.occurrence) {
      throw new PlannerError('This routine changed. Open its progress again.',
        'Diese Routine wurde geändert. Öffne ihren Fortschritt erneut.', 409);
    }
    entry.measurement.occurrence = schedule.current;
    entry.measurement.amount = adjustedAmount(schedule.amount, command);
    updateRoutineCompletion(entry, schedule, today);
    keepExampleText(entry);
    return;
  }
  if (command.action === 'complete' && typeof command.done === 'boolean') {
    if (entry.measurement) {
      throw new PlannerError('Use the progress controls for this entry.', 'Nutze für diesen Eintrag die Fortschrittsanzeige.', 409);
    }
    if (command.kind === 'task') {
      entry.completedOn = command.done ? (entry.completedOn ?? today) : null;
      keepExampleText(entry);
      return;
    }
    if (command.kind === 'routine') {
      const schedule = routineSchedule(entry, today);
      if (!schedule.current || schedule.current !== command.occurrence) {
        throw new PlannerError('The due date changed. Please try again.',
          'Die Fälligkeit hat sich geändert. Bitte versuche es erneut.', 409);
      }
      entry.lastDone = command.done ? schedule.current : null;
      entry.completedOn = command.done ? (schedule.completedOn ?? today) : null;
      keepExampleText(entry);
      return;
    }
  }
  if (command.action === 'increment' && command.kind === 'goal') {
    if (entry.direction !== 'decrease' && entry.progress < entry.target) {
      entry.progress = Math.min(entry.target, (Math.round(entry.progress * quantityScale) + quantityScale) / quantityScale);
    }
    recordGoalMilestone(entry, today);
    keepExampleText(entry);
    return;
  }
  if (command.action === 'adjustGoal' && command.kind === 'goal') {
    const current = Math.round(entry.progress * quantityScale);
    entry.progress = adjustedAmount(current, { direction: command.direction, amount: entry.step ?? 1 }) / quantityScale;
    recordGoalMilestone(entry, today);
    keepExampleText(entry);
    return;
  }
  if (command.action === 'setGoalProgress' && command.kind === 'goal') {
    entry.progress = fieldQuantity(command.progress, ['The current value', 'Der aktuelle Stand'], 0) / quantityScale;
    recordGoalMilestone(entry, today);
    keepExampleText(entry);
    return;
  }
  throw new PlannerError('Invalid change.', 'Ungültige Änderung.');
}

export function plannerService(repository, now = () => new Date()) {
  async function load(userId, instant) {
    const workspace = await repository.find(userId);
    if (workspace) return workspace;
    await repository.create(userId, examples(plannerToday(instant)));
    return repository.find(userId);
  }
  return {
    async read(userId) {
      const instant = now();
      return snapshot(await load(userId, instant), instant);
    },
    async pruneCompletedTasks(userId) {
      const instant = now();
      for (let attempt = 0; attempt < 5; attempt++) {
        const workspace = await repository.find(userId);
        if (!workspace || !removeExpiredTasks(workspace.content, plannerToday(instant, workspace.content.dayStart))) return;
        if (await repository.update(userId, workspace.revision, workspace.content)) return;
      }
    },
    async change(userId, command) {
      const instant = now();
      for (let attempt = 0; attempt < 5; attempt++) {
        const workspace = await load(userId, instant);
        const today = plannerToday(instant, workspace.content.dayStart);
        applyChange(workspace.content, command, today);
        if (await repository.update(userId, workspace.revision, workspace.content)) {
          workspace.revision++;
          return snapshot(workspace, instant);
        }
      }
      throw new PlannerError('Your workspace was updated at the same time. Please try again.',
        'Der Arbeitsbereich wurde gleichzeitig geändert. Bitte versuche es erneut.', 409);
    }
  };
}
