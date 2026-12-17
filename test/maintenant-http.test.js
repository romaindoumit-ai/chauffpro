// Écrans des priorités « Maintenant » et réception des devis par e-mail (copie cachée / transfert).
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const E = require('../src/engine');
const U = require('../src/util');

process.env.INBOUND_EMAIL_DOMAIN = 'in.ouvrago.test';
async function boot() {
  process.env.ADMIN_EMAIL = 'admin@test.be';
  process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:');
  ensureAdmin(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (path, { method = 'GET', form, multipart, json, headers = {} } = {}) => {
    const h = { ...headers, cookie, origin: base };
    let body;
    if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
    if (json) { body = JSON.stringify(json); h['content-type'] = 'application/json'; }
    if (multipart) body = multipart;
    const r = await fetch(base + path, { method, body, headers: h, redirect: 'manual' });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, location: r.headers.get('location'), text: await r.text() };
  };
  return { db, server, req, resetCookie: () => { cookie = ''; } };
}
async function artisan(s) {
  await s.req('/connexion', { method: 'POST', form: { email: 'admin@test.be', password: 'admin-secret' } });
  const r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Rénov Alain', email: 'alain@test.be', phone: '0470 11 22 33', trade: 'renovation', google_review_url: 'https://g.page/r/test/review' } });
  const pw = (await s.req(r.location)).text.match(/mot de passe <b>([^<]+)<\/b>/)[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  s.resetCookie();
  await s.req('/connexion', { method: 'POST', form: { email: 'alain@test.be', password: pw } });
  return s.db.prepare("SELECT * FROM accounts WHERE email='alain@test.be'").get();
}
function makePdf(lines) {
  const content = Buffer.from(`BT /F1 11 Tf 50 750 Td ${lines.map((t) => `(${t}) Tj 0 -16 Td`).join(' ')} ET`, 'latin1');
  const c = zlib.deflateSync(content);
  return Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj<</Length ${c.length}/Filter/FlateDecode>>stream\n`), c, Buffer.from('\nendstream endobj\ntrailer<<>>\n%%EOF\n')]);
}
const PDF = makePdf(['DEVIS N\\260 D-2026-0412', 'Client : Marc Peeters - marc.peeters@telenet.be - 0486 22 33 44', 'Total TVAC : 3 180,00 EUR', 'Renov Alain - alain@test.be - 0470 11 22 33']);

test('devis fait ailleurs : le PDF remplit le formulaire tout seul', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  await artisan(s);
  let r = await s.req('/app/devis-externe');
  assert.match(r.text, /les champs se remplissent tout seuls/);
  assert.match(r.text, /devis-[a-z0-9]+@in\.ouvrago\.test/); // adresse de dépôt en copie cachée
  const fd = new FormData(); fd.append('file', new Blob([PDF], { type: 'application/pdf' }), 'devis.pdf');
  r = await s.req('/app/devis-externe/lire', { method: 'POST', multipart: fd });
  const j = JSON.parse(r.text);
  assert.deepEqual(j.fields, { email: 'marc.peeters@telenet.be', quote_ref: 'D-2026-0412', phone: '0486 22 33 44', quote_amount: '3180' });
  const bad = new FormData(); bad.append('file', new Blob(['<html>']), 'x.pdf');
  assert.match(JSON.parse((await s.req('/app/devis-externe/lire', { method: 'POST', multipart: bad })).text).error, /Format non reconnu/);
});

test('devis envoyé par e-mail avec Ouvrago en copie cachée : relances lancées sans ressaisie', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  const a = await artisan(s);
  const addr = require('../src/inbound').addressOf(s.db, a);
  // Format Brevo (copie cachée : l'adresse Ouvrago n'est que dans les destinataires de l'enveloppe).
  const brevo = { items: [{ MessageId: '<m1@ex>', From: { Name: 'Alain', Address: 'alain@test.be' }, To: [{ Name: 'Marc Peeters', Address: 'marc.peeters@telenet.be' }], Cc: [], Recipients: [addr],
    Subject: 'Votre devis D-2026-0412', RawTextBody: 'Bonjour Marc, voici le devis. Alain', Attachments: [] }] };
  // Pièce jointe donnée directement en base64 (format simple, pour un autre service de réception).
  const simple = { message_id: '<m2@ex>', from: 'Alain <alain@test.be>', to: 'Anke Janssens <anke@ex.be>', recipients: [addr], subject: 'Offerte', text: 'Beste Anke',
    attachments: [{ filename: 'offerte.pdf', content_type: 'application/pdf', content: makePdf(['Offerte nr. 2026-77', 'Totaal incl. btw: 8.480,00 EUR']).toString('base64') }] };
  let r = await s.req('/webhooks/email-entrant', { method: 'POST', json: brevo });
  assert.equal(JSON.parse(r.text).results[0].status, 'devis_envoye');
  r = await s.req('/webhooks/email-entrant', { method: 'POST', json: simple });
  assert.equal(JSON.parse(r.text).results[0].status, 'devis_envoye');
  r = await s.req('/webhooks/email-entrant', { method: 'POST', json: simple }); // même e-mail renvoyé : ignoré
  assert.equal(JSON.parse(r.text).results[0].duplicate, true);
  const leads = s.db.prepare("SELECT * FROM leads WHERE account_id=? ORDER BY id").all(a.id);
  assert.equal(leads.length, 2);
  assert.equal(leads[0].email, 'marc.peeters@telenet.be'); assert.equal(leads[0].first_name, 'Marc'); assert.equal(leads[0].quote_ref, 'D-2026-0412');
  assert.equal(leads[1].quote_amount, 8480); assert.equal(leads[1].quote_ref, '2026-77'); assert.equal(leads[1].status, 'devis_envoye');
  assert.ok(require('../src/quotefiles').info(s.db, leads[1].id), 'PDF gardé et montré au client');
  assert.ok(s.db.prepare("SELECT 1 FROM messages WHERE lead_id=? AND kind LIKE 'relance%'").get(leads[1].id));
  // Transfert d'un devis déjà envoyé : le client est lu dans « À : » du message transféré.
  r = await s.req('/webhooks/email-entrant', { method: 'POST', json: { message_id: '<m3@ex>', from: 'alain@test.be', to: addr, subject: 'TR: Devis salle de bain',
    text: '---------- Message transféré ---------\nDe : Alain <alain@test.be>\nÀ : Sophie Lambert <sophie.lambert@ex.be>\nObjet : Devis\n\nTotal TVAC : 6 200,00 €' } });
  const fwd = s.db.prepare("SELECT * FROM leads WHERE email='sophie.lambert@ex.be'").get();
  assert.equal(fwd.status, 'devis_envoye'); assert.equal(fwd.quote_amount, 6200); assert.equal(fwd.first_name, 'Sophie');
  // Expéditeur inconnu : la fiche est créée mais rien ne part sans vérification de l'artisan.
  r = await s.req('/webhooks/email-entrant', { method: 'POST', json: { message_id: '<m4@ex>', from: 'pirate@ex.com', to: 'victime@ex.be', recipients: [addr], subject: 'x', text: 'Total TVAC : 100 €' } });
  assert.equal(JSON.parse(r.text).results[0].status, 'a_verifier');
  const v = s.db.prepare("SELECT * FROM leads WHERE email='victime@ex.be'").get();
  assert.equal(v.status, 'nouveau');
  assert.ok(!s.db.prepare("SELECT 1 FROM messages WHERE lead_id=? AND channel<>'email' OR (lead_id=? AND kind LIKE 'relance%')").get(v.id, v.id));
  // Adresse inconnue : refusé.
  r = await s.req('/webhooks/email-entrant', { method: 'POST', json: { from: 'x@ex.be', to: 'devis-inconnu123@in.ouvrago.test', text: '' } });
  assert.equal(JSON.parse(r.text).results[0].ok, false);
});

test("écrans : à appeler aujourd'hui, résultat de l'appel, bilan en euros, avis conformes, anciens clients", async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  const a = await artisan(s);
  const l = E.createLead(s.db, a, { first_name: 'Silence', phone: '0475 12 34 56', consent: 1 }, { notify: false, confirm: false });
  E.setStatus(s.db, a, l.id, 'devis_envoye', { quote_amount: 5000 }, { sentAt: U.addDays(new Date(), -6) });
  let r = await s.req('/app');
  assert.match(r.text, /À appeler aujourd'hui/);
  assert.match(r.text, /Pas de réponse depuis le/);
  r = await s.req(`/app/demandes/${l.id}`);
  assert.match(r.text, /Après l'appel/);
  r = await s.req(`/app/demandes/${l.id}/appel-relance`, { method: 'POST', form: { outcome: 'signe', from: 'fiche' } });
  assert.match(decodeURIComponent(r.location), /Bravo/);
  assert.equal(E.getLead(s.db, l.id).status, 'accepte');
  r = await s.req('/app/rapport');
  assert.match(r.text, /Ce qu'Ouvrago vous a rapporté/);
  r = await s.req('/app/integration');
  assert.match(r.text, /Mode simulation/);
  // Réglages : un texte d'avis qui filtre les clients est refusé.
  r = await s.req('/app/reglages');
  assert.match(r.text, /Conforme aux règles de Google/);
  r = await s.req('/app/reglages', { method: 'POST', form: { company_name: 'Rénov Alain', email: 'alain@test.be', avis_enabled: '1', avis_email: '1', tpl_avis_email: 'Si vous êtes satisfait, un avis : {lien_avis}' } });
  assert.match(decodeURIComponent(r.location), /refusé/);
  // Anciens clients : page et envoi.
  const old = E.createLead(s.db, a, { first_name: 'Ancien', email: 'ancien@ex.be', consent: 1 }, { source: 'import', notify: false, confirm: false });
  E.updateLead(s.db, old.id, { status: 'termine' });
  r = await s.req('/app/avis-anciens-clients');
  assert.match(r.text, /1 ancien client/);
  r = await s.req('/app/avis-anciens-clients', { method: 'POST', form: { confirm: '1', per_day: '10' } });
  assert.match(decodeURIComponent(r.location), /1 demande d'avis programmée/);
});
