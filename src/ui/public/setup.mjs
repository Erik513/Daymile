// Translates the static setup and legal pages. Theme is applied by boot.js.
if (document.documentElement.lang === 'de') {
  for (const element of document.querySelectorAll('[data-de]')) element.textContent = element.dataset.de;
  document.title = document.querySelector('h1').textContent + ' · Daymile';
}
