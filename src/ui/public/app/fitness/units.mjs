/** The names of what a set of an exercise counts. */
import { t } from '../core/i18n.mjs';

/** For a label: "Minutes". */
export const unitName = (unit) => ({ reps: t('Repetitions', 'Wiederholungen'), seconds: t('Seconds', 'Sekunden'), minutes: t('Minutes', 'Minuten'), meters: t('Meters', 'Meter') })[unit];
/** Behind a number: "45 min". */
export const unitSign = (unit) => ({ reps: t('reps', 'Wdh.'), seconds: t('s', 's'), minutes: t('min', 'Min.'), meters: 'm' })[unit];
