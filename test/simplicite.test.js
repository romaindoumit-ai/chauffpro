// Points 36 à 44 : mot de passe oublié, e-mails de bienvenue, démarrage guidé, réglages, recherche,
// plusieurs projets par client, rappels d'entretien par métier, export complet, résiliation.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const E = require('../src/engine');
const C = require('../src/clients');
const U = require('../src/util');
const P = require('../src/providers');
const I = require('../src/import');

async function boot(t) {
  process.env.ADMIN_EMAIL = 'admin@test.be'; process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:');
  ensureAdmin(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    const req = async (path, form) => {
      const r = await fetch(base + path, { method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form).toString(), headers: { cookie, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, redirect: 'manual' });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const buf = Buffer.from(await r.arrayBuffer());
      return { status: r.status, location: r.headers.get('location') && decodeURIComponent(r.headers.get('location')), text: buf.toString('utf8'), buf, headers: r.headers };
    };
    return { req, login: (email, password) => req('/connexion', { email, password, remember: '1' }) };
  };
  const artisan = (company, email, extra = {}) => {
    const row = { company_name: company, email, slug: U.slugify(company), trade: 'plombier', country: 'BE', active: 1, password_hash: U.hashPassword('motdepasse1'), webhook_token: U.token(), ...extra };
    const ks = Object.keys(row);
    const id = db.prepare(`INSERT INTO accounts (${ks.join(',')}) VALUES (${ks.map(() => '?').join(',')})`).run(...Object.values(row)).lastInsertRowid;
    return db.prepare('SELECT * FROM accounts WHERE id=?').get(id);
  };
  const acc = (id) => db.prepare('SELECT * FROM accounts WHERE id=?').get(id);
  return { db, base, client, artisan, acc };
}
/** Remplace l'envoi d'e-mails le temps d'un test. */
function catchMail(t) {
  const sent = [], real = P.sendEmail;
  P.sendEmail = async (from, m) => { sent.push({ from, ...m }); return { id: 'x', simulated: true }; };
  t.after(() => { P.sendEmail = real; });
  return sent;
}

test('mot de passe oublié : lien à usage unique, valable 1 heure, tous les appareils déconnectés', async (t) => {
  const s = await boot(t), mails = catchMail(t);
  const a = s.artisan('Plomberie Jette', 'jette@test.be');
  const c = s.client(), other = s.client();
  await other.login('jette@test.be', 'motdepasse1');
  assert.match((await c.req('/connexion')).text, /href="\/mot-de-passe-oublie"/);
  const known = await c.req('/mot-de-passe-oublie', { email: 'jette@test.be' });
  const unknown = await c.req('/mot-de-passe-oublie', { email: 'inconnu@test.be' });
  assert.equal(known.text.replace('jette@', 'X@'), unknown.text.replace('inconnu@', 'X@'), 'la réponse ne dit pas si un compte existe');
  await c.req('/mot-de-passe-oublie', { email: 'admin@test.be' });
  assert.equal(mails.length, 1, 'rien pour un inconnu ni pour l\'administrateur');
  const link = mails[0].text.match(/\/nouveau-mot-de-passe\/[\w-]+/)[0], token = link.split('/').pop();
  assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM password_resets').all()).includes(token), 'le lien n\'est pas écrit en clair');
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE body LIKE '%nouveau-mot-de-passe%'").get().n, 0);
  assert.equal((await c.req(link, { password: 'court' })).status, 400);
  assert.equal((await c.req(link, { password: 'nouveau-mot-1' })).location, '/connexion?ok=1');
  assert.equal((await c.req(link, { password: 'encore-un-mot' })).status, 410, 'une seule fois');
  assert.equal((await other.req('/app')).location, '/connexion');
  assert.equal((await c.login('jette@test.be', 'motdepasse1')).location, null);
  assert.equal((await c.login('jette@test.be', 'nouveau-mot-1')).location, '/app');
  // Lien trop vieux
  await c.req('/mot-de-passe-oublie', { email: 'jette@test.be' });
  const l2 = mails.filter((m) => /nouveau-mot-de-passe/.test(m.text)).pop().text.match(/\/nouveau-mot-de-passe\/[\w-]+/)[0];
  s.db.prepare("UPDATE password_resets SET expires_at='2020-01-01T00:00:00.000Z' WHERE account_id=?").run(a.id);
  assert.equal((await c.req(l2)).status, 410);
});

