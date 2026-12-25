// Appli installable + notifications (espace artisan).
(function () {
  // La pastille sur l'icône de l'appli s'efface dès que l'artisan ouvre Ouvrago.
  const clearBadge = () => { if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); };
  clearBadge();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) clearBadge(); });
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  const $ = (id) => document.getElementById(id);
  const box = $('pwa'), nudge = $('pwa-nudge');
  const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const isMobile = matchMedia('(max-width: 900px), (pointer: coarse)').matches;
  const canPush = 'PushManager' in window && 'Notification' in window;
  let deferred = null;
  const show = (id, on) => { const el = $(id); if (el) el.style.display = on ? '' : 'none'; };
  const status = (t) => { const el = $('pwa-status'); if (el) el.textContent = t; };
  const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
  const post = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* navigation privée */ } } };

  async function subscription() {
    if (!canPush) return null;
    const reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
  }
  async function enablePush() {
    if (await Notification.requestPermission() !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    const key = await (await fetch('/app/push/cle', { credentials: 'same-origin' })).text();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
    const r = await post('/app/push/abonner', sub.toJSON());
    if (!r.ok) throw new Error('serveur injoignable');
    await post('/app/push/test');
    return true;
  }

  // ---- Page « Appli & notifications » ----
  async function refresh() {
    if (!box) return;
    show('pwa-ios', isIos && !isStandalone);
    show('pwa-installed', isStandalone);
    if (!canPush) { show('pwa-on', false); show('pwa-off', false); status(isIos ? "Sur iPhone, installez d'abord l'appli (étapes ci-dessous), puis ouvrez-la depuis l'icône sur l'écran d'accueil pour activer les notifications." : 'Ce navigateur ne gère pas les notifications.'); return; }
    const sub = await subscription();
    show('pwa-on', !sub); show('pwa-off', !!sub); show('pwa-test', !!sub);
    status(sub ? 'Notifications activées sur cet appareil.' : Notification.permission === 'denied' ? 'Notifications bloquées : autorisez-les dans les réglages du téléphone (ou du navigateur) pour Ouvrago.' : 'Notifications pas encore activées sur cet appareil.');
  }

  // ---- Encart du tableau de bord : installer l'appli, puis activer les notifications ----
  const SHARE = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M7 11H5v10h14V11h-2"/></svg>';
  const DOTS = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>';
  const steps = () => isIos
    ? `<ol class="steps"><li>Touchez ${SHARE} <b>Partager</b> dans la barre de Safari.</li><li>Faites défiler et choisissez <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>.</li><li>Ouvrez Ouvrago depuis la nouvelle icône et activez les notifications.</li></ol>`
    : `<ol class="steps"><li>Touchez ${DOTS} le menu du navigateur, en haut à droite.</li><li>Choisissez <b>Installer l'application</b> (ou <b>Ajouter à l'écran d'accueil</b>).</li><li>Ouvrez Ouvrago depuis la nouvelle icône.</li></ol>`;
  async function renderNudge() {
    if (!nudge) return;
    const hidden = Number(store.get('ouvrago-nudge') || 0);
    if (Date.now() - hidden < 14 * 86400000) { nudge.hidden = true; return; }
    let html = '';
    if (!isStandalone && isMobile) {
      html = `<div class="nt"><b>Mettez Ouvrago sur votre écran d'accueil</b><span>L'appli s'ouvre d'un geste, en plein écran, et vous prévient à chaque nouvelle demande.</span></div>
<div class="na">${deferred ? '<button class="btn sm" data-nudge="install">Installer</button>' : '<button class="btn sm" data-nudge="how">Comment faire</button>'}</div><div class="nhow" hidden>${steps()}</div>`;
    } else if (canPush && Notification.permission === 'default' && !(await subscription())) {
      html = `<div class="nt"><b>Soyez prévenu à chaque nouvelle demande</b><span>Une notification sur ce ${isMobile ? 'téléphone' : 'poste'} dès qu'un client remplit le formulaire, rate un appel ou accepte un devis.</span></div>
<div class="na"><button class="btn sm" data-nudge="push">Activer les notifications</button></div>`;
    }
    if (!html) { nudge.hidden = true; return; }
    nudge.innerHTML = `<span class="sic info"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg></span>${html}<button class="nx" data-nudge="close" aria-label="Masquer">×</button>`;
    nudge.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; show('pwa-install', true); renderNudge(); });
  window.addEventListener('appinstalled', () => { deferred = null; show('pwa-install', false); if (nudge) nudge.hidden = true; status("Appli installée. Ouvrez-la depuis l'écran d'accueil et activez les notifications."); });

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    const id = t.id, n = t.getAttribute('data-nudge');
    if ((id === 'pwa-install' || n === 'install') && deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; show('pwa-install', false); renderNudge(); }
    if (n === 'how') { const h = nudge.querySelector('.nhow'); h.hidden = !h.hidden; }
    if (n === 'close') { store.set('ouvrago-nudge', String(Date.now())); nudge.hidden = true; }
    if (n === 'push') {
      t.disabled = true;
      try { await enablePush(); } catch (err) { t.disabled = false; t.textContent = 'Réessayer'; return; }
      nudge.innerHTML = '<div class="nt"><b>Notifications activées</b><span>Une notification de test arrive dans quelques secondes.</span></div>';
      setTimeout(() => { nudge.hidden = true; }, 6000);
    }
    if (id === 'pwa-on') {
      try { await enablePush(); } catch (err) { status("Impossible d'activer les notifications : " + err.message); return; }
      refresh();
    }
    if (id === 'pwa-off') {
      const sub = await subscription();
      if (sub) { await post('/app/push/desabonner', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      refresh();
    }
    if (id === 'pwa-test') { await post('/app/push/test'); status('Notification de test envoyée. Elle arrive en quelques secondes.'); }
  });
  refresh(); renderNudge();
})();

