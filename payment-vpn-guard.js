(() => {
  'use strict';
  const ENDPOINT = 'https://srfldjfrzmtnlabusssq.supabase.co/functions/v1/vpn-status';
  const PUBLIC_KEY = 'sb_publishable_UW2Wzzp8Y-KKd82nZHQUKA_RGl876RB';
  let activeCheck = null;

  function ensureNotice() {
    let modal = document.getElementById('alishams-payment-vpn-guard');
    if (modal) return modal;
    const style = document.createElement('style');
    style.id = 'alishams-payment-vpn-guard-style';
    style.textContent = `
      #alishams-payment-vpn-guard[hidden]{display:none!important}
      #alishams-payment-vpn-guard{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:20px;direction:rtl;font-family:Estedad,Tahoma,sans-serif;background:rgba(3,5,8,.78);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px)}
      #alishams-payment-vpn-guard .apvg-panel{position:relative;width:min(420px,100%);padding:27px 24px 22px;border:1px solid rgba(217,255,114,.28);border-radius:25px;background:radial-gradient(circle at 50% 0,rgba(217,255,114,.12),transparent 42%),linear-gradient(145deg,#191e20,#0d1016 72%,#171526);box-shadow:0 24px 80px #000b,0 0 35px #d9ff7210;text-align:center;color:#f5f7f0;animation:apvg-in .24s ease both}
      #alishams-payment-vpn-guard .apvg-icon{display:grid;place-items:center;width:76px;height:76px;margin:0 auto 15px;border:1px solid #d9ff7240;border-radius:22px;background:#d9ff7210}
      #alishams-payment-vpn-guard .apvg-icon img{width:54px;height:54px;object-fit:contain}
      #alishams-payment-vpn-guard h2{margin:0 0 10px;color:#e5ff9b;font-size:19px;font-weight:850}
      #alishams-payment-vpn-guard p{margin:0;color:#d0d2d3;font-size:13px;line-height:2.15}
      #alishams-payment-vpn-guard .apvg-highlight{display:block;margin:15px 0 19px;padding:12px 13px;border:1px solid #d9ff7230;border-radius:13px;background:#d9ff720b;color:#eff8d7;font-size:12px;font-weight:750;line-height:2}
      #alishams-payment-vpn-guard button{width:100%;min-height:47px;border:0;border-radius:13px;background:#d9ff72;color:#11140b;font:800 13px Estedad,Tahoma,sans-serif;cursor:pointer}
      #alishams-payment-vpn-guard button:focus-visible{outline:3px solid #fff;outline-offset:3px}
      @keyframes apvg-in{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
      @media(prefers-reduced-motion:reduce){#alishams-payment-vpn-guard .apvg-panel{animation:none}}
    `;
    document.head.appendChild(style);
    modal = document.createElement('div');
    modal.id = 'alishams-payment-vpn-guard';
    modal.hidden = true;
    modal.setAttribute('role','alertdialog');
    modal.setAttribute('aria-modal','true');
    modal.setAttribute('aria-labelledby','apvg-title');
    modal.innerHTML = '<section class="apvg-panel"><div class="apvg-icon"><img src="https://img.icons8.com/fluency/96/vpn.png" alt="" width="54" height="54"></div><h2 id="apvg-title">برای پرداخت، VPN را خاموش کن</h2><p>سامانه امنیت اتصال، فعال بودن VPN یا ابزار تغییر IP را تشخیص داده است. برای جلوگیری از اختلال در پرداخت زیبال، ادامه خرید موقتاً متوقف شد.</p><span class="apvg-highlight">VPN را خاموش کن، سپس صفحه را رفرش کن و خرید را دوباره ثبت و پرداخت کن.</span><button type="button" id="apvg-confirm">متوجه شدم</button></section>';
    document.body.appendChild(modal);
    modal.querySelector('#apvg-confirm').addEventListener('click', () => { modal.hidden = true; });
    modal.addEventListener('click', event => { if (event.target === modal) modal.hidden = true; });
    return modal;
  }

  async function checkVpn() {
    if (activeCheck) return activeCheck;
    activeCheck = (async () => {
      try {
        const response = await fetch(ENDPOINT, {
          method: 'GET',
          headers: { apikey: PUBLIC_KEY },
          cache: 'no-store',
          credentials: 'omit'
        });
        if (!response.ok) throw new Error('VPN status unavailable');
        const result = await response.json();
        return result?.ok === true && result.is_vpn === true;
      } catch (error) {
        console.warn('[Alishams] VPN payment check unavailable; allowing payment flow.', error);
        return false;
      } finally {
        activeCheck = null;
      }
    })();
    return activeCheck;
  }

  window.alishamsPaymentVpnCheck = async function () {
    const isVpn = await checkVpn();
    if (!isVpn) return false;
    const modal = ensureNotice();
    modal.hidden = false;
    modal.querySelector('#apvg-confirm').focus();
    return true;
  };
})();