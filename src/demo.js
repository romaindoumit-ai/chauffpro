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
  // Clients supplémentaires : un mois d'activité bien rempli.
  ['Isabelle', 'Lambert', '0479 10 20 30', 'isabelle.lambert@exemple.be', 'Watermael-Boitsfort', '1170', 'Remplacement de chaudière', 'accepte', 6850, 12],
  ['Youssef', 'Haddad', '0470 21 31 41', 'y.haddad@exemple.be', 'Molenbeek-Saint-Jean', '1080', 'Entretien ou dépannage chaudière', 'termine', 420, 18],
  ['Anne', 'De Smet', '0471 32 42 52', 'anne.desmet@exemple.be', 'Auderghem', '1160', 'Installation pompe à chaleur', 'devis_envoye', 16900, 2],
  ['Luca', 'Rossi', '0472 43 53 63', 'luca.rossi@exemple.be', 'Saint-Gilles', '1060', 'Chauffe-eau / ballon thermodynamique', 'accepte', 2950, 8],
  ['Émilie', 'Claes', '0473 54 64 74', '', 'Evere', '1140', 'Plancher chauffant / radiateurs', 'rdv', null, 2],
  ['Olivier', 'Mertens', '0474 65 75 85', 'o.mertens@exemple.be', 'Berchem-Sainte-Agathe', '1082', 'Remplacement de chaudière', 'termine', 5900, 28],
  ['Fatima', 'Ouali', '0475 76 86 96', 'fatima.ouali@exemple.be', 'Koekelberg', '1081', 'Entretien ou dépannage pompe à chaleur', 'devis_envoye', 780, 11],
  ['Jan', 'Wouters', '0476 87 97 07', 'jan.wouters@exemple.be', 'Ganshoren', '1083', 'Climatisation', 'devis_envoye', 4300, 15],
  ['Camille', 'Renard', '0477 98 08 18', 'camille.renard@exemple.be', 'Woluwe-Saint-Pierre', '1150', 'Installation pompe à chaleur', 'termine', 15600, 34],
  ['Mehdi', 'Bouzid', '0478 09 19 29', '', 'Saint-Josse-ten-Noode', '1210', 'Remplacement de chaudière', 'refuse', 4800, 30],
  ['Sarah', 'Vermeulen', '0479 11 22 33', 'sarah.v@exemple.be', 'Bruxelles', '1000', 'Entretien ou dépannage chaudière', 'nouveau', null, 1],
  ['Pierre', 'Lemaire', '0470 22 33 44', 'pierre.lemaire@exemple.be', 'Ixelles', '1050', 'Plancher chauffant / radiateurs', 'accepte', 8700, 21],
  ['Hanna', 'Nowak', '0471 33 44 55', 'hanna.nowak@exemple.be', 'Etterbeek', '1040', 'Climatisation', 'rdv', null, 0],
  ['Bruno', 'Charlier', '0472 44 55 66', 'bruno.charlier@exemple.be', 'Uccle', '1180', 'Installation pompe à chaleur', 'devis_envoye', 13900, 19],
];

