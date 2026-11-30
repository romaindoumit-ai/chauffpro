// Comptes de démonstration : un prospect ouvre /demo et reçoit son propre compte rempli de fausses données.
// Un compte démo n'envoie jamais de vrai SMS ni de vrai e-mail, et il est supprimé au bout de 24 h.
const U = require('./util');
const E = require('./engine');
const TR = require('./trades');

const DEMO_TTL_HOURS = 24;
const MAX_DEMOS = 300;

const PEOPLE = [
  // prénom, nom, mobile, e-mail, commune, code postal, projet, statut, montant, il y a N jours
  ['Sophie', 'Martin', '0471 22 33 44', 'sophie.martin@exemple.be', 'Ixelles', '1050', 'Installation pompe à chaleur', 'devis_envoye', 14800, 9],
  ['Karim', 'Benali', '0472 33 44 55', 'karim.b@exemple.be', 'Schaerbeek', '1030', 'Remplacement de chaudière', 'devis_envoye', 5200, 3],
  ['Julie', 'Lefèvre', '0473 44 55 66', '', 'Uccle', '1180', 'Entretien ou dépannage chaudière', 'nouveau', null, 0],
  ['Thomas', 'Peeters', '0474 55 66 77', 'thomas.peeters@exemple.be', 'Etterbeek', '1040', 'Installation pompe à chaleur', 'accepte', 13200, 16],
  ['Nadia', 'El Amrani', '0475 66 77 88', 'nadia.elamrani@exemple.be', 'Anderlecht', '1070', 'Chauffe-eau / ballon thermodynamique', 'termine', 3400, 25],
  ['Pieter', 'Janssens', '0476 77 88 99', '', 'Woluwe-Saint-Lambert', '1200', 'Remplacement de chaudière', 'refuse', 6100, 20],
  ['Claire', 'Dubois', '0477 88 99 00', 'claire.dubois@exemple.be', 'Forest', '1190', 'Plancher chauffant / radiateurs', 'rdv', null, 1],
  ['Marc', 'Vandenberghe', '0478 99 00 11', 'marc.vdb@exemple.be', 'Jette', '1090', 'Remplacement de chaudière', 'devis_envoye', 7400, 6],
];

// Démo par métier : entreprise fictive, et pour chaque client ci-dessus [n° du type de travaux du métier, montant].
const PROFILES = {
  chauffagiste: null, // les données ci-dessus
  plombier: { company: 'Dupont Plomberie', about: 'Plombier à Bruxelles depuis 15 ans : fuites, débouchages, boilers et salles de bain. Devis gratuit sous 48 h.', msg: 'Logement : Appartement · Situation : Pas urgent · Délai : Dans le mois',
    jobs: [[3, 8900], [2, 1450], [0, null], [3, 11200], [2, 1650], [4, 3200], [1, null], [5, 680]] },
  electricien: { company: 'Dupont Électricité', about: 'Électricien agréé à Bruxelles : mise en conformité RGIE, tableaux, dépannage et bornes de recharge. Devis gratuit sous 48 h.', msg: 'Logement : Maison · Installation : Plus de 25 ans · Délai : Dans le mois',
    jobs: [[3, 7800], [2, 1900], [1, null], [3, 9400], [5, 1650], [0, 450], [4, null], [6, 8200]] },
  couvreur: { company: 'Dupont Toitures', about: 'Couvreur à Bruxelles depuis 15 ans : réparations, toitures plates, isolation et zinguerie. Devis gratuit sous 48 h.', msg: 'Logement : Maison · Toiture : Tuiles · Délai : Dans le mois',
    jobs: [[1, 18500], [2, 6400], [0, null], [3, 12800], [4, 2100], [5, 1900], [0, null], [2, 7300]] },
  menuisier: { company: 'Dupont Menuiserie', about: 'Menuisier à Bruxelles : châssis, portes, cuisines et placards sur mesure. Devis gratuit sous 48 h.', msg: 'Logement : Maison · Délai : Dans les 3 mois',
    jobs: [[0, 12400], [2, 9800], [1, null], [0, 15100], [4, 3600], [3, 5200], [5, null], [1, 2900]] },
  peintre: { company: 'Dupont Peinture', about: 'Peintre à Bruxelles : intérieurs, façades, plafonnage et finitions soignées. Devis gratuit sous 48 h.', msg: 'Logement : Appartement, 85 m² · Délai : Dans le mois',
    jobs: [[1, 9600], [0, 3400], [3, null], [0, 5800], [2, 1900], [4, 2700], [0, null], [1, 7200]] },
  renovation: { company: 'Dupont Rénovation', about: 'Rénovation de maisons et d\'appartements à Bruxelles : salles de bain, cuisines, maçonnerie, isolation. Devis gratuit sous 48 h.', msg: 'Logement : Maison, 140 m² · Délai : Dans les 3 mois',
    jobs: [[0, 64000], [1, 14500], [5, null], [1, 16800], [2, 18900], [4, 9200], [3, null], [0, 42000]] },
};

