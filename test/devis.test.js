// Devis solides : copie figée, versions, preuve d'accord, TVA par ligne, PDF, remise, acompte, liste de prix, rétractation, dictée.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const E = require('../src/engine');
const U = require('../src/util');
const Q = require('../src/quotes');
const QV = require('../src/quoteversions');
const Calc = require('../public/devis-calc');

async function boot({ trade = 'chauffagiste', prefs } = {}) {
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, phone, webhook_token, country, trade, siret, address, quote_prefs) VALUES ('test','Chauffage Test','Ali Test','artisan@test.be',?,'+32470112233','w1','BE',?,'0456.789.034','Rue du Four 1, 1050 Ixelles',?)`)
    .run(U.hashPassword('motdepasse1'), trade, prefs ? JSON.stringify(prefs) : null);
  const a = db.prepare('SELECT * FROM accounts').get();
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const http = async (path, { form, json, anon } = {}) => {
    const h = anon ? { 'user-agent': 'Safari de test' } : { cookie, origin: base };
    let body;
    if (form) { body = form instanceof URLSearchParams ? form : new URLSearchParams(form); }
    if (json) { body = JSON.stringify(json); h['content-type'] = 'application/json'; }
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', body, headers: h, redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc && !anon) cookie = sc.split(';')[0];
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, location: decodeURIComponent(r.headers.get('location') || ''), text: buf.toString('utf8'), buf, headers: r.headers };
  };
  await http('/connexion', { form: { email: 'artisan@test.be', password: 'motdepasse1' } });
  const client = (d = {}) => E.createLead(db, a, { first_name: 'Rita', last_name: 'Sansmail', phone: '0478 12 34 56', email: 'rita@test.be', work_type: 'Remplacement de chaudière', consent: 1, ...d }, { notify: false, confirm: false });
  const get = (id) => E.getLead(db, id);
  return { db, a, server, http, client, get, close: () => server.close() };
}
/** Formulaire de l'éditeur. lignes : [desc, qté, unité, prix, tva, genre] */
function form(lines, extra = {}) {
  const b = new URLSearchParams();
  for (const [d, q = '1', u = '', p = '', v = '6', k = 'ligne'] of lines) { b.append('kind', k); b.append('desc', d); b.append('qty', q); b.append('unit', u); b.append('price', p); b.append('vat_line', v); }
  for (const [k, v] of Object.entries({ regime: 'normal', valid: '30', action: 'send', ...extra })) b.append(k, v);
  return b;
}
const accept = (s, l, extra = {}) => s.http(`/c/${l.token}`, { anon: true, form: { choix: 'ok', v: QV.latest(s.db, s.get(l.id)).id, nom: 'Rita Sansmail', accord: '1', ...extra } });

test('calcul : TVA par ligne, remise répartie, options et acompte', () => {
  // Exemple du diagnostic : chaudière 4 000 € à 21 %, radiateurs 1 000 € à 6 % = 900 € de TVA
  let t = Calc.compute([{ qty: 1, price: 4000, vat: 21 }, { qty: 1, price: 1000, vat: 6 }], {});
  assert.deepEqual([t.ht, t.tva, t.ttc], [5000, 900, 5900]);
  t = Calc.compute([{ kind: 'titre' }, { qty: 1, price: 4000, vat: 21 }, { qty: 1, price: 1000, vat: 6 }, { kind: 'option', qty: 2, price: 50, vat: 6 }], { discount: { type: 'pct', value: 10 }, deposit: { type: 'pct', value: 30 } });
  assert.deepEqual([t.sum, t.discount, t.ht, t.tva, t.ttc, t.deposit, t.balance], [5000, 500, 4500, 810, 5310, 1593, 3717]);
  t = Calc.compute([{ qty: 1, price: 100, vat: 6 }, { kind: 'option', qty: 2, price: 50, vat: 6 }], { chosen: [1] });
  assert.equal(t.ttc, 212);
  // La somme des parts de remise est toujours exacte, au centime.
  t = Calc.compute([{ qty: 1, price: 33.33, vat: 6 }, { qty: 1, price: 66.67, vat: 21 }], { discount: { type: 'eur', value: 10.01 } });
  assert.equal(Calc.round2(t.vats.reduce((x, v) => x + v.base, 0)), 89.99);
  assert.equal(Calc.compute([{ qty: 1, price: 100, vat: 21 }], { regime: 'franchise' }).ttc, 100);
  assert.equal(Calc.compute([{ qty: 1, price: 1.005, vat: 0 }], {}).ttc, 1.01);
});

test('chaudière gaz ou mazout à 6 % : alerte, mais pas pour un entretien, une pompe à chaleur ou des pellets', () => {
  const f = (...d) => Calc.fossilLines(d.map((desc) => ({ desc, vat: 6 })));
  assert.deepEqual(f('Chaudière gaz à condensation, fourniture et pose', 'Radiateurs', 'Circulateur', 'Thermostat'), [0, 2]);
  assert.deepEqual(f('Entretien chaudière', 'Pompe à chaleur', 'Chaudière à pellets', 'Circulateur'), []);
  assert.deepEqual(Calc.fossilLines([{ desc: 'Chaudière gaz', vat: 21 }]), []);
});

test('éditeur : erreurs expliquées, saisie gardée, envois bloqués (0 €, numéro en double, chaudière à 6 %)', async (t) => {
  const s = await boot(); t.after(s.close);
  const l = s.client(), other = s.client({ first_name: 'Paul', last_name: 'Autre', email: 'paul@test.be' }), url = `/app/demandes/${l.id}/devis`;
  let r = await s.http(url, { form: form([['Radiateur', '2', 'pc', 'cent']]) });
  assert.equal(r.status, 400); assert.match(r.text, /Prix illisible pour « Radiateur » : cent/); assert.match(r.text, /value="cent"/);
  r = await s.http(url, { form: form([['Radiateur', '1', 'pc', '']]) });
  assert.match(r.text, /Il manque le prix de « Radiateur »/);
  r = await s.http(url, { form: form([['Radiateur', '1', 'pc', '0']]) });
  assert.equal(r.status, 400); assert.match(r.text, /0 € ou moins/);
  assert.equal(s.get(l.id).status, 'nouveau');
  // Une quantité 0 reste 0 (« robinet offert »)
  await s.http(url, { form: form([['Radiateur', '1', 'pc', '100'], ['Robinet offert', '0', 'pc', '89']], { action: 'save' }) });
  assert.equal(s.get(l.id).quote_amount, 106);
  await s.http(`/app/demandes/${other.id}/devis`, { form: form([['Radiateur', '1', 'pc', '100']], { ref: 'D-7' }) });
  r = await s.http(url, { form: form([['Radiateur', '1', 'pc', '100']], { ref: 'd-7' }) });
  assert.equal(r.status, 400); assert.match(r.text, /déjà utilisé pour Paul Autre/);
  r = await s.http(url, { form: form([['Chaudière gaz, fourniture et pose', '1', '', '4000']]) });
  assert.equal(r.status, 400); assert.match(r.text, /21 %/);
  // Le brouillon refusé à l'envoi ne peut pas partir par un autre chemin.
  r = await s.http(`${url}/envoyer`, { form: { x: 1 } }); assert.match(r.location, /err=/);
  r = await s.http(`/app/demandes/${l.id}/whatsapp`, { form: { type: 'devis' } }); assert.match(r.location, /err=/);
  assert.equal(s.get(l.id).status, 'nouveau');
  r = await s.http(url, { form: form([['Chaudière gaz, fourniture et pose', '1', '', '4000', '21'], ['Radiateurs', '4', 'pc', '250', '6']]) });
  assert.equal(r.status, 302); assert.equal(s.get(l.id).quote_amount, 5900);
  r = await s.http(`/c/${l.token}`, { anon: true });
  assert.match(r.text, /21 % sur 4\s?000,00/); assert.match(r.text, /5\s?900,00/); assert.match(r.text, /TVA 6 %/);
});

test('franchise de TVA et autoliquidation : aucun montant de TVA, mention du régime, n° de TVA exigé', async (t) => {
  const s = await boot({ prefs: { regime: 'franchise', conditions: 'Solde à la fin.', deposit: 30, valid: 15 } }); t.after(s.close);
  const l = s.client(), url = `/app/demandes/${l.id}/devis`;
  let r = await s.http(url);
  assert.match(r.text, /value="franchise" selected/); assert.match(r.text, /Solde à la fin/); assert.match(r.text, /name="deposit" inputmode="decimal" value="30"/);
  await s.http(url, { form: form([['Pose', '1', '', '1000']], { regime: 'franchise' }) });
  r = await s.http(`/c/${l.token}`, { anon: true });
  assert.match(r.text, /franchise des petites entreprises/); assert.doesNotMatch(r.text.replace(/<script[\s\S]*?<\/script>/g, ''), /HTVA|TVAC/);
  assert.equal(s.get(l.id).quote_amount, 1000);
  const b = s.client({ first_name: 'SA', last_name: 'Bureau' });
  r = await s.http(`/app/demandes/${b.id}/devis`, { form: form([['Pose', '1', '', '1000']], { regime: 'autoliq' }) });
  assert.equal(r.status, 400); assert.match(r.text, /n° de TVA du client/);
  r = await s.http(`/app/demandes/${b.id}/devis`, { form: form([['Pose', '1', '', '1000']], { regime: 'autoliq', client_vat: 'BE 0417.497.106' }) });
  assert.equal(r.status, 302);
  r = await s.http(`/c/${b.token}`, { anon: true });
  assert.match(r.text, /due par le cocontractant/); assert.match(r.text, /BE 0417\.497\.106/); assert.doesNotMatch(r.text.replace(/<script[\s\S]*?<\/script>/g, ''), /TVAC/);
});

test("accord : nom et case exigés, copie figée, preuve, e-mails avec PDF, plus aucun bouton ensuite", async (t) => {
  const s = await boot(); t.after(s.close);
  const l = s.client(), url = `/app/demandes/${l.id}/devis`;
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '250']]) });
  let r = await accept(s, l, { nom: 'x' }); assert.equal(r.status, 400); assert.match(r.text, /votre prénom et votre nom/);
  r = await accept(s, l, { accord: '' }); assert.equal(r.status, 400);
  assert.equal(s.get(l.id).status, 'devis_envoye');
  r = await accept(s, l); assert.equal(r.status, 303);
  const v = QV.latest(s.db, s.get(l.id));
  assert.deepEqual([v.state, v.decided_by, v.signer_name, v.amount, v.signer_ua], ['accepte', 'client', 'Rita Sansmail', 1060, 'Safari de test']);
  assert.ok(v.signer_ip); assert.match(v.hash, /^[0-9a-f]{64}$/);
  r = await s.http(`/c/${l.token}?r=ok`, { anon: true });
  assert.match(r.text, /Devis accepté le/); assert.doesNotMatch(r.text, /name="choix"/);
  r = await s.http(`/app/demandes/${l.id}`);
  assert.match(r.text, /accepté en ligne/); assert.match(r.text, /Devis 2\d{3}-001 de 1\s?060,00.* accepté en ligne par le client : Rita Sansmail/);
  const mails = s.db.prepare("SELECT * FROM messages WHERE lead_id=? AND channel='email' AND kind IN ('accord','notif')").all(l.id);
  assert.deepEqual(mails.map((m) => m.kind).sort(), ['accord', 'notif']);
  assert.ok(mails.every((m) => JSON.parse(m.attach).version === v.id));
  assert.match(mails.find((m) => m.kind === 'accord').body, /1\s?060,00/);
  // Refuser ou ré-accepter après coup ne change plus rien, même chantier terminé.
  E.setStatus(s.db, s.a, l.id, 'termine');
  await s.http(`/c/${l.token}`, { anon: true, form: { choix: 'non', v: v.id } });
  assert.equal(E.clientChoice(s.db, s.get(l.id), 'non').ok, false);
  assert.deepEqual([s.get(l.id).status, s.get(l.id).quote_amount], ['termine', 1060]);
});

test('devis accepté puis modifié : version 2 à accepter de nouveau, la version 1 reste intacte', async (t) => {
  const s = await boot(); t.after(s.close);
  const l = s.client(), url = `/app/demandes/${l.id}/devis`;
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '250']]) });
  // Brouillon après l'envoi : le client voit toujours ce qu'il a reçu.
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '300']], { action: 'save' }) });
  let r = await s.http(`/c/${l.token}`, { anon: true }); assert.match(r.text, /1\s?060,00/); assert.doesNotMatch(r.text, /1\s?272,00/);
  r = await s.http(`/c/${l.token}?apercu=1`); assert.match(r.text, /1\s?272,00/); assert.match(r.text, /Aperçu de votre brouillon/);
  await accept(s, l);
  assert.equal(s.get(l.id).quote_amount, 1060, 'accepte la version reçue, pas le brouillon');
  const v1 = QV.latest(s.db, s.get(l.id));
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '400']], { action: 'save' }) });
  assert.deepEqual([s.get(l.id).status, s.get(l.id).quote_amount], ['accepte', 1060]);
  r = await s.http(`/app/demandes/${l.id}`); assert.match(r.text, /Envoyer la version 2/);
  await s.http(`${url}/envoyer`, { form: { x: 1 } });
  assert.deepEqual([s.get(l.id).status, s.get(l.id).quote_amount], ['devis_envoye', 1696]);
  r = await s.http(`/c/${l.token}`, { anon: true }); assert.match(r.text, /remplace la version 1/);
  // Une réponse donnée sur l'ancienne page n'accepte pas la nouvelle version.
  r = await accept(s, l, { v: v1.id }); assert.equal(r.status, 409);
  // Refus de la version 2 : la version 1 reste valable.
  r = await s.http(`/c/${l.token}`, { anon: true, form: { choix: 'non', v: QV.latest(s.db, s.get(l.id)).id } });
  assert.match(r.location, /garde/);
  assert.deepEqual([s.get(l.id).status, s.get(l.id).quote_amount], ['accepte', 1060]);
  assert.equal(QV.current(s.db, s.get(l.id)).id, v1.id); assert.equal(QV.hasChanges(s.db, s.a, s.get(l.id)), false);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status='en_attente'").get(l.id).n, 0);
  // Version 3 acceptée : c'est elle qui compte.
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '500']]) });
  await accept(s, l);
  assert.deepEqual([s.get(l.id).status, s.get(l.id).quote_amount, QV.current(s.db, s.get(l.id)).version], ['accepte', 2120, 3]);
  assert.equal(QV.byId(s.db, v1.id).hash, v1.hash);
  // Version 4 annulée par l'artisan avant la réponse
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '600']]) });
  await s.http(`${url}/annuler-version`, { form: { x: 1 } });
  assert.deepEqual([s.get(l.id).status, s.get(l.id).quote_amount], ['accepte', 2120]);
  // Renvoyer un devis accepté sans changement ne crée rien.
  r = await s.http(`/app/demandes/${l.id}/whatsapp`, { form: { type: 'devis' } }); assert.match(r.location, /wa\.me/);
  assert.equal(s.get(l.id).status, 'accepte'); assert.equal(QV.list(s.db, l.id).length, 4);
});

test('devis expiré, brouillon jamais envoyé, demande sans devis : rien à accepter', async (t) => {
  const s = await boot(); t.after(s.close);
  const l = s.client(), url = `/app/demandes/${l.id}/devis`;
  let r = await s.http(`/c/${l.token}`, { anon: true }); assert.match(r.text, /pas encore envoyé/);
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '250']], { action: 'save' }) });
  r = await s.http(`/c/${l.token}`, { anon: true }); assert.doesNotMatch(r.text, /Radiateurs/);
  await s.http(`/c/${l.token}`, { anon: true, form: { choix: 'ok', nom: 'Rita Sansmail', accord: '1' } });
  assert.equal(s.get(l.id).status, 'nouveau');
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '250']], { valid: '1' }) });
  s.db.prepare('UPDATE quote_versions SET valid_until=?').run(U.iso(U.addDays(new Date(), -1)));
  r = await s.http(`/c/${l.token}`, { anon: true }); assert.match(r.text, /était valable jusqu/); assert.doesNotMatch(r.text, /id="accept"/); assert.match(r.text, /Demander un devis à jour/);
  await accept(s, l); assert.equal(s.get(l.id).status, 'devis_envoye');
  // Les relances d'un devis expiré ne partent pas
  await E.processDue(s.db, U.nextAllowed(U.addDays(new Date(), 5), E.settingsOf(s.a).window));
  assert.ok(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE lead_id=? AND error='devis expiré'").get(l.id).n > 0);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status IN ('envoye','simule')").get(l.id).n, 0);
  // Renvoyé : nouveau délai, nouvelle version
  await s.http(`${url}/envoyer`, { form: { x: 1 } });
  assert.equal(QV.latest(s.db, s.get(l.id)).version, 2);
  await accept(s, l); assert.equal(s.get(l.id).status, 'accepte');
});

test('validité : jusqu\'au dernier jour à minuit, heure de Bruxelles (changements d\'heure compris)', () => {
  assert.equal(QV.validUntil(new Date('2027-01-10T09:00:00Z'), 30), '2027-02-09T22:59:59.000Z');
  assert.equal(QV.validUntil(new Date('2027-03-20T09:00:00Z'), 30), '2027-04-19T21:59:59.000Z');
});

test('ancien devis (avant les versions) : copié à la première lecture, signalé comme copie tardive', async (t) => {
  const s = await boot(); t.after(s.close);
  const l = s.client();
  s.db.prepare("UPDATE leads SET quote_lines=?, quote_vat=0, quote_ref='2026-9', quote_amount=500, status='accepte', client_response='accepte', quote_sent_at='2026-11-01T10:00:00.000Z', decided_at='2026-11-03T10:00:00.000Z' WHERE id=?").run(JSON.stringify([{ desc: 'Pose', qty: 1, unit: '', price: 500 }]), l.id);
  const v = QV.current(s.db, s.get(l.id));
  assert.deepEqual([v.state, v.late, v.decided_at, v.content.core.regime, v.amount], ['accepte', 1, '2026-11-03T10:00:00.000Z', 'autoliq', 500]);
  const r = await s.http(`/c/${l.token}`, { anon: true }); assert.match(r.text, /cocontractant/); assert.doesNotMatch(r.text, /name="choix"/);
});

test('devis fait ailleurs : le fichier accepté est gardé, même si l\'artisan le remplace ensuite', async (t) => {
  const s = await boot(); t.after(s.close);
  const QF = require('../src/quotefiles'), l = s.client(), pdf = (x) => Buffer.from(`%PDF-1.4 ${x}`);
  QF.save(s.db, s.a.id, l.id, { name: 'a.pdf', data: pdf('ancien') });
  E.setStatus(s.db, s.a, l.id, 'devis_envoye', { quote_amount: 4850 });
  await accept(s, l);
  QF.save(s.db, s.a.id, l.id, { name: 'b.pdf', data: pdf('nouveau') });
  let r = await s.http(`/c/${l.token}/devis`, { anon: true }); assert.match(r.text, /ancien/);
  const out = await require('../src/quotepdf').attachments(s.db, QV.latest(s.db, s.get(l.id)).id);
  assert.equal(out.length, 2, "preuve d'accord + fichier d'origine");
  E.setStatus(s.db, s.a, l.id, 'devis_envoye', { quote_amount: 5000 });
  r = await s.http(`/c/${l.token}/devis`, { anon: true }); assert.match(r.text, /nouveau/);
});

test('options : le client coche, le serveur recalcule ; signature gardée ; acompte suivi', async (t) => {
  const s = await boot({ prefs: { iban: 'BE68 5390 0754 7034' } }); t.after(s.close);
  const l = s.client(), url = `/app/demandes/${l.id}/devis`;
  await s.http(url, { form: form([['Chauffage', '', '', '', '6', 'titre'], ['Radiateurs', '4', 'pc', '250'], ['Thermostat', '1', 'pc', '200', '6', 'option']], { deposit: '30', deposit_type: 'pct' }) });
  assert.equal(s.get(l.id).quote_amount, 1060);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0])), chunk('IDAT', zlib.deflateSync(Buffer.alloc(14))), chunk('IEND', Buffer.alloc(0))]).toString('base64');
  await accept(s, l, { opt: '2', signature: `data:image/png;base64,${png}` });
  const v = QV.latest(s.db, s.get(l.id));
  assert.deepEqual([v.chosen, v.amount, s.get(l.id).quote_amount, v.signature], [[2], 1272, 1272, png]);
  let r = await s.http(`/app/demandes/${l.id}`); assert.match(r.text, /381,60/); assert.match(r.text, /pas encore reçus/); // demandé avec la confirmation (IBAN connu)
  assert.match(s.db.prepare("SELECT body FROM messages WHERE kind='accord'").get().body, /381,60.*BE68 5390 0754 7034/);
  r = await s.http(`/app/demandes/${l.id}/acompte`, { form: { action: 'recu', amount: '99999' } }); assert.match(r.location, /err=/);
  await s.http(`/app/demandes/${l.id}/acompte`, { form: { action: 'recu', amount: '381,60', on: '2026-12-01' } });
  r = await s.http(`/app/demandes/${l.id}`); assert.match(r.text, /381,60.* reçus/); assert.match(r.text, /890,40/);
  // Le PDF accepté est créé une fois, puis gardé.
  const a = await s.http(`/c/${l.token}/devis.pdf`, { anon: true }), b = await s.http(`/c/${l.token}/devis.pdf`, { anon: true });
  assert.equal(a.headers.get('content-type'), 'application/pdf'); assert.equal(a.buf.subarray(0, 5).toString(), '%PDF-'); assert.ok(a.buf.equals(b.buf));
});
function chunk(type, data) { const len = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(body)); return Buffer.concat([len, body, crc]); }

test('PDF : long devis sur plusieurs pages, caractères polonais et turcs, brouillon et artisan seulement', async (t) => {
  const s = await boot(); t.after(s.close);
  const l = s.client({ first_name: 'Łukasz', last_name: 'Şahin' }), url = `/app/demandes/${l.id}/devis`;
  await s.http(url, { form: form(Array.from({ length: 60 }, (_, i) => [`Ligne ${i} avec une description assez longue pour passer à la ligne dans la colonne`, '2,5', 'm²', '12,35'])) });
  const r = await s.http(`${url}.pdf`); assert.equal(r.status, 200);
  const pages = (r.buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length; assert.ok(pages >= 3 && pages <= 6, `${pages} pages`);
  assert.equal((await s.http(`${url}.pdf`, { anon: true })).status, 302);
  const d = s.client(); await s.http(`/app/demandes/${d.id}/devis`, { form: form([['x', '1', '', '1']], { action: 'save' }) });
  assert.equal((await s.http(`/app/demandes/${d.id}/devis.pdf`)).status, 200);
  assert.equal((await s.http(`/c/${d.token}/devis.pdf`, { anon: true })).status, 404);
});

test('client néerlandophone : unités, dates et total en néerlandais', async (t) => {
  const s = await boot(); t.after(s.close);
  const l = s.client({ lang: 'nl' });
  await s.http(`/app/demandes/${l.id}/devis`, { form: form([['Uurloon', '3', 'h', '55'], ['Verplaatsing', '1', 'forfait', '35'], ['Mitigeur', '2', 'pièces', '100'], ['Rare', '1', 'palette', '5']]) });
  const r = await s.http(`/c/${l.token}`, { anon: true });
  for (const x of [/>3 u</, />1 forfait</, />2 stuks</, />1 palette</, /Uw offerte: /, /Datum: /, /Totaal incl\. btw/]) assert.match(r.text, x);
  assert.doesNotMatch(r.text, /J'accepte|n° de| : /);
});

test('liste de prix et copie d\'un ancien devis ; rien ne passe d\'un artisan à l\'autre', async (t) => {
  const s = await boot(); t.after(s.close);
  let r = await s.http('/app/prix', { json: { label: "Main-d'œuvre", unit: 'h', price: '55,50', vat: '6' } }); assert.equal(JSON.parse(r.text).ok, true);
  await s.http('/app/prix', { form: { label: 'Déplacement </script><b>', price: '35' } });
  r = await s.http('/app/prix', { form: { label: 'Faux', price: 'abc' } }); assert.match(r.location, /Prix illisible/);
  const l = s.client(), n = s.client({ first_name: 'Neuf' });
  await s.http(`/app/demandes/${l.id}/devis`, { form: form([['Pose de vannes', '3', 'pc', '40']], { notes: 'Bonnes conditions', discount: '5' }) });
  r = await s.http(`/app/demandes/${n.id}/devis?copier=${l.id}`);
  assert.match(r.text, /Pose de vannes/); assert.match(r.text, /Bonnes conditions/); assert.match(r.text, /"label":"Main-d'œuvre"/); assert.doesNotMatch(r.text, /<\/script><b>/);
  s.db.prepare("INSERT INTO accounts (slug, company_name, email, password_hash, webhook_token) VALUES ('x','X','x@x.be','x','w2')").run();
  const x = s.db.prepare("SELECT * FROM accounts WHERE slug='x'").get(), theirs = E.createLead(s.db, x, { first_name: 'Secret' }, { notify: false, confirm: false });
  s.db.prepare('UPDATE leads SET quote_lines=? WHERE id=?').run(JSON.stringify([{ desc: 'Prix secret', qty: 1, price: 1 }]), theirs.id);
  r = await s.http(`/app/demandes/${n.id}/devis?copier=${theirs.id}`); assert.doesNotMatch(r.text, /Prix secret/);
  assert.equal((await s.http(`/app/demandes/${theirs.id}/devis`)).status, 302);
});

test('réglages de devis : IBAN vérifié, saisie gardée', async (t) => {
  const s = await boot(); t.after(s.close);
  let r = await s.http('/app/reglages/devis', { form: { regime: 'franchise', iban: 'BE68 5390 0754 7035', conditions: 'Mes conditions', valid: '20' } });
  assert.equal(r.status, 400); assert.match(r.text, /Mes conditions/);
  r = await s.http('/app/reglages/devis', { form: { regime: 'franchise', iban: 'be68539007547034', valid: '20', deposit: '25' } });
  assert.equal(r.status, 302);
  assert.deepEqual(Q.prefs(s.db.prepare('SELECT * FROM accounts').get()), { regime: 'franchise', iban: 'BE68 5390 0754 7034', conditions: '', valid: 20, deposit: 25 });
});

test('rétractation : éteinte par défaut ; une fois activée, information, bouton 14 jours et accusé de réception', async (t) => {
  const s = await boot(); t.after(s.close);
  const l = s.client(), url = `/app/demandes/${l.id}/devis`;
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '250']]) });
  let r = await s.http(`/c/${l.token}`, { anon: true }); assert.doesNotMatch(r.text, /rétracter/);
  s.db.prepare("INSERT INTO app_config (key, value) VALUES ('retractation','1')").run();
  assert.equal(QV.hasChanges(s.db, s.a, s.get(l.id)), false);
  await s.http(url, { form: form([['Radiateurs', '4', 'pc', '260']]) });
  r = await s.http(`/c/${l.token}`, { anon: true }); assert.match(r.text, /droit de rétractation/); assert.match(r.text, /name="early"/);
  await accept(s, l, { early: '1' });
  r = await s.http(`/c/${l.token}`, { anon: true }); assert.match(r.text, /Renoncer au contrat ici/);
  r = await s.http(`/c/${l.token}/retractation`, { anon: true }); assert.match(r.text, /Confirmer la rétractation/);
  assert.equal(s.get(l.id).status, 'accepte', 'ouvrir la page ne suffit pas');
  r = await s.http(`/c/${l.token}/retractation`, { anon: true, form: { nom: 'Rita Sansmail', email: 'rita@test.be' } }); assert.equal(r.status, 200);
  assert.equal(s.get(l.id).status, 'refuse'); assert.equal(QV.latest(s.db, s.get(l.id)).state, 'retracte');
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE kind='retractation'").get().n, 1);
  // Délai : 14 jours après l'accord, reporté si le dernier jour est un week-end ou un jour férié
  assert.equal(U.iso(QV.withdrawUntil({ decided_at: '2027-01-04T10:00:00Z' })), '2027-01-18T22:59:59.000Z');
  assert.equal(U.iso(QV.withdrawUntil({ decided_at: '2026-12-11T10:00:00Z' })), '2026-12-28T22:59:59.000Z'); // 25/12 férié, 26-27 week-end
});

test('dictée : lignes créées depuis une phrase, sans jamais inventer un prix', async (t) => {
  const D = require('../src/dictee'), p = (x) => D.parseText(x).map((l) => [l.desc, l.qty, l.unit, l.price]);
  assert.deepEqual(p("main-d'œuvre 8 heures à 55 euros déplacement 35 euros deux mitigeurs à 189 euros 50"), [["Main-d'œuvre", 8, 'h', 55], ['Déplacement', 1, '', 35], ['Mitigeurs', 2, '', 189.5]]);
  assert.deepEqual(p('carrelage 12,5 m² à 45 € du m², évacuation des déchets, 3 vannes pour 90 euros'), [['Carrelage', 12.5, 'm²', 45], ['Évacuation des déchets', 1, '', null], ['Vannes', 3, '', 30]]);
  assert.deepEqual(p('radiateurs acier 4 à 250 euros'), [['Radiateurs acier', 4, '', 250]]);
  const s = await boot(); t.after(s.close);
  const l = s.client(), r = await s.http(`/app/demandes/${l.id}/devis/dictee`, { json: { text: 'déplacement 35 euros' } });
  assert.deepEqual(JSON.parse(r.text).lines, [{ desc: 'Déplacement', qty: 1, unit: '', price: 35, vat: null }]);
  assert.match((await s.http(`/app/demandes/${l.id}/devis`)).headers.get('permissions-policy'), /microphone=\(self\)/);
  assert.match((await s.http('/app')).headers.get('permissions-policy'), /microphone=\(\)/);
});