// Devis : totaux recalculés pendant la saisie.
(function () {
  const form = document.querySelector('form[data-quote]');
  if (!form) return;
  // Même règle que parseNumber (src/util.js) : « 1.250,50 » et « 1.250 » valent 1250,50 et 1250.
  const num = (v) => {
    let t = String(v || '').replace(/[\s\u00a0\u202f'€]/g, '');
    const sign = t.startsWith('-') ? -1 : 1;
    t = t.replace(/^[-+]/, '');
    if (!/^[\d.,]*\d[\d.,]*$/.test(t)) return 0;
    const comma = t.lastIndexOf(','), dot = t.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) t = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    else t = t.replace(',', '.');
    const n = sign * Number(t);
    return isFinite(n) ? n : 0;
  };
  const eur = (n) => n.toLocaleString('fr-BE', { style: 'currency', currency: 'EUR' });
  function update() {
    let ht = 0;
    form.querySelectorAll('tbody tr').forEach((tr) => {
      const [d, q, , p] = tr.querySelectorAll('input');
      const t = d.value.trim() ? (num(q.value) || 1) * num(p.value) : 0;
      ht += t;
      const cell = tr.querySelector('.lt'); if (cell) cell.textContent = t ? eur(t) : '';
    });
    const rate = num(form.querySelector('[name=vat]').value);
    const tva = Math.round(ht * rate) / 100;
    form.querySelector('[data-totals]').innerHTML = `Total HTVA <b>${eur(ht)}</b> · TVA <b>${eur(tva)}</b> · <span style="font-size:20px">Total TVAC <b>${eur(ht + tva)}</b></span>`;
  }
  form.addEventListener('input', update); form.addEventListener('change', update); update();
})();

// Menu « Plus » sur mobile : se ferme en touchant ailleurs.
document.addEventListener('click', (e) => {
  if (document.body.classList.contains('menu-open') && !e.target.closest('.more-menu,.tabbar')) document.body.classList.remove('menu-open');
});
// Lignes cliquables (tableaux et listes).
document.addEventListener('click', (e) => {
  const row = e.target.closest('[data-href]');
  if (row && !e.target.closest('a,button,form,input,select,textarea')) location.href = row.getAttribute('data-href');
});
// Devis : « Ajouter une ligne » copie une ligne vide.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-addline]'); if (!b) return;
  const body = document.querySelector('form[data-quote] tbody'); if (!body) return;
  const tr = body.lastElementChild.cloneNode(true);
  tr.querySelectorAll('input').forEach((i) => { i.value = ''; });
  const lt = tr.querySelector('.lt'); if (lt) lt.textContent = '';
  body.appendChild(tr); tr.querySelector('input').focus();
});

// Réglages : disponibilité de l'adresse du mini-site pendant la saisie.
(function () {
  const input = document.querySelector('[data-slugcheck]'), msg = document.getElementById('slug-msg');
  if (!input || !msg) return;
  let t = null;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      try {
        const r = await fetch('/app/adresse-dispo?v=' + encodeURIComponent(input.value), { credentials: 'same-origin' });
        const j = await r.json();
        msg.textContent = j.msg;
        msg.style.color = j.ok ? '#15803d' : '#b91c1c';
      } catch (e) { /* hors ligne : la vérification se fait à l'enregistrement */ }
    }, 300);
  });
})();

// Bouton « Copier » à côté d'un lien
document.addEventListener('click', function (e) {
  const b = e.target.closest && e.target.closest('[data-copy]');
  if (!b) return;
  const input = document.getElementById(b.dataset.copy), label = b.textContent;
  const done = function () { b.textContent = 'Copié'; setTimeout(function () { b.textContent = label; }, 1600); };
  input.select();
  if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(done, function () { if (document.execCommand('copy')) done(); });
  else if (document.execCommand('copy')) done();
});
