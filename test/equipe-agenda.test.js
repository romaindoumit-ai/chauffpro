// Points 45 à 47 : agenda relié, accès d'un ouvrier ou d'un associé, devis accepté envoyé à la facturation.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const E = require('../src/engine');
const V = require('../src/visits');
const U = require('../src/util');
const P = require('../src/providers');
const { calendar } = require('../src/ical');

async function boot(t) {
  const db = openDb(':memory:'), server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`, mails = [], real = P.sendEmail;
  P.sendEmail = async (from, m) => { mails.push(m); return { simulated: true }; }; t.after(() => { P.sendEmail = real; });
  const client = () => { let cookie = ''; return async (path, form) => {
    const r = await fetch(base + path, { method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form).toString(), headers: { cookie, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, location: r.headers.get('location') && decodeURIComponent(r.headers.get('location')), text: await r.text(), type: r.headers.get('content-type') };
  }; };
  const artisan = (name) => { const id = db.prepare("INSERT INTO accounts (company_name,owner_name,email,slug,trade,country,active,password_hash,webhook_token) VALUES (?,'Karim',?,?,'plombier','BE',1,?,?)").run(name, `${U.slugify(name)}@test.be`, U.slugify(name), U.hashPassword('motdepasse1'), U.token()).lastInsertRowid; return db.prepare('SELECT * FROM accounts WHERE id=?').get(id); };
  const login = async (email, password = 'motdepasse1') => { const c = client(); c.first = await c('/connexion', { email, password, remember: '1' }); return c; };
  const lead = (a, x) => E.createLead(db, a, { first_name: 'Zoé', last_name: 'Client', phone: '0478123456', address: 'Rue Haute 12', city: 'Jette', work_type: 'Boiler, urgent', ...x }, { notify: false, confirm: false });
  return { db, client, artisan, login, lead, mails };
}

test('agenda relié : adresse secrète, visites et chantiers sans le dimanche, adresse changeable', async (t) => {
  const s = await boot(t), a = s.artisan('Agenda Un'), me = await s.login(a.email), l = s.lead(a), k = s.lead(a, { first_name: 'Bob', phone: '0479111111' });
  const visit = V.available(s.db, a)[0].slots[0].iso;
  E.setVisit(s.db, a, l.id, visit);
  let fri = new Date(); fri.setUTCHours(8, 0, 0, 0); while (U.parisParts(fri).wd.slice(0, 3) !== 'ven') fri = U.addDays(fri, 1);
  E.setJob(s.db, a, k.id, U.iso(fri), 3); // vendredi, samedi, lundi
  assert.equal((await me('/app/agenda/relier')).status, 200);
  await me('/app/agenda/relier', {});
  const tok = s.db.prepare('SELECT ical_token FROM accounts WHERE id=?').get(a.id).ical_token, pub = s.client();
  assert.match((await me('/app/agenda/relier')).text, new RegExp(`webcal://[^"]+${tok}`));
  const r = await pub(`/agenda/${tok}.ics`);
  assert.match(r.type, /text\/calendar/); assert.ok(r.text.startsWith('BEGIN:VCALENDAR\r\n')); assert.ok(r.text.endsWith('END:VCALENDAR\r\n'));
  const flat = r.text.replace(/\r\n /g, '');
  assert.match(flat, /SUMMARY:Visite Zoé Client/); assert.match(flat, /LOCATION:Rue Haute 12\\, Jette/); assert.match(flat, /Boiler\\, urgent\\nTél/);
  assert.equal((flat.match(/SUMMARY:Chantier Bob/g) || []).length, 2, 'coupé par le dimanche');
  assert.ok(r.text.split('\r\n').every((x) => Buffer.byteLength(x) <= 75));
  assert.equal((await pub('/agenda/aaaaaaaaaaaaaaaaaaaaaaaaaaaa.ics')).status, 404);
  await me('/app/agenda/relier', {});
  assert.equal((await pub(`/agenda/${tok}.ics`)).status, 404, 'l\'ancienne adresse s\'arrête');
  assert.doesNotMatch(calendar(s.db, s.artisan('Agenda Deux')), /VEVENT/);
});

