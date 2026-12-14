(() => {
  'use strict';
  if (window.__alishamsThemeLoaded) return;
  window.__alishamsThemeLoaded = true;
  const KEY = 'alishamsTheme';
  const root = document.documentElement;
  let mode = 'dark';
  try { mode = localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch {}
  const BLUE = '#1976a5';
  const DARK_TEXT = '#17212b';
  const MUTED_TEXT = '#5c6b7a';
  let scheduled = false;
  const parse = value => {
    if (!value || value === 'transparent') return null;
    const m = value.match(/rgba?\(\s*([\d.]+)[, ]+\s*([\d.]+)[, ]+\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
    if (m) return {r:+m[1],g:+m[2],b:+m[3],a:m[4]===undefined?1:+m[4]};
    const h = value.match(/^#([\da-f]{3,8})$/i);
    if (h) { let x=h[1]; if(x.length===3||x.length===4)x=x.split('').map(v=>v+v).join(''); return {r:parseInt(x.slice(0,2),16),g:parseInt(x.slice(2,4),16),b:parseInt(x.slice(4,6),16),a:x.length===8?parseInt(x.slice(6,8),16)/255:1}; }
    return null;
  };
  const lum = c => {const a=[c.r,c.g,c.b].map(v=>{v/=255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*a[0]+.7152*a[1]+.0722*a[2]};
  const isGreen = c => c.g > c.r*1.12 && c.g > c.b*1.2 && c.g > 95;
  const chroma = c => Math.max(c.r,c.g,c.b)-Math.min(c.r,c.g,c.b);
  function mapColor(value, kind) {
    const c=parse(value); if(!c || c.a<.08) return value;
    if(isGreen(c)) return BLUE;
    const l=lum(c);
    if(kind==='text') {
      if(l>.68) return DARK_TEXT;
      if(l>.27 && l<.72) return MUTED_TEXT;
      return value;
    }
    if(kind==='background' && chroma(c)<48 && l<.20) return '#ffffff';
    if(kind==='background' && chroma(c)<48 && l<.38) return '#f2f6fa';
    if(kind==='border' && l<.35) return '#d9e2ea';
    if(kind==='border' && l>.72) return '#d5dfe8';
    return value;
  }
  function mapGradient(value) {
    if(!value || value==='none') return value;
    return value.replace(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi, token => {
      const c=parse(token); if(!c || c.a<.08) return token;
      if(isGreen(c)) return BLUE;
      const l=lum(c);
      if(chroma(c)<48 && l<.13) return '#ffffff';
      if(chroma(c)<48 && l<.28) return '#f1f5f9';
      if(l>.88) return '#ffffff';
      if(l>.68) return '#e8eef4';
      return token;
    });
  }
  function addControl() {
    document.querySelectorAll('#navlinks, #alishamsSharedNav, .topbar .navlinks').forEach(nav => {
      if(nav.querySelector('.alishams-theme-setting')) return;
      const item=document.createElement('div');
      item.className='alishams-theme-setting';
      item.innerHTML='<div class="alishams-theme-setting-info"><span class="alishams-theme-setting-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5Z"/><path d="M16 3v4M14 5h4"/></svg></span><span class="alishams-theme-setting-copy"><span class="alishams-theme-setting-title">حالت نمایش سایت</span><span class="alishams-theme-setting-state"></span></span></div><button class="alishams-theme-setting-switch" type="button" role="switch" aria-label="تغییر تم روشن و تیره" aria-checked="false"></button>';
      item.querySelector('button').addEventListener('click',()=>setMode(mode==='dark'?'light':'dark'));
      const sound=nav.querySelector('.alishams-sound-setting');
      if(sound) sound.insertAdjacentElement('afterend',item); else nav.appendChild(item);
      updateControl();
    });
  }
  function updateControl(){
    document.querySelectorAll('.alishams-theme-setting-switch').forEach(b=>{b.setAttribute('aria-checked',String(mode==='light'));b.title=mode==='light'?'تم روشن فعال است':'تم تیره فعال است'});
    document.querySelectorAll('.alishams-theme-setting-state').forEach(s=>s.textContent=mode==='light'?'روشن · زمینه سفید و طیف آبی اقیانوسی':'تیره · ظاهر اصلی استودیو');
  }
  function applyLight(el) {
    if(!(el instanceof Element) || el.closest('script,style,noscript,svg,canvas,video,audio,img,picture')) return;
    if(el.dataset.alishamsThemeManaged==='1') return;
    const cs=getComputedStyle(el);
    const bg=parse(cs.backgroundColor), color=parse(cs.color), border=parse(cs.borderTopColor);
    const parentBg=el.parentElement?parse(getComputedStyle(el.parentElement).backgroundColor):null;
    const gradientSurface=cs.backgroundImage&&cs.backgroundImage!=='none'&&(/#[\\da-f]{3,8}|rgba?\\([^)]*\\)/gi).test(cs.backgroundImage)&&cs.backgroundImage.match(/#[\\da-f]{3,8}|rgba?\\([^)]*\\)/gi).some(token=>{const stop=parse(token);return stop&&stop.a>.08&&chroma(stop)>48&&lum(stop)>.10;});
    const hasColorSurface=(bg&&chroma(bg)>48&&lum(bg)>.10)||(parentBg&&chroma(parentBg)>48&&lum(parentBg)>.10)||gradientSurface;
    if(bg && bg.a>.08 && (lum(bg)<.38 || isGreen(bg))) el.style.setProperty('background-color',mapColor(cs.backgroundColor,'background'),'important');
    if(cs.backgroundImage && cs.backgroundImage!=='none') {
      const mapped=mapGradient(cs.backgroundImage);
      if(mapped!==cs.backgroundImage) el.style.setProperty('background-image',mapped,'important');
    }
    if(color) {
      const mapped=(lum(color)>.68 && hasColorSurface)?cs.color:mapColor(cs.color,'text');
      if(mapped!==cs.color) el.style.setProperty('color',mapped,'important');
    }
    if(border && (lum(border)<.35 || isGreen(border))) el.style.setProperty('border-color',mapColor(cs.borderTopColor,'border'),'important');
    el.dataset.alishamsThemeManaged='1';
  }
  function applyTheme(){
    root.dataset.alishamsTheme=mode;
    root.style.colorScheme=mode==='light'?'light':'dark';
    if(mode==='dark'){
      root.removeAttribute('data-alishams-theme');
      document.querySelectorAll('[data-alishams-theme-managed="1"]').forEach(el=>{
        ['background-color','background-image','color','border-color'].forEach(p=>el.style.removeProperty(p));
        delete el.dataset.alishamsThemeManaged;
      });
    } else {
      document.querySelectorAll('body *').forEach(applyLight);
    }
    updateControl();
  }
  function setMode(next){
    mode=next==='light'?'light':'dark';
    try{localStorage.setItem(KEY,mode)}catch{}
    applyTheme();
  }
  function schedule(){
    if(scheduled)return; scheduled=true;
    requestAnimationFrame(()=>{scheduled=false;if(mode==='light')document.querySelectorAll('body *:not([data-alishams-theme-managed="1"])').forEach(applyLight);addControl()});
  }
  const observer=new MutationObserver(records=>{
    if(records.some(r=>r.type==='childList' && (r.addedNodes.length || r.removedNodes.length))) schedule();
  });
  observer.observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>{applyTheme();addControl()},{once:true});
  else {applyTheme();addControl()}
  window.addEventListener('pageshow',()=>{if(mode==='light')schedule()});
})();