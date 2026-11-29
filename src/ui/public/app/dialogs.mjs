/** Shared dialog behaviour, confirmation dialog and toast notifications. */
import { t } from './i18n.mjs';
import { icon } from './icons.mjs';
import { change, store } from './store.mjs';

const toast = document.querySelector('#toast');
const confirmation = document.querySelector('#confirmation');
let toastTimer;

export function notify(message, tone = 'info') {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.dataset.tone = tone;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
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
