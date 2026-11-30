/** Shared dialog behaviour, confirmation dialog and toast notifications. */
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { change, store } from './store.mjs';

const toast = document.querySelector('#toast');
const confirmation = document.querySelector('#confirmation');
let toastTimer;

export function notify(message, tone = 'info', duration = 4200) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.dataset.tone = tone;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, duration);
}

/** Asks for confirmation, then sends `command`. */
export function confirmAction({ command, title, text, confirmLabel, closeAfter, done }) {
  confirmation.querySelector('#confirm-title').textContent = title;
  confirmation.querySelector('#confirm-text').textContent = text;
  const errorText = confirmation.querySelector('#confirm-error');
  const button = confirmation.querySelector('#confirm-action');
  errorText.hidden = true;
  button.textContent = confirmLabel ?? t('Remove', 'Entfernen');
  button.disabled = false;
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (await change(command)) {
        confirmation.close();
        closeAfter?.close();
        if (done) notify(done);
      }
    } catch (error) {
      errorText.textContent = error.message;
      errorText.hidden = false;
    } finally {
      button.disabled = false;
    }
  };
  confirmation.showModal();
}

/** Close buttons, and keep dialogs open while a change is being saved. */
export function setupDialogs() {
  for (const button of document.querySelectorAll('[data-close]')) {
    if (button.classList.contains('icon-button')) button.innerHTML = icon('close');
    button.addEventListener('click', () => { if (!store.pending) button.closest('dialog').close(); });
  }
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('cancel', (event) => { if (store.pending) event.preventDefault(); });
    // Close when clicking the backdrop.
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog && !store.pending) dialog.close();
    });
  }
}

const EDITABLE = 'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea, select';

/** True while the user types or picks a value in a field inside `container` (device preference controls excluded). */
export function isEditing(container) {
  const active = document.activeElement;
  return Boolean(active && container.contains(active) && active.matches(EDITABLE) && !active.dataset.preference);
}

const TEXT_FIELDS = 'input[name]:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]), textarea[name]';
const fieldKey = (field) => (field.form?.id ?? '') + '|' + field.name;

/** Renders, then puts back text the user typed but has not saved yet. */
function renderKeepingInput(container, render) {
  const drafts = new Map([...container.querySelectorAll(TEXT_FIELDS)]
    .filter((field) => field.value !== field.defaultValue && !field.dataset.preference)
    .map((field) => [fieldKey(field), field.value]));
  render();
  for (const field of container.querySelectorAll(TEXT_FIELDS)) {
    if (drafts.has(fieldKey(field))) field.value = drafts.get(fieldKey(field));
  }
}

/**
 * Wraps a render function so it never replaces a field while the user is using it.
 * An update that arrives while typing waits until focus leaves `container`;
 * unsaved text is carried over into the re-rendered fields.
 */
export function deferWhileEditing(container, render) {
  let pending = false;
  container.addEventListener('focusout', (event) => {
    if (!pending || container.contains(event.relatedTarget)) return;
    setTimeout(() => {
      if (pending && !container.contains(document.activeElement)) {
        pending = false;
        renderKeepingInput(container, render);
      }
    }, 0);
  });
  return () => {
    if (isEditing(container)) {
      pending = true;
      return;
    }
    pending = false;
    renderKeepingInput(container, render);
  };
}
