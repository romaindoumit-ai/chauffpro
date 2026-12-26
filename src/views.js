const { esc, displayPhone } = require('./util');
const { STATUSES } = require('./defaults');

// app = page de l'espace artisan : l'appli peut être installée sur le téléphone.
const PWA = `<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#ffffff"><link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Ouvrago"><meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="format-detection" content="telephone=no">
<script>if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){})</script>`;
// meta = balises en plus pour Google (description, canonical, robots, données structurées), déjà échappées.
// fondateur : style propre à l'espace fondateur (public/fondateur.css), jamais chargé chez un artisan.
const head = (title, color, { app, lang = 'fr', meta = '', fondateur } = {}) => `<!doctype html><html lang="${lang === 'nl' ? 'nl' : 'fr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1${app ? ',viewport-fit=cover' : ''}">
<title>${esc(title)}</title>${meta}<link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/style.css?v=11">${fondateur ? '<link rel="stylesheet" href="/fondateur.css?v=2">' : ''}${app ? (fondateur ? PWA.replace('content="#ffffff"', `content="${fondateur}"`) : PWA) : '<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/icons/icon.svg" type="image/svg+xml">'}${color ? `<style>:root{--c:${esc(color)}}</style>` : ''}</head>`;

const APP_NAME = () => process.env.APP_NAME || 'Ouvrago';

