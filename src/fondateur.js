// Espace fondateur : où en est chaque artisan client, et qui est en route vers l'inscription.
// Les pages sont dans routes/admin.js ; ici, seulement les règles.
const U = require('./util');
const TR = require('./trades');
const O = require('./onboarding');
const { fold } = require('./clients');

const SILENT_DAYS = 14;  // plus connecté depuis ce délai : à appeler
const START_DAYS = 7;    // délai laissé à un nouveau client pour relancer son premier devis
const FOLLOW_DAYS = 90;  // un artisan déjà rappelé reste visible ce temps-là, puis sort de la liste
const MAX_DAYS = 1095;   // courbe du revenu : trois ans au plus

const daysSince = (iso, now) => Math.floor((now - new Date(iso)) / 86400000);
const plural = (n) => `${n} jour${n > 1 ? 's' : ''}`;
const isWaiting = (a) => !a.active && ['a_valider', 'en_attente_paiement', 'en_attente'].includes(a.billing_status);
const clients = (db) => db.prepare('SELECT * FROM accounts WHERE is_admin=0 AND COALESCE(is_demo,0)=0 ORDER BY created_at DESC, id DESC').all();

/** Dernière connexion de l'artisan ou de quelqu'un de son équipe. */
function lastSeen(db, a) {
  const m = db.prepare('SELECT MAX(last_seen_at) at FROM members WHERE account_id=?').get(a.id).at;
  return [a.last_seen_at, m].filter(Boolean).sort((x, y) => new Date(y) - new Date(x))[0] || null;
}

/** État d'un client actif : { key: 'appeler' | 'demarre' | 'bien', label, cls, why }, ou null si son compte n'est pas ouvert. */
function health(db, a, now = new Date()) {
  if (!a.active) return null;
  const call = (why) => ({ key: 'appeler', label: 'À appeler', cls: 'st-call', why });
  const start = (why) => ({ key: 'demarre', label: 'Démarre', cls: 'st-warn', why });
  if (a.cancel_requested_at) return call('A demandé à résilier');
  if (a.billing_status === 'impaye') return call('Paiement refusé');
  const seen = lastSeen(db, a), age = daysSince(a.activated_at || a.created_at, now);
  if (!seen) return age < 3 ? start('Compte ouvert, pas encore connecté') : call(`Jamais connecté, compte ouvert depuis ${plural(age)}`);
  const silent = daysSince(seen, now);
  if (silent >= SILENT_DAYS) return call(`Plus connecté depuis ${plural(silent)}`);
  if (!O.steps(db, a).find((s) => s.key === 'devis').done) return age < START_DAYS ? start('Pas encore de premier devis') : call(`Aucun devis envoyé depuis l'ouverture, il y a ${plural(age)}`);
  return { key: 'bien', label: 'Tout va bien', cls: 'st-ok', why: 'Connecté récemment, a déjà envoyé des devis' };
}

/**
 * Revenu mensuel jour par jour, jusqu'à aujourd'hui : { start: 'AAAA-MM-JJ', values: [€, …] }.
 * Un client compte de son activation à sa résiliation, à son prix actuel (les anciens prix ne sont pas gardés en base).
 * Un compte suspendu sans date de résiliation n'est pas compté : on ne sait pas depuis quand.
 */
function revenueSeries(db, now = new Date()) {
  const ymd = (v) => new Date(v).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
  const idx = (day) => Math.round(Date.parse(`${day}T12:00:00Z`) / 86400000 - .5);
  const last = idx(ymd(now));
  const spans = clients(db).filter((a) => a.active || a.closed_at).map((a) => ({ from: Math.min(last, idx(ymd(a.activated_at || a.created_at))), to: a.active ? Infinity : idx(ymd(a.closed_at)), price: a.monthly_price || 0 }));
  const first = Math.max(last - MAX_DAYS, Math.min(last - 30, ...spans.map((s) => s.from - 1)));
  const values = Array.from({ length: last - first + 1 }, (_, k) => Math.round(spans.reduce((s, c) => s + (first + k >= c.from && first + k < c.to ? c.price : 0), 0) * 100) / 100);
  return { start: new Date((first + .5) * 86400000).toISOString().slice(0, 10), values };
}

