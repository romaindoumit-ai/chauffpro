// Compteur de visites d'ouvrago.be : des totaux justes, rien sur les visiteurs, et visible seulement par le fondateur.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const U = require('../src/util');
const V = require('../src/visites');

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
async function boot() {
  process.env.ADMIN_EMAIL = 'admin@test.be'; process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:'); ensureAdmin(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (p, form, headers = {}) => {
    const r = await fetch(base + p, { method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form), headers: { cookie, ...headers }, redirect: 'manual' });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, text: await r.text() };
  };
  const visit = (form, headers) => req('/visite', { page: '/', venu: '', de: '', ...form }, { origin: 'https://ouvrago.be', 'user-agent': PHONE, ...headers });
  return { db, server, req, visit, logout: () => { cookie = ''; }, total: () => V.stats(db, 30).visits };
}

test('une arrivée compte une visite ; passer d\'une page à l\'autre ajoute seulement une page vue', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  assert.equal((await s.visit({ venu: 'www.google.be' })).status, 204);
  await s.visit({ page: '/conseils.html', venu: 'ouvrago.be' });
  await s.visit({ page: '/index.html', de: 'tiktok' });
  await s.visit({ page: '/nimporte-quoi' });
  const x = V.stats(s.db, 7);
  assert.equal(x.visits, 2); assert.equal(x.views, 3); assert.equal(x.before, null);
  assert.deepEqual(x.sources.map((y) => ({ ...y })), [{ name: 'Google', n: 1 }, { name: 'TikTok', n: 1 }]);
  assert.deepEqual(x.pages, [{ name: "Page d'accueil", n: 2 }, { name: 'Liste des conseils', n: 1 }]);
  // Rien d'autre que des totaux en base.
  assert.deepEqual(s.db.prepare('PRAGMA table_info(site_visits)').all().map((c) => c.name), ['day', 'page', 'source', 'visits', 'views']);
});

test('ne comptent pas : robots, autres sites, Romain et les clients connectés, envois en rafale', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  await s.visit({}, { 'user-agent': 'Googlebot/2.1' });
  await s.visit({}, { origin: 'https://exemple.be' });
  assert.equal(s.total(), 0);
  s.db.prepare('INSERT INTO accounts (slug, company_name, email, password_hash, webhook_token) VALUES (?,?,?,?,?)').run('c', 'Client', 'c@test.be', U.hashPassword('motdepasse1'), 't');
  for (const [email, password] of [['admin@test.be', 'admin-secret'], ['c@test.be', 'motdepasse1']]) { await s.req('/connexion', { email, password }); await s.visit({}); }
  assert.equal(s.total(), 0);
  assert.equal(s.db.prepare("SELECT last_seen_at FROM accounts WHERE slug='c'").get().last_seen_at, null); // une visite du site n'est pas une connexion à l'appli
  s.logout(); await s.req('/demo', { metier: 'plombier' }); await s.visit({});
  assert.equal(s.total(), 1);
  s.logout(); for (let i = 0; i < 130; i++) await s.visit({});
  assert.ok(s.total() <= 120);
});

test('provenances lisibles, et comparaison avec la période d\'avant', () => {
  for (const [host, tag, want] of [['', '', 'Accès direct'], ['l.facebook.com', '', 'Facebook'], ['mail.google.com', '', 'E-mail'], ['com.google.android.gm', '', 'E-mail'], ['www.trustup.be', '', 'trustup.be'], ['www.google.com', 'Flyer', 'flyer'], ['', '<b>', 'Accès direct'], ['', 'constructor', 'constructor']]) assert.equal(V.sourceOf(host, tag), want);
  const db = openDb(':memory:'), now = new Date('2026-12-15T09:00:00Z');
  for (const [d, n] of [[0, 3], [6, 1], [7, 2], [13, 1]]) for (let i = 0; i < n; i++) V.record(db, { page: '/' }, U.addDays(now, -d));
  const s = V.stats(db, 7, now);
  assert.deepEqual([s.visits, s.before, s.series.length, s.series[6].visits, s.series[0].visits], [4, 3, 7, 3, 1]);
  for (let i = 0; i < 600; i++) V.record(db, { page: '/', de: `faux${i}` }, now);
  assert.ok(db.prepare("SELECT COUNT(*) n FROM site_visits WHERE day='2026-12-15'").get().n <= 501); // provenances inventées : regroupées
  assert.equal(V.stats(db, 1, now).visits, 603);
});

test('page réservée au fondateur, à toutes les périodes, et encart sur son accueil', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  assert.notEqual((await s.req('/admin/visites')).status, 200);
  await s.visit({ venu: 'www.google.be' });
  await s.req('/connexion', { email: 'admin@test.be', password: 'admin-secret' });
  for (const p of ['', '?p=7', '?p=91', '?p=365', '?p=zzz']) { const r = await s.req(`/admin/visites${p}`); assert.equal(r.status, 200); assert.match(r.text, /Google/); }
  assert.match((await s.req('/admin')).text, /Visites d'ouvrago\.be/);
});

test('site : le compteur est sur toutes les pages, sans cookie ni stockage, et l\'hébergeur le laisse passer', () => {
  const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const pages = [...fs.readdirSync(path.join(root, 'site')).filter((f) => f.endsWith('.html')), ...fs.readdirSync(path.join(root, 'site/conseils')).map((f) => `conseils/${f}`)];
  for (const f of pages) { assert.match(read(`site/${f}`), /<script src="\/visites\.js" defer>/, f); assert.ok(V.pageKey(`/${f}`), f); }
  assert.doesNotMatch(read('site/visites.js'), /document\.cookie|localStorage|sessionStorage|indexedDB/);
  assert.match(read('render.yaml'), /connect-src 'self' https:\/\/app\.ouvrago\.be;/);
});
