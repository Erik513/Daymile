/** A user-facing validation or conflict error with an English and German message and an HTTP status. */
export class PlannerError extends Error {
  name = 'PlannerError';

  constructor(message, germanMessage, status = 400) {
    super(message);
    this.germanMessage = germanMessage;
    this.status = status;
  }
}

export const notFound = (english, german) => new PlannerError(english, german, 404);
export const conflict = (english, german) => new PlannerError(english, german, 409);

/** The error for an entry another device (or tab) already removed. */
export const entryGone = () => notFound('This entry has already been removed.', 'Dieser Eintrag wurde bereits entfernt.');

/** The error for a command that does not fit the data at all. */
export const invalid = () => new PlannerError('Invalid change.', 'Ungültige Änderung.');
