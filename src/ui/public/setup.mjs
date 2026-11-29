try {
  if (localStorage.getItem('daymile-language') === 'de') {
    document.documentElement.lang = 'de';
    document.title = 'Daymile online einrichten';
    for (const element of document.querySelectorAll('[data-de]')) element.textContent = element.dataset.de;
  }
  const theme = localStorage.getItem('daymile-theme');
  if (theme === 'dark' || ((!theme || theme === 'system') && matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.dataset.theme = 'dark';
  }
} catch { /* Browser storage is optional. */ }
