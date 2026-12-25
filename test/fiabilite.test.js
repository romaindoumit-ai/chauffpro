// Bloc A : aucun message perdu sans que l'artisan le sache.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const providers = require('../src/providers');
const E = require('../src/engine');
const D = require('../src/delivery');
const U = require('../src/util');
const { DEFAULT_SETTINGS, mergeSettings } = require('../src/defaults');

const MARDI = new Date('2027-03-09T10:00:00Z'); // jour ouvrable, 11 h à Bruxelles
const plus = (d, h = 0) => U.addHours(U.addDays(MARDI, d), h);

/** Horloge et fournisseurs simulés : `sms` et `email` décident du sort de chaque envoi. */
function setup(t, { sms = async () => ({ id: 's' }), email = async () => ({ id: 'e' }) } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: MARDI });
  const orig = { sendSms: providers.sendSms, sendEmail: providers.sendEmail, providerMode: providers.providerMode };
  const sent = [];
  const world = { sms, email, sent };
  providers.providerMode = () => ({ sms: 'brevo', email: 'brevo' });
  providers.sendSms = async (a, to, body) => { const r = await world.sms(to, body); sent.push(['sms', to, body]); return r; };
  providers.sendEmail = async (a, m) => { const r = await world.email(m); sent.push(['email', m.to, m.subject, m.text]); return r; };
  t.after(() => Object.assign(providers, orig));
  const db = openDb(':memory:');
  const add = (slug) => { db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, phone, webhook_token, country) VALUES (?,?,?,?,?,?,?,'BE')`).run(slug, `Chauffage ${slug}`, 'Jean Test', `${slug}@test.be`, U.hashPassword('motdepasse-test'), '+32470111111', `wh-${slug}`); return db.prepare('SELECT * FROM accounts WHERE slug=?').get(slug); };
  const at = async (d) => { t.mock.timers.setTime(d.getTime()); await E.processDue(db); };
  const lead = (a, data = {}) => E.createLead(db, a, { first_name: 'Nina', phone: '0478 12 34 56', email: 'nina@exemple.be', work_type: 'Chaudière', consent: 1, ...data }, { notify: false, confirm: false });
  const msgs = (l, kind = '%') => db.prepare('SELECT * FROM messages WHERE lead_id=? AND kind LIKE ? ORDER BY id').all(l.id, kind);
  const alerts = () => db.prepare("SELECT * FROM messages WHERE kind='notif' ORDER BY id").all();
  return { db, a: add('alpha'), add, at, lead, msgs, alerts, world, sent };
}
const noCredit = async () => { throw new Error('Brevo SMS 402: Not enough credits'); };
const down = async () => { throw new Error('Brevo e-mail 503: indisponible'); };

test("points 1 et 2 : devis à un client sans e-mail et SMS à l'arrêt : « non reçu », alerte et WhatsApp", async (t) => {
  const { db, a, lead, alerts } = setup(t, { sms: noCredit });
  const l = lead(a, { email: '' });
  E.sendQuote(db, a, l.id);
  const r = D.summary(await E.deliver(db, l.id, ['devis']), { done: 'Devis envoyé au client', what: 'Devis' });
  assert.equal(r.ok, false);
  assert.match(r.text, /non reçu par le client.*WhatsApp/);
  assert.equal(D.undelivered(db, a.id).length, 1);
  assert.match(alerts().at(-1).subject, /⚠️ Nina n'a pas reçu votre devis/);
  assert.ok(D.smsDown(db));
  D.markHandled(db, l.id);
  assert.equal(D.undelivered(db, a.id).length, 0);
});

test("points 1 et 2 : le client a reçu l'e-mail, seul le SMS a échoué : pas d'alerte, mais c'est dit à l'écran", async (t) => {
  const { db, a, lead, alerts } = setup(t, { sms: noCredit });
  const l = lead(a);
  E.sendQuote(db, a, l.id);
  const r = D.summary(await E.deliver(db, l.id, ['devis']), { done: 'Devis envoyé au client', what: 'Devis' });
  assert.equal(r.ok, true);
  assert.match(r.text, /^Devis envoyé au client par e-mail\. Pas par SMS : /);
  assert.equal(alerts().filter((m) => /n'a pas reçu/.test(m.subject)).length, 0);
  assert.equal(D.undelivered(db, a.id).length, 0);
});

test("points 1 et 2 à l'écran : la fiche dit « non reçu », le bouton WhatsApp ouvre le message et clôt l'alerte", async (t) => {
  const { db, a, lead } = setup(t, { sms: noCredit });
  const l = lead(a, { email: '' });
  db.prepare('UPDATE leads SET quote_lines=? WHERE id=?').run(JSON.stringify([{ desc: 'Chaudière', qty: 1, unit: 'pc', price: 1000 }]), l.id);
  const server = createApp(db).listen(0);
  t.after(() => server.close());
  await new Promise((ok) => server.once('listening', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body = '', cookie = '') => fetch(base + url, { method: 'POST', redirect: 'manual', headers: { origin: base, cookie, 'content-type': 'application/x-www-form-urlencoded' }, body });
  const cookie = (await post('/connexion', 'email=alpha%40test.be&password=motdepasse-test')).headers.get('set-cookie').split(';')[0];
  const page = async (url) => (await fetch(base + url, { headers: { cookie } })).text();
  const r = await post(`/app/demandes/${l.id}/devis/envoyer`, '', cookie);
  assert.match(decodeURIComponent(r.headers.get('location')), /err=Devis : non reçu par le client/);
  assert.match(await page(`/app/demandes/${l.id}`), /Non reçu par le client/);
  assert.match(await page('/app'), /Messages non reçus par vos clients/);
  const id = db.prepare("SELECT id FROM messages WHERE kind='devis' AND status='echec'").get().id;
  const wa = await post(`/app/messages/${id}/whatsapp`, '', cookie);
  assert.match(wa.headers.get('location'), /^https:\/\/wa\.me\/32478123456\?text=Bonjour%20Nina/);
  assert.doesNotMatch(await page('/app'), /Messages non reçus par vos clients/);
  // Point 8 : le bouton existe et arrête les relances.
  assert.match(await page(`/app/demandes/${l.id}`), /Il m'a répondu, stop relances/);
  await post(`/app/demandes/${l.id}/repondu`, '', cookie);
  assert.match(await page(`/app/demandes/${l.id}`), /Reprendre les relances/);
  // Point 5 : un GSM incomplet n'efface plus l'ancien numéro.
  const bad = await post(`/app/demandes/${l.id}/modifier`, 'phone=0478+12+34&email=nina%40gmial.com&notes=ok', cookie);
  assert.match(decodeURIComponent(bad.headers.get('location')), /numéro de téléphone est incomplet.*nina@gmail\.com/);
  assert.equal(E.getLead(db, l.id).phone, '+32478123456');
  assert.equal(E.getLead(db, l.id).notes, 'ok');
});

test('point 3 : rappel de la veille par SMS et par e-mail, sans « demain » le jour même', async (t) => {
  const { db, a, lead, msgs, at, sent } = setup(t);
  const l = lead(a), nl = lead(a, { lang: 'nl', phone: '0478 00 00 01', email: 'jan@exemple.be' });
  for (const x of [l, nl]) { E.setVisit(db, a, x.id, plus(3).toISOString()); E.setJob(db, a, x.id, plus(6).toISOString()); }
  assert.deepEqual(msgs(l, 'rappel_visite').map((m) => m.channel), ['sms', 'email']);
  assert.deepEqual(msgs(l, 'rappel_intervention').map((m) => m.channel), ['sms', 'email']);
  assert.match(msgs(l, 'rappel_visite')[1].subject, /^Rappel : Chauffage alpha passe chez vous/);
  assert.match(msgs(nl, 'rappel_visite')[1].body, /komt morgen bij u langs/);
  // La veille au soir l'appli était arrêtée : le rappel part le matin même, 2 h avant.
  sent.length = 0;
  await at(plus(3, -2));
  const mail = sent.find((m) => /^Rappel/.test(m[2]) && m[1] === 'nina@exemple.be');
  assert.match(mail[3], /passe chez vous aujourd'hui, vendredi/);
  assert.match(sent.find((m) => /^Herinnering/.test(m[2]) && m[1] === 'jan@exemple.be')[3], /komt vandaag bij u langs/);
});

test("point 4 : adresse refusée par la messagerie du client : message corrigé, alerte, puis reprise après correction", async (t) => {
  const { db, a, lead, msgs, alerts, at, world } = setup(t);
  let n = 0;
  world.email = async () => ({ id: `<m${++n}@relay>` });
  const l = lead(a, { phone: '' });
  E.sendQuote(db, a, l.id);
  await E.deliver(db, l.id, ['devis']);
  const id = msgs(l, 'devis')[0].provider_id;
  assert.equal(E.emailRefused(db, { event: 'delivered', messageId: id }), false);
  assert.equal(E.emailRefused(db, { event: 'hardBounces', messageId: id.slice(1, -1) }), true);
  assert.equal(E.emailRefused(db, { event: 'hardBounces', messageId: id }), false, 'compté une seule fois');
  assert.equal(msgs(l, 'devis')[0].status, 'echec');
  assert.match(alerts().at(-1).subject, /E-mail refusé : Nina n'a pas reçu votre devis/);
  assert.ok(msgs(l, 'relance%').every((m) => m.status === 'annule'));
  // L'artisan corrige l'adresse : les relances repartent vers la bonne.
  const before = E.getLead(db, l.id);
  E.updateLead(db, l.id, { email: 'nina.b@exemple.be' });
  E.contactChanged(db, a, before);
  const again = msgs(l, 'relance%').filter((m) => m.status === 'en_attente');
  assert.equal(again.length, 3);
  assert.ok(again.every((m) => m.to_addr === 'nina.b@exemple.be'));
  await at(plus(3));
  assert.equal(msgs(l, 'relance_1').at(-1).status, 'envoye');
  // Courrier indésirable : le message est arrivé, mais on ne relance plus par e-mail.
  assert.equal(E.emailRefused(db, { event: 'spam', messageId: msgs(l, 'relance_1').at(-1).provider_id }), true);
  assert.equal(msgs(l, 'relance_1').at(-1).status, 'envoye');
  assert.equal(E.getLead(db, l.id).opt_out_email, 1);
});

test('points 4 et 5 : numéros incomplets et adresses fausses refusés avec une explication', () => {
  assert.equal(U.normalizePhone('0470 12 34 5', 'BE'), '', 'GSM à 9 chiffres : pas un fixe');
  assert.equal(U.normalizePhone('04 222 33 44', 'BE'), '+3242223344', 'fixe de Liège accepté');
  for (const x of ['0470 12 34 56', '+32 470 12 34 56', '0032 (0)470 12 34 56', '02 123 45 67', '', null]) assert.equal(U.phoneIssue(x, 'BE'), '', String(x));
  assert.match(U.phoneIssue('0470 12 34 5', 'BE'), /est incomplet.*10 chiffres.*0470 12 34 56/);
  assert.match(U.phoneIssue('+32 470 12 34', 'BE'), /est incomplet/);
  assert.match(U.phoneIssue('0470 12 34 567', 'BE'), /trop de chiffres/);
  assert.match(U.phoneIssue('0470 12', 'BE', 'nl'), /onvolledig/);
  for (const x of ['a@b.be', 'jean.dupont+devis@chauffage-dupont.brussels', '', null]) assert.equal(U.emailIssue(x), '', String(x));
  for (const x of ['pas-une-adresse', 'a@b', 'a b@c.be', 'a..b@c.be', 'a@.be', 'a@b.c']) assert.match(U.emailIssue(x), /incomplète ou incorrecte/, x);
  assert.match(U.emailIssue('Marie@gmial.com'), /marie@gmail\.com/);
});

test('point 6 : panne de 5 h : le message finit par partir ; panne de plus de 24 h : échec et alerte', async (t) => {
  const { db, a, lead, msgs, at, alerts, world } = setup(t, { email: down });
  const l = lead(a, { phone: '' });
  E.sendQuote(db, a, l.id);
  const r = D.summary(await E.deliver(db, l.id, ['devis']), { done: 'Devis envoyé au client', what: 'Devis' });
  assert.match(r.text, /réessaie tout seul pendant 24 h/);
  for (let h = 0.1; h < 5; h += 0.2) await at(plus(0, h));
  assert.equal(msgs(l, 'devis')[0].status, 'en_attente');
  assert.equal(alerts().length, 0);
  world.email = async () => ({ id: 'ok' });
  for (let h = 5; h < 9; h += 0.5) await at(plus(0, h));
  assert.equal(msgs(l, 'devis')[0].status, 'envoye');
  world.email = down;
  const l2 = lead(a, { phone: '', email: 'paul@exemple.be', first_name: 'Paul' });
  E.sendQuote(db, a, l2.id);
  for (let h = 9; h < 40; h += 0.5) await at(plus(0, h));
  assert.equal(msgs(l2, 'devis')[0].status, 'echec');
  assert.ok(new Date(msgs(l2, 'devis')[0].scheduled_at) > plus(0, 9 + 20), 'essais étalés sur presque 24 h');
  assert.ok(alerts().some((m) => /Paul n'a pas reçu votre devis/.test(m.subject)));
});

test('point 7 : se désinscrire chez un artisan ne bloque ni les autres, ni le devis demandé', async (t) => {
  const { db, a, add, lead, msgs } = setup(t);
  const b = add('beta');
  const la = lead(a), lb = lead(b);
  E.setStatus(db, a, la.id, 'devis_envoye'); E.setStatus(db, b, lb.id, 'devis_envoye');
  E.optOutLead(db, la);
  assert.ok(msgs(la, 'relance%').every((m) => m.status === 'annule'));
  assert.equal(msgs(lb, 'relance%').filter((m) => m.status === 'en_attente').length, 6);
  assert.equal(E.sendQuote(db, a, la.id).sent, 2, 'le devis demandé part toujours');
  assert.equal(msgs(la, 'relance%').filter((m) => m.status === 'en_attente').length, 0);
  // STOP par SMS : l'artisan qui a écrit en dernier à ce numéro.
  await E.deliver(db, la.id, ['devis']);
  E.optOutPhone(db, '+32478123456');
  assert.equal(msgs(lb, 'relance%').filter((m) => m.status === 'en_attente').length, 6);
});

test("point 7 : les clients bloqués à tort par l'ancienne règle sont débloqués", (t) => {
  const os = require('node:os'), path = require('node:path'), fs = require('node:fs');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ouv-')), 'x.db');
  let db = openDb(file);
  for (const s of ['a', 'b']) db.prepare("INSERT INTO accounts (slug, company_name, email, password_hash, webhook_token) VALUES (?,?,?,'x',?)").run(s, s, `${s}@t.be`, s);
  for (const id of [1, 2]) db.prepare("INSERT INTO leads (account_id, email, token, opt_out_email) VALUES (?, 'c@x.be', ?, 1)").run(id, `t${id}`);
  db.prepare("INSERT INTO opt_outs (email, account_id) VALUES ('c@x.be', 1)").run();
  db.close();
  db = openDb(file);
  assert.deepEqual(db.prepare('SELECT opt_out_email o FROM leads ORDER BY id').all().map((x) => x.o), [1, 0]);
  db.close();
});

test("point 8 : « Il m'a répondu » arrête les relances, puis on peut les reprendre", async (t) => {
  const { db, a, lead, msgs, at } = setup(t);
  const l = lead(a);
  E.setStatus(db, a, l.id, 'devis_envoye');
  await at(plus(2, 1));
  E.clientAnswered(db, a, l.id);
  assert.equal(E.getLead(db, l.id).status, 'devis_envoye');
  await at(plus(8));
  assert.deepEqual(E.relanceState(db, l.id), { sent: 1, pending: 0, failed: 0 });
  assert.equal(E.callList(db, a).length, 0, "plus proposé dans « À appeler »");
  assert.equal(E.resumeRelances(db, a, l.id), 2);
  assert.deepEqual([...new Set(msgs(l, 'relance%').filter((m) => m.status === 'en_attente').map((m) => m.kind))], ['relance_3']);
});

test('point 9 : visite ou chantier annulé, perdu ou terminé : plus de rappel « je passe demain »', async (t) => {
  const { db, a, lead, msgs } = setup(t);
  for (const status of ['refuse', 'perdu', 'termine']) {
    const l = lead(a, { email: `${status}@exemple.be` });
    E.setVisit(db, a, l.id, plus(3).toISOString());
    E.setJob(db, a, l.id, plus(6).toISOString());
    E.setStatus(db, a, l.id, status);
    assert.ok(msgs(l, 'rappel_%').length === 4 && msgs(l, 'rappel_%').every((m) => m.status === 'annule'), status);
  }
});

test('point 10 : après 15 jours de coupure, les relances repartent une par une', async (t) => {
  const { db, a, lead, at, sent } = setup(t);
  const l = lead(a);
  E.setStatus(db, a, l.id, 'devis_envoye');
  const days = [];
  for (let d = 17; d < 32; d++) { sent.length = 0; await at(plus(d)); const c = sent.filter((m) => m[1] === 'nina@exemple.be'); if (c.length) days.push([d, c.length]); }
  assert.equal(days.length, 3, JSON.stringify(days));
  assert.ok(days.every(([, n]) => n === 1));
  assert.ok(days[1][0] - days[0][0] >= 3 && days[2][0] - days[1][0] >= 3, JSON.stringify(days));
  assert.equal(E.relanceState(db, l.id).sent, 3);
});

test('point 10 : sans coupure, le calendrier J+2, J+7, J+14 ne bouge pas', async (t) => {
  const { db, a, lead, at, sent } = setup(t);
  E.setStatus(db, a, lead(a).id, 'devis_envoye');
  const days = [];
  for (let d = 0; d < 20; d++) { sent.length = 0; await at(plus(d, 0.1)); if (sent.some((m) => m[1] === 'nina@exemple.be')) days.push(d); }
  assert.deepEqual(days, [2, 7, 14]);
});

test('point 11 : une alerte par devis à appeler, puis un résumé en début de semaine', async (t) => {
  const { db, a, lead, at, alerts } = setup(t);
  E.setStatus(db, a, lead(a).id, 'devis_envoye', { quote_amount: 1000 });
  const got = [];
  let seen = 0;
  for (let d = 0; d < 21; d++) {
    await at(plus(d));
    const now = alerts().filter((m) => /à appeler/.test(m.subject) && m.channel === 'email');
    if (now.length > seen) got.push([U.parisParts(plus(d)).wd, now.at(-1).subject.includes('cette semaine')]);
    seen = now.length;
  }
  assert.deepEqual(got, [['sam', false], ['lun', true], ['lun', true]]);
  assert.ok(!alerts().some((m) => /relances automatiques sont parties/.test(m.body)));
});

test('point 12 : chaque SMS standard tient en un seul SMS facturé, sans caractère spécial', () => {
  const vars = { prenom: 'Nathalie', entreprise: 'Chauffage Dubois', artisan: 'Laurent', tel: '0470 12 34 56', travaux: 'Remplacement de chaudière', montant_txt: `, ${U.euros(4350)}`,
    lien: `https://app.ouvrago.be/c/${'x'.repeat(16)}`, lien_avis: `https://app.ouvrago.be/a/${'x'.repeat(16)}`, lien_rdv: `https://app.ouvrago.be/r/${'x'.repeat(16)}`, visite: 'mercredi 23 décembre entre 13h et 15h', chantier: 'mercredi 23 décembre à 8h' };
  for (const g of ['templates', 'templates_nl']) for (const [k, tpl] of Object.entries(DEFAULT_SETTINGS[g])) if (k.endsWith('_sms')) {
    const text = D.smsText(U.render(tpl, vars));
    assert.equal(D.smsParts(text), 1, `${g}.${k} (${text.length}) : ${text}`);
  }
  assert.equal(D.smsText('Reçu n°12 : 4\u202f350\u00a0€ … empêchement 👍 « été »'), 'Recu n12 : 4 350 € ... empechement " été "');
  assert.equal(D.smsParts('a'.repeat(161)), 2);
  // Un texte modifié par l'artisan est gardé ; l'ancien texte standard est remplacé.
  assert.equal(mergeSettings({ templates: { devis_sms: 'Mon texte {lien}' } }).templates.devis_sms, 'Mon texte {lien}');
  assert.equal(mergeSettings({ templates: { devis_sms: 'Bonjour {prenom}, voici votre devis {ref} de {entreprise} ({travaux}{montant_txt}). Consultez-le et acceptez-le en 1 clic : {lien}' } }).templates.devis_sms, DEFAULT_SETTINGS.templates.devis_sms);
});