test('ouvrier : planning et chantiers sans aucun prix, rien d\'autre ; accès retiré tout de suite', async (t) => {
  const s = await boot(t), a = s.artisan('Equipe Un'), b = s.artisan('Equipe Deux'), me = await s.login(a.email);
  const l = s.lead(a), hidden = s.lead(a, { first_name: 'Horsplanning', phone: '0479222222' }), foreign = s.lead(b, { first_name: 'Voisin' });
  s.db.prepare("UPDATE leads SET quote_amount=4321, quote_ref='2026-009', quote_vat=6, quote_lines=? WHERE id=?").run(JSON.stringify([{ desc: 'Pose boiler', qty: 2, unit: 'pc', price: 987 }]), l.id);
  const d = U.addDays(new Date(), 2); E.setJob(s.db, a, l.id, U.iso(d), 1); E.setJob(s.db, b, foreign.id, U.iso(d), 1);
  let r = await me('/app/equipe', { name: 'Sam', email: 'sam@test.be', role: 'ouvrier' });
  const link = r.text.match(/\/rejoindre\/[\w-]+/)[0];
  assert.ok(s.mails.some((m) => m.to === 'sam@test.be' && m.text.includes(link)));
  assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM members').all()).includes(link.split('/').pop()), 'lien jamais gardé en clair');
  const w = s.client();
  assert.equal((await w(link, { password: 'court' })).status, 400);
  assert.equal((await w(link, { password: 'motdepasse-sam' })).location, '/equipe');
  assert.equal((await s.client()(link)).status, 410);
  r = await w('/equipe'); assert.match(r.text, /Zoé Client/); assert.doesNotMatch(r.text, /Voisin|Horsplanning/);
  r = await w(`/equipe/${l.id}`); assert.match(r.text, /Pose boiler/); assert.match(r.text, /Rue Haute 12/); assert.doesNotMatch(r.text, /4321|4 321|987|€|2026-009/);
  assert.equal((await w(`/equipe/${hidden.id}`)).location, '/equipe'); assert.equal((await w(`/equipe/${foreign.id}`)).location, '/equipe');
  for (const p of ['/app', '/app/demandes', `/app/demandes/${l.id}`, '/app/export.zip', '/app/reglages', '/app/clients', '/APP/demandes', '/app/equipe']) assert.equal((await w(p)).location, '/equipe', p);
  assert.equal((await w('/admin')).status, 403); assert.equal((await w(`/app/demandes/${l.id}/statut`, { status: 'refuse' })).status, 403);
  assert.equal((await w(`/equipe/${l.id}/note`, { note: "Il manque un joint <b>" })).status, 302);
  assert.match((await me(`/app/demandes/${l.id}`)).text, /Sam : Il manque un joint &lt;b&gt;/);
  assert.equal((await s.login('sam@test.be', 'motdepasse-sam')).first.location, '/equipe');
  // Un e-mail ne sert qu'à un seul accès.
  assert.equal((await me('/app/equipe', { name: 'X', email: b.email, role: 'ouvrier' })).status, 400);
  assert.equal((await me('/app/reglages', { company_name: 'Equipe Un', email: 'sam@test.be' })).status, 400);
  // Le patron change son mot de passe : l'ouvrier reste connecté. Accès retiré : il ne l'est plus.
  await me('/app/mot-de-passe', { current: 'motdepasse1', password: 'motdepasse-2' });
  assert.equal((await w('/equipe')).status, 200);
  const id = s.db.prepare("SELECT id FROM members WHERE email='sam@test.be'").get().id, mb = await s.login(b.email);
  await mb(`/app/equipe/${id}/retirer`, {}); assert.equal((await w('/equipe')).status, 200, 'pas par un autre patron');
  await me(`/app/equipe/${id}/retirer`, {});
  assert.equal((await w('/equipe')).location, '/connexion'); assert.equal((await s.login('sam@test.be', 'motdepasse-sam')).first.status, 401);
});

