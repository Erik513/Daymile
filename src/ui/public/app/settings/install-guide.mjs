/** "Install app" guide: device tabs with step-by-step instructions and, where offered, a one-tap install. */
import { html, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { install, installState, onInstallChange } from './install.mjs';

const dialog = document.querySelector('#install-guide');
const body = dialog.querySelector('.dialog-body');
const DEVICES = ['android', 'ios', 'desktop'];
let device;

/** Best guess of the current device, so the matching tab opens first. */
function detectDevice() {
  const agent = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(agent)) return 'android';
  return 'desktop';
}

const menuIcon = '<svg class="inline-icon" viewBox="0 0 24 24" fill="currentColor" aria-label="⋮" role="img"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
const shareIcon = '<svg class="inline-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="↑" role="img"><path d="M12 15V3"/><path d="M8 7l4-4 4 4"/><path d="M7 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
const installIcon = '<svg class="inline-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="⊕" role="img"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M12 8v6m-3-3 3 3 3-3"/></svg>';

function steps() {
  return {
    android: [
      t('Open this page in Chrome.', 'Öffne die Seite in Chrome.'),
      t('Tap ', 'Tippe oben rechts auf ') + menuIcon + t(' at the top right.', '.'),
      t('Tap “Install app” or “Add to Home screen”.', 'Tippe auf „App installieren“ oder „Zum Startbildschirm hinzufügen“.')
    ],
    ios: [
      t('Open this page in Safari.', 'Öffne die Seite in Safari.'),
      t('Tap “Share” ', 'Tippe auf „Teilen“ ') + shareIcon,
      t('Tap “Add to Home Screen”, then “Add”.', 'Tippe auf „Zum Home-Bildschirm“ und dann auf „Hinzufügen“.')
    ],
    desktop: [
      t('Open this page in Chrome or Edge.', 'Öffne die Seite in Chrome oder Edge.'),
      t('Click the install icon ', 'Klicke in der Adressleiste auf das Installieren-Symbol ') + installIcon + t(' in the address bar.', '.'),
      t('Confirm with “Install”.', 'Bestätige mit „Installieren“.')
    ]
  };
}

function render() {
  const labels = { android: 'Android', ios: t('iPhone / iPad', 'iPhone / iPad'), desktop: t('Computer', 'Computer') };
  const state = installState();
  const tabs = DEVICES.map((key) => html`<button type="button" role="tab" data-device="${key}" aria-selected="${key === device}">${labels[key]}</button>`).join('');
  const list = steps()[device].map((step) => '<li>' + step + '</li>').join('');
  const auto = device !== 'ios' && state === 'available' ? html`<div class="install-auto">
      <button type="button" class="button primary" data-install-now>${raw(icon('download'))}${t('Install automatically', 'Automatisch installieren')}</button>
      <span class="hint">${t('or follow the steps:', 'oder folge den Schritten:')}</span></div>` : '';
  const note = device === 'ios' ?
    t('Only as an app on the Home Screen does Safari keep your data permanently.', 'Nur als App auf dem Home-Bildschirm behält Safari deine Daten dauerhaft.') :
    t('Afterwards Daymile opens from your home screen like an app, even offline.', 'Danach öffnet sich Daymile wie eine App vom Startbildschirm, auch offline.');
  body.innerHTML = (state === 'installed' ?
    html`<p class="install-done">${raw(icon('check'))}${t('Daymile is already installed on this device.', 'Daymile ist auf diesem Gerät bereits installiert.')}</p>` : '') +
    html`<p>${t('Install Daymile to start it from your home screen, even without internet. Choose your device:', 'Installiere Daymile, um es vom Startbildschirm zu starten, auch ohne Internet. Wähle dein Gerät:')}</p>
    <div class="segmented install-tabs" role="tablist">${raw(tabs)}</div>
    ${raw(auto)}
    <ol class="install-steps">${raw(list)}</ol>
    <p class="hint">${note}</p>
    <p class="hint">${t('Tip: if you opened the link in WhatsApp or another app, first choose “Open in browser”.', 'Tipp: Hast du den Link in WhatsApp oder einer anderen App geöffnet, wähle zuerst „Im Browser öffnen“.')}</p>
    <p class="form-status" id="install-status" role="status" hidden></p>`;
}

export function openInstallGuide() {
  device ??= detectDevice();
  render();
  if (!dialog.open) dialog.showModal();
  body.querySelector('[aria-selected="true"]')?.focus();
}

body.addEventListener('click', async (event) => {
  const tab = event.target.closest('[data-device]');
  if (tab) {
    device = tab.dataset.device;
    render();
    body.querySelector('[aria-selected="true"]').focus();
    return;
  }
  if (event.target.closest('[data-install-now]')) {
    const accepted = await install();
    if (accepted) {
      dialog.close();
      return;
    }
    render();
    const status = body.querySelector('#install-status');
    status.textContent = t('Your browser does not offer the installation right now. Use the steps above.',
      'Dein Browser bietet die Installation gerade nicht an. Nutze die Schritte oben.');
    status.dataset.error = 'true';
    status.hidden = false;
  }
});

onInstallChange(() => { if (dialog.open) render(); });
