// Espace fondateur : accueil, état des clients, artisans intéressés, et rien de tout cela chez un artisan.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const U = require('../src/util');
const F = require('../src/fondateur');
const D = require('../src/demo');

async function boot() {
  process.env.ADMIN_EMAIL = 'admin@test.be'; process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:'); ensureAdmin(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (p, form) => {
    const h = { cookie }; if (form) h['content-type'] = 'application/x-www-form-urlencoded';
    const r = await fetch(base + p, { method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form).toString(), headers: h, redirect: 'manual' });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, location: r.headers.get('location'), text: await r.text() };
  };
  return { db, server, req, admin: () => req('/connexion', { email: 'admin@test.be', password: 'admin-secret' }) };
}
let n = 0;
const ago = (d) => U.iso(U.addDays(new Date(), -d));
function client(db, name, over = {}) {
  const v = { slug: `c${++n}`, company_name: name, email: `c${n}@test.be`, password_hash: U.hashPassword('motdepasse1'), webhook_token: `t${n}`, monthly_price: 49, created_at: ago(30), activated_at: ago(30), ...over };
  const k = Object.keys(v);
  db.prepare(`INSERT INTO accounts (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...Object.values(v));
  return db.prepare('SELECT * FROM accounts WHERE slug=?').get(v.slug);
}
const quote = (db, a) => db.prepare('INSERT INTO leads (account_id, first_name, token, quote_sent_at) VALUES (?,?,?,?)').run(a.id, 'Test', `l${a.id}`, ago(5));

test('le fondateur arrive dans son espace, même depuis l\'appli installée ; l\'artisan garde le sien', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  client(s.db, 'Toits Martin', { email: 'martin@test.be' });
  assert.equal((await s.admin()).location, '/admin');
  assert.equal((await s.req('/app?source=appli')).location, '/admin');
  const home = (await s.req('/admin')).text;
  assert.match(home, /<h1>Bonjour patron<\/h1>/); assert.match(home, /fondateur\.css/); assert.match(home, /class="now">49\s€/);
  assert.doesNotMatch(home, /Demandes & devis/);
  for (const p of ['/admin/clients', '/admin/interesses', '/admin/demos', '/admin/rappels', '/admin/systeme', '/app/reglages', '/app/messages', '/app/appli']) assert.equal((await s.req(p)).status, 200, p);
  await s.req('/connexion', { email: 'martin@test.be', password: 'motdepasse1' });
  const app = await s.req('/app');
  assert.equal(app.status, 200); assert.doesNotMatch(app.text, /fondateur\.css|Bonjour patron|Mes clients/);
  for (const p of ['/admin', '/admin/clients', '/admin/interesses']) assert.equal((await s.req(p)).status, 403, p);
});

test('état d\'un client : démarre, à appeler, tout va bien', () => {
  const db = openDb(':memory:');
  const key = (a) => F.health(db, a)?.key;
  assert.equal(key(client(db, 'Neuf', { activated_at: ago(1) })), 'demarre');
  assert.equal(key(client(db, 'Jamais venu')), 'appeler');
  assert.equal(key(client(db, 'Sans devis récent', { activated_at: ago(4), last_seen_at: ago(1) })), 'demarre');
  assert.equal(key(client(db, 'Sans devis', { last_seen_at: ago(1) })), 'appeler');
  const ok = client(db, 'Actif', { last_seen_at: ago(1) }); quote(db, ok);
  assert.equal(key(ok), 'bien');
  const silent = client(db, 'Silencieux', { last_seen_at: ago(20) }); quote(db, silent);
  assert.match(F.health(db, silent).why, /20 jours/);
  // Un membre de l'équipe s'est connecté : l'entreprise utilise bien Ouvrago.
  db.prepare('INSERT INTO members (account_id, name, email, last_seen_at) VALUES (?,?,?,?)').run(silent.id, 'Léa', 'lea@test.be', ago(1));
  assert.equal(key(silent), 'bien');
  assert.equal(key({ ...ok, cancel_requested_at: ago(1) }), 'appeler');
  assert.equal(key({ ...ok, active: 0 }), undefined);
});

test('courbe du revenu : monte à l\'activation, descend à la résiliation, finit au revenu du jour', () => {
  const db = openDb(':memory:');
  assert.deepEqual([...new Set(F.revenueSeries(db).values)], [0]);
  client(db, 'Un', { activated_at: ago(40) }); client(db, 'Deux', { activated_at: ago(10), monthly_price: 60 });
  client(db, 'Parti', { activated_at: ago(35), active: 0, billing_status: 'resilie', closed_at: ago(5) });
  client(db, 'En attente', { active: 0, billing_status: 'a_valider' });
  const { start, values } = F.revenueSeries(db), at = (d) => values[values.length - 1 - d];
  assert.deepEqual([at(41), at(40), at(35), at(10), at(5), at(0)], [0, 49, 98, 158, 109, 109]);
  assert.equal(start, new Date(U.addDays(new Date(), -41)).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' }));
});

test('artisans intéressés : un seul par artisan, à l\'étape la plus urgente, et plus rien une fois client', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  await s.req('/rappelez-moi', { name: 'Alain', phone: '0485 20 03 93', metier: 'renovation' });
  D.createDemoLink(s.db, { company_name: 'Dalicia', owner_name: 'Alain D.', trade: 'renovation', phone: '0485 20 03 93' });
  D.createDemoLink(s.db, { company_name: 'Belectric <b>', trade: 'electricien' });
  let list = F.prospects(s.db);
  assert.deepEqual(list.map((p) => [p.company, p.stage]), [['Dalicia', 'rappeler'], ['Belectric <b>', 'envoyee']]);
  assert.equal(F.waitingCount(s.db), 1);
  await s.admin();
  const page = (await s.req('/admin/interesses')).text;
  assert.match(page, /Belectric &lt;b&gt;/); assert.doesNotMatch(page, /Belectric <b>/);
  assert.equal((await s.req(`/admin/rappels/${list[0].callbackId}`, { back: '/admin/interesses' })).location, '/admin/interesses');
  assert.equal(F.waitingCount(s.db), 0);
  // Inscrit, en attente : une seule ligne. Compte ouvert : il quitte la liste.
  const a = client(s.db, 'Dalicia', { active: 0, billing_status: 'a_valider', phone: '+32485200393' });
  list = F.prospects(s.db);
  assert.deepEqual(list.map((p) => p.stage), ['inscrit', 'envoyee']); assert.equal(list[0].accountId, a.id);
  s.db.prepare('UPDATE accounts SET active=1 WHERE id=?').run(a.id);
  assert.deepEqual(F.prospects(s.db).map((p) => p.company), ['Belectric <b>']);
});

test('mes clients : recherche par nom sans accent, par numéro, et filtre « À appeler »', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  client(s.db, 'Électricité Milan', { phone: '+32470112233' });
  const b = client(s.db, 'Toits Peeters', { last_seen_at: ago(1) }); quote(s.db, b);
  await s.admin();
  const names = async (q) => { const x = (await s.req(`/admin/clients?${q}`)).text; return ['Électricité Milan', 'Toits Peeters'].filter((c) => x.includes(`<b>${c}</b></a>`)); };
  assert.deepEqual(await names('q=electricite'), ['Électricité Milan']);
  assert.deepEqual(await names('q=0470+11+22'), ['Électricité Milan']);
  assert.deepEqual(await names('f=appeler'), ['Électricité Milan']);
  assert.deepEqual(await names(''), ['Électricité Milan', 'Toits Peeters']);
  assert.match((await s.req('/admin/clients?q=zzz')).text, /Aucun client ne correspond/);
});
