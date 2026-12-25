// Un client peut avoir plusieurs projets (une fiche « demande » par projet).
// Les fiches d'un même client sont reliées par leads.client_id : même mobile ou même e-mail, chez le même artisan.
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").toLowerCase();

const idOf = (l) => l.client_id || l.id;

/** Bases d'avant cette fonction : on relie les fiches existantes (une seule fois par fiche). */
function backfill(db) {
  const rows = db.prepare('SELECT id, account_id, phone, email, client_id FROM leads WHERE account_id IN (SELECT DISTINCT account_id FROM leads WHERE client_id IS NULL) ORDER BY id').all();
  if (!rows.length) return 0;
  const seen = new Map(), up = db.prepare('UPDATE leads SET client_id=? WHERE id=?');
  let n = 0;
  db.exec('BEGIN');
  try {
    for (const l of rows) {
      const keys = [l.phone && `${l.account_id}|p|${l.phone}`, l.email && `${l.account_id}|e|${l.email.toLowerCase()}`].filter(Boolean);
      const cid = l.client_id || keys.map((k) => seen.get(k)).find(Boolean) || l.id;
      if (!l.client_id) { up.run(cid, l.id); n++; }
      for (const k of keys) if (!seen.has(k)) seen.set(k, cid);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return n;
}

/** Fiche la plus récente du même client (même mobile ou même e-mail), ou undefined. */
function match(db, accountId, { phone, email, exceptId = 0 }) {
  if (!phone && !email) return undefined;
  return db.prepare(`SELECT * FROM leads WHERE account_id=? AND id<>? AND COALESCE(client_split,0)=0
    AND ((phone<>'' AND phone=?) OR (email<>'' AND email=?)) ORDER BY (phone=?) DESC, id DESC LIMIT 1`)
    .get(accountId, exceptId, phone || '-', String(email || '-').toLowerCase(), phone || '-');
}

/** Relie une fiche à son client. `clientId` : choisi par l'artisan (« Nouveau projet »), sinon recherche par mobile ou e-mail. */
function link(db, lead, clientId = null) {
  const other = clientId ? null : lead.client_split ? null : match(db, lead.account_id, { ...lead, exceptId: lead.id });
  const cid = clientId || (other ? idOf(other) : idOf(lead));
  // Deux groupes qui se révèlent être la même personne : on les réunit.
  if (lead.client_id && lead.client_id !== cid) db.prepare('UPDATE leads SET client_id=? WHERE account_id=? AND client_id=? AND COALESCE(client_split,0)=0').run(cid, lead.account_id, lead.client_id);
  db.prepare('UPDATE leads SET client_id=? WHERE id=?').run(cid, lead.id);
  return cid;
}

/** Les autres projets du même client, du plus récent au plus ancien. */
const others = (db, lead) => db.prepare('SELECT * FROM leads WHERE account_id=? AND COALESCE(client_id,id)=? AND id<>? ORDER BY created_at DESC, id DESC').all(lead.account_id, idOf(lead), lead.id);

/** « Ce n'est pas la même personne » : cette fiche devient un client à part et ne sera plus reliée toute seule. */
function split(db, lead) {
  const rest = others(db, lead);
  if (!rest.length) return;
  // Le numéro du groupe est celui d'une de ses fiches : s'il s'agit de celle qu'on sépare, le groupe en prend un autre.
  if (idOf(lead) === lead.id) {
    const cid = Math.min(...rest.map((l) => l.id));
    for (const l of rest) db.prepare('UPDATE leads SET client_id=? WHERE id=?').run(cid, l.id);
  }
  db.prepare('UPDATE leads SET client_id=id, client_split=1 WHERE id=?').run(lead.id);
}

/**
 * Coordonnées corrigées sur une fiche : les autres projets du client suivent (nom, mobile, e-mail),
 * et les messages déjà programmés partent vers les nouvelles coordonnées.
 */
function updateContact(db, lead, fields) {
  const keys = ['first_name', 'last_name', 'phone', 'email'].filter((k) => fields[k] !== undefined && fields[k] !== (lead[k] || ''));
  if (!keys.length) return;
  const ids = [lead.id, ...others(db, lead).filter((o) => keys.every((k) => (o[k] || '') === (lead[k] || '') || !o[k])).map((o) => o.id)];
  for (const id of ids) {
    db.prepare(`UPDATE leads SET ${keys.map((k) => `${k}=?`).join(', ')} WHERE id=?`).run(...keys.map((k) => fields[k]), id);
    for (const [k, ch] of [['phone', 'sms'], ['email', 'email']]) {
      if (!keys.includes(k)) continue;
      if (fields[k]) db.prepare("UPDATE messages SET to_addr=? WHERE lead_id=? AND channel=? AND status='en_attente' AND kind<>'notif'").run(fields[k], id, ch);
      else db.prepare("UPDATE messages SET status='annule', error='coordonnée supprimée' WHERE lead_id=? AND channel=? AND status='en_attente' AND kind<>'notif'").run(id, ch);
    }
  }
}

/**
 * Recherche : chaque mot doit se trouver quelque part (nom, prénom, ville, adresse, projet, e-mail, n° de devis…),
 * dans n'importe quel ordre, sans accents. Un numéro de téléphone se cherche avec ou sans espaces.
 * Renvoie un morceau de requête SQL et ses paramètres.
 */
function searchSql(q) {
  const text = fold(q).trim();
  const words = text.split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return { sql: '', args: [] };
  const hay = "fold(COALESCE(first_name,'')||' '||COALESCE(last_name,'')||' '||COALESCE(email,'')||' '||COALESCE(address,'')||' '||COALESCE(postal_code,'')||' '||COALESCE(city,'')||' '||COALESCE(work_type,'')||' '||COALESCE(quote_ref,''))";
  const like = (w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`;
  let sql = `(${words.map(() => `${hay} LIKE ? ESCAPE '\\'`).join(' AND ')})`;
  const args = words.map(like);
  const digits = /^[\d\s+()./-]+$/.test(text) ? text.replace(/\D/g, '').replace(/^(0032|32|0033|33|0)(?=\d{3})/, '') : '';
  if (digits.length >= 3) { sql = `(${sql} OR phone LIKE ?)`; args.push(`%${digits}%`); }
  return { sql: ` AND ${sql}`, args };
}

module.exports = { fold, idOf, backfill, match, link, others, split, updateContact, searchSql };
