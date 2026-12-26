// Effacement des vieilles données (point 62). ÉTEINT par défaut : tant que l'administrateur ne l'active pas sur
// /admin/conservation, rien n'est supprimé, la page montre seulement ce qui le serait et quand.
const crypto = require('node:crypto');
const U = require('./util');
const Bk = require('./backup');

const RULES = { sans_suite: 36, chantier: 120, compte: 30 }; // mois, mois, jours

const KEEP = ['payments', 'opt_outs'];

const get = (db, k) => (db.prepare('SELECT value FROM app_config WHERE key=?').get(k) || {}).value;
const set = (db, k, v) => db.prepare('INSERT INTO app_config (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
const enabled = (db) => get(db, 'effacement') === 'actif';
const setEnabled = (db, on) => set(db, 'effacement', on ? 'actif' : 'inactif');

const monthsAgo = (at, n) => { const d = new Date(at); d.setUTCMonth(d.getUTCMonth() - n); return U.iso(d); };
// Dates SQLite (« 2026-12-01 10:00:00 ») et ISO comparées sur le même format.
const norm = (c) => `COALESCE(REPLACE(SUBSTR(${c},1,19),' ','T'),'')`;

// Dernière activité d'une fiche : ce que l'artisan ou le client a fait. Les messages automatiques ne comptent pas.
const LAST = `MAX(${['l.created_at', 'l.updated_at', 'l.quote_sent_at', 'l.quote_viewed_at', 'l.decided_at', 'l.completed_at', 'l.review_clicked_at', 'l.visit_at', 'l.job_at'].map(norm).join(', ')},
  COALESCE((SELECT MAX(MAX(${norm('m.done_on')}, ${norm('m.created_at')}, ${norm('m.next_on')})) FROM maintenances m WHERE m.lead_id=l.id),''))`;
const DONE = `(l.status IN ('accepte','termine') OR EXISTS (SELECT 1 FROM maintenances m WHERE m.lead_id=l.id))`;

/** Ce qui serait effacé à la date donnée. Ne modifie rien. */
function plan(db, at = new Date()) {
  const leads = db.prepare(`SELECT * FROM (SELECT l.id, l.account_id, a.company_name, l.first_name, l.last_name, l.status, ${LAST} AS last_at, ${DONE} AS done
    FROM leads l JOIN accounts a ON a.id=l.account_id WHERE a.is_admin=0 AND COALESCE(a.is_demo,0)=0)
    WHERE (done=0 AND last_at<?) OR (done=1 AND last_at<?) ORDER BY last_at`).all(monthsAgo(at, RULES.sans_suite), monthsAgo(at, RULES.chantier));
  const accounts = db.prepare(`SELECT a.id, a.company_name, a.closed_at, (SELECT COUNT(*) FROM leads l WHERE l.account_id=a.id) AS fiches FROM accounts a
    WHERE a.is_admin=0 AND COALESCE(a.is_demo,0)=0 AND a.active=0 AND a.billing_status='resilie' AND a.erased_at IS NULL AND a.closed_at IS NOT NULL AND ${norm('a.closed_at')}<? ORDER BY a.closed_at`)
    .all(U.iso(U.addDays(at, -RULES.compte)));
  return { leads, accounts };
}

/**
 * Compte résilié : données des clients et coordonnées effacées. La ligne du compte (nom, n° d'entreprise) et les paiements
 * restent, car la comptabilité doit être gardée.
 */
function eraseAccount(db, id, at = new Date()) {
  // Toutes les tables rattachées à un artisan, y compris celles ajoutées plus tard, sauf la comptabilité et la liste STOP.
  const tables = db.prepare(`SELECT t.name FROM sqlite_master t JOIN pragma_table_info(t.name) c WHERE t.type='table' AND c.name='account_id'`).all().map((t) => t.name);
  for (const t of tables) if (!KEEP.includes(t)) db.prepare(`DELETE FROM "${t}" WHERE account_id=?`).run(id);
  db.prepare(`UPDATE accounts SET owner_name='', email=?, password_hash=?, phone='', sms_sender='', about='', services='', zone='', google_review_url='', booking_url='',
    settings='{}', quote_prefs=NULL, admin_notes=NULL, inbound_token=NULL, domain=NULL, domain_live_at=NULL, domain_wish=NULL, webhook_token=?, slug=?, erased_at=? WHERE id=?`)
    .run(`compte-efface-${id}@invalid`, U.hashPassword(crypto.randomBytes(24).toString('hex')), U.token(), `compte-efface-${id}`, U.iso(at), id);
}

/** Efface ce que `plan` annonce. Refuse de tourner si ce n'est pas activé, ou si les sauvegardes sont en retard. */
function run(db, at = new Date()) {
  if (!enabled(db)) return null;
  if (Bk.late(db, at)) throw new Error('effacement reporté : pas de sauvegarde récente');
  const p = plan(db, at);
  db.exec('BEGIN');
  try {
    for (const l of p.leads) db.prepare('DELETE FROM leads WHERE id=?').run(l.id); // messages, historique, fichiers et entretiens suivent
    for (const a of p.accounts) eraseAccount(db, a.id, at);
    set(db, 'effacement_dernier', JSON.stringify({ at: U.iso(at), fiches: p.leads.length, comptes: p.accounts.length }));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { fiches: p.leads.length, comptes: p.accounts.length };
}
const last = (db) => { try { return JSON.parse(get(db, 'effacement_dernier')); } catch { return null; } };

module.exports = { RULES, plan, run, enabled, setEnabled, eraseAccount, last };
