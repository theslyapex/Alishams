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
      position:fixed;z-index:10040;left:18px;bottom:calc(112px + env(safe-area-inset-bottom));
      display:inline-flex;align-items:center;gap:11px;min-height:54px;margin:0;padding:8px 14px 8px 10px;
      border:1px solid rgba(217,255,114,.22);border-radius:18px;
      background:linear-gradient(145deg,rgba(27,31,37,.96),rgba(12,14,18,.94));
      color:#edf0e7;font:600 11px/1.45 Estedad,Tahoma,sans-serif;text-align:right;
      box-shadow:0 12px 34px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.07);
      backdrop-filter:blur(18px) saturate(145%);-webkit-backdrop-filter:blur(18px) saturate(145%);
      cursor:pointer;isolation:isolate;overflow:hidden;
      transition:transform .22s ease,border-color .22s ease,box-shadow .22s ease,background .22s ease;
      -webkit-tap-highlight-color:transparent;
    }
    .alishams-click-sound-control:before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(circle at 12% 50%,rgba(217,255,114,.13),transparent 52%)}
    .alishams-click-sound-control:hover{transform:translateY(-2px);border-color:rgba(217,255,114,.48);box-shadow:0 16px 38px rgba(0,0,0,.44),0 0 0 3px rgba(217,255,114,.055),inset 0 1px 0 rgba(255,255,255,.08)}
    .alishams-click-sound-control:active{transform:translateY(0) scale(.98)}
    .alishams-click-sound-control:focus-visible{outline:2px solid #d9ff72;outline-offset:4px}
    .alishams-click-sound-control .sound-icon-wrap{display:grid;place-items:center;width:35px;height:35px;flex:0 0 35px;border:1px solid rgba(217,255,114,.22);border-radius:12px;background:rgba(217,255,114,.09);color:#d9ff72;transition:background .2s,border-color .2s,color .2s}
    .alishams-click-sound-control svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
    .alishams-click-sound-control .sound-copy{display:flex;flex-direction:column;gap:2px;min-width:76px}
    .alishams-click-sound-control .sound-title{font-size:11px;font-weight:700;color:#f0f2e9;white-space:nowrap}
    .alishams-click-sound-control .sound-state{display:flex;align-items:center;gap:5px;font-size:9px;font-weight:500;color:#a8ad9f;white-space:nowrap}
    .alishams-click-sound-control .sound-state-dot{width:5px;height:5px;border-radius:50%;background:#d9ff72;box-shadow:0 0 9px rgba(217,255,114,.7)}
    .alishams-click-sound-control .sound-switch{position:relative;width:30px;height:17px;flex:0 0 30px;margin-right:2px;border:1px solid rgba(217,255,114,.3);border-radius:999px;background:rgba(217,255,114,.18);transition:background .2s,border-color .2s}
    .alishams-click-sound-control .sound-switch:after{content:"";position:absolute;top:2px;right:2px;width:11px;height:11px;border-radius:50%;background:#d9ff72;box-shadow:0 1px 4px #0005;transition:transform .2s,background .2s}
    .alishams-click-sound-control[aria-pressed="false"]{border-color:rgba(255,255,255,.12);background:linear-gradient(145deg,rgba(30,32,37,.96),rgba(14,15,19,.94))}
    .alishams-click-sound-control[aria-pressed="false"]:before{background:radial-gradient(circle at 12% 50%,rgba(180,185,196,.08),transparent 52%)}
    .alishams-click-sound-control[aria-pressed="false"] .sound-icon-wrap{border-color:rgba(255,255,255,.1);background:rgba(255,255,255,.045);color:#a7acb6}
    .alishams-click-sound-control[aria-pressed="false"] .sound-state-dot{background:#777d88;box-shadow:none}
    .alishams-click-sound-control[aria-pressed="false"] .sound-switch{border-color:rgba(255,255,255,.16);background:rgba(255,255,255,.08)}
    .alishams-click-sound-control[aria-pressed="false"] .sound-switch:after{transform:translateX(-13px);background:#9da3ad}
    @media(max-width:480px){.alishams-click-sound-control{left:50%;bottom:calc(112px + env(safe-area-inset-bottom));transform:translateX(-50%);min-height:48px;padding:6px 10px 6px 8px;border-radius:15px;gap:8px}.alishams-click-sound-control:hover{transform:translateX(-50%) translateY(-2px)}.alishams-click-sound-control:active{transform:translateX(-50%) scale(.98)}.alishams-click-sound-control .sound-icon-wrap{width:31px;height:31px;flex-basis:31px}.alishams-click-sound-control .sound-copy{min-width:66px}}
    @media(prefers-reduced-motion:reduce){.alishams-click-sound-control,.alishams-click-sound-control *{transition:none!important}}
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
    button.innerHTML = '<span class="sound-icon-wrap" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6l-5 4H4Z"/><path d="M16 9a5 5 0 0 1 0 6M18.5 6.5a8.5 8.5 0 0 1 0 11"/></svg></span><span class="sound-copy"><span class="sound-title">صدای سایت</span><span class="sound-state"><i class="sound-state-dot"></i><span></span></span></span><span class="sound-switch" aria-hidden="true"></span>';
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
    const label = button.querySelector('.sound-state span');
    if (label) label.textContent = enabled ? 'روشن' : 'خاموش';
    button.title = enabled ? 'صدای کلیک روشن است، برای خاموش‌کردن بزنید' : 'صدای کلیک خاموش است، برای روشن‌کردن بزنید';
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderControl, { once: true });
  } else {
    renderControl();
  }
})();