// Démo par métier : entreprise fictive, et pour chaque client ci-dessus [n° du type de travaux du métier, montant].
const PROFILES = {
  chauffagiste: null, // les données ci-dessus
  plombier: { prices: [380, 290, 2400, 9800, 4200, 650], company: 'Dupont Plomberie', about: 'Plombier à Bruxelles depuis 15 ans : fuites, débouchages, boilers et salles de bain. Devis gratuit sous 48 h.', msg: 'Logement : Appartement · Situation : Pas urgent · Délai : Dans le mois',
    jobs: [[3, 8900], [2, 1450], [0, null], [3, 11200], [2, 1650], [4, 3200], [1, null], [5, 680]] },
  electricien: { prices: [450, 320, 1900, 8900, 1100, 1650, 7800], company: 'Dupont Électricité', about: 'Électricien agréé à Bruxelles : mise en conformité RGIE, tableaux, dépannage et bornes de recharge. Devis gratuit sous 48 h.', msg: 'Logement : Maison · Installation : Plus de 25 ans · Délai : Dans le mois',
    jobs: [[3, 7800], [2, 1900], [1, null], [3, 9400], [5, 1650], [0, 450], [4, null], [6, 8200]] },
  couvreur: { prices: [950, 18500, 7200, 9400, 2300, 2100], company: 'Dupont Toitures', about: 'Couvreur à Bruxelles depuis 15 ans : réparations, toitures plates, isolation et zinguerie. Devis gratuit sous 48 h.', msg: 'Logement : Maison · Toiture : Tuiles · Délai : Dans le mois',
    jobs: [[1, 18500], [2, 6400], [0, null], [3, 12800], [4, 2100], [5, 1900], [0, null], [2, 7300]] },
  menuisier: { prices: [11800, 3400, 14500, 6800, 4200, 5600], company: 'Dupont Menuiserie', about: 'Menuisier à Bruxelles : châssis, portes, cuisines et placards sur mesure. Devis gratuit sous 48 h.', msg: 'Logement : Maison · Délai : Dans les 3 mois',
    jobs: [[0, 12400], [2, 9800], [1, null], [0, 15100], [4, 3600], [3, 5200], [5, null], [1, 2900]] },
  peintre: { prices: [3200, 8900, 2100, 4600, 2800], company: 'Dupont Peinture', about: 'Peintre à Bruxelles : intérieurs, façades, plafonnage et finitions soignées. Devis gratuit sous 48 h.', msg: 'Logement : Appartement, 85 m² · Délai : Dans le mois',
    jobs: [[1, 9600], [0, 3400], [3, null], [0, 5800], [2, 1900], [4, 2700], [0, null], [1, 7200]] },
  renovation: { prices: [62000, 15800, 17500, 21000, 12400, 6900], company: 'Dupont Rénovation', about: 'Rénovation de maisons et d\'appartements à Bruxelles : salles de bain, cuisines, maçonnerie, isolation. Devis gratuit sous 48 h.', msg: 'Logement : Maison, 140 m² · Délai : Dans les 3 mois',
    jobs: [[0, 64000], [1, 14500], [5, null], [1, 16800], [2, 18900], [4, 9200], [3, null], [0, 42000]] },
  electromenager: { prices: [160, 140, 190, 170, 110, 120], company: 'Dupont Électroménager', about: 'Réparation d\'électroménager à domicile à Bruxelles : lave-linge, lave-vaisselle, frigos, fours. Devis clair avant intervention.', msg: 'Logement : Appartement · Situation : Ne fonctionne plus du tout · Délai : Urgent',
    jobs: [[0, 185], [1, 145], [2, null], [0, 210], [3, 165], [5, 120], [4, null], [2, 240]] },
  demenageur: { prices: [1450, 480, 160, 390, 520, 180], company: 'Dupont Déménagement', about: 'Déménagements à Bruxelles et en Belgique : appartements, maisons, monte-meubles. Devis gratuit sous 24 h.', msg: 'Logement : Appartement, 70 m² · Accès : Étage sans ascenseur · Délai : Dans le mois',
    jobs: [[0, 1650], [1, 520], [2, null], [0, 1980], [3, 420], [4, 560], [1, null], [0, 1350]] },
};

const DEMO_NAMES = { carreleur: 'Dupont Carrelage', macon: 'Dupont Maçonnerie', plafonneur: 'Dupont Plafonnage', sols: 'Dupont Parquets & Sols', facade: 'Dupont Façades', isolation: 'Dupont Isolation',
  vitrier: 'Dupont Vitrerie', serrurier: 'Dupont Serrurerie', cuisiniste: 'Dupont Cuisines', clim: 'Dupont Clim', ramoneur: 'Dupont Ramonage', stores: 'Dupont Stores & Volets',
  terrassement: 'Dupont Égouttage', multiservice: 'Dupont Multiservices', jardinier: 'Dupont Jardins', nettoyage: 'Dupont Nettoyage' };

