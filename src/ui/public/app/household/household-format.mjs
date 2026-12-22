/** Shared labels of the household pages: units, amounts and the names of categories and storage locations. */
import { flag, formatDecimal, html } from '../core/format.mjs';
import { BASIC_NAMES_EN } from '../../../../model/household/basics.mjs';
import { EXAMPLE_NAMES_EN } from '../../../../model/household/examples.mjs';
import { t } from '../core/i18n.mjs';

const UNIT_LABELS = () => ({
  piece: t('pcs', 'Stk.'), pack: t('pk', 'Pck.'), g: 'g', kg: 'kg', ml: 'ml', l: 'l'
});
export const UNIT_NAMES = () => ({
  piece: t('Pieces', 'Stück'), pack: t('Packs', 'Packungen'), g: t('Grams (g)', 'Gramm (g)'), kg: t('Kilograms (kg)', 'Kilogramm (kg)'),
  ml: t('Millilitres (ml)', 'Milliliter (ml)'), l: t('Litres (l)', 'Liter (l)')
});

/** How much one tap on − / + changes an amount, by unit. */
export const UNIT_STEPS = Object.freeze({ piece: 1, pack: 1, g: 100, ml: 100, kg: 0.5, l: 0.5 });

/** English names of the untouched default categories and locations (they are stored in German). */
const GROUP_NAMES_EN = {
  produce: 'Fruit & vegetables', bakery: 'Bread & bakery', chilled: 'Chilled', meat: 'Meat & fish', frozen: 'Frozen',
  pantry: 'Pantry & cans', spices: 'Spices', sauces: 'Sauces', drinks: 'Drinks', drugstore: 'Toiletries', household: 'Household',
  electronics: 'Electronics', other: 'Other',
  kitchen: 'Kitchen', fridge: 'Fridge', freezer: 'Freezer', cupboard: 'Cupboard', sink: 'Under the sink', cellar: 'Cellar', bathroom: 'Bathroom'
};
/** The name of an article as shown: an untouched example or basic article in English when the app is in English. */
export function articleName(article) {
  const english = article.key ? BASIC_NAMES_EN[article.key] : article.sample ? EXAMPLE_NAMES_EN[article.name] : undefined;
  return english ? t(english, article.name) : article.name;
}
export const groupName = (group) => group.key && GROUP_NAMES_EN[group.key] ? t(GROUP_NAMES_EN[group.key], group.name) : group.name;

/** "2 Stk.", "500 g", "1,5 l"; '' without an amount. */
export const amountLabel = (quantity, unit) => quantity ? formatDecimal(quantity / 1000) + ' ' + UNIT_LABELS()[unit ?? 'piece'] : '';
/** A stock amount, also when it is 0: "0 Stk.", "1,5 l". */
export const stockLabel = (stock, unit) => formatDecimal(stock / 1000) + ' ' + UNIT_LABELS()[unit ?? 'piece'];

/** `<option>`s of a category or location select, with "none" first. */
export const groupOptions = (groups, selectedId, noneLabel) => html`<option value="">${noneLabel}</option>` +
  groups.map((group) => html`<option value="${group.id}"${flag('selected', group.id === selectedId)}>${groupName(group)}</option>`).join('');
