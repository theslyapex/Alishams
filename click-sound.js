(() => {
  'use strict';
  if (window.__alishamsClickSoundLoaded) return;
  window.__alishamsClickSoundLoaded = true;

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
    .alishams-click-sound-control{
      display:inline-flex;align-items:center;justify-content:center;gap:8px;
      min-height:36px;margin:10px 0;padding:7px 12px;
      border:1px solid rgba(217,255,114,.22);border-radius:999px;
      background:rgba(217,255,114,.055);color:#cbd2b9;
      font:600 10px/1.5 Estedad,Tahoma,sans-serif;cursor:pointer;
      transition:background .2s,border-color .2s,color .2s;
    }
    .alishams-click-sound-control:hover{border-color:rgba(217,255,114,.55);background:rgba(217,255,114,.1);color:#efffc9}
    .alishams-click-sound-control svg{width:15px;height:15px;flex:0 0 15px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
    .alishams-click-sound-control[aria-pressed="false"]{color:#9296a0;border-color:rgba(255,255,255,.12);background:rgba(255,255,255,.025)}
    .alishams-click-sound-control.is-floating{position:fixed;z-index:10030;left:16px;bottom:calc(16px + env(safe-area-inset-bottom));margin:0;padding:8px 12px;background:rgba(15,17,22,.92);box-shadow:0 8px 26px #0008;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
    @media(prefers-reduced-motion:reduce){.alishams-click-sound-control{transition:none}}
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
    if (control.closest('.alishams-click-sound-control')) return false;
    if (control.matches('.no-click-sound,[data-click-sound="off"]')) return false;
    return true;
  }

  document.addEventListener('click', event => {
    if (isSoundTarget(event.target)) playClick();
  }, true);

  function renderControl() {
    if (document.querySelector('.alishams-click-sound-control')) {
      updateControl();
      return;
    }
    const host = document.querySelector('.foot-bottom')
      || document.querySelector('.footer-bottom')
      || document.querySelector('.footer-links')
      || document.querySelector('.footrow')
      || document.querySelector('.footer-inner')
      || document.querySelector('.footer-trust-section .footer-trust-inner')
      || document.querySelector('.footer-trust-section')
      || document.querySelector('.alishams-footer')
      || document.querySelector('footer');
    const floating = !host;
    const mount = host || document.body;
    if (!mount) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'alishams-click-sound-control' + (floating ? ' is-floating' : '');
    button.setAttribute('aria-pressed', String(enabled));
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4Z"/><path class="sound-wave" d="M16 9a5 5 0 0 1 0 6M18.5 6.5a8.5 8.5 0 0 1 0 11"/></svg><span></span>';
    button.addEventListener('click', () => {
      enabled = !enabled;
      try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch {}
      updateControl();
    });
    mount.appendChild(button);
    updateControl();
  }

  function updateControl() {
    const button = document.querySelector('.alishams-click-sound-control');
    if (!button) return;
    button.setAttribute('aria-pressed', String(enabled));
    const label = button.querySelector('span');
    if (label) label.textContent = enabled ? 'صدای کلیک: روشن' : 'صدای کلیک: خاموش';
    button.title = enabled ? 'خاموش‌کردن صدای کلیک' : 'روشن‌کردن صدای کلیک';
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderControl, { once: true });
  } else {
    renderControl();
  }
})();
