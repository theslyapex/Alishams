(() => {
  'use strict';

  // The site uses its original dark appearance. Theme switching is retired.
  try { localStorage.removeItem('alishamsTheme'); } catch {}

  const removeThemeControls = () => {
    const root = document.documentElement;
    if (!root) return;
    root.removeAttribute('data-alishams-theme');
    root.style.colorScheme = 'dark';

    // Remove the retired theme setting, including the homepage's separately
    // rendered menu item whose markup does not use the shared setting class.
    document.querySelectorAll('.alishams-theme-setting').forEach(el => el.remove());
    const labels = ['حالت نمایش سایت', 'تغییر حالت نمایش سایت', 'حالت نمایش'];
    document.querySelectorAll('nav *, [role="menu"] *, .navlinks *, .mobile-menu *, .menu-panel *').forEach(el => {
      if (!el || el.children.length > 2) return;
      const label = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!labels.some(value => label === value || label.startsWith(value + ' '))) return;
      const item = el.closest('li, .nav-dropdown-menu > *, .menu-item, .setting-item, .alishams-theme-setting') || el;
      item.remove();
    });
  };

  removeThemeControls();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', removeThemeControls, { once: true });
  }
  const observer = new MutationObserver(removeThemeControls);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('pageshow', removeThemeControls);
})();