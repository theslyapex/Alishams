(() => {
  'use strict';
  // The site now uses its original dark appearance. The theme switch is retired.
  try { localStorage.removeItem('alishamsTheme'); } catch {}
  const enforceDark = () => {
    const root = document.documentElement;
    root.removeAttribute('data-alishams-theme');
    root.style.colorScheme = 'dark';
    document.querySelectorAll('.alishams-theme-setting').forEach(el => el.remove());
  };
  enforceDark();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', enforceDark, { once: true });
  }
  const observer = new MutationObserver(enforceDark);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('pageshow', enforceDark);
})();