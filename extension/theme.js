/* Light/dark switch. Light is the default; the choice is cached in localStorage (no flash)
 * and stored in chrome.storage.local so the popup and the Advanced page stay in step. */
(function () {
  var KEY = 'fvnTheme';
  var root = document.documentElement;
  var theme = 'light';
  try { if (localStorage.getItem(KEY) === 'dark') theme = 'dark'; } catch (e) {}

  function paint(t) {
    theme = t === 'dark' ? 'dark' : 'light';
    root.setAttribute('data-theme', theme);
    try { localStorage.setItem(KEY, theme); } catch (e) {}
    var up = function () {
      document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
        b.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
        b.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
        b.setAttribute('aria-label', b.title);
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', up);
    else up();
  }

  paint(theme);
  try {
    chrome.storage.local.get(KEY, function (d) { if (d && d[KEY]) paint(d[KEY]); });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area === 'local' && ch[KEY] && ch[KEY].newValue) paint(ch[KEY].newValue);
    });
  } catch (e) {}

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-theme-toggle]');
    if (!b) return;
    paint(theme === 'dark' ? 'light' : 'dark');
    try { chrome.storage.local.set({ fvnTheme: theme }); } catch (e) {}
  });
})();
