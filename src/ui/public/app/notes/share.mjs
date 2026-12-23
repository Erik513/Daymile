/** Sends a note as plain text to another app (messenger, mail), or copies it where the device cannot share. */
import { t } from '../core/i18n.mjs';
import { notify } from '../ui/dialogs.mjs';

/** The formatted text as lines; lists keep their bullets or numbers. */
export function plainText(box) {
  const lines = [...box.childNodes].flatMap((node) => {
    if (node.nodeName === 'UL' || node.nodeName === 'OL') {
      return [...node.children].map((item, index) => (node.nodeName === 'OL' ? index + 1 + '. ' : '• ') + item.textContent);
    }
    return [node.textContent];
  });
  return lines.join('\n').trim();
}

export async function shareNote({ title, text, items }) {
  const points = items.filter((item) => item.title.trim()).map((item) => (item.done ? '☑ ' : '☐ ') + item.title.trim()).join('\n');
  const body = [text, points].filter(Boolean).join('\n\n');
  if (!title.trim() && !body) return notify(t('This note is empty.', 'Diese Notiz ist leer.'));
  const all = [title.trim(), body].filter(Boolean).join('\n\n');
  try {
    if (navigator.share) return await navigator.share({ text: all });
    await navigator.clipboard.writeText(all);
    notify(t('Note copied', 'Notiz kopiert'));
  } catch (error) {
    // Closing the share sheet is not a failure.
    if (error.name !== 'AbortError') notify(t('Sharing is not possible here.', 'Teilen ist hier nicht möglich.'), 'error');
  }
}
