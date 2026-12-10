/** The training plans in their own view, opened from the Fitness page. */
import { plansBody } from './fitness.mjs';
import { t } from '../core/i18n.mjs';
import { store } from '../core/store.mjs';

const dialog = document.querySelector('#plans-view');
const body = dialog.querySelector('#plans-view-body');

function render() {
  if (!store.data) return;
  const scrollTop = body.scrollTop;
  body.innerHTML = plansBody(store.data);
  body.scrollTop = scrollTop;
}

export function openPlansView() {
  if (!store.data) return;
  if (!dialog.open) dialog.showModal();
  render();
}

/** Called after every change and when an exercise is opened, so the view stays current while it is open. */
export function renderPlansView() {
  if (dialog.open) render();
}

dialog.querySelector('#plans-view-title').textContent = t('Training plans', 'Trainingspläne');
