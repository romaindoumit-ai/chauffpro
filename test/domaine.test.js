// Mini-site sur le domaine de l'artisan (formule à 74,99 €) : adresses servies, vérification, prix et demandes.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const D = require('../src/domaine');
const B = require('../src/billing');
const U = require('../src/util');

async function boot(t) {
  process.env.ADMIN_EMAIL = 'admin@test.be'; process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:'); ensureAdmin(db);
  const server = createApp(db).listen(0); await new Promise((r) => server.once('listening', r));
  t.after(() => { server.close(); D._fetch = null; });
  let cookie = '';
  // http.request et non fetch : il faut pouvoir choisir l'en-tête Host.
  const req = (path, { form, host, headers = {} } = {}) => new Promise((ok, ko) => {
    const body = form && new URLSearchParams(form).toString();
    const r = http.request({ port: server.address().port, path, method: form ? 'POST' : 'GET', headers: { cookie, ...(host ? { host } : {}), ...(body ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) } : {}), ...headers } }, (res) => {
      let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => { const sc = res.headers['set-cookie']; if (sc) cookie = sc[0].split(';')[0]; ok({ status: res.statusCode, location: res.headers.location, headers: res.headers, text }); });
    }); r.on('error', ko); r.end(body);
  });
  const artisan = (slug, over = {}) => {
    const v = { slug, company_name: slug, email: `${slug}@test.be`, password_hash: U.hashPassword('motdepasse1'), webhook_token: slug, monthly_price: 49, plan: 'complet', trade: 'plombier', ...over };
    db.prepare(`INSERT INTO accounts (${Object.keys(v).join(',')}) VALUES (${Object.keys(v).map(() => '?').join(',')})`).run(...Object.values(v));
    return db.prepare('SELECT * FROM accounts WHERE slug=?').get(slug);
  };
  const get = (id) => db.prepare('SELECT * FROM accounts WHERE id=?').get(id);
  return { db, req, artisan, get, login: (email, password) => req('/connexion', { form: { email, password } }) };
}

test('nom de domaine : nettoyé, ou refusé', () => {
  assert.equal(D.normalize(' https://www.Plomberie-Dupont.be/contact?x=1 '), 'plomberie-dupont.be');
  assert.equal(D.normalize('élec-dupont.be'), 'xn--lec-dupont-96a.be');
  for (const x of ['', 'dupont', '127.0.0.1', 'app.ouvrago.be', 'x.onrender.com', 'localhost', 'a b.be', 'moi@dupont.be', '-x.be']) assert.equal(D.normalize(x), null, x);
});

test('le domaine montre le mini-site, et rien d\'autre', async (t) => {
  const s = await boot(t), host = 'plomberie-dupont.be';
  const a = s.artisan('dupont', { plan: 'domaine', monthly_price: 74.99, domain: host, domain_live_at: U.iso(new Date()) }); s.artisan('martin');
  let r = await s.req('/', { host });
  assert.equal(r.status, 200); assert.match(r.text, /rel="canonical" href="https:\/\/plomberie-dupont\.be\/"/); assert.match(r.text, /action="\/f\/dupont\?src=site"/);
  assert.equal((await s.req('/?lang=nl', { host })).status, 200);
  assert.equal((await s.req('/', { host: `www.${host}` })).status, 200);
  assert.equal((await s.req('/s/dupont?lang=nl', { host })).location, '/?lang=nl');
  assert.equal((await s.req('/s/dupont/confidentialite', { host })).status, 200);
  assert.equal((await s.req('/style.css', { host })).status, 200);
  assert.match((await s.req('/robots.txt', { host })).text, /Allow: \/\n/);
  // Le formulaire marche sur le domaine
  r = await s.req('/f/dupont?src=site', { host, form: { work_type: 'Autre', first_name: 'Lotte', phone: '0478 12 34 56', postal_code: '1050', consent: '1' } });
  assert.match(r.location, /^\/f\/dupont\/merci/); assert.equal((await s.req(r.location, { host })).status, 200);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM leads WHERE account_id=?').get(a.id).n, 1);
  // Ni un autre artisan, ni l'espace connecté
  assert.equal((await s.req('/s/martin', { host })).location, '/');
  assert.match((await s.req('/connexion', { host })).location, /^http:\/\/localhost:3000\/connexion$/);
  assert.equal((await s.req('/connexion', { host, form: { email: 'x', password: 'y' } })).status, 404);
  assert.equal((await s.req('/f/martin', { host, form: { first_name: 'x' } })).status, 404);
  // Pas d'HTTPS forcé sur les autres sous-domaines de l'artisan
  assert.equal((await s.req('/', { host, headers: { 'x-forwarded-proto': 'https' } })).headers['strict-transport-security'], 'max-age=31536000');
  // X-Forwarded-Host inventé : ignoré
  assert.equal((await s.req('/', { headers: { 'x-forwarded-host': host } })).location, '/connexion');
  // L'ancienne adresse reste valable et indique la nouvelle à Google
  assert.match((await s.req('/s/dupont')).text, /rel="canonical" href="https:\/\/plomberie-dupont\.be\/"/);
  // Retour à la formule Complet : le domaine renvoie vers l'adresse Ouvrago
  s.db.prepare("UPDATE accounts SET plan='complet' WHERE id=?").run(a.id);
  assert.equal((await s.req('/', { host })).location, 'http://localhost:3000/s/dupont');
  assert.match((await s.req('/s/dupont')).text, /rel="canonical" href="http:\/\/localhost:3000\/s\/dupont"/);
});