// Icônes au trait (24×24), dessinées pour l'interface. Aucune dépendance externe.
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6Z"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1Z"/>',
  form: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6M9 11h6M9 15h3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/>',
  missed: '<path d="m16 2 6 6M22 2l-6 6"/><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  grid: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15v2M11 11v6M15 7v10M19 12v5"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  euro: '<path d="M4 10h12M4 14h9"/><path d="M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8a7.7 7.7 0 0 0 5.2-2"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9Z"/>',
  print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3.3.3 1.5 1.4 2.8 2.5 2.8Z"/>',
  drop: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5S12.5 5.5 12 3c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7Z"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9Z"/>',
  roof: '<path d="M2 12 12 4l10 8"/><path d="M5 10v10h14V10"/><path d="M9 20v-5h6v5"/>',
  saw: '<path d="m15 12-8.4 8.4a2.1 2.1 0 0 1-3-3L12 9"/><path d="M17.6 15 22 10.6M20.9 11.7l-6.6-6.6a2.8 2.8 0 0 1-.8-2V2.3l4.3 4.3a2.8 2.8 0 0 1 2 .8L22 9.6"/>',
  brush: '<path d="m9.1 11.6 9.4-9.4a2.1 2.1 0 0 1 3 3l-9.4 9.4"/><path d="M7 14c-1.7 0-3 1.3-3 3 0 1.3-2.5 1.5-2 2 1.1 1.1 2.5 2 4 2 2.2 0 4-1.8 4-4a3 3 0 0 0-3-3Z"/>',
  hammer: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9.3h18M3 14.7h18M9 4v5.3M15 9.3v5.4M9 14.7V20"/>',
};
const icon = (k, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[k] || ''}</svg>`;
// Même logo que le site ouvrago.be : toit et cercle.
const MARK = '<svg viewBox="70 90 372 320" aria-hidden="true"><path d="M100 250 L256 116 L412 250" fill="none" stroke="currentColor" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/><circle cx="256" cy="320" r="72" fill="none" stroke="currentColor" stroke-width="40"/></svg>';
const TRADE_ICON = { chauffagiste: 'flame', plombier: 'drop', electricien: 'bolt', couvreur: 'roof', menuisier: 'saw', peintre: 'brush', renovation: 'hammer', electromenager: 'tool', demenageur: 'home' };
const initials = (s) => String(s || '').split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '·';

function appLayout(req, title, body, active = '') {
  const a = req.account;
  const TR = require('./trades');
  const tk = TR.tradeKey(a.trade);
  const counts = req.navCounts || {};
  const main = [['/app', 'Tableau de bord', 'home', 'home'], ['/app/demandes', 'Demandes & devis', 'demandes', 'inbox', counts.nouveau], ['/app/agenda', 'Agenda', 'agenda', 'cal'],
    ...(tk === 'chauffagiste' ? [['/app/entretiens', 'Entretiens', 'entretiens', 'flame']] : []), ['/app/messages', 'Messages programmés', 'messages', 'send'], ['/app/avis-anciens-clients', 'Avis des anciens clients', 'avis_anciens', 'star'], ['/app/rapport', 'Bilan mensuel', 'rapport', 'chart']];
  const conf = [['/app/integration', 'Formulaire, site & appels', 'integration', 'form'], ...(require('./ai').enabled() ? [['/app/avis-google', 'Répondre aux avis', 'avis', 'star']] : []), ['/app/prix', 'Prix & réglages de devis', 'prix', 'euro'], ['/app/appli', 'Appli & notifications', 'appli', 'bell'],
    ...(a.is_admin || req.member ? [] : [['/app/equipe', 'Équipe', 'equipe', 'users']]), ...(a.is_admin || a.is_demo || req.member ? [] : [['/app/abonnement', 'Abonnement', 'abonnement', 'euro']]), ['/app/reglages', 'Réglages', 'reglages', 'gear']];
  if (req.adminId && !a.is_admin) conf.push(['/admin', 'Mon espace fondateur', 'admin', 'grid']);
  // Le fondateur a son propre menu : ses clients à lui, pas les outils d'un artisan.
  const F = a.is_admin ? {
    main: [['/admin', 'Accueil', 'admin', 'home'], ['/admin/clients', 'Mes clients', 'clients', 'users'], ['/admin/interesses', 'Artisans intéressés', 'interesses', 'phone', counts.interesses], ['/admin/demos', 'Démos prospects', 'demos', 'eye'], ['/admin/visites', 'Visites du site', 'visites', 'chart'], ['/admin/factures', 'Factures Ouvrago', 'factures', 'euro']],
    conf: [['/app/messages?statut=envoye', 'Mes alertes reçues', 'messages', 'bell'], ['/app/appli', 'Appli & notifications', 'appli', 'send'], ['/admin/textes-devis', 'Textes à faire relire', 'textes', 'file'], ['/admin/systeme', 'État du système', 'systeme', 'tool'], ['/app/reglages', 'Réglages', 'reglages', 'gear']],
    tabs: [['/admin', 'Accueil', 'admin', 'home'], ['/admin/clients', 'Clients', 'clients', 'users'], ['/admin/interesses', 'Intéressés', 'interesses', 'phone', counts.interesses], ['/admin/demos', 'Démos', 'demos', 'eye']],
  } : null;
  const M = F || { main, conf, tabs: [['/app', 'Accueil', 'home', 'home'], ['/app/demandes', 'Demandes', 'demandes', 'inbox'], ['/app/agenda', 'Agenda', 'agenda', 'cal'], ['/app/rapport', 'Bilan', 'rapport', 'chart']] };
  const inTabs = new Set(M.tabs.map((t) => t[2]));
  const link = ([h, l, k, ic, n]) => `<a class="nav${k === active ? ' on' : ''}" href="${h}">${icon(ic)}${l}${n ? `<span class="count">${n}</span>` : ''}</a>`;
  const logout = `<form method="post" action="/deconnexion"><button>${icon('out')}Se déconnecter</button></form>`;
  const imp = req.adminId && req.adminId !== a.id ? `<div class="banner info">Vous êtes connecté en tant que <b>${esc(a.company_name)}</b>. <form method="post" action="/admin/retour"><button class="btn sm sec">Revenir à mon espace fondateur</button></form></div>` : '';
  const sim = req.simulation && !a.is_demo ? `<div class="banner">Mode simulation : aucun SMS ni e-mail réel n'est envoyé pour le moment${a.is_admin || req.adminId ? ' (clé Brevo absente)' : ''}. Tout est quand même enregistré ici.</div>` : '';
  const demo = a.is_demo ? `<div class="demobar"><div class="t"><span class="tag">Compte de démonstration</span><span class="long">Clients fictifs, aucun SMS ni e-mail n'est envoyé. Ouvrez une demande, préparez un devis, cliquez sur « Chantier terminé » : tout fonctionne.${a.is_demo === 1 ? ' Ce compte s\'efface tout seul demain.' : ''}</span><span class="short">Clients fictifs, rien n'est envoyé.</span></div>${a.is_demo === 1 ? `<a class="btn sm" href="/rappelez-moi?de=demo">Je veux ${esc(APP_NAME())}</a>` : ''}</div>` : '';
  const flash = req.query.ok ? `<div class="flash">${esc(req.query.ok)}</div>` : req.query.err ? `<div class="flash err">${esc(req.query.err)}</div>` : '';
  const tab = ([h, l, k, ic, n]) => `<a href="${h}" class="${k === active ? 'on' : ''}">${icon(ic)}${l}${n ? `<i>${n}</i>` : ''}</a>`;
  const inMore = !inTabs.has(active);
  return `${head(`${title} · ${APP_NAME()}`, null, { app: true, fondateur: F && '#0c0d0f' })}<body${F ? ` class="fd${active === 'admin' ? ' fd-home' : ''}"` : ''}><div class="shell"><nav class="side" aria-label="Menu">
<div class="brand"><span class="mark">${MARK}</span>${esc(APP_NAME())}</div>
<div class="company">${F ? `<span class="ico">${icon('grid')}</span><div><strong>Espace fondateur</strong><small>Vos clients à vous</small></div>` : `<span class="ico">${icon(TRADE_ICON[tk] || 'tool')}</span><div><strong>${esc(a.company_name)}</strong><small>${esc(TR.tradeLabel(a))}${a.city ? ` · ${esc(a.city)}` : ''}</small></div>`}</div>
${M.main.map(link).join('')}<div class="navlbl">Configuration</div>${M.conf.map(link).join('')}
<div class="foot">${logout}<a class="legal-mini" href="/conditions-generales">Conditions</a> · <a class="legal-mini" href="/confidentialite">Confidentialité</a> · <a class="legal-mini" href="/mentions-legales">Mentions légales</a></div></nav>
<div class="workspace"><header class="top"><a class="mob-brand" href="${F ? '/admin' : '/app'}"><span class="mark">${MARK}</span></a>
<form class="search" method="get" action="${F ? '/admin/clients' : '/app/demandes'}" role="search">${icon('search')}<input name="q" placeholder="${F ? 'Rechercher un de mes clients…' : 'Rechercher un client, un devis…'}" aria-label="Rechercher"></form>
<span class="sp"></span>${a.is_demo ? '<span class="demo-flag"><i></i><span>Démo · données fictives</span></span>' : ''}<span class="avatar" title="${esc(req.member ? req.member.name : a.owner_name || a.company_name)}">${esc(initials(req.member ? req.member.name : a.owner_name || a.company_name))}</span></header>
<main class="main">${imp}${demo}${sim}${flash}${body}</main></div></div>
<nav class="tabbar" aria-label="Navigation">${M.tabs.map(tab).join('')}<button type="button" class="${inMore ? 'on' : ''}" onclick="document.body.classList.toggle('menu-open')">${icon('more')}Plus</button></nav>
<div class="more-menu">${[...M.main.filter((x) => F ? !inTabs.has(x[2]) : main.indexOf(x) > 1), ...M.conf].map(link).join('')}${logout}<p class="legal-mini-row"><a href="/conditions-generales">Conditions</a> · <a href="/confidentialite">Confidentialité</a> · <a href="/mentions-legales">Mentions légales</a></p></div>
<script src="/app.js?v=7" defer></script>${F ? '<script src="/fondateur.js?v=2" defer></script>' : ''}</body></html>`;
}

