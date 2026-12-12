/** Downloads `text` as a file. */
export function downloadTextFile(name, text, type = 'text/plain') {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