test('demande de l\'artisan, puis formule, domaine et vérification par le fondateur', async (t) => {
  const s = await boot(t), a = s.artisan('dupont'), b = s.artisan('martin');
  await s.login('dupont@test.be', 'motdepasse1');
  assert.match((await s.req('/app/domaine')).text, /74,99 € par mois/);
  assert.equal((await s.req('/app/domaine', { form: { domain: 'pas un domaine' } })).status, 400);
  await s.req('/app/domaine', { form: { domain: 'www.dupont.be' } });
  assert.equal(s.get(a.id).domain_wish, 'dupont.be'); assert.equal(s.get(a.id).monthly_price, 49, 'le prix ne change pas tout seul');
  assert.ok(s.db.prepare("SELECT 1 FROM messages WHERE subject LIKE 'Nom de domaine demandé%'").get());

  await s.login('admin@test.be', 'admin-secret');
  assert.match((await s.req('/admin')).text, /demande son mini-site sur dupont\.be/);
  await s.req(`/admin/comptes/${a.id}/tarif`, { form: { plan: 'domaine', monthly_price: '49', setup_fee: '0' } });
  assert.equal(s.get(a.id).plan, 'domaine'); assert.equal(s.get(a.id).monthly_price, 74.99);
  await s.req(`/admin/comptes/${a.id}/domaine`, { form: { domain: 'dupont.be' } });
  assert.equal(s.get(a.id).domain, 'dupont.be'); assert.equal(s.get(a.id).domain_wish, null); assert.equal(D.live(s.get(a.id)), false);
  assert.match((await s.req(`/admin/comptes/${b.id}/domaine`, { form: { domain: 'dupont.be' } })).location, /err=/);
  assert.match((await s.req(`/admin/comptes/${a.id}`)).text, /74,99 €\/mois/);

  const verify = () => s.req(`/admin/comptes/${a.id}/domaine/verifier`, { form: {} });
  D._fetch = async () => { throw new Error('ENOTFOUND'); };
  assert.match((await verify()).location, /err=/);
  D._fetch = async () => new Response('<h1>Page OVH</h1>');
  assert.match((await verify()).location, /err=/); assert.equal(D.live(s.get(a.id)), false);
  D._fetch = async (url) => { assert.equal(url, `https://dupont.be${D.CHECK_PATH}`); return new Response((await s.req(D.CHECK_PATH, { host: 'dupont.be' })).text); };
  assert.match((await verify()).location, /ok=/); assert.equal(D.siteUrl(s.get(a.id)), 'https://dupont.be');
  // Tous les liens à copier par l'artisan suivent (page « Formulaire, site & appels », guide Google)
  await s.login('dupont@test.be', 'motdepasse1');
  for (const p of ['/app/integration', '/app/mini-site-google']) { const x = (await s.req(p)).text; assert.match(x, /id="l-site" readonly value="https:\/\/dupont\.be"/); assert.doesNotMatch(x, /<<<<|>>>>|====/); }
});

test('inscription et paiement à 74,99 €', async (t) => {
  const s = await boot(t); let sent;
  t.after(() => { B._stripe = null; });
  B._stripe = { customers: { create: async () => ({ id: 'cus_1' }) }, checkout: { sessions: { create: async (x) => { sent = x; return { url: 'https://checkout.stripe.com/x' }; } } } };
  const page = (await s.req('/inscription?formule=domaine')).text;
  assert.match(page, /74,99 €/); assert.match(page, /value="domaine" checked/);
  await s.req('/inscription', { form: { plan: 'domaine', company_name: 'Dupont', owner_name: 'Léa', email: 'lea@test.be', phone: '0478 11 22 33', password: 'motdepasse1', cgv: '1', country: 'BE', siret: '0403170701', trade: 'plombier' } });
  assert.equal(sent.line_items[0].price_data.unit_amount, 7499);
  assert.equal(s.db.prepare("SELECT plan FROM accounts WHERE email='lea@test.be'").get().plan, 'domaine');
});