test('inscription : e-mail « bien reçu », puis « votre compte est ouvert » quand il est validé', async (t) => {
  const s = await boot(t), mails = catchMail(t);
  const c = s.client(), admin = s.client();
  const r = await c.req('/inscription', { plan: 'complet', company_name: 'Toit Net', owner_name: 'Léa', email: 'lea@test.be', phone: '0478 11 22 33', password: 'motdepasse1', cgv: '1', country: 'BE', siret: '0403170701', trade: 'couvreur' });
  assert.equal(r.status, 200);
  await E.processDue(s.db);
  const first = mails.filter((m) => m.to === 'lea@test.be');
  assert.equal(first.length, 1); assert.match(first[0].subject, /bien reçu/i);
  const a = s.db.prepare("SELECT * FROM accounts WHERE email='lea@test.be'").get();
  assert.equal(a.active, 0);
  await admin.login('admin@test.be', 'admin-secret');
  await admin.req(`/admin/comptes/${a.id}/actif`, {});
  await E.processDue(s.db);
  const all = mails.filter((m) => m.to === 'lea@test.be');
  assert.equal(all.length, 2); assert.match(all[1].subject, /ouvert/i);
  // Mettre en pause puis réactiver n'envoie pas l'e-mail une deuxième fois.
  await admin.req(`/admin/comptes/${a.id}/actif`, {}); await admin.req(`/admin/comptes/${a.id}/actif`, {});
  await E.processDue(s.db);
  assert.equal(mails.filter((m) => m.to === 'lea@test.be').length, 2);
});

test('démarrage guidé : 3 étapes qui se cochent toutes seules, encart masquable', async (t) => {
  const s = await boot(t), a = s.artisan('Plomberie Neuve', 'neuve@test.be'), c = s.client();
  await c.login('neuve@test.be', 'motdepasse1');
  assert.match((await c.req('/app')).text, /3 étapes, une dizaine de minutes/);
  await c.req('/app/reglages', { company_name: 'Plomberie Neuve', email: 'neuve@test.be', phone: '0470 11 22 33', address: 'Rue Haute 1, 1000 Bruxelles', siret: '0403170701' });
  assert.match((await c.req('/app')).text, /1 étape sur 3 faite/);
  const l = E.createLead(s.db, s.acc(a.id), { first_name: 'Ana', phone: '0478123456', consent: 1 }, { notify: false, confirm: false });
  s.db.prepare('UPDATE leads SET quote_sent_at=? WHERE id=?').run(U.iso(new Date()), l.id);
  assert.match((await c.req('/app')).text, /2 étapes sur 3 faites/);
  await c.req('/app/demarrage/masquer', {});
  assert.doesNotMatch((await c.req('/app')).text, /Pour bien démarrer/);
});

test('réglages : 4 pages sans mots techniques, chacune ne touche que ses champs, rien n\'est perdu en cas d\'erreur', async (t) => {
  const s = await boot(t), a = s.artisan('Plomberie Regle', 'regle@test.be', { about: 'Depuis 12 ans', google_review_url: 'https://g.page/r/x/review' }), c = s.client();
  await c.login('regle@test.be', 'motdepasse1');
  for (const p of ['', '/site', '/messages', '/textes']) {
    const r = await c.req('/app/reglages' + p);
    assert.equal(r.status, 200, p);
    assert.doesNotMatch(r.text.replace(/<script.*?<\/script>/gs, ''), /webhook|Twilio|Zapier|iframe|slug<|Brevo/i, `mots techniques sur ${p || '/'}`);
  }
  let r = await c.req('/app/reglages', { company_name: 'Nouveau nom', email: 'pas-un-mail', address: 'Rue Neuve 5' });
  assert.equal(r.status, 400); assert.match(r.text, /value="Nouveau nom"/); assert.match(r.text, /value="Rue Neuve 5"/);
  assert.equal(s.acc(a.id).company_name, 'Plomberie Regle');
  await c.req('/app/reglages', { company_name: 'Nouveau nom', email: 'regle@test.be' });
  assert.equal(s.acc(a.id).about, 'Depuis 12 ans'); assert.equal(s.acc(a.id).google_review_url, 'https://g.page/r/x/review');
  // Un texte resté d'origine n'est pas figé dans le compte.
  const page = (await c.req('/app/reglages/textes')).text;
  assert.match(page, /name="tpl_relance_1_sms"/);
  await c.req('/app/reglages/textes', { tpl_relance_1_sms: 'Bonjour {prenom}, et ce devis ?' });
  assert.deepEqual(Object.keys(JSON.parse(s.acc(a.id).settings).templates), ['relance_1_sms']);
  assert.equal(E.settingsOf(s.acc(a.id)).templates.relance_1_sms, 'Bonjour {prenom}, et ce devis ?');
  // La page des liens ne montre les branchements qu'à l'administration.
  assert.doesNotMatch((await c.req('/app/integration')).text, /Twilio|Zapier|webhooks/);
  const admin = s.client(); await admin.login('admin@test.be', 'admin-secret');
  assert.match((await admin.req('/app/integration')).text, /Twilio/);
});

