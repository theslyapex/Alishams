(() => {
  'use strict';
  if (window.__alishamsThemeLoaded) return;
  window.__alishamsThemeLoaded = true;
  const KEY = 'alishamsTheme';
  const root = document.documentElement;
  let mode = 'dark';
  try { mode = localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch {}
  const BLUE = '#42A5F5';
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
    document.querySelectorAll('.alishams-theme-setting-state').forEach(s=>s.textContent=mode==='light'?'روشن · زمینه روشن و طیف آبی آسمانی':'تیره · ظاهر اصلی استودیو');
  }
  const LOGO_ZONE = '.brand-logo,.ticker-logo,.principle-logo,.logo-specimen,.logo-specimen-main,[class*="logo-container"],[class*="logo-wrap"],[class*="logo-frame"]';
  function applyLight(el) {
    if(!(el instanceof Element) || el.closest('script,style,noscript,svg,canvas,video,audio,img,picture')) return;
    // White logo artwork must retain a dark, high-contrast backing in light mode.
    if(el.matches(LOGO_ZONE) || el.closest(LOGO_ZONE)) return;
    if(el.dataset.alishamsThemeManaged==='1') return;
    const cs=getComputedStyle(el);
    const bg=parse(cs.backgroundColor), color=parse(cs.color), border=parse(cs.borderTopColor);
    const parentBg=el.parentElement?parse(getComputedStyle(el.parentElement).backgroundColor):null;
    const gradientSurface=cs.backgroundImage&&cs.backgroundImage!=='none'&&(/#[\da-f]{3,8}|rgba?\([^)]*\)/gi).test(cs.backgroundImage)&&cs.backgroundImage.match(/#[\da-f]{3,8}|rgba?\([^)]*\)/gi).some(token=>{const stop=parse(token);return stop&&stop.a>.08&&chroma(stop)>48&&lum(stop)>.10;});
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
    const textFill=parse(cs.getPropertyValue('-webkit-text-fill-color'));
    if(textFill && isGreen(textFill)) el.style.setProperty('-webkit-text-fill-color',BLUE,'important');
    if(border && (lum(border)<.35 || isGreen(border))) el.style.setProperty('border-color',mapColor(cs.borderTopColor,'border'),'important');
    const shadowProps=['text-shadow','box-shadow'];
    shadowProps.forEach(prop=>{
      const value=cs.getPropertyValue(prop);
      if(value && value!=='none'){
        const mapped=value.replace(/#[0-9a-f]{3,8}\\b|rgba?\\([^)]*\\)/gi,token=>{
          const c=parse(token);return c&&isGreen(c)?BLUE:token;
        });
        if(mapped!==value) el.style.setProperty(prop,mapped,'important');
      }
    });
    ['::before','::after'].forEach(pseudo=>{
      const ps=getComputedStyle(el,pseudo);
      if(!ps || ps.content==='none' || ps.content==='normal') return;
      const pc=parse(ps.color), pb=parse(ps.backgroundColor), pborder=parse(ps.borderTopColor);
      const values={};
      if(pc&&isGreen(pc)) values.color=BLUE;
      if(pb&&isGreen(pb)) values.background=BLUE;
      if(pborder&&isGreen(pborder)) values.border=BLUE;
      if(Object.keys(values).length){
        el.dataset.alishamsAccentPseudo='1';
        Object.entries(values).forEach(([key,value])=>el.style.setProperty('--alishams-pseudo-'+pseudo.replace(':','')+'-'+key,value));
      }
    });
    el.dataset.alishamsThemeManaged='1';
  }

  function isWhite(c) { return !!c && lum(c) > .90 && chroma(c) < 24; }
  function isLightSurface(el) {
    let p=el.parentElement;
    for(let i=0;i<9 && p;i++,p=p.parentElement){
      const s=getComputedStyle(p), bg=parse(s.backgroundColor);
      if(bg && bg.a>.08){
        if(chroma(bg)>45 && lum(bg)>.12) return false;
        return lum(bg)>.72;
      }
      if(s.backgroundImage && s.backgroundImage!=='none'){
        const tokens=s.backgroundImage.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)||[];
        const stops=tokens.map(parse).filter(c=>c && c.a>.08);
        if(stops.length){
          if(stops.some(c=>chroma(c)>45 && lum(c)>.12)) return false;
          return stops.every(c=>lum(c)>.72);
        }
      }
    }
    return false;
  }
  function setIconStyle(el, property, value) {
    if(!el.dataset.alishamsIconStyleSaved){
      el.dataset.alishamsIconStyleSaved='1';
      el.dataset.alishamsIconOriginalStyle=el.hasAttribute('style')?el.getAttribute('style'):'__none__';
    }
    el.style.setProperty(property,value,'important');
  }
  function applyIconTheme() {
    document.querySelectorAll('img').forEach(img=>{
      const current=img.getAttribute('src')||'';
      const original=img.dataset.alishamsIconOriginalSrc||current;
      const isWebsiteOrderIcon=!!img.closest('#website-order-launcher');
      if((/img\.icons8\.com/i.test(original) || isWebsiteOrderIcon) && /d9ff72/i.test(original)){
        if(!img.dataset.alishamsIconOriginalSrc) img.dataset.alishamsIconOriginalSrc=original;
        const themed=original.replace(/d9ff72/ig,'55b9f2');
        if(current!==themed) img.setAttribute('src',themed);
      }
    });
    document.querySelectorAll('svg').forEach(svg=>{
      const nodes=[svg,...svg.querySelectorAll('*')];
      for(const node of nodes){
        const s=getComputedStyle(node), color=parse(s.color), fill=parse(s.fill), stroke=parse(s.stroke);
        if(color && isGreen(color)) setIconStyle(node,'color',BLUE);
        if(fill && isGreen(fill)) setIconStyle(node,'fill',BLUE);
        if(stroke && isGreen(stroke)) setIconStyle(node,'stroke',BLUE);
        if(isLightSurface(node)){
          if(color && isWhite(color)) setIconStyle(node,'color',DARK_TEXT);
          if(fill && isWhite(fill)) setIconStyle(node,'fill',DARK_TEXT);
          if(stroke && isWhite(stroke)) setIconStyle(node,'stroke',DARK_TEXT);
        }
      }
    });
  }
  function restoreIconTheme() {
    document.querySelectorAll('[data-alishams-icon-style-saved="1"]').forEach(el=>{
      const original=el.dataset.alishamsIconOriginalStyle;
      if(original==='__none__') el.removeAttribute('style');
      else el.setAttribute('style',original);
      delete el.dataset.alishamsIconStyleSaved;
      delete el.dataset.alishamsIconOriginalStyle;
    });
    document.querySelectorAll('img[data-alishams-icon-original-src]').forEach(img=>{
      img.setAttribute('src',img.dataset.alishamsIconOriginalSrc);
      delete img.dataset.alishamsIconOriginalSrc;
    });
  }

  function installAccentPseudoRules(){
    if(document.getElementById('alishams-accent-pseudo-rules')) return;
    const style=document.createElement('style');
    style.id='alishams-accent-pseudo-rules';
    style.textContent='html[data-alishams-theme="light"] [data-alishams-accent-pseudo="1"]::before{color:var(--alishams-pseudo-before-color,inherit)!important;background-color:var(--alishams-pseudo-before-background,initial)!important;border-color:var(--alishams-pseudo-before-border,currentColor)!important}html[data-alishams-theme="light"] [data-alishams-accent-pseudo="1"]::after{color:var(--alishams-pseudo-after-color,inherit)!important;background-color:var(--alishams-pseudo-after-background,initial)!important;border-color:var(--alishams-pseudo-after-border,currentColor)!important}';
    (document.head||document.documentElement).appendChild(style);
  }
  function applyTheme(){
    installAccentPseudoRules();
    root.dataset.alishamsTheme=mode;
    root.style.colorScheme=mode==='light'?'light':'dark';
    if(mode==='dark'){
      restoreIconTheme();
      root.removeAttribute('data-alishams-theme');
      document.querySelectorAll('[data-alishams-theme-managed="1"]').forEach(el=>{
        ['background-color','background-image','color','border-color'].forEach(p=>el.style.removeProperty(p));
        delete el.dataset.alishamsThemeManaged;
      });
    } else {
      document.querySelectorAll('body *').forEach(applyLight);
      applyIconTheme();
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
    requestAnimationFrame(()=>{scheduled=false;if(mode==='light'){document.querySelectorAll('body *:not([data-alishams-theme-managed="1"])').forEach(applyLight);applyIconTheme()}addControl()});
  }
  const observer=new MutationObserver(records=>{
    if(records.some(r=>r.type==='childList' && (r.addedNodes.length || r.removedNodes.length))) schedule();
  });
  observer.observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>{applyTheme();addControl()},{once:true});
  else {applyTheme();addControl()}
  window.addEventListener('pageshow',()=>{if(mode==='light')schedule()});
})();