(() => {
  'use strict';
  if (window.__alishamsClickSoundLoaded) return;
  window.__alishamsClickSoundLoaded = true;
(function(){
  if(!document.querySelector('link[href*="alishams-theme.css"]')){
    var link=document.createElement('link');link.rel='stylesheet';link.href='/alishams-theme.css?v=20261216';link.dataset.alishamsThemeStyle='true';(document.head||document.documentElement).appendChild(link);
  }
  if(!document.querySelector('script[src*="alishams-theme.js"]')){
    window.__alishamsThemeLoaderAdded=true;
    var script=document.createElement('script');script.src='/alishams-theme.js?v=20261216';script.defer=true;script.dataset.alishamsThemeScript='true';(document.head||document.documentElement).appendChild(script);
  }
})();

  const STORAGE_KEY = 'alishamsClickSound';
  let enabled = true;
  let audioContext = null;
  let lastPlayedAt = 0;

  try {
    enabled = localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {}

  const style = document.createElement('style');
  style.id = 'alishams-click-sound-style';
  style.textContent = `
    .alishams-sound-setting{display:flex;align-items:center;justify-content:space-between;gap:18px;width:100%;margin:12px 0 2px;padding:13px 14px;border:1px solid rgba(217,255,114,.22);border-radius:16px;background:linear-gradient(115deg,rgba(217,255,114,.09),rgba(182,160,255,.07)),rgba(18,20,25,.92);box-shadow:inset 0 1px rgba(255,255,255,.045),0 10px 28px rgba(0,0,0,.18);direction:rtl;box-sizing:border-box}
    .alishams-sound-setting-info{display:flex;align-items:center;gap:11px;min-width:0}
    .alishams-sound-setting-icon{width:38px;height:38px;flex:0 0 38px;display:grid;place-items:center;border:1px solid rgba(217,255,114,.24);border-radius:12px;background:linear-gradient(145deg,rgba(217,255,114,.18),rgba(217,255,114,.045));color:#d9ff72;box-shadow:0 0 18px rgba(217,255,114,.08)}
    .alishams-sound-setting-icon img{width:25px;height:25px;object-fit:contain;filter:brightness(0) saturate(100%) invert(91%) sepia(43%) saturate(698%) hue-rotate(25deg) brightness(105%) contrast(103%);transition:opacity .2s,filter .2s}.alishams-sound-setting[data-enabled="false"] .alishams-sound-setting-icon img{opacity:.48;filter:grayscale(1) brightness(1.5)}
    .alishams-sound-setting-copy{display:grid;gap:1px;min-width:0}
    .alishams-sound-setting-title{color:#f2f3ed;font:750 12px/1.8 Estedad,Tahoma,sans-serif}
    .alishams-sound-setting-state{color:#9da394;font:500 10px/1.7 Estedad,Tahoma,sans-serif}
    .alishams-sound-setting-switch{position:relative;display:inline-flex;align-items:center;justify-content:flex-start;width:54px;height:30px;flex:0 0 54px;padding:3px;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:linear-gradient(135deg,#30333a,#202229);cursor:pointer;box-shadow:inset 0 2px 5px rgba(0,0,0,.3);transition:background .22s,border-color .22s,box-shadow .22s;-webkit-tap-highlight-color:transparent}
    .alishams-sound-setting-switch:before{content:"";width:22px;height:22px;border-radius:50%;background:#a4a8a0;box-shadow:0 2px 6px rgba(0,0,0,.35);transition:transform .22s cubic-bezier(.2,.8,.2,1),background .22s,box-shadow .22s}
    .alishams-sound-setting-switch[aria-checked="true"]{justify-content:flex-start;border-color:#d9ff7277;background:linear-gradient(135deg,#a8d83e,#d9ff72);box-shadow:0 0 0 3px rgba(217,255,114,.08),0 0 18px rgba(217,255,114,.15),inset 0 1px rgba(255,255,255,.45)}
    .alishams-sound-setting-switch[aria-checked="true"]:before{transform:translateX(-24px);background:#17200b;box-shadow:0 2px 8px rgba(23,32,11,.28)}
    .alishams-sound-setting-switch:focus-visible{outline:2px solid #d9ff72;outline-offset:4px}
    .alishams-sound-setting-switch:active:before{width:25px}
    @media(min-width:761px){.alishams-sound-setting{display:none!important}}
    @media(prefers-reduced-motion:reduce){.alishams-sound-setting-switch,.alishams-sound-setting-switch:before{transition:none!important}}
  `;
  (document.head || document.documentElement).appendChild(style);

  function getAudioContext() {
    if (audioContext) return audioContext;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioContext = new AudioContextClass();
    return audioContext;
  }

  function playClick() {
    if (!enabled) return;
    const nowMs = performance.now();
    if (nowMs - lastPlayedAt < 48) return;
    lastPlayedAt = nowMs;

    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const start = ctx.currentTime + 0.002;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, start);
    master.gain.exponentialRampToValueAtTime(0.22, start + 0.004);
    master.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);
    master.connect(ctx.destination);

    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(1080, start);
    body.frequency.exponentialRampToValueAtTime(690, start + 0.055);
    bodyGain.gain.setValueAtTime(0.0001, start);
    bodyGain.gain.exponentialRampToValueAtTime(0.48, start + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.065);
    body.connect(bodyGain);
    bodyGain.connect(master);
    body.start(start);
    body.stop(start + 0.07);

    const tick = ctx.createOscillator();
    const tickGain = ctx.createGain();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime(2450, start);
    tick.frequency.exponentialRampToValueAtTime(1550, start + 0.022);
    tickGain.gain.setValueAtTime(0.0001, start);
    tickGain.gain.exponentialRampToValueAtTime(0.16, start + 0.002);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.028);
    tick.connect(tickGain);
    tickGain.connect(master);
    tick.start(start);
    tick.stop(start + 0.032);
  }

  function isSoundTarget(target) {
    if (!(target instanceof Element)) return false;
    const control = target.closest(
      'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"], a.btn, a.nav-cta, a.account-cta, a[role="button"]'
    );
    if (!control || control.disabled || control.getAttribute('aria-disabled') === 'true') return false;
    if (control.closest('.alishams-sound-setting')) return false;
    if (control.matches('.no-click-sound,[data-click-sound="off"]')) return false;
    return true;
  }

  document.addEventListener('click', event => {
    if (isSoundTarget(event.target)) playClick();
  }, true);

  function renderControl() {
    document.querySelectorAll('#navlinks, #alishamsSharedNav, .topbar .navlinks').forEach(nav => {
      if (nav.querySelector('.alishams-sound-setting')) return;
      const item = document.createElement('div');
      item.className = 'alishams-sound-setting';
      item.innerHTML = '<div class="alishams-sound-setting-info"><span class="alishams-sound-setting-icon" aria-hidden="true"><img src="https://img.icons8.com/m_two_tone/48/room-sound.png" alt="" loading="lazy" decoding="async"></span><span class="alishams-sound-setting-copy"><span class="alishams-sound-setting-title">صدای کلیک سایت</span><span class="alishams-sound-setting-state"></span></span></div><button class="alishams-sound-setting-switch" type="button" role="switch" aria-label="صدای کلیک سایت" aria-checked="true"></button>';
      item.querySelector('.alishams-sound-setting-switch').addEventListener('click', () => {
        enabled = !enabled;
        try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch {}
        updateControl();
      });
      nav.appendChild(item);
      updateControl();
    });
  }

  function updateControl() {
    document.querySelectorAll('.alishams-sound-setting-switch').forEach(toggle => {
      toggle.setAttribute('aria-checked', String(enabled));
      toggle.setAttribute('title', enabled ? 'صدای کلیک روشن است' : 'صدای کلیک خاموش است');
    });
    document.querySelectorAll('.alishams-sound-setting-state').forEach(state => {
      state.textContent = enabled ? 'روشن · صدای ظریف هنگام لمس دکمه‌ها' : 'خاموش · بدون صدای کلیک';
    });
    document.querySelectorAll('.alishams-sound-setting').forEach(item => {
      item.dataset.enabled = String(enabled);
    });
  }

  const menuObserver = new MutationObserver(() => renderControl());
  menuObserver.observe(document.documentElement, { childList: true, subtree: true });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderControl, { once: true });
  } else {
    renderControl();
  }
})();
