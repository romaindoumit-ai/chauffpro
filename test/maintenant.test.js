// Priorités « Maintenant » : relance en deux temps, SMS après appel manqué fiable, bilan en euros,
// demande d'avis conforme à Google (à tous, sans filtre), devis fait ailleurs enregistré sans ressaisie.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { openDb } = require('../src/db');
const E = require('../src/engine');
const U = require('../src/util');
const providers = require('../src/providers');
const { mergeSettings, reviewTextIssue, DEFAULT_SETTINGS } = require('../src/defaults');

function setup() {
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, phone, google_review_url, webhook_token, country, monthly_price) VALUES ('alain','Rénov Alain','Alain Martin','alain@test.be','x','+32470112233','https://g.page/r/x/review','wh','BE',59)`).run();
  return { db, a: db.prepare('SELECT * FROM accounts').get() };
}
const daysAgo = (n) => U.addDays(new Date(), -n);
function quote(db, a, data, sentDaysAgo) {
  const l = E.createLead(db, a, { phone: '0475 12 34 56', consent: 1, ...data }, { notify: false, confirm: false });
  return E.setStatus(db, a, l.id, 'devis_envoye', { quote_amount: data.amount || 1000 }, { sentAt: daysAgo(sentDaysAgo) });
}
// PDF minimal « numérique » (texte compressé), comme ceux exportés par un logiciel de devis.
function makePdf(lines) {
  const content = Buffer.from(`BT /F1 11 Tf 50 750 Td ${lines.map((t) => `(${t.replace(/[()\\]/g, '\\$&')}) Tj 0 -16 Td`).join(' ')} ET`, 'latin1');
  const c = zlib.deflateSync(content);
  return Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj<</Length ${c.length}/Filter/FlateDecode>>stream\n`), c, Buffer.from('\nendstream endobj\ntrailer<<>>\n%%EOF\n')]);
}

test("relance en deux temps : « à appeler aujourd'hui » après N jours, demande de rappel ou devis ouvert, puis résultat de l'appel", () => {
  const { db, a } = setup();
  const fresh = quote(db, a, { first_name: 'Neuf', amount: 800 }, 1); // trop récent
  const silent = quote(db, a, { first_name: 'Silence', amount: 5000 }, 5);
  const opened = quote(db, a, { first_name: 'Curieux', phone: '0476 00 00 01', amount: 1200 }, 1);
  db.prepare('UPDATE leads SET quote_views=3 WHERE id=?').run(opened.id);
  const callback = quote(db, a, { first_name: 'Rappel', phone: '0476 00 00 02', amount: 300 }, 1);
  E.clientChoice(db, E.getLead(db, callback.id), 'rappel');
  const noPhone = E.createLead(db, a, { email: 'x@y.be', consent: 1 }, { notify: false, confirm: false });
  E.setStatus(db, a, noPhone.id, 'devis_envoye', {}, { sentAt: daysAgo(10) });
  let list = E.callList(db, a);
  assert.deepEqual(list.map((l) => l.first_name), ['Rappel', 'Curieux', 'Silence']); // demande de rappel d'abord, puis ouvert, puis silence
  assert.ok(!list.some((l) => l.id === fresh.id || l.id === noPhone.id));
  // Pas de réponse : revient 2 jours plus tard ; au 2e essai, on arrête de le proposer.
  E.callOutcome(db, a, silent.id, 'absent');
  assert.ok(!E.callList(db, a).some((l) => l.id === silent.id));
  assert.ok(E.callList(db, a, U.addDays(new Date(), 4)).some((l) => l.id === silent.id));
  E.callOutcome(db, a, silent.id, 'absent', U.addDays(new Date(), 4));
  assert.ok(!E.callList(db, a, U.addDays(new Date(), 10)).some((l) => l.id === silent.id));
  assert.equal(E.getLead(db, silent.id).status, 'devis_envoye'); // les relances automatiques continuent
  // Joint : sort de la liste ; le client qui avait demandé un rappel voit ses relances reprendre à la main de l'artisan.
  E.callOutcome(db, a, callback.id, 'joint');
  assert.equal(E.getLead(db, callback.id).client_response, null);
  E.callOutcome(db, a, opened.id, 'signe');
  assert.equal(E.getLead(db, opened.id).status, 'accepte');
  assert.deepEqual(E.callList(db, a).map((l) => l.first_name), []);
  // Désactivé dans les réglages : plus rien.
  const b = { ...a, settings: JSON.stringify({ relances: { appel: false } }) };
  quote(db, a, { first_name: 'Autre', phone: '0476 00 00 03' }, 9);
  assert.equal(E.callList(db, b).length, 0);
  assert.equal(E.callList(db, a).length, 1);
});

