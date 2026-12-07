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
      position:fixed;z-index:10040;right:max(22px,env(safe-area-inset-right));
      bottom:calc(102px + env(safe-area-inset-bottom));
      display:grid!important;place-items:center!important;
      box-sizing:border-box!important;width:62px!important;height:62px!important;
      min-width:62px!important;min-height:62px!important;max-width:62px!important;max-height:62px!important;
      flex:0 0 62px!important;aspect-ratio:1/1!important;
      margin:0!important;padding:0!important;border:1px solid #efffb2!important;border-radius:50%!important;
      font-size:0!important;line-height:0!important;
      color:#17200b;cursor:pointer;overflow:visible;isolation:isolate;
      background:radial-gradient(circle at 32% 24%,#f3ffd0,#dfff8d 38%,#b9e83d);
      box-shadow:0 12px 34px #0009,0 0 0 6px #d9ff7217,0 0 28px #d9ff7240;
      transition:transform .28s,box-shadow .28s,border-color .28s;
      -webkit-tap-highlight-color:transparent;
    }
    .alishams-click-sound-control:before{
      content:"";position:absolute;inset:-7px;border:1px solid #d9ff7250;
      border-radius:50%;animation:alishamsSoundHalo 3s ease-out infinite;pointer-events:none;
    }
    .alishams-click-sound-control:after{
      content:"";position:absolute;top:-35%;left:-65%;width:45%;height:170%;
      transform:rotate(28deg);background:linear-gradient(90deg,transparent,#ffffffa8,transparent);
      animation:alishamsSoundShine 5.2s ease-in-out infinite;pointer-events:none;
    }
    .alishams-click-sound-control:hover{transform:translateY(-5px) scale(1.045);box-shadow:0 17px 42px #000a,0 0 0 9px #d9ff7220,0 0 38px #d9ff7260}
    .alishams-click-sound-control:active{transform:scale(.94)}
    .alishams-click-sound-control:focus-visible{outline:2px solid #d9ff72;outline-offset:5px}
    .alishams-click-sound-control svg{position:relative;z-index:1;display:block;width:32px!important;height:32px!important;max-width:32px!important;max-height:32px!important;fill:none;stroke:#17200b;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .alishams-click-sound-control .sound-tooltip{
      position:absolute;right:74px;top:50%;transform:translate(4px,-50%);
      padding:6px 10px;border:1px solid #d9ff7233;border-radius:999px;
      background:#151a12ed;color:#e8f5d1;font:750 10px/1.6 Estedad,Tahoma,sans-serif;
      white-space:nowrap;opacity:0;visibility:hidden;transition:opacity .2s,transform .2s,visibility .2s;
      pointer-events:none;
    }
    .alishams-click-sound-control:hover .sound-tooltip,
    .alishams-click-sound-control:focus-visible .sound-tooltip{opacity:1;visibility:visible;transform:translate(0,-50%)}
    .alishams-click-sound-control[aria-pressed="false"] svg{opacity:.72}
    @keyframes alishamsSoundHalo{0%{transform:scale(.94);opacity:.65}75%,100%{transform:scale(1.18);opacity:0}}
    @keyframes alishamsSoundShine{0%,72%,100%{left:-65%;opacity:0}78%{opacity:.8}90%{left:125%;opacity:0}}
    @media(max-width:480px){
      .alishams-click-sound-control{right:max(22px,env(safe-area-inset-right));bottom:calc(102px + env(safe-area-inset-bottom));width:62px;height:62px;min-width:62px;min-height:62px}
    }
    @media(prefers-reduced-motion:reduce){
      .alishams-click-sound-control,.alishams-click-sound-control:before,.alishams-click-sound-control:after,.alishams-click-sound-control .sound-tooltip{animation:none!important;transition:none!important}
    }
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
    const mount = document.body;
    if (!mount) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'alishams-click-sound-control';
    button.setAttribute('aria-pressed', String(enabled));
    button.setAttribute('aria-label', 'تغییر وضعیت صدای کلیک سایت');
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4Z"/><path class="sound-wave" d="M16 9a5 5 0 0 1 0 6M18.5 6.5a8.5 8.5 0 0 1 0 11"/><path class="sound-muted" d="m16 9 5 6m0-6-5 6" hidden/></svg><span class="sound-tooltip">صدای سایت: روشن</span>';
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
    button.setAttribute('aria-label', enabled ? 'صدای سایت روشن است؛ برای خاموش‌کردن لمس کنید' : 'صدای سایت خاموش است؛ برای روشن‌کردن لمس کنید');
    const wave = button.querySelector('.sound-wave');
    const muted = button.querySelector('.sound-muted');
    if (wave) wave.hidden = !enabled;
    if (muted) muted.hidden = enabled;
    const tooltip = button.querySelector('.sound-tooltip');
    if (tooltip) tooltip.textContent = enabled ? 'صدای سایت: روشن' : 'صدای سایت: خاموش';
    button.title = enabled ? 'صدای کلیک روشن است، برای خاموش‌کردن بزنید' : 'صدای کلیک خاموش است، برای روشن‌کردن بزنید';
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderControl, { once: true });
  } else {
    renderControl();
  }
})();