/** Activité d'un client par semaine sur 12 semaines : demandes reçues, devis envoyés, réponses des clients. */
function weekly(db, a, now = new Date()) {
  const weeks = Array(12).fill(0);
  for (const l of db.prepare("SELECT created_at, quote_sent_at, decided_at, source FROM leads WHERE account_id=? AND (created_at>? OR quote_sent_at>? OR decided_at>?)").all(a.id, ...Array(3).fill(U.iso(U.addDays(now, -84)))))
    for (const at of [l.source === 'import' ? null : l.created_at, l.quote_sent_at, l.decided_at]) { const w = at ? Math.floor(daysSince(at, now) / 7) : -1; if (w >= 0 && w < 12) weeks[11 - w]++; }
  return weeks;
}

const STAGES = {
  rappeler: { label: 'Veut être rappelé', cls: 'st-call', rank: 0 },
  inscrit: { label: 'Inscrit, à valider', cls: 'st-warn', rank: 1 },
  paiement: { label: 'Inscrit, pas encore payé', cls: 'st-warn', rank: 1 },
  ouverte: { label: 'A ouvert sa démo', cls: 'st-ok', rank: 2 },
  rappele: { label: 'Déjà rappelé', cls: 'st-mut', rank: 3 },
  envoyee: { label: 'Démo pas encore ouverte', cls: 'st-mut', rank: 4 },
};

/**
 * Artisans en route : demandes « Rappelez-moi », démos à leur nom, inscriptions en attente.
 * Un même artisan (même numéro, ou même nom d'entreprise) n'apparaît qu'une fois, à son étape la plus avancée ;
 * il sort de la liste dès qu'il a un compte ouvert.
 */
function prospects(db, now = new Date()) {
  const D = require('./demo');
  D.ensureDemoLinks(db); require('./routes/contact').ensure(db);
  const found = [];
  const add = (p) => {
    const same = found.find((x) => (p.phone && x.phone === p.phone) || (p.company && x.company && fold(x.company) === fold(p.company)));
    if (!same) return found.push(p);
    const [top, other] = STAGES[p.stage].rank < STAGES[same.stage].rank ? [p, same] : [same, p];
    const merged = { ...other, ...Object.fromEntries(Object.entries(top).filter(([, v]) => v)), at: new Date(p.at) > new Date(same.at) ? p.at : same.at };
    merged.note = [...new Set([top.note, other.note].filter(Boolean))].join(' · ');
    found[found.indexOf(same)] = merged;
  };
  const accounts = clients(db);
  for (const a of accounts.filter(isWaiting)) add({ stage: a.billing_status === 'a_valider' ? 'inscrit' : 'paiement', accountId: a.id, company: a.company_name, name: a.owner_name || '', phone: a.phone || '', email: a.email, trade: a.trade, city: a.city || '', note: '', at: a.created_at });
  const old = U.iso(U.addDays(now, -FOLLOW_DAYS));
  for (const c of db.prepare('SELECT * FROM callbacks WHERE done_at IS NULL OR done_at>? ORDER BY created_at DESC').all(old)) add({ stage: c.done_at ? 'rappele' : 'rappeler', callbackId: c.done_at ? null : c.id, company: '', name: c.name, phone: c.phone, trade: c.trade || '', city: '', moment: c.done_at ? '' : c.moment, note: c.message || '', at: c.done_at || c.created_at });
  for (const l of db.prepare('SELECT * FROM demo_links WHERE created_at>? ORDER BY created_at DESC').all(U.iso(U.addDays(now, -D.LINK_DAYS)))) add({ stage: l.opens ? 'ouverte' : 'envoyee', opens: l.opens || 0, company: l.company_name, name: l.owner_name || '', phone: l.phone || '', trade: l.trade || '', city: l.city || '', note: l.note || '', at: l.last_opened_at || l.created_at });
  const known = accounts.filter((a) => !isWaiting(a));
  return found.filter((p) => p.accountId || !known.some((a) => (p.phone && a.phone === p.phone) || (p.company && fold(a.company_name) === fold(p.company))))
    .sort((x, y) => STAGES[x.stage].rank - STAGES[y.stage].rank || new Date(y.at) - new Date(x.at));
}

/** Artisans qui attendent une réponse de votre part (pastille du menu). */
const waitingCount = (db) => prospects(db).filter((p) => STAGES[p.stage].rank < 2).length;
const tradeLabel = (k) => (k && TR.TRADES[k] ? TR.TRADES[k].label : 'Métier non précisé');

module.exports = { clients, isWaiting, lastSeen, health, revenueSeries, weekly, prospects, waitingCount, tradeLabel, STAGES, SILENT_DAYS, START_DAYS };