test('recherche : prénom et nom ensemble, sans accents, dans tous les sens, et numéro de téléphone', async (t) => {
  const s = await boot(t), a = s.artisan('Plomberie Cherche', 'cherche@test.be'), c = s.client();
  E.createLead(s.db, a, { first_name: 'Hélène', last_name: 'De Smet', phone: '0478 12 34 56', city: 'Uccle' }, { notify: false, confirm: false });
  E.createLead(s.db, a, { first_name: 'Hélène', last_name: 'Peeters', phone: '0479 99 99 99' }, { notify: false, confirm: false });
  await c.login('cherche@test.be', 'motdepasse1');
  for (const q of ['Hélène De Smet', 'de smet helene', 'smet uccle', '0478 12 34', '+32 478 12']) {
    const r = await c.req('/app/demandes?q=' + encodeURIComponent(q));
    assert.match(r.text, /De Smet/, q); assert.doesNotMatch(r.text, /Peeters/, q);
  }
  assert.doesNotMatch((await c.req('/app/demandes?q=' + encodeURIComponent('%'))).text, /De Smet/, '% n\'est pas un joker');
});

test('un client, plusieurs projets : reliés sans doublon, séparables, coordonnées suivies', async (t) => {
  const s = await boot(t), a = s.artisan('Plomberie Suite', 'suite@test.be'), c = s.client();
  const one = E.createLead(s.db, a, { first_name: 'Ana', last_name: 'Lopez', phone: '0478123456', work_type: 'Fuite' }, { notify: false, confirm: false });
  const two = E.createLead(s.db, a, { first_name: 'Ana', phone: '+32 478 12 34 56', email: 'ana@ex.be', work_type: 'Boiler' }, { notify: false, confirm: false });
  const row = (id) => s.db.prepare('SELECT * FROM leads WHERE id=?').get(id);
  assert.equal(C.idOf(row(one.id)), C.idOf(row(two.id)));
  await c.login('suite@test.be', 'motdepasse1');
  let r = await c.req('/app/clients');
  assert.equal((r.text.match(/Lopez/g) || []).length, 1, 'une seule ligne pour ce client');
  assert.match((await c.req(`/app/demandes/${two.id}`)).text, new RegExp(`/app/demandes/${one.id}`));
  r = await c.req('/app/demandes', { client: String(one.id), first_name: 'Ana', last_name: 'Lopez', phone: '0478123456', work_type: 'Salle de bain', consent: '1' });
  assert.equal(r.status, 302);
  assert.equal(C.others(s.db, row(one.id)).length, 2);
  await c.req(`/app/demandes/${one.id}/modifier`, { first_name: 'Ana', last_name: 'Lopez', phone: '0499 11 22 33', email: '' });
  assert.equal(row(two.id).phone, '+32499112233', 'le nouveau numéro suit sur les autres projets');
  await c.req(`/app/demandes/${two.id}/separer`, {});
  assert.equal(C.others(s.db, row(two.id)).length, 0);
  assert.equal(C.others(s.db, row(one.id)).length, 1);
  // Un autre artisan ne voit jamais ce client, même avec le même numéro.
  const b = s.artisan('Autre Artisan', 'autre@test.be'), l = E.createLead(s.db, b, { first_name: 'Ana', phone: '0499112233' }, { notify: false, confirm: false });
  assert.equal(C.idOf(row(l.id)), l.id);
  const cb = s.client(); await cb.login('autre@test.be', 'motdepasse1');
  assert.equal((await cb.req(`/app/demandes/${one.id}/separer`, {})).location, '/app/demandes');
  assert.doesNotMatch((await cb.req(`/app/demandes/nouvelle?client=${one.id}`)).text, /Lopez/);
});

