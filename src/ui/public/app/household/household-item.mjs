/** The window of a shopping list entry: amount in steps, note, for whom; category and article under "More". */
import { notify, notifyUndo, showError } from '../ui/dialogs.mjs';
import { flag, formatDecimal, html, parseDecimal, raw } from '../core/format.mjs';
import { t } from '../core/i18n.mjs';
import { icon } from '../core/icons.mjs';
import { articleName, groupOptions, UNIT_NAMES, UNIT_STEPS } from './household-format.mjs';
import { chosenPeople, hasPeople, personChips } from './household-people.mjs';
import { openArticleEditor } from './household-stock.mjs';
import { changeHousehold, household, shoppingEntryById } from './household-store.mjs';

const dialog = document.querySelector('#household-item');
const dialogError = dialog.querySelector('#household-item-error');
let openEntryId;

const articleOf = (entry) => household.data.articles.find(({ id }) => id === entry.articleId);
const SAME_KIND = { g: ['g', 'kg'], kg: ['g', 'kg'], ml: ['ml', 'l'], l: ['ml', 'l'] };

/** Draws the window of the open entry again, or closes it when the entry is gone. */
export function renderItemDialog() {
  const data = household.data;
  const entry = shoppingEntryById(openEntryId);
  if (!entry) {
    if (dialog.open) dialog.close();
    return;
  }
  const article = articleOf(entry);
  const unit = entry.unit ?? article.unit;
  // A counted article only takes units that convert into its own.
  const units = article.stockMode === 'amount' ? SAME_KIND[article.unit] ?? [article.unit] : Object.keys(UNIT_NAMES());
  const step = (direction, label, symbol) => html`<button type="button" class="icon-button" data-item-step="${direction}" aria-label="${label}">${raw(icon(symbol))}</button>`;
  dialog.querySelector('#household-item-title').textContent = articleName(article);
  dialog.querySelector('.dialog-body').innerHTML = html`<form autocomplete="off" id="household-item-form" class="stack" data-household-form="item">
      <div class="field"><span class="label" id="household-item-amount">${t('Amount', 'Menge')}</span>
        <div class="amount-row">${raw(step(-1, t('Less', 'Weniger'), 'minus'))}
          <input name="quantity" inputmode="decimal" autocomplete="off" aria-labelledby="household-item-amount" value="${entry.quantity ? formatDecimal(entry.quantity / 1000) : ''}" placeholder="–">
          ${raw(step(1, t('More', 'Mehr'), 'plus'))}
          <select name="unit" aria-label="${t('Unit', 'Einheit')}">${raw(units.map((name) => html`<option value="${name}"${flag('selected', name === unit)}>${UNIT_NAMES()[name]}</option>`).join(''))}</select></div></div>
      <label class="field">${t('Note', 'Notiz')}
        <input name="notes" maxlength="1000" autocomplete="off" value="${article.notes}" placeholder="${t('e.g. the lactose-free one', 'z. B. die laktosefreie')}"></label>
      ${raw(hasPeople(data) ? html`<div class="field"><span class="label">${t('For', 'Für')}</span>${raw(personChips(data, entry))}</div>` : '')}
      <details class="article-more"><summary>${t('More', 'Mehr')}</summary>
        <div class="stack">
          <label class="field">${t('Category', 'Kategorie')}
            <select name="categoryId">${raw(groupOptions(data.categories, article.categoryId, t('No category', 'Ohne Kategorie')))}</select></label>
          <button type="button" class="button ghost" data-item-action="article">${raw(icon('edit'))}<span>${t('Edit article', 'Artikel bearbeiten')}</span></button>
        </div></details>
    </form>`;
  dialog.querySelector('#household-item-footer').innerHTML = html`<div class="item-footer"><button type="button" class="button secondary danger" data-item-action="remove">${raw(icon('remove'))}<span>${t('Remove', 'Entfernen')}</span></button>
    <button type="submit" form="household-item-form" class="button primary">${t('Save', 'Speichern')}</button></div>`;
}

export function openItemDialog(id) {
  openEntryId = id;
  dialogError.hidden = true;
  renderItemDialog();
  if (!dialog.open) dialog.showModal();
  document.activeElement?.blur?.();
}

/** Takes an entry off the list right away and offers to put it back for a few seconds. */
async function removeWithUndo(entry) {
  const name = articleName(articleOf(entry));
  const backup = structuredClone(entry);
  if (!await changeHousehold({ action: 'removeItem', id: entry.id })) return false;
  notifyUndo(t('“' + name + '” removed', '„' + name + '“ entfernt'), () => changeHousehold({ action: 'restore', shopping: [backup] }, true));
  return true;
}

/** One step of the unit more or less; below the first step the amount is left out. */
function stepAmount(form, direction) {
  const input = form.elements.quantity;
  const size = UNIT_STEPS[form.elements.unit.value];
  const value = parseDecimal(input.value.trim()) || 0;
  const next = Math.round((value + direction * size) * 1000) / 1000;
  input.value = next > 0 ? formatDecimal(next) : '';
}

/** One Save for the entry: amount and unit, who it is for, and note and category of the article. */
dialog.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.dataset.householdForm !== 'item') return;
  event.preventDefault();
  dialogError.hidden = true;
  const entry = shoppingEntryById(openEntryId);
  if (!entry) return;
  const text = form.elements.quantity.value.trim();
  const quantity = text ? parseDecimal(text) : '';
  if (text && !(quantity > 0)) return showError(dialogError, t('Enter the amount as a number, e.g. 2 or 0.5', 'Gib die Menge als Zahl ein, z. B. 2 oder 0,5'));
  try {
    const article = articleOf(entry);
    const categoryId = form.elements.categoryId.value;
    const command = { action: 'updateItem', id: openEntryId, quantity, unit: form.elements.unit.value };
    if (hasPeople(household.data)) Object.assign(command, chosenPeople(form));
    await changeHousehold(command, true);
    // Category and note belong to the article; only what was changed is written.
    const fields = {};
    if (categoryId !== (article.categoryId ?? '')) fields.categoryId = categoryId;
    // A longer note from the article editor keeps its lines while this field is left alone.
    if (form.elements.notes.value !== form.elements.notes.defaultValue) fields.notes = form.elements.notes.value.trim();
    if (Object.keys(fields).length) await changeHousehold({ action: 'saveArticle', id: entry.articleId, fields }, true);
    dialog.close();
    notify(t('Saved', 'Gespeichert'));
  } catch (error) {
    showError(dialogError, error);
  }
});

dialog.addEventListener('click', async (event) => {
  const step = event.target.closest('[data-item-step]');
  if (step) {
    stepAmount(step.closest('form'), Number(step.dataset.itemStep));
    return;
  }
  const action = event.target.closest('[data-item-action]')?.dataset.itemAction;
  const entry = action && shoppingEntryById(openEntryId);
  if (!entry) return;
  if (action === 'article') {
    dialog.close();
    openArticleEditor(entry.articleId);
    return;
  }
  try {
    if (await removeWithUndo(entry)) dialog.close();
  } catch (error) {
    showError(dialogError, error);
  }
});