test("alerte du matin : « N devis à appeler aujourd'hui », une fois par jour ouvrable", () => {
  const { db, a } = setup();
  quote(db, a, { first_name: 'Silence', amount: 5000 }, 6);
  const monday9 = new Date('2027-03-08T08:00:00Z'); // lundi 9 h à Bruxelles
  assert.equal(E.callDigests(db, monday9), 1);
  assert.equal(E.callDigests(db, U.addHours(monday9, 2)), 0); // une seule fois par jour
  const m = db.prepare("SELECT * FROM messages WHERE kind='notif' ORDER BY id DESC").get();
  assert.match(m.subject, /1 devis à appeler aujourd'hui \(5\s000\s€\)/);
  assert.match(m.body, /Silence/);
  assert.equal(E.callDigests(db, new Date('2027-03-14T09:00:00Z')), 0); // dimanche
});

test('SMS après appel manqué : nouvel essai si panne passagère, alerte à l\'artisan si échec définitif', async (t) => {
  const { db, a } = setup();
  const orig = providers.sendSms;
  t.after(() => { providers.sendSms = orig; });
  let calls = 0;
  providers.sendSms = async () => { calls++; if (calls < 3) throw new Error('Brevo SMS 503: indisponible'); return { id: 'ok' }; };
  const at = new Date('2027-03-08T10:00:00Z');
  const out = E.missedCall(db, a, '0479 98 76 54');
  assert.ok(out.smsScheduled);
  db.prepare("UPDATE messages SET scheduled_at=? WHERE kind='appel'").run(U.iso(at));
  await E.processDue(db, at);
  let m = db.prepare("SELECT * FROM messages WHERE kind='appel'").get();
  assert.equal(m.status, 'en_attente'); assert.equal(m.attempts, 1); assert.match(m.error, /Essai 1/);
  await E.processDue(db, U.addHours(at, 3 / 60));
  await E.processDue(db, U.addHours(at, 15 / 60));
  m = db.prepare("SELECT * FROM messages WHERE kind='appel'").get();
  assert.equal(m.status, 'envoye'); assert.equal(calls, 3);
  // Numéro refusé (4xx) : pas de nouvel essai, l'artisan est prévenu pour rappeler.
  providers.sendSms = async () => { throw new Error('Brevo SMS 400: numéro invalide'); };
  E.missedCall(db, a, '0479 11 22 33');
  db.prepare("UPDATE messages SET scheduled_at=? WHERE kind='appel' AND status='en_attente'").run(U.iso(at));
  await E.processDue(db, at);
  m = db.prepare("SELECT * FROM messages WHERE kind='appel' ORDER BY id DESC").get();
  assert.equal(m.status, 'echec');
  const alert = db.prepare("SELECT * FROM messages WHERE kind='notif' AND subject LIKE '%SMS non parti%'").get();
  assert.ok(alert, 'alerte envoyée');
  assert.match(alert.subject, /0479 11 22 33/);
  // Un SMS raté ne bloque pas le suivant pour le même numéro (avant : bloqué 24 h).
  providers.sendSms = orig;
  assert.ok(E.missedCall(db, a, '0479 11 22 33').smsScheduled);
  const h = E.missedCallHealth(db, a);
  assert.equal(h.level, 'warn'); // mode simulation dans les tests
  assert.ok(h.lastCall);
});

test("bilan du mois en euros : ce qu'Ouvrago a rapporté, comparé à l'abonnement", async () => {
  const { db, a } = setup();
  const l1 = quote(db, a, { first_name: 'Relancé', amount: 4000 }, 10);
  db.prepare("UPDATE messages SET status='simule', sent_at=? WHERE lead_id=? AND kind LIKE 'relance%'").run(U.iso(daysAgo(3)), l1.id);
  E.setStatus(db, a, l1.id, 'accepte');
  const call = E.missedCall(db, a, '0479 22 22 22');
  E.setStatus(db, a, call.leadId, 'devis_envoye', { quote_amount: 1500 });
  E.setStatus(db, a, call.leadId, 'accepte');
  const l3 = quote(db, a, { first_name: 'Direct', phone: '0476 00 00 09', amount: 900 }, 0);
  E.setStatus(db, a, l3.id, 'accepte'); // signé sans relance : ne compte pas
  quote(db, a, { first_name: 'EnJeu', phone: '0476 00 00 08', amount: 2500 }, 3);
  const st = E.stats(db, a.id, daysAgo(30), U.addDays(new Date(), 1));
  assert.equal(st.caOuvrago, 5500);
  assert.equal(st.caAppels, 1500);
  assert.equal(st.caApresRelance, 4000);
  assert.equal(st.enJeuMontant, 2500);
  assert.equal(E.paybackTimes(a, st), 93); // 5 500 € / 59 €
  const txt = E.reportText(a, st, E.currentMonth());
  assert.match(txt, /Ce qu'Ouvrago vous a rapporté : 5\s500\s€/);
  assert.match(txt, /93 fois le prix de votre abonnement/);
  assert.match(txt, /2\s500\s€ de devis encore en attente/);
});

test("demande d'avis conforme à Google : textes neutres, anciens textes remplacés, filtres refusés", () => {
  for (const k of ['avis_sms', 'avis_email', 'avis_relance_sms']) {
    assert.equal(reviewTextIssue(DEFAULT_SETTINGS.templates[k]), null, k);
    if (DEFAULT_SETTINGS.templates_nl[k]) assert.equal(reviewTextIssue(DEFAULT_SETTINGS.templates_nl[k]), null, `${k} NL`);
  }
  assert.ok(reviewTextIssue("Si vous êtes satisfait, laissez-nous un avis"));
  assert.ok(reviewTextIssue('Laissez 5 étoiles !'));
  assert.ok(reviewTextIssue('Un avis = 10 % de réduction sur le prochain entretien'));
  assert.ok(reviewTextIssue('Als u tevreden bent, laat dan een review achter'));
  const old = "Bonjour {prenom}, merci pour votre confiance ! Si vous êtes satisfait de l'intervention, un avis Google nous aiderait beaucoup (1 minute) : {lien_avis} {artisan}, {entreprise}";
  assert.equal(mergeSettings({ templates: { avis_sms: old } }).templates.avis_sms, DEFAULT_SETTINGS.templates.avis_sms);
  assert.equal(mergeSettings({ templates: { avis_sms: 'Mon texte à moi {lien_avis}' } }).templates.avis_sms, 'Mon texte à moi {lien_avis}');
});

test("avis des anciens clients : tous sollicités, sans tri, une fois, envois étalés", () => {
  const { db, a } = setup();
  const mk = (d) => { const l = E.createLead(db, a, { consent: 1, ...d }, { source: 'import', notify: false, confirm: false }); E.updateLead(db, l.id, { status: 'termine' }); return l; };
  for (let i = 0; i < 12; i++) mk({ first_name: `Client${i}`, email: `c${i}@ex.be` });
  mk({ first_name: 'Doublon', email: 'c0@ex.be' }); // même client sur deux fiches : une seule demande
  mk({ first_name: 'Fixe', phone: '02 513 00 00' }); // ni e-mail ni mobile
  assert.equal(E.reviewCandidates(db, a).length, 12);
  const out = E.reviewCampaign(db, a, { perDay: 5 });
  assert.equal(out.sent, 12); assert.equal(out.days, 3);
  const days = new Set(db.prepare("SELECT substr(scheduled_at,1,10) d FROM messages WHERE kind='avis'").all().map((m) => m.d));
  assert.ok(days.size >= 3);
  assert.equal(E.reviewCandidates(db, a).length, 0); // plus personne à solliciter cette année
  assert.match(E.reviewCampaign(db, { ...a, google_review_url: '' }).error, /lien d'avis Google/);
});

test('lecture d\'un devis PDF : montant, n°, coordonnées du client (pas celles de l\'artisan)', () => {
  const QR = require('../src/quoteread');
  const pdf = makePdf(['Rénov Alain - alain@test.be - 0470 11 22 33', 'DEVIS N° TU-2026-118', 'Client : Claire Dubois, claire@exemple.be, 0475 12 34 56', 'Total HTVA 4.575,94 EUR', 'Total TVAC : 4.850,50 EUR']);
  const t = QR.pdfText(pdf);
  assert.match(t, /TU-2026-118/);
  const r = QR.parseText(t, { ignoreEmails: ['alain@test.be'], ignorePhones: ['+32470112233'] });
  assert.deepEqual(r, { amount: 4850.5, quote_ref: 'TU-2026-118', email: 'claire@exemple.be', phone: '+32475123456' });
  assert.equal(QR.parseText('Offerte nr. 2026/045\nTe betalen: € 12.300,00').amount, 12300);
  assert.equal(QR.parseAmount('4,850.50'), 4850.5);
  assert.equal(QR.pdfText(Buffer.from('pas un pdf')), '');
});

module.exports = { makePdf };