test('rappel d\'entretien : chaudière oui, peinture non, sauf si l\'artisan le veut pour tout', async (t) => {
  const s = await boot(t);
  const n = (id) => s.db.prepare("SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind='entretien' AND status='en_attente'").get(id).n;
  const run = (acc, work_type) => { const l = E.createLead(s.db, acc, { first_name: 'X', phone: '04781' + String(10000 + Math.floor(Math.random() * 89999)), work_type, consent: 1 }, { notify: false, confirm: false }); E.scheduleMaintenance(s.db, acc, E.getLead(s.db, l.id)); return n(l.id); };
  const on = JSON.stringify({ entretien: { enabled: true, sms: true } });
  const heat = s.artisan('Chauffe', 'h@test.be', { trade: 'chauffagiste', settings: on }), paint = s.artisan('Peint', 'p@test.be', { trade: 'peintre', settings: on });
  assert.ok(run(heat, 'Remplacement de chaudière') > 0);
  assert.equal(run(paint, 'Peinture intérieure'), 0);
  const all = s.artisan('Peint Tout', 'p2@test.be', { trade: 'peintre', settings: JSON.stringify({ entretien: { enabled: true, sms: true, scope: 'tous', months: 12 } }) });
  assert.ok(run(all, 'Peinture intérieure') > 0);
});

test('export complet : Excel relisible, devis et fichiers joints ; rien d\'un autre artisan', async (t) => {
  const s = await boot(t), a = s.artisan('Plomberie Export', 'export@test.be'), b = s.artisan('Voisin', 'voisin@test.be'), c = s.client();
  const l = E.createLead(s.db, a, { first_name: 'Zoé', last_name: '=1+1', phone: '0478123456', work_type: 'Fuite & <joint>' }, { notify: false, confirm: false });
  s.db.prepare("UPDATE leads SET quote_ref='2026-001', quote_amount=121, quote_vat=21, quote_lines=? WHERE id=?").run(JSON.stringify([{ desc: 'Joint', qty: 1, unit: 'pc', price: 100 }]), l.id);
  E.createLead(s.db, b, { first_name: 'Secret', phone: '0478999999' }, { notify: false, confirm: false });
  await c.login('export@test.be', 'motdepasse1');
  assert.match((await c.req('/app/export')).text, /<b>1<\/b> client,/);
  const r = await c.req('/app/export.zip');
  assert.equal(r.headers.get('content-type'), 'application/zip');
  const names = []; // répertoire central du ZIP
  for (let i = r.buf.readUInt32LE(r.buf.length - 6); r.buf.readUInt32LE(i) === 0x02014b50; i += 46 + r.buf.readUInt16LE(i + 28)) names.push(r.buf.toString('utf8', i + 46, i + 46 + r.buf.readUInt16LE(i + 28)));
  assert.ok(names.includes('ouvrago-mes-donnees.xlsx')); assert.ok(names.some((n) => /^devis\/2026-001_.*\.(html|pdf)$/.test(n)), names.join());
  const start = r.buf.indexOf('ouvrago-mes-donnees.xlsx') + 'ouvrago-mes-donnees.xlsx'.length, size = r.buf.readUInt32LE(18);
  const xlsx = r.buf.subarray(start, start + size);
  const rows = await I.parseFile(xlsx, 'x.xlsx');
  assert.match(JSON.stringify(rows), /Zoé/);
  assert.ok(xlsx.includes('<t xml:space="preserve">=1+1</t>'), 'texte, jamais une formule');
  assert.ok(!r.buf.includes('Secret'));
});