/** Date lisible : « aujourd'hui 8:12 », « hier 18:05 », « demain 9:00 », « jeu. 3 déc. ». */
function when(iso) {
  if (!iso) return '';
  const d = new Date(iso), tz = { timeZone: 'Europe/Brussels' };
  const ymd = (x) => x.toLocaleDateString('fr-CA', tz);
  const hm = d.toLocaleTimeString('fr-BE', { ...tz, hour: '2-digit', minute: '2-digit' }).replace(/^0/, '');
  const now = new Date(), day = 86400000;
  if (ymd(d) === ymd(now)) return `aujourd'hui ${hm}`;
  if (ymd(d) === ymd(new Date(now - day))) return `hier ${hm}`;
  if (ymd(d) === ymd(new Date(+now + day))) return `demain ${hm}`;
  const lbl = d.toLocaleDateString('fr-BE', { ...tz, weekday: 'short', day: 'numeric', month: 'short' });
  return Math.abs(d - now) < 6 * day ? `${lbl} ${hm}` : lbl;
}

/** En-tête de page : titre, sous-titre, boutons. */
const pageHead = (title, sub = '', actions = '') => `<div class="vhead"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${actions ? `<div class="acts">${actions}</div>` : ''}</div>`;

// legal : ajoute le pied de page « Mentions légales · Confidentialité · Conditions générales » d'Ouvrago
// (pages d'Ouvrago seulement, jamais sur le formulaire ou le mini-site d'un artisan).
function publicLayout(title, body, { color, embed, app, lang, legal, wide, meta } = {}) {
  return `${head(title, color, { app, lang, meta })}<body${embed ? ' style="background:transparent"' : ''}><div class="pub${wide ? ' wide' : ''}"${embed ? ' style="padding:0"' : ''}>${body}</div>${legal || wide ? require('./legal').footer() : ''}</body></html>`;
}

const badge = (s, short) => { const x = STATUSES[s] || { label: s }; const l = short ? x.label.replace(' (relances actives)', '') : x.label; return `<span class="badge st-${esc(s)}">${esc(l)}</span>`; };
const fullName = (l) => esc([l.first_name, l.last_name].filter(Boolean).join(' ') || displayPhone(l.phone) || l.email || 'Sans nom');

module.exports = { head, appLayout, publicLayout, badge, fullName, APP_NAME, icon, MARK, TRADE_ICON, initials, pageHead, when };
