// Mini-site sur le nom de domaine de l'artisan (formule « domaine »), par exemple https://plomberie-dupont.be.
// Romain achète le domaine au nom de l'artisan et le paie tant que la formule dure (décision du 26/12/2026). Il l'ajoute dans Render, règle les DNS, puis clique « Vérifier » sur la fiche du client
// (marche à suivre : EXPLOITATION.md). Seul le mini-site répond sur ce domaine : l'espace artisan et les devis restent sur app.ouvrago.be.
const U = require('./util');
const BASE = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const PLAN = 'domaine';
const CHECK_PATH = '/.well-known/ouvrago';

/** « https://www.Plomberie-Dupont.be/contact » → « plomberie-dupont.be » ; null si ce n'est pas un nom de domaine utilisable. */
function normalize(raw) {
  let h = String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '');
  if (!h || h.length > 200 || /[\s@:]/.test(h)) return null;
  try { h = new URL(`https://${h}`).hostname; } catch { return null; } // accents convertis (xn--…)
  h = h.replace(/^www\./, '').replace(/\.$/, '');
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(h)) return null;
  const own = new URL(BASE()).hostname;
  return h === own || /(^|\.)(ouvrago\.be|onrender\.com)$/.test(h) ? null : h;
}

const included = (a) => a.plan === PLAN;
/** Le mini-site répond sur le domaine : formule en cours, et domaine vérifié depuis le dernier changement. */
const live = (a) => !!(included(a) && a.domain && a.domain_live_at);
/** Adresse publique du mini-site : le domaine de l'artisan s'il marche, sinon app.ouvrago.be/s/… */
const siteUrl = (a) => (live(a) ? `https://${a.domain}` : `${BASE()}/s/${a.slug}`);

/** À placer avant les fichiers statiques : les visites arrivant par le domaine d'un artisan ne voient que son mini-site. */
const middleware = (db) => (req, res, next) => {
  // En-tête Host seulement : X-Forwarded-Host pourrait être inventé par le visiteur.
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (!host || host === new URL(BASE()).hostname) return next();
  const a = db.prepare('SELECT * FROM accounts WHERE domain=? AND is_admin=0').get(host.replace(/^www\./, ''));
  if (!a) return next();
  // Le domaine appartient à l'artisan : ne pas imposer HTTPS à ses autres sous-domaines (webmail, ancien site…).
  if (res.getHeader('Strict-Transport-Security')) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  if (req.path === CHECK_PATH) return res.set('Cache-Control', 'no-store').json({ compte: a.id });
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  const get = req.method === 'GET' || req.method === 'HEAD';
  if (!included(a) || !a.active) return get ? res.redirect(302, `${BASE()}/s/${a.slug}`) : res.status(404).end();
  if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nAllow: /\n');
  if (req.path === '/' && get) { req.url = `/s/${a.slug}${query}`; return next(); }
  if (req.path === `/s/${a.slug}` && get) return res.redirect(302, `/${query}`);
  const own = ['s', 'f', 'rdv'].some((p) => req.path === `/${p}/${a.slug}` || req.path.startsWith(`/${p}/${a.slug}/`));
  if (own || (get && /^\/(?:[\w-]+\/)*[\w-]+\.(?:css|js|woff2|png|svg|ico|webp|webmanifest)$/.test(req.path))) return next();
  if (!get) return res.status(404).end();
  res.redirect(302, /^\/(s|f|rdv)\//.test(req.path) ? '/' : `${BASE()}${req.path.replace(/^\/+/, '/')}${query}`);
};

/** Ouvre vraiment https://domaine et vérifie que c'est ce compte qui répond. Renvoie '' si tout va bien, sinon l'explication. */
async function check(db, a) {
  const f = module.exports._fetch || fetch;
  let issue = '';
  try {
    const r = await f(`https://${a.domain}${CHECK_PATH}`, { signal: AbortSignal.timeout(10000) });
    const j = r.ok ? await r.json().catch(() => null) : null;
    if (!j || j.compte !== a.id) issue = `${a.domain} répond, mais ce n'est pas Ouvrago : vérifiez les DNS et le domaine dans Render.`;
  } catch { issue = `${a.domain} ne répond pas encore en HTTPS. Les DNS peuvent prendre quelques heures, le certificat arrive ensuite.`; }
  db.prepare('UPDATE accounts SET domain_live_at=? WHERE id=? AND domain=?').run(issue ? null : U.iso(new Date()), a.id, a.domain);
  return issue;
}

module.exports = { PLAN, CHECK_PATH, normalize, included, live, siteUrl, middleware, check, _fetch: null };