test('résiliation en un bouton : fin du mois payé, e-mail, retour en arrière ; Stripe prévenu', async (t) => {
  const s = await boot(t), mails = catchMail(t), B = require('../src/billing');
  const a = s.artisan('Plomberie Stop', 'stop@test.be', { billing_status: 'manuel' }), c = s.client();
  await c.login('stop@test.be', 'motdepasse1');
  assert.match((await c.req('/app/abonnement')).text, /\/app\/abonnement\/resilier/);
  assert.match((await c.req('/app/abonnement/resilier')).text, /Confirmer la résiliation/);
  assert.match((await c.req('/app/abonnement/resilier', { why: 'Trop calme' })).location, /ok=Résiliation enregistrée/);
  await E.processDue(s.db);
  assert.ok(s.acc(a.id).cancel_on > new Date().toISOString().slice(0, 10)); assert.equal(s.acc(a.id).active, 1, 'tout marche jusqu\'à la date');
  assert.ok(mails.some((m) => m.to === 'stop@test.be' && /s'arrête le/.test(m.subject)));
  assert.ok(mails.some((m) => m.to === 'admin@test.be' && /Trop calme/.test(m.text)));
  const admin = s.client(); await admin.login('admin@test.be', 'admin-secret');
  assert.match((await admin.req('/admin')).text, /résili/i);
  await c.req('/app/abonnement/garder', {});
  assert.equal(s.acc(a.id).cancel_requested_at, null);
  // Avec Stripe : l'arrêt est programmé à la fin de la période payée.
  const calls = [], end = Math.floor(Date.now() / 1000) + 12 * 86400;
  B._stripe = { subscriptions: { update: async (id, p) => { calls.push([id, p]); return { items: { data: [{ current_period_end: end }] } }; } } };
  t.after(() => { B._stripe = null; });
  s.db.prepare("UPDATE accounts SET stripe_subscription_id='sub_1', stripe_customer_id='cus_1', billing_status='actif' WHERE id=?").run(a.id);
  await c.req('/app/abonnement/resilier', {});
  assert.deepEqual(calls, [['sub_1', { cancel_at_period_end: true }]]);
  assert.equal(s.acc(a.id).cancel_on, new Date(end * 1000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' }));
  // Stripe en panne : on ne fait pas croire que c'est fait.
  await c.req('/app/abonnement/garder', {});
  B._stripe = { subscriptions: { update: async () => { throw new Error('panne'); } } };
  assert.match((await c.req('/app/abonnement/resilier', {})).location, /err=/);
  assert.equal(s.acc(a.id).cancel_requested_at, null);
});

test('mini-site sur Google : lien à copier, étapes, ce qui manque encore, avertissement en démo', async (t) => {
  const s = await boot(t), a = s.artisan('Plomberie Fiche', 'fiche@test.be'), c = s.client();
  await c.login('fiche@test.be', 'motdepasse1');
  const link = E.siteUrl(a);
  assert.equal(link, `${E.BASE()}/s/plomberie-fiche`);
  assert.match((await c.req('/app')).text, /href="\/app\/mini-site-google"/);
  assert.match((await c.req('/app/integration')).text, /href="\/app\/mini-site-google"/);
  assert.match((await c.req('/app/reglages/site')).text, /href="\/app\/mini-site-google"/);
  let p = (await c.req('/app/mini-site-google')).text;
  assert.ok(p.includes(`<input id="l-site" readonly value="${link}"`) && p.includes('data-copy="l-site">Copier mon lien'));
  assert.ok(p.includes(`value="${E.BASE()}/rdv/plomberie-fiche"`));
  assert.match(p, /votre téléphone<\/a>, .*votre commune<\/a>, .* et <a href="\/app\/reglages\/site#photos">/);
  assert.doesNotMatch(p, /Ceci est une démonstration/);
  s.db.prepare("UPDATE accounts SET phone='+32470112233', city='Jette', about='Plombier' WHERE id=?").run(a.id);
  p = (await c.req('/app/mini-site-google')).text;
  assert.doesNotMatch(p, /votre téléphone<\/a>/);
  assert.match(p, /convaincante avec <a href="\/app\/reglages\/site#photos">des photos de chantiers<\/a>\./);
  s.db.prepare('UPDATE accounts SET is_demo=2 WHERE id=?').run(a.id);
  assert.match((await c.req('/app/mini-site-google')).text, /ne mettez pas ce lien sur une vraie fiche Google/);
});
