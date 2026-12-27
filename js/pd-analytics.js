// Optional audience measurement for public pages. No third-party request before consent.
(() => {
  'use strict';
  const id = document.currentScript?.dataset.ga;
  const key = 'pd.analytics.v1';
  if (!/^G-[A-Z0-9]{6,15}$/.test(id || '') || /^G-X+$/.test(id) ||
      location.origin !== 'https://praia.digital' || window !== window.top ||
      document.getElementById('pd-privacy-controls')) return;
  const url = document.querySelector('link[rel="canonical"]')?.href;
  if (!url || url !== location.origin + location.pathname) return;
  const english = document.documentElement.lang.startsWith('en');
  const tr = (pt,en) => english ? en : pt;
  const box = document.createElement('aside');
  box.id = 'pd-privacy-controls';
  box.setAttribute('aria-label',tr('Privacidade e estatísticas','Privacy and analytics'));
  box.style.cssText = 'font:1rem/1.55 system-ui;color:#102f44;background:#f2f8fc;padding:1em;text-align:center;display:block;overflow-wrap:anywhere';
  const note = document.createElement('p');
  note.setAttribute('role','status');
  note.style.cssText = 'color:#102f44;margin:0 auto .6em;max-width:52em';
  const policy = document.createElement('a');
  policy.href = '/politica-de-privacidade.html#estatisticas';
  policy.textContent = tr('Privacidade','Privacy');
  policy.style.cssText = 'display:inline-block;color:#064d70;text-decoration:underline;padding:.75em';
  box.append(note);
  const button = (label,handler) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.style.cssText = 'font:inherit;min-height:44px;border:2px solid #135577;border-radius:6px;padding:.45em .9em;background:white;color:#103c58;cursor:pointer;margin:.25em;outline-offset:3px';
    el.addEventListener('click',handler);
    box.append(el);
    return el;
  };
  let active = false;
  const read = () => { try { return localStorage.getItem(key); } catch { return null; } };
  function start() {
    if (read() !== 'yes' || location.search || location.hash || (document.referrer || '').includes('?') || (document.referrer || '').includes('#')) return;
    if (active) { window['ga-disable-' + id] = false; return; }
    if (document.querySelector('script[src*="googletagmanager.com/gtag/js"]')) return;
    active = true;
    window['ga-disable-' + id] = false;
    window.pdAnalyticsLayer = [];
    function tag(){ window.pdAnalyticsLayer.push(arguments); }
    tag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
    tag('js',new Date());
    tag('config',id,{page_location:url, page_referrer:'', page_title:location.pathname,
      allow_google_signals:false,allow_ad_personalization_signals:false,
      cookie_domain:'none',cookie_expires:15552000});
    const script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id + '&l=pdAnalyticsLayer';
    document.head.append(script);
  }
  function stop() {
    window['ga-disable-' + id] = true;
    for (const name of ['_ga','_ga_' + id.slice(2)]) {
      document.cookie = name + '=;path=/;max-age=0;SameSite=Lax;Secure';
    }
  }
  function select(value) {
    try { localStorage.setItem(key,value); } catch {
      stop();
      note.textContent = tr('Não foi possível salvar. Estatísticas desativadas.','Unable to save. Analytics disabled.');
      return;
    }
    if (value === 'yes') start(); else stop();
    show(value);
    change.focus();
  }
  const accept = button(tr('Aceitar estatísticas','Accept analytics'),()=>select('yes'));
  const reject = button(tr('Recusar estatísticas','Reject analytics'),()=>select('no'));
  const change = button(tr('Alterar escolha','Change preference'),()=>{show(null);accept.focus();});
  box.append(policy);
  const choices = document.getElementById('pd-statistics-settings');
  (choices || document.body).append(box);
  function show(value) {
    const chosen = ['yes','no'].includes(value);
    accept.hidden = reject.hidden = chosen;
    change.hidden = !chosen;
    for (const control of [accept,reject,change]) control.style.display = control.hidden ? 'none' : 'inline-block';
    note.textContent = !chosen ? tr('Podemos usar cookies do Google Analytics para medir visitas? Você pode recusar e continuar usando o site.','May we use Google Analytics cookies to measure visits? You can decline and keep using the site.') :
      value === 'yes' ? tr('Estatísticas permitidas.','Analytics allowed.') : tr('Estatísticas recusadas.','Analytics declined.');
  }
  window.addEventListener('storage', e => {
    if (e.key !== key && e.key !== null) return;
    if (read() !== 'yes') stop();
    show(read());
  });
  window.addEventListener('pageshow', () => {
    if (active && read() !== 'yes') stop();
    show(read());
  });
  show(read());
  start();
})();