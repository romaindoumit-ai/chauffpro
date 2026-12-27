// Compteur de visites du site vitrine (ouvrago.be), sans cookie ni donnée personnelle.
// La base ne contient que des totaux par jour, par page et par provenance : ni adresse IP, ni appareil, ni identifiant.
// Conséquence assumée : on compte des visites, pas des personnes. Quelqu'un qui revient le lendemain compte deux fois.
//   visite    = arrivée sur le site depuis l'extérieur (Google, un lien, l'adresse tapée…)
//   page vue  = chaque page ouverte, y compris en passant d'une page à l'autre
const ARTICLES = require('../scripts/conseils-articles');
const SITE_PAGES = require('../scripts/site-pages').PAGES;

const PAGES = {
  '/': "Page d'accueil", '/conseils': 'Liste des conseils', ...Object.fromEntries(ARTICLES.map((a) => [`/conseils/${a.slug}`, a.title])),
  ...Object.fromEntries(SITE_PAGES.map((p) => [`/${p.slug}`, p.nav])),
  '/mentions-legales': 'Mentions légales', '/confidentialite': 'Confidentialité', '/conditions-generales': 'Conditions générales',
};
const DIRECT = 'Accès direct';
const OTHERS = 'Autres';
const MAX_ROWS = 500; // lignes par jour : au-delà, les provenances inconnues sont regroupées (quelqu'un pourrait en inventer)
const SOURCES = [
  [/^mail\.|^com\.google\.android\.gm$|(^|\.)outlook\./, 'E-mail'],
  [/^(www\.)?google\.|^com\.google\./, 'Google'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$|^com\.facebook\./, 'Facebook'],
  [/(^|\.)instagram\.com$|^com\.instagram\./, 'Instagram'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$|^com\.linkedin\./, 'LinkedIn'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
  [/(^|\.)(whatsapp\.com|wa\.me)$|^com\.whatsapp/, 'WhatsApp'],
  [/(^|\.)bing\.com$/, 'Bing'],
];
const TAGS = { google: 'Google', facebook: 'Facebook', fb: 'Facebook', instagram: 'Instagram', ig: 'Instagram', tiktok: 'TikTok', linkedin: 'LinkedIn', youtube: 'YouTube', whatsapp: 'WhatsApp', mail: 'E-mail', email: 'E-mail' };
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|monitor|curl|wget|python/i;

const isBot = (ua) => !ua || BOT.test(ua);
const internal = (host) => /(^|\.)ouvrago\.be$/.test(host);
const ymd = (d) => d.toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
const shift = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Adresse de page connue, sans « .html », ou null. */
function pageKey(path) {
  const p = String(path || '').replace(/\.html$/, '').replace(/\/index$/, '/').replace(/(.)\/$/, '$1');
  return Object.hasOwn(PAGES, p) ? p : null;
}
/** Provenance lisible. `tag` : ce que Romain ajoute à ses propres liens (ouvrago.be/?de=tiktok) ; il passe avant le site d'origine. */
function sourceOf(host, tag) {
  const t = String(tag || '').trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9 _.-]{0,39}$/.test(t)) return Object.hasOwn(TAGS, t) ? TAGS[t] : t;
  const h = String(host || '').toLowerCase();
  if (!h) return DIRECT;
  const known = SOURCES.find(([re]) => re.test(h));
  return known ? known[1] : /^[a-z0-9.-]{3,80}$/.test(h) ? h.replace(/^www\./, '') : OTHERS;
}

/** Compte une page vue. Rend false si la page n'existe pas sur le site. */
function record(db, { page, venu, de }, now = new Date()) {
  const key = pageKey(page); if (!key) return false;
  const day = ymd(now), inside = internal(String(venu || '').toLowerCase());
  let source = inside ? '' : sourceOf(venu, de);
  if (source && !db.prepare('SELECT 1 FROM site_visits WHERE day=? AND page=? AND source=?').get(day, key, source)
    && db.prepare('SELECT COUNT(*) n FROM site_visits WHERE day=?').get(day).n >= MAX_ROWS) source = OTHERS;
  db.prepare('INSERT INTO site_visits (day, page, source, visits, views) VALUES (?,?,?,?,1) ON CONFLICT(day, page, source) DO UPDATE SET visits=visits+excluded.visits, views=views+1').run(day, key, source, inside ? 0 : 1);
  return true;
}

/**
 * Chiffres des `days` derniers jours, aujourd'hui compris.
 * `before` : visites de la période précédente, ou null si le compteur ne tournait pas encore pendant toute cette période.
 */
function stats(db, days, now = new Date()) {
  const today = ymd(now), from = shift(today, 1 - days), prev = shift(from, -days);
  const since = db.prepare('SELECT MIN(day) d FROM site_visits').get().d;
  const byDay = new Map(db.prepare('SELECT day, SUM(visits) n FROM site_visits WHERE day>=? AND day<=? GROUP BY day').all(from, today).map((x) => [x.day, x.n]));
  const series = Array.from({ length: days }, (_, i) => ({ day: shift(from, i), visits: byDay.get(shift(from, i)) || 0 }));
  return {
    since, from, today, series,
    visits: series.reduce((s, x) => s + x.visits, 0),
    views: db.prepare('SELECT COALESCE(SUM(views),0) n FROM site_visits WHERE day>=? AND day<=?').get(from, today).n,
    before: since && since <= prev ? db.prepare('SELECT COALESCE(SUM(visits),0) n FROM site_visits WHERE day>=? AND day<?').get(prev, from).n : null,
    sources: db.prepare('SELECT source name, SUM(visits) n FROM site_visits WHERE day>=? AND day<=? AND visits>0 GROUP BY source ORDER BY n DESC, name').all(from, today),
    pages: db.prepare('SELECT page, SUM(views) n FROM site_visits WHERE day>=? AND day<=? GROUP BY page ORDER BY n DESC, page').all(from, today).map((x) => ({ name: PAGES[x.page] || x.page, n: x.n })),
  };
}

module.exports = { record, stats, sourceOf, pageKey, isBot, PAGES };