test('associé : tout sauf l\'abonnement, l\'export, l\'e-mail de connexion et l\'équipe ; mot de passe oublié', async (t) => {
  const s = await boot(t), a = s.artisan('Associes'), me = await s.login(a.email), c = s.client();
  const link = (await me('/app/equipe', { name: 'Lia', email: 'lia@test.be', role: 'associe' })).text.match(/\/rejoindre\/[\w-]+/)[0];
  assert.equal((await c(link, { password: 'motdepasse-lia' })).location, '/app');
  for (const p of ['/app', '/app/demandes', '/app/reglages', '/app/reglages/site', '/app/agenda']) assert.equal((await c(p)).status, 200, p);
  assert.doesNotMatch((await c('/app')).text, /href="\/app\/(?:abonnement|equipe)"/);
  for (const p of ['/app/abonnement', '/app/abonnement/resilier', '/app/equipe', '/app/export', '/app/export.zip', '/app/Export.zip', '/app/export.csv']) assert.match((await c(p)).location, /réservée au titulaire/, p);
  assert.match((await c('/app/reglages', { company_name: 'Pirate', email: 'lia2@test.be' })).location, /réservée/); assert.match((await c('/app/reglages/', { company_name: 'Pirate', email: 'lia2@test.be' })).location, /réservée/);
  assert.match((await c('/app/mot-de-passe', { current: 'x', password: 'motdepasse-3' })).location, /réservée/);
  assert.equal(s.db.prepare('SELECT company_name FROM accounts WHERE id=?').get(a.id).company_name, 'Associes');
  await s.client()('/mot-de-passe-oublie', { email: 'lia@test.be' });
  const again = s.mails.filter((m) => m.to === 'lia@test.be').pop().text.match(/\/rejoindre\/[\w-]+/)[0];
  assert.equal((await s.client()(again, { password: 'nouveau-lia-1' })).location, '/app');
  assert.equal((await c('/app')).location, '/connexion', 'anciens appareils déconnectés');
});

test('devis accepté : envoyé une fois à la facturation, avec le détail et la TVA', async (t) => {
  const s = await boot(t), a = s.artisan('Factures'), me = await s.login(a.email), l = s.lead(a);
  assert.equal((await me('/app/reglages', { company_name: 'Factures', email: a.email, billing_email: 'pas bon' })).status, 400);
  await me('/app/reglages', { company_name: 'Factures', email: a.email, billing_email: 'compta@test.be' });
  const acc = s.db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id);
  s.db.prepare("UPDATE leads SET quote_amount=106, quote_ref='2026-001', quote_vat=6, status='devis_envoye', quote_lines=? WHERE id=?").run(JSON.stringify([{ desc: 'Pose', qty: 1, unit: '', price: 100 }]), l.id);
  E.clientChoice(s.db, E.getLead(s.db, l.id), 'ok');
  E.setStatus(s.db, acc, l.id, 'devis_envoye'); E.setStatus(s.db, acc, l.id, 'accepte');
  await E.processDue(s.db);
  const m = s.mails.filter((x) => x.to === 'compta@test.be');
  assert.equal(m.length, 1); assert.match(m[0].text, /Rue Haute 12/); assert.match(m[0].text, /TVA 6 % : 6,00/); assert.match(m[0].text, /TVAC : 106,00/);
  // Deux taux, une remise et une option refusée : le total est celui que le client a accepté, le PDF est joint, l'ouvrier ne voit pas l'option.
  const k = s.lead(a, { first_name: 'Bob', phone: '0479111111' }), F = require('../src/facturation');
  const lines = [{ kind: 'titre', desc: 'Salle de bain' }, { desc: 'Douche', qty: 1, unit: '', price: 1000, vat: 6 }, { desc: 'Chaudière', qty: 1, unit: '', price: 1000, vat: 21 }, { kind: 'option', desc: 'Niche', qty: 1, unit: '', price: 100, vat: 6 }, { kind: 'option', desc: 'Miroir', qty: 1, unit: '', price: 200, vat: 6 }];
  s.db.prepare("UPDATE leads SET quote_ref='2026-002', quote_regime='normal', quote_discount=?, quote_lines=? WHERE id=?").run(JSON.stringify({ type: 'pct', value: 10 }), JSON.stringify(lines), k.id);
  E.setStatus(s.db, acc, k.id, 'devis_envoye');
  E.clientChoice(s.db, E.getLead(s.db, k.id), 'ok', { name: 'Bob', chosen: [3] });
  await E.processDue(s.db);
  const n = s.mails.filter((x) => x.to === 'compta@test.be')[1];
  assert.equal(E.getLead(s.db, k.id).quote_amount, 2138.4); assert.match(n.text, /TVAC : 2.?138,40/); assert.match(n.text, /Niche.*\(TVA 6 %\)/); assert.match(n.text, /Remise 10 % : -/); assert.doesNotMatch(n.text, /Miroir|Salle de bain/);
  assert.equal(n.attachments.length, 1); assert.match(String(n.attachments[0].data.subarray(0, 5)), /%PDF/);
  assert.deepEqual(F.agreedLines(F.agreed(s.db, acc, E.getLead(s.db, k.id))).map((x) => x.desc), ['Douche', 'Chaudière', 'Niche']);
});
