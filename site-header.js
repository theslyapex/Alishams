(function(){
  var link=document.querySelector('link[href*="alishams-theme.css"]');
  if(!link){link=document.createElement('link');link.rel='stylesheet';(document.head||document.documentElement).appendChild(link);}
  link.href='/alishams-theme.css?v=2026122302';link.dataset.alishamsThemeStyle='true';
  var script=document.querySelector('script[src*="alishams-theme.js"]');
  if(!script){window.__alishamsThemeLoaderAdded=true;script=document.createElement('script');script.defer=true;(document.head||document.documentElement).appendChild(script);}
  if(!script.src || !script.src.includes('2026122302')){
    if(!script.hasAttribute('src')) script.src='/alishams-theme.js?v=2026122302';
  }
  script.dataset.alishamsThemeScript='true';
})();
(function(){
  if (document.querySelector('script[data-alishams-click-sound]')) return;
  var soundScript = document.createElement('script');
  soundScript.src = '/click-sound.js?v=20261212';
  soundScript.defer = true;
  soundScript.dataset.alishamsClickSound = 'true';
  (document.head || document.documentElement).appendChild(soundScript);
})();
(function(){
'use strict';
const HEADER_ID='alishamsSharedHeader';
const markup =
'<header id="alishamsSharedHeader" class="topbar site-shared-header">'+
'<div class="wrap nav site-shared-nav">'+
'<a class="brand" href="/" aria-label="علی شمس"><span class="brand-mark brand-logo"><img src="/assets/images/alishams-studio-logo.png" alt="لوگوی علی شمس" decoding="async"></span><span>علی شمس<small>Alishams DIGITAL STUDIO</small></span></a>'+
'<nav class="navlinks" id="alishamsSharedNav" aria-label="ناوبری اصلی">'+
'<a href="/#services">خدمات</a><a href="/portfolio.html">نمونه‌کارها</a><a href="/videos.html">ویدئوها</a><div class="nav-dropdown"><button class="nav-dropdown-toggle" type="button" aria-expanded="false">درباره استودیو <span aria-hidden="true">⌄</span></button><div class="nav-dropdown-menu"><a href="/about.html">درباره من</a><a href="/sitemap.xml">نقشه سایت</a></div></div>'+
'<div class="nav-dropdown"><button class="nav-dropdown-toggle" type="button" aria-expanded="false">همکاری <span aria-hidden="true">⌄</span></button><div class="nav-dropdown-menu"><a href="/codm-cp.html">خرید CP کالاف</a><a href="/pricing.html">قیمت‌گذاری</a><a href="/plus.html">عضویت پلاس+</a><a href="/packages.html">پکیج‌های فروشگاهی</a><a href="/baladi-guide.html">آموزش جامع بازی بلدی؟</a><a href="/domain-lab.html">آزمایشگاه دامنه</a><a href="/services/economic-website-package.html">پک اقتصادی طراحی سایت</a><a href="/services/economic-logo-motion-package.html">پک اقتصادی لوگو و موشن</a><a href="/#reviews">رویکرد کاری</a><a href="/#trust">شفافیت همکاری</a><a href="/contact-center.html">مرکز گفت‌وگو</a></div></div>'+
'<div class="nav-dropdown"><button class="nav-dropdown-toggle" type="button" aria-expanded="false">پیگیری <span aria-hidden="true">⌄</span></button><div class="nav-dropdown-menu"><a href="/project-tracking.html">پیگیری پروژه</a><a href="/order-tracking.html">پیگیری سفارش</a><a href="/account.html">حساب کاربری</a></div></div>'+
'<div class="nav-dropdown nav-dropdown-qa"><button class="nav-dropdown-toggle" type="button" aria-expanded="false">پرسش و گفت‌وگو <span aria-hidden="true">⌄</span></button><div class="nav-dropdown-menu nav-dropdown-menu-scroll"><a href="/#faq">پرسش‌های متداول</a><a href="/#conversation">گفت‌وگو</a></div></div>'+
'</nav><div class="nav-actions"><button class="menu-toggle" id="alishamsSharedMenuToggle" type="button" aria-label="باز کردن منو" aria-expanded="false"><span class="header-control-icon" aria-hidden="true">☰</span><span class="header-control-label">منو</span></button>'+
'<a class="account-cta" id="alishamsSharedAccount" href="/login.html" aria-label="ورود به حساب کاربری و ثبت‌نام" title="ورود به حساب کاربری و ثبت‌نام">'+
'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-1.5a4.5 4.5 0 0 0-4.5-4.5h-7A4.5 4.5 0 0 0 4 19.5V21"/><circle cx="12" cy="7.5" r="4"/><path d="M18.5 8.5h3m-1.5-1.5v3"/></svg>'+
'<span class="account-cta-label">حساب کاربری</span><span class="account-status-row"><span class="account-cta-status" hidden>واردشده‌اید</span><span class="account-plus-mark" hidden aria-label="عضویت پلاس+"><span>پلاس+</span></span></span></a></div></div></header>';
function install(){
 const already=document.getElementById(HEADER_ID);
 if(already)return;
 const mount=document.getElementById('site-header');
 const existing=mount||document.querySelector('body > header.topbar');
 const template=document.createElement('template');template.innerHTML=markup.trim();
 const header=template.content.firstElementChild;
 if(existing)existing.replaceWith(header);else if(document.body)document.body.insertBefore(header,document.body.firstChild);
 const nav=document.getElementById('alishamsSharedNav'),menu=document.getElementById('alishamsSharedMenuToggle'),account=document.getElementById('alishamsSharedAccount');
 if(!nav||!menu||!account)return;
 const closeMenu=()=>{nav.classList.remove('open');document.body.classList.remove('site-menu-open');menu.setAttribute('aria-expanded','false');const icon=menu.querySelector('.header-control-icon');if(icon)icon.textContent='☰';};
 menu.addEventListener('click',()=>{const opened=nav.classList.toggle('open');document.body.classList.toggle('site-menu-open',opened);menu.setAttribute('aria-expanded',String(opened));const icon=menu.querySelector('.header-control-icon');if(icon)icon.textContent=opened?'×':'☰';});
 nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',closeMenu));
 const dropdowns=[...nav.querySelectorAll('.nav-dropdown')];
 dropdowns.forEach(drop=>{const toggle=drop.querySelector('.nav-dropdown-toggle');toggle.addEventListener('click',e=>{e.stopPropagation();const opening=!drop.classList.contains('open');dropdowns.forEach(other=>{other.classList.remove('open');other.querySelector('.nav-dropdown-toggle').setAttribute('aria-expanded','false');});drop.classList.toggle('open',opening);toggle.setAttribute('aria-expanded',String(opening));});});
 document.addEventListener('click',e=>{if(!e.target.closest('#alishamsSharedNav'))dropdowns.forEach(drop=>{drop.classList.remove('open');drop.querySelector('.nav-dropdown-toggle').setAttribute('aria-expanded','false');});});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeMenu();dropdowns.forEach(drop=>{drop.classList.remove('open');drop.querySelector('.nav-dropdown-toggle').setAttribute('aria-expanded','false');});}});
 (async()=>{try{
   const mod=await import('https://esm.sh/@supabase/supabase-js@2');
   const client=mod.createClient('https://srfldjfrzmtnlabusssq.supabase.co','sb_publishable_UW2Wzzp8Y-KKd82nZHQUKA_RGl876RB');
   const {data,error}=await client.auth.getSession();if(error)throw error;
   if(data&&data.session){account.classList.add('is-authenticated');account.href='/account.html';account.setAttribute('aria-label','حساب کاربری؛ واردشده‌اید');account.title='حساب کاربری — واردشده‌اید';const status=account.querySelector('.account-cta-status');const row=account.querySelector('.account-status-row');if(status){status.hidden=false;status.removeAttribute('hidden');status.textContent='واردشده‌اید';status.style.setProperty('display','inline-flex','important');status.style.setProperty('color','#d9ff72','important');status.style.setProperty('-webkit-text-fill-color','#d9ff72','important');}if(row)row.style.setProperty('display','inline-flex','important');try{const plus=await fetch("https://srfldjfrzmtnlabusssq.supabase.co/functions/v1/plus-membership",{method:"POST",headers:{"Content-Type":"application/json","apikey":"sb_publishable_UW2Wzzp8Y-KKd82nZHQUKA_RGl876RB","Authorization":"Bearer "+data.session.access_token},body:JSON.stringify({action:"status"})});const pd=await plus.json();const mark=account.querySelector(".account-plus-mark");if(mark)mark.hidden=!(pd?.membership?.is_active===true);}catch(e){console.warn("Plus header status unavailable",e)}}
   else{account.classList.remove('is-authenticated');account.href='/login.html';account.setAttribute('aria-label','ورود به حساب کاربری و ثبت‌نام');account.title='ورود به حساب کاربری و ثبت‌نام';const status=account.querySelector('.account-cta-status');if(status)status.hidden=true;}
 }catch(error){console.warn('Alishams account status unavailable',error);}})();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();