/** Crée un compte rempli d'exemples. Renvoie le compte. */
// isDemo : 1 = démo jetable (effacée après 24 h), 2 = démo permanente. Dans les deux cas, rien n'est vraiment envoyé.
// perso : démo au nom d'un prospect { company_name, owner_name, city, phone } (appliqué avant de créer les clients, pour que les messages portent son nom).
async function seedDemo(db, { email, slug, password, isDemo = 1, trade, perso } = {}) {
  const tk = TR.tradeKey(trade), T = TR.tradeOf({ trade: tk });
  // Métiers sans profil écrit à la main : profil construit à partir des prix types du métier.
  const prof = PROFILES[tk] || (tk === 'chauffagiste' ? null : { prices: T.demo || T.work.map(() => 500), company: DEMO_NAMES[tk] || `Dupont ${T.label}`, about: `${T.site.fr[1]} Basé à Bruxelles depuis 15 ans.`, msg: 'Logement : Maison · Délai : Dans le mois', jobs: [] });
  db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, phone, city, zone, google_review_url, address, siret, webhook_token, about, services, country, is_demo, monthly_price, created_at, trade)
    VALUES (?,?,'Marc Dupont',?,?,'+32470123456','Bruxelles','Bruxelles et les 19 communes','https://g.page/r/exemple/review','Rue des Artisans 12, 1050 Ixelles','0123.456.789',?,?,?,'BE',?,0,?,?)`)
    .run(slug, prof ? prof.company : 'Dupont Chauffage', email, U.hashPassword(password || U.token(12)), U.token(),
      prof ? prof.about : 'Chauffagiste agréé à Bruxelles depuis 15 ans : pompes à chaleur, chaudières, entretien et dépannage. Devis gratuit sous 48 h.',
      prof ? T.services : 'Installation de pompes à chaleur\nRemplacement de chaudières gaz et mazout\nEntretien et attestation de contrôle périodique\nDépannage rapide',
      isDemo, U.iso(new Date()), tk);
  if (perso) {
    const city = perso.city || '';
    const cur = db.prepare('SELECT * FROM accounts WHERE slug=?').get(slug);
    const about = city && !/bruxelles/i.test(city) ? String(cur.about || '').replace(/Bruxelles/g, city) : cur.about;
    db.prepare('UPDATE accounts SET company_name=?, owner_name=?, city=?, zone=?, about=?, address=?, phone=COALESCE(?, phone) WHERE id=?')
      .run(perso.company_name, perso.owner_name || 'Marc Dupont', city || cur.city, city ? `${city} et environs` : cur.zone, about, city ? '' : cur.address, perso.phone || null, cur.id);
  }
  const a = db.prepare('SELECT * FROM accounts WHERE slug=?').get(slug);
  const ago = (d) => U.iso(U.addDays(new Date(), -d));
  let rdvCount = 0;
  for (const [i, row] of PEOPLE.entries()) {
    const [fn, ln, ph, em, city, cp, , status, , daysAgo] = row;
    // Au-delà des 8 premiers clients, les autres métiers reprennent leurs propres travaux et une fourchette de prix réaliste.
    // prices : prix typique TVAC de chaque type de travaux du métier, modulé de -15 % à +20 %.
    const w = i % T.work.length;
    const job = prof && (prof.jobs[i] || [w, row[8] == null ? null : Math.round(prof.prices[w] * (0.85 + ((i * 37) % 36) / 100) / 50) * 50]);
    const wt = prof ? T.work[job[0]][0] : row[6], amount = prof ? job[1] : row[8];
    const l = E.createLead(db, a, { first_name: fn, last_name: ln, phone: ph, email: em, city, postal_code: cp, work_type: wt, consent: 1,
      message: prof ? prof.msg : 'Logement : Maison, 110 m² · Chauffage actuel : Gaz · Délai : Dans le mois' }, { notify: false, confirm: false, source: daysAgo % 2 ? 'formulaire' : 'site' });
    db.prepare('UPDATE leads SET created_at=?, updated_at=? WHERE id=?').run(ago(daysAgo + 2), ago(daysAgo), l.id);
    if (status === 'nouveau') { db.prepare('UPDATE leads SET created_at=? WHERE id=?').run(U.iso(U.addHours(new Date(), -2 - 24 * daysAgo)), l.id); continue; }
    if (status === 'rdv') {
      E.setStatus(db, a, l.id, 'rdv');
      const days = require('./visits').available(db, a), day = days[1 + (rdvCount % 3) * 2] || days[1];
      if (day) E.setVisit(db, a, l.id, day.slots[Math.min(rdvCount % 3, day.slots.length - 1)].iso, { notifyClient: false });
      rdvCount++;
      continue;
    }
    // Devis détaillé fait dans l'appli : le montant du scénario est le total HTVA, arrondi comme sur un vrai devis.
    // Lignes « comme un vrai devis » : matériel arrondi, main-d'œuvre à 55 €/h, déplacement forfaitaire.
    const ht = amount, rate = 55, travel = 35, hours = Math.max(1, Math.round((ht * 0.35) / rate));
    const supply = Math.round((ht - travel - hours * rate) / 5) * 5;
    const lines = supply >= 15
      ? [{ desc: `${wt} : matériel et fournitures`, qty: 1, unit: 'forfait', price: supply }, { desc: "Main-d'œuvre", qty: hours, unit: 'h', price: rate }, { desc: 'Déplacement Bruxelles', qty: 1, unit: 'forfait', price: travel }]
      : [{ desc: `${wt} : intervention`, qty: 1, unit: 'forfait', price: Math.round((ht - travel) / 5) * 5 }, { desc: 'Déplacement Bruxelles', qty: 1, unit: 'forfait', price: travel }];
    // Une chaudière gaz ou mazout est à 21 % depuis juillet 2025, même en rénovation.
    const vat = require('../public/devis-calc').fossilLines(lines.map((x) => ({ ...x, vat: 6 }))).length ? 21 : require('./quotes').defaultRate(a), ttc = require('./quotes').totals(lines, vat).ttc;
    E.setStatus(db, a, l.id, 'devis_envoye', { quote_amount: ttc, quote_ref: `2026-${String(100 + l.id).slice(-3)}`, quote_lines: JSON.stringify(lines), quote_vat: vat, quote_valid_days: 30,
      quote_views: daysAgo % 3, quote_viewed_at: daysAgo % 3 ? ago(Math.max(0, daysAgo - 1)) : null });
    // On « vieillit » le devis : les relances déjà passées sont marquées comme envoyées.
    const sentAt = U.addDays(new Date(), -daysAgo);
    db.prepare('UPDATE leads SET quote_sent_at=? WHERE id=?').run(U.iso(sentAt), l.id);
    db.prepare('DELETE FROM quote_versions WHERE lead_id=?').run(l.id);
    require('./quoteversions').snapshot(db, a, E.getLead(db, l.id), { sentAt });
    for (const m of db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind LIKE 'relance%'`).all(l.id)) {
      const n = +m.kind.slice(-1), at = U.nextAllowed(U.addDays(sentAt, [0, 2, 7, 14][n]), E.settingsOf(a).window);
      if (at < new Date()) db.prepare(`UPDATE messages SET status='simule', scheduled_at=?, sent_at=? WHERE id=?`).run(U.iso(at), U.iso(at), m.id);
      else db.prepare('UPDATE messages SET scheduled_at=? WHERE id=?').run(U.iso(at), m.id);
    }
    if (status === 'devis_envoye') continue;
    E.setStatus(db, a, l.id, status === 'termine' ? 'accepte' : status);
    const decidedAt = ago(Math.max(0, daysAgo - 5));
    db.prepare('UPDATE leads SET decided_at=? WHERE id=?').run(decidedAt, l.id);
    db.prepare('UPDATE quote_versions SET decided_at=? WHERE lead_id=?').run(decidedAt, l.id);
    if (status === 'termine') {
      E.setStatus(db, a, l.id, 'termine');
      db.prepare(`UPDATE messages SET status='simule', sent_at=? WHERE lead_id=? AND kind='avis'`).run(ago(Math.max(1, daysAgo - 8)), l.id);
      if (i % 3 !== 0) db.prepare('UPDATE leads SET review_clicked_at=? WHERE id=?').run(ago(Math.max(1, daysAgo - 9)), l.id); // 2 clients sur 3 cliquent
    }
  }
  // Agenda : chaque devis signé a sa date de chantier, étalée sur les deux semaines (jamais un dimanche).
  // La durée suit le montant : 1 jour pour un petit chantier, jusqu'à 3 jours pour un gros.
  const starts = [4, 1, 7, 10];
  for (const [k, signed] of db.prepare(`SELECT * FROM leads WHERE account_id=? AND status='accepte' ORDER BY id`).all(a.id).entries()) {
    const inDays = starts[k % starts.length], amt = signed.quote_amount || 0, len = amt > 12000 ? 3 : amt > 5000 ? 2 : 1;
    const p = U.parisParts(U.addDays(new Date(), U.parisParts(U.addDays(new Date(), inDays)).wd.startsWith('dim') ? inDays + 1 : inDays));
    E.setJob(db, a, signed.id, U.iso(require('./visits').localToUtc(p.y, p.m, p.d, 8)), len, { notifyClient: false });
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
  // Deux appels manqués plus anciens de clients en attente de devis (SMS déjà parti), puis celui de ce matin.
  for (const [num, d] of [['0476 87 97 07', 6], ['0472 44 55 66', 13]]) {
    const r = E.missedCall(db, a, num);
    if (!r.leadId) continue;
    db.prepare(`UPDATE events SET created_at=? WHERE lead_id=? AND type='appel'`).run(ago(d), r.leadId);
    db.prepare(`UPDATE messages SET status='simule', scheduled_at=?, sent_at=? WHERE lead_id=? AND kind='appel'`).run(ago(d), ago(d), r.leadId);
  }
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

// ---------- Démo au nom d'un prospect ----------
// Romain crée un lien (/admin/demos) avec le nom de l'entreprise, le prénom du patron, le métier et la ville.
// Le prospect qui l'ouvre entre dans une démo à son nom : son mini-site, son formulaire, ses devis (clients fictifs).
// Le lien reste valable 60 jours ; le compte démo derrière est recréé s'il a été effacé (24 h).
const LINK_DAYS = 60;
function ensureDemoLinks(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS demo_links (
    token TEXT PRIMARY KEY, company_name TEXT NOT NULL, owner_name TEXT, trade TEXT, city TEXT, phone TEXT, note TEXT,
    account_id INTEGER, opens INTEGER DEFAULT 0, first_opened_at TEXT, last_opened_at TEXT, created_at TEXT DEFAULT (datetime('now')))`);
}
function createDemoLink(db, { company_name, owner_name, trade, city, phone, note }) {
  ensureDemoLinks(db);
  const token = U.token(9).replace(/[^A-Za-z0-9]/g, 'x');
  db.prepare('INSERT INTO demo_links (token, company_name, owner_name, trade, city, phone, note, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(token, String(company_name).trim().slice(0, 80), String(owner_name || '').trim().slice(0, 60), TR.tradeKey(trade), String(city || '').trim().slice(0, 60),
      U.normalizePhone(phone, 'BE') || '', String(note || '').trim().slice(0, 300), U.iso(new Date()));
  return token;
}
function getDemoLink(db, token) {
  ensureDemoLinks(db);
  const l = db.prepare('SELECT * FROM demo_links WHERE token=?').get(String(token || ''));
  return l && new Date(l.created_at) > U.addDays(new Date(), -LINK_DAYS) ? l : null;
}
/** Compte démo du lien : celui déjà créé s'il existe encore, sinon un nouveau, au nom du prospect. */
async function personalDemoAccount(db, link) {
  const prev = link.account_id && db.prepare('SELECT * FROM accounts WHERE id=? AND is_demo=1').get(link.account_id);
  if (prev) return prev;
  if (db.prepare('SELECT COUNT(*) n FROM accounts WHERE is_demo=1').get().n >= MAX_DEMOS) purgeDemos(db, new Date(), 0);
  let slug = `${U.slugify(link.company_name).slice(0, 30)}-demo`, i = 1;
  while (db.prepare('SELECT 1 FROM accounts WHERE slug=?').get(slug)) slug = `${U.slugify(link.company_name).slice(0, 30)}-demo-${++i}`;
  const a = await seedDemo(db, { email: `demo-${U.token(6).toLowerCase().replace(/[^a-z0-9]/g, 'x')}@demo.invalid`, slug, trade: link.trade, perso: link });
  db.prepare('UPDATE demo_links SET account_id=? WHERE token=?').run(a.id, link.token);
  return a;
}
const linkOfAccount = (db, accountId) => { ensureDemoLinks(db); return db.prepare('SELECT * FROM demo_links WHERE account_id=?').get(accountId); };

/** Supprime les comptes démo de plus de `hours` heures (avec toutes leurs données). */
function purgeDemos(db, at = new Date(), hours = DEMO_TTL_HOURS) {
  return Number(db.prepare('DELETE FROM accounts WHERE is_demo=1 AND created_at<=?').run(U.iso(U.addHours(at, -hours))).changes);
}

module.exports = { seedDemo, createDemoAccount, purgeDemos, DEMO_TTL_HOURS, LINK_DAYS, ensureDemoLinks, createDemoLink, getDemoLink, personalDemoAccount, linkOfAccount };
