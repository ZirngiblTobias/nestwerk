// Läuft vor dem ersten Zeichnen: Hell/Dunkel aus der Einstellung ("system" folgt dem iPhone).
(function () {
  var choice = 'system';
  try { choice = localStorage.getItem('nestwerk-theme') || 'system'; } catch (e) { /* privater Modus */ }
  var dark = choice === 'dark' || (choice === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