/** Crée un compte rempli d'exemples. Renvoie le compte. */
// isDemo : 1 = démo jetable (effacée après 24 h), 2 = démo permanente. Dans les deux cas, rien n'est vraiment envoyé.
async function seedDemo(db, { email, slug, password, isDemo = 1, trade } = {}) {
  const tk = TR.tradeKey(trade), prof = PROFILES[tk], T = TR.tradeOf({ trade: tk });
  db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, phone, city, zone, google_review_url, address, siret, webhook_token, about, services, country, is_demo, monthly_price, created_at, trade)
    VALUES (?,?,'Marc Dupont',?,?,'+32470123456','Bruxelles','Bruxelles et les 19 communes','https://g.page/r/exemple/review','Rue des Artisans 12, 1050 Ixelles','0123.456.789',?,?,?,'BE',?,0,?,?)`)
    .run(slug, prof ? prof.company : 'Dupont Chauffage', email, U.hashPassword(password || U.token(12)), U.token(),
      prof ? prof.about : 'Chauffagiste agréé à Bruxelles depuis 15 ans : pompes à chaleur, chaudières, entretien et dépannage. Devis gratuit sous 48 h.',
      prof ? T.services : 'Installation de pompes à chaleur\nRemplacement de chaudières gaz et mazout\nEntretien et attestation de contrôle périodique\nDépannage rapide',
      isDemo, U.iso(new Date()), tk);
  const a = db.prepare('SELECT * FROM accounts WHERE slug=?').get(slug);
  const ago = (d) => U.iso(U.addDays(new Date(), -d));
  for (const [i, row] of PEOPLE.entries()) {
    const [fn, ln, ph, em, city, cp, , status, , daysAgo] = row;
    const wt = prof ? T.work[prof.jobs[i][0]][0] : row[6], amount = prof ? prof.jobs[i][1] : row[8];
    const l = E.createLead(db, a, { first_name: fn, last_name: ln, phone: ph, email: em, city, postal_code: cp, work_type: wt, consent: 1,
      message: prof ? prof.msg : 'Logement : Maison, 110 m² · Chauffage actuel : Gaz · Délai : Dans le mois' }, { notify: false, confirm: false, source: daysAgo % 2 ? 'formulaire' : 'site' });
    db.prepare('UPDATE leads SET created_at=?, updated_at=? WHERE id=?').run(ago(daysAgo + 2), ago(daysAgo), l.id);
    if (status === 'nouveau') { db.prepare('UPDATE leads SET created_at=? WHERE id=?').run(U.iso(U.addHours(new Date(), -2)), l.id); continue; }
    if (status === 'rdv') {
      E.setStatus(db, a, l.id, 'rdv');
      const day = require('./visits').available(db, a)[1];
      if (day) E.setVisit(db, a, l.id, day.slots[Math.min(1, day.slots.length - 1)].iso, { notifyClient: false });
      continue;
    }
    // Devis détaillé fait dans l'appli (TVA 6 %), avec le montant TVAC du scénario.
    const r2 = (n) => Math.round(n * 100) / 100, ht = amount / 1.06, hours = 8;
    const lines = [{ desc: `${wt} : fourniture et pose`, qty: 1, unit: 'forfait', price: r2(ht * 0.8) }, { desc: "Main-d'œuvre", qty: hours, unit: 'h', price: r2((ht - r2(ht * 0.8)) / hours) }];
    const ttc = require('./quotes').totals(lines, 6).ttc;
    E.setStatus(db, a, l.id, 'devis_envoye', { quote_amount: ttc, quote_ref: `2026-${String(100 + l.id).slice(-3)}`, quote_lines: JSON.stringify(lines), quote_vat: 6, quote_valid_days: 30,
      quote_views: daysAgo % 3, quote_viewed_at: daysAgo % 3 ? ago(Math.max(0, daysAgo - 1)) : null });
    // On « vieillit » le devis : les relances déjà passées sont marquées comme envoyées.
    const sentAt = U.addDays(new Date(), -daysAgo);
    db.prepare('UPDATE leads SET quote_sent_at=? WHERE id=?').run(U.iso(sentAt), l.id);
    for (const m of db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind LIKE 'relance%'`).all(l.id)) {
      const n = +m.kind.slice(-1), at = U.nextAllowed(U.addDays(sentAt, [0, 2, 7, 14][n]), E.settingsOf(a).window);
      if (at < new Date()) db.prepare(`UPDATE messages SET status='simule', scheduled_at=?, sent_at=? WHERE id=?`).run(U.iso(at), U.iso(at), m.id);
      else db.prepare('UPDATE messages SET scheduled_at=? WHERE id=?').run(U.iso(at), m.id);
    }
    if (status === 'devis_envoye') continue;
    E.setStatus(db, a, l.id, status === 'termine' ? 'accepte' : status);
    db.prepare('UPDATE leads SET decided_at=? WHERE id=?').run(ago(Math.max(0, daysAgo - 5)), l.id);
    if (status === 'termine') {
      E.setStatus(db, a, l.id, 'termine');
      db.prepare(`UPDATE messages SET status='simule', sent_at=? WHERE lead_id=? AND kind='avis'`).run(ago(1), l.id);
      db.prepare('UPDATE leads SET review_clicked_at=? WHERE id=?').run(ago(1), l.id);
    }
  }
  // Agenda : le devis signé a sa date de chantier (dans 4 jours, sur 2 jours).
  const signed = db.prepare(`SELECT * FROM leads WHERE account_id=? AND status='accepte' ORDER BY id LIMIT 1`).get(a.id);
  if (signed) {
    const p = U.parisParts(U.addDays(new Date(), U.parisParts(U.addDays(new Date(), 4)).wd.startsWith('dim') ? 5 : 4));
    E.setJob(db, a, signed.id, U.iso(require('./visits').localToUtc(p.y, p.m, p.d, 8)), 2, { notifyClient: false });
  }
  // Pack chauffagiste : une chaudière suivie, entretenue l'an dernier, à revoir bientôt.
  const nadia = tk === 'chauffagiste' && db.prepare(`SELECT * FROM leads WHERE account_id=? AND last_name='El Amrani'`).get(a.id);
  if (nadia) {
    const eq = db.prepare(`INSERT INTO equipments (account_id, lead_id, kind, brand, model, fuel, power_kw, installed_year, created_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(a.id, nadia.id, 'Chaudière', 'Vaillant', 'ecoTEC plus VC 25', 'Gaz naturel', 25, 2016, U.iso(new Date()));
    const day = (n) => U.addDays(new Date(), n).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO maintenances (account_id, lead_id, equipment_id, done_on, technician, works, co_ppm, co2_pct, o2_pct, flue_temp, efficiency, result, remarks, next_on, ref, token, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(a.id, nadia.id, Number(eq.lastInsertRowid), day(-355), 'Marc Dupont', "Nettoyage du corps de chauffe et du brûleur\nContrôle des sécurités et de l'étanchéité\nRéglage de la combustion", 18, 9.1, 4.2, 62, 97.8, 'remarques',
        "Vase d'expansion à surveiller (pression basse).", day(10), `E${day(-355).slice(0, 4)}-014`, U.token(), U.iso(new Date()));
    E.scheduleMaintenance(db, a, nadia, new Date(), new Date(`${day(10)}T09:00:00Z`));
  }
  // Un client qui a demandé à être rappelé, et un appel manqué ce matin.
  const marc = db.prepare(`SELECT * FROM leads WHERE account_id=? AND last_name='Vandenberghe'`).get(a.id);
  if (marc) E.clientChoice(db, marc, 'rappel');
  db.prepare(`UPDATE messages SET status='simule', sent_at=? WHERE account_id=? AND kind='notif'`).run(U.iso(new Date()), a.id);
  E.missedCall(db, a, '0479 12 34 56');
  await E.processDue(db);
  return db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id);
}

/** Nouveau compte démo jetable pour un visiteur. */
async function createDemoAccount(db, trade) {
  const n = db.prepare('SELECT COUNT(*) n FROM accounts WHERE is_demo=1').get().n;
  if (n >= MAX_DEMOS) purgeDemos(db, new Date(), 0); // trop de démos ouvertes : on repart de zéro
  const id = U.token(6).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  return seedDemo(db, { email: `demo-${id}@demo.invalid`, slug: `demo-${id}`, trade });
}

/** Supprime les comptes démo de plus de `hours` heures (avec toutes leurs données). */
function purgeDemos(db, at = new Date(), hours = DEMO_TTL_HOURS) {
  return Number(db.prepare('DELETE FROM accounts WHERE is_demo=1 AND created_at<=?').run(U.iso(U.addHours(at, -hours))).changes);
}

module.exports = { seedDemo, createDemoAccount, purgeDemos, DEMO_TTL_HOURS };
