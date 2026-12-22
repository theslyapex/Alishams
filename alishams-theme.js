(() => {
  'use strict';
  if (window.__alishamsThemeLoaded) return;
  window.__alishamsThemeLoaded = true;
  const KEY = 'alishamsTheme';
  const root = document.documentElement;
  let mode = 'dark';
  try { mode = localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch {}
  function updateControl() {
    document.querySelectorAll('.alishams-theme-setting-switch').forEach(button => {
      button.setAttribute('aria-checked', String(mode === 'light'));
      button.title = mode === 'light' ? 'تم روشن فعال است' : 'تم تیره فعال است';
    });
    document.querySelectorAll('.alishams-theme-setting-state').forEach(label => {
      label.textContent = mode === 'light' ? 'روشن · سفید لوکس و آبی زنده' : 'تیره · هویت اصلی استودیو';
    });
  }
  function addControl() {
    document.querySelectorAll('#navlinks, #alishamsSharedNav').forEach(nav => {
      if (nav.querySelector('.alishams-theme-setting')) return;
      const item = document.createElement('div');
      item.className = 'alishams-theme-setting';
      item.innerHTML = '<div class="alishams-theme-setting-info"><span class="alishams-theme-setting-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg></span><span class="alishams-theme-setting-copy"><span class="alishams-theme-setting-title">حالت نمایش سایت</span><span class="alishams-theme-setting-state"></span></span></div><button class="alishams-theme-setting-switch" type="button" role="switch" aria-label="تغییر تم روشن و تیره" aria-checked="false"></button>';
      item.querySelector('button').addEventListener('click', () => setMode(mode === 'dark' ? 'light' : 'dark'));
      const sound = nav.querySelector('.alishams-sound-setting');
      if (sound) sound.insertAdjacentElement('afterend', item);
      else nav.appendChild(item);
    });
    updateControl();
  }
  function setMode(next) {
    mode = next === 'light' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, mode); } catch {}
    applyTheme();
  }
  function applyTheme() {
    if (mode === 'light') root.dataset.alishamsTheme = 'light';
    else root.removeAttribute('data-alishams-theme');
    root.style.colorScheme = mode === 'light' ? 'light' : 'dark';
    updateControl();
  }
  let queued = false;
  const observer = new MutationObserver(records => {
    if (!records.some(record => record.type === 'childList' && record.addedNodes.length)) return;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; addControl(); });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { applyTheme(); addControl(); }, { once: true });
  } else { applyTheme(); addControl(); }
  window.addEventListener('pageshow', applyTheme);
  window.setAlishamsTheme = setMode;
})();