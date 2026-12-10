// Applies device preferences before the first paint to avoid a flash of the wrong theme.
// Classic script on purpose: it runs synchronously in <head>. Keep in sync with app/core/preferences.mjs.
(function () {
  var root = document.documentElement;
  var prefs = {};
  try { prefs = JSON.parse(localStorage.getItem('daymile-preferences')) || {}; } catch (error) { /* Storage is optional. */ }
  var theme = prefs.theme || 'system';
  var dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.accent = prefs.accent || 'blue';
  root.dataset.density = prefs.density || 'comfortable';
  var language = prefs.language || (/^de\b/i.test(navigator.language || '') ? 'de' : 'en');
  root.lang = language;
})();
