(()=>{'use strict';
if(window.__alishamsGlobalSearch)return;window.__alishamsGlobalSearch=true;
const normalize=s=>(s||'').toString().toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u064B-\u065F\u0670]/g,'').replace(/[\u200c\sـ]+/g,' ').trim();
const addCss=()=>{if(document.getElementById('alishamsSearchCss'))return;const l=document.createElement('link');l.id='alishamsSearchCss';l.rel='stylesheet';l.href='/site-search.css?v=1';document.head.appendChild(l)};
function ensureUI(){
 let trigger=document.getElementById('siteSearchOpen');
 if(!trigger){
  trigger=document.createElement('button');trigger.type='button';trigger.id='siteSearchOpen';trigger.className='site-search-trigger';trigger.setAttribute('aria-label','جست‌وجو در تمام سایت');trigger.innerHTML='<span class="search-trigger-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg></span><span class="search-trigger-label">جست‌وجو در سایت</span>';
  const actions=document.querySelector('.site-shared-header .nav-actions,.nav-actions');
  if(actions)actions.insertBefore(trigger,actions.firstChild);
  else {const h=document.querySelector('header');if(h){trigger.classList.add('site-search-standalone');h.appendChild(trigger)}else{trigger.classList.add('site-search-floating');document.body.appendChild(trigger)}}
 }
 let overlay=document.getElementById('siteSearchOverlay');
 if(!overlay){overlay=document.createElement('div');overlay.className='site-search-overlay';overlay.id='siteSearchOverlay';overlay.setAttribute('aria-hidden','true');overlay.innerHTML='<section class="site-search-dialog" role="dialog" aria-modal="true" aria-labelledby="siteSearchTitle"><div class="site-search-top"><div><span class="site-search-kicker">ALISHAMS DIGITAL STUDIO</span><h2 id="siteSearchTitle">جست‌وجو در تمام وب‌سایت</h2></div><button class="site-search-close" id="siteSearchClose" type="button" aria-label="بستن">×</button></div><label class="site-search-field"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg><input id="siteSearchInput" type="search" placeholder="نام خدمت، مقاله، ابزار یا هر موضوعی..." autocomplete="off"></label><div class="site-search-meta"><span id="siteSearchCount">در حال آماده‌سازی فهرست جست‌وجو...</span><span>جست‌وجو در محتوای عمومی سایت</span></div><div class="site-search-results" id="siteSearchResults" aria-live="polite"></div><div class="site-search-foot">برای بستن، کلید Escape را بزنید.</div></section>';document.body.appendChild(overlay)}
 return {trigger,overlay,input:document.getElementById('siteSearchInput'),results:document.getElementById('siteSearchResults'),count:document.getElementById('siteSearchCount'),close:document.getElementById('siteSearchClose')};
}
function init(){
 addCss();const ui=ensureUI();if(!ui.input||!ui.results)return;
 let items=[];
 const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function render(q){
  const terms=normalize(q).split(' ').filter(Boolean);
  if(!terms.length){ui.count.textContent='عبارت موردنظرت را جست‌وجو کن';ui.results.innerHTML='<div class="site-search-empty">نام خدمت، موضوع مقاله، ابزار یا بخشی از محتوای سایت را وارد کن.</div>';return}
  const scored=items.map(x=>{const title=normalize(x.title),desc=normalize(x.description),body=normalize(x.content),hay=title+' '+desc+' '+body;let score=0;for(const t of terms){if(title.includes(t))score+=12;if(desc.includes(t))score+=5;if(body.includes(t))score+=Math.min(5,(body.split(t).length-1));}return {x,score,hay}}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,12);
  ui.count.textContent=scored.length+' نتیجه از '+items.length+' صفحه';
  ui.results.innerHTML=scored.length?scored.map(({x})=>{const t=terms.find(z=>normalize(x.content).includes(z))||terms[0],body=x.description||x.content;const at=normalize(body).indexOf(t);const snippet=at>=0?body.slice(Math.max(0,at-65),Math.min(body.length,at+145)):body.slice(0,170);return '<a class="site-search-result" href="'+esc(x.url)+'"><span class="site-search-result-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h9l5 5v10H5zM14 4.5v5h5M8 14h8M8 17h6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span><strong>'+esc(x.title)+'</strong><small>'+esc(snippet)+'</small></span><i>↗</i></a>'}).join(''):'<div class="site-search-empty">نتیجه‌ای پیدا نشد. عبارت دیگری را امتحان کن.</div>';
 }
 function show(){ui.overlay.classList.add('is-open');ui.overlay.setAttribute('aria-hidden','false');document.body.classList.add('site-search-locked');setTimeout(()=>ui.input.focus(),60)}
 function hide(){ui.overlay.classList.remove('is-open');ui.overlay.setAttribute('aria-hidden','true');document.body.classList.remove('site-search-locked')}
 ui.trigger.addEventListener('click',show);ui.close?.addEventListener('click',hide);ui.overlay.addEventListener('click',e=>{if(e.target===ui.overlay)hide()});ui.input.addEventListener('input',()=>render(ui.input.value));
 document.addEventListener('keydown',e=>{if(e.key==='Escape')hide();if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();show()}});
 fetch('/search-index.json?v=1',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('index unavailable');return r.json()}).then(data=>{items=Array.isArray(data.items)?data.items:[];ui.count.textContent='جست‌وجو در '+items.length+' صفحه عمومی';render('')}).catch(()=>{ui.count.textContent='فهرست جست‌وجو هنوز آماده نیست';ui.results.innerHTML='<div class="site-search-empty">لطفاً چند لحظه دیگر دوباره تلاش کن.</div>'});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();