test("point 12 : plafond mensuel par artisan : l'e-mail continue, les appels manqués gardent une réserve", async (t) => {
  const { db, a, lead, msgs, alerts } = setup(t);
  db.prepare('UPDATE accounts SET sms_cap=5 WHERE id=?').run(a.id);
  const acc = db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id);
  for (let i = 0; i < 6; i++) { const l = lead(acc, { phone: `0478 00 00 0${i}` }); E.sendQuote(db, acc, l.id); await E.deliver(db, l.id, ['devis']); }
  const last = db.prepare("SELECT channel, status, error FROM messages WHERE kind='devis' ORDER BY id DESC LIMIT 2").all();
  assert.deepEqual(last.map((m) => `${m.channel}/${m.status}`), ['email/envoye', 'sms/echec']);
  assert.equal(D.reason(last[1].error), 'votre plafond de SMS du mois est atteint');
  assert.equal(alerts().filter((m) => /Plafond de SMS/.test(m.subject)).length, 1);
  const call = E.missedCall(db, acc, '0479 11 22 33');
  await E.deliver(db, call.leadId, ['appel']);
  assert.equal(msgs({ id: call.leadId }, 'appel')[0].status, 'envoye');
});

test("un même message ne part jamais deux fois, même si l'écran et le planificateur l'envoient ensemble", async (t) => {
  const { db, a, lead, sent, world } = setup(t);
  world.sms = world.email = async () => { await new Promise((r) => setImmediate(r)); return { id: 'x' }; };
  const l = lead(a);
  E.sendQuote(db, a, l.id);
  await Promise.all([E.processDue(db), E.deliver(db, l.id, ['devis'])]);
  await new Promise((r) => setImmediate(r));
  assert.equal(sent.filter((m) => m[1] === 'nina@exemple.be').length, 1);
});
