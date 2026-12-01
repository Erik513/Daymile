/** Exports the fitness data: a table (CSV) that Daymile can import again, and everything as JSON. */
import { loggedDates, marksOf } from './fitness.mjs';

export const CSV_HEADER = ['Datum', 'Gewicht', 'Trainiert', 'Alkohol', 'Krank'];

/**
 * One line per day with a weight or a mark: `Datum;Gewicht;Trainiert;Alkohol;Krank`, marks as x (one x per training).
 * `decimal` is the decimal separator of the weights (',' for German spreadsheets).
 */
export function fitnessCsv(fitness, decimal = ',') {
  const lines = [CSV_HEADER.join(';')];
  for (const date of loggedDates(fitness)) {
    const marks = marksOf(fitness, date);
    const weight = fitness.weights?.[date];
    if (weight === undefined && !marks.trained && !marks.alcohol && !marks.sick) continue;
    lines.push([date, weight === undefined ? '' : String(weight).replace('.', decimal), 'x'.repeat(marks.trained), marks.alcohol ? 'x' : '', marks.sick ? 'x' : ''].join(';'));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** Everything of the fitness area (weights, marks, trainings, plans) with the day it was exported. */
export const fitnessJson = (fitness, today) => JSON.stringify({ app: 'Daymile', type: 'fitness', exportedOn: today, fitness }, null, 2);
