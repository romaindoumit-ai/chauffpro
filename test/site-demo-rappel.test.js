// « Rappelez-moi », démo sans vrais numéros, textes légaux et page d'accueil conformes au vrai logiciel.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const contact = require('../src/routes/contact');
const TR = require('../src/trades');

async function boot() {
  process.env.ADMIN_EMAIL = 'admin@test.be';
  process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:');
  ensureAdmin(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (p, form) => {
    const h = { cookie };
    if (form) h['content-type'] = 'application/x-www-form-urlencoded';
    const r = await fetch(base + p, { method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form).toString(), headers: h, redirect: 'manual' });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, location: r.headers.get('location'), text: await r.text() };
  };
  return { db, server, req };
}
const count = (s) => s.db.prepare('SELECT COUNT(*) n FROM callbacks').get().n;

test('Rappelez-moi : numéro vérifié, robots signalés sans rien perdre, pas de doublon, liste dans l\'admin', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  assert.equal((await s.req('/rappelez-moi')).status, 200);
  let r = await s.req('/rappelez-moi', { name: 'Jean', phone: '12' });
  assert.equal(r.status, 400);
  assert.match(r.text, /numéro semble incomplet/);
  assert.match(r.text, /value="Jean"/); // ce qui est déjà écrit n'est pas perdu
  assert.equal((await s.req('/rappelez-moi', { name: '', phone: '0470 12 34 56' })).status, 400);
  assert.equal(count(s), 0);
  // Champ caché rempli par le navigateur : la demande est gardée, signalée, et l'alerte part.
  await s.req('/rappelez-moi', { name: 'Rempli tout seul', phone: '0470 65 43 21', ne_pas_remplir: 'x' });
  assert.match(s.db.prepare('SELECT message FROM callbacks').get().message, /robot/);
  assert.match(s.db.prepare("SELECT subject FROM messages WHERE kind='notif' AND channel='email'").get().subject, /À rappeler : Rempli tout seul/);
  s.db.exec('DELETE FROM callbacks');
  const form = { name: 'Jean <b>Toit</b>', phone: '0470 12 34 56', metier: 'plombier', moment: 'Le matin', de: 'site' };
  r = await s.req('/rappelez-moi', form);
  assert.equal(r.location, '/rappelez-moi/merci');
  await s.req('/rappelez-moi', form);
  assert.equal(count(s), 1);
  assert.notEqual((await s.req('/admin/rappels')).status, 200); // réservé à l'administrateur
  await s.req('/connexion', { email: 'admin@test.be', password: 'admin-secret' });
  r = await s.req('/admin/rappels');
  assert.match(r.text, /Jean &lt;b&gt;Toit/);
  assert.equal(contact.waiting(s.db), 1);
  await s.req(`/admin/rappels/${s.db.prepare('SELECT id FROM callbacks').get().id}`, { x: '1' });
  assert.equal(contact.waiting(s.db), 0);
  assert.equal(contact.purge(s.db), 0);
  assert.equal(contact.purge(s.db, new Date(Date.now() + 366 * 86400000)), 1);
});

test('Démo : numéros fictifs, aucun SMS, pas de numéro d\'entreprise, chiffres plausibles', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  for (const trade of Object.keys(TR.TRADES)) {
    const a = await require('../src/demo').createDemoAccount(s.db, trade);
    const one = (q) => s.db.prepare(q).get(a.id).n;
    assert.equal(one("SELECT COUNT(*) n FROM leads WHERE account_id=? AND phone NOT LIKE '+324700000%'"), 0, trade);
    assert.equal(one("SELECT COUNT(*) n FROM leads WHERE account_id=? AND email<>'' AND email NOT LIKE '%@example.com'"), 0, trade);
    assert.equal(one("SELECT COUNT(*) n FROM messages WHERE account_id=? AND channel='sms'"), 0, trade);
    assert.doesNotMatch(JSON.stringify(s.db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id)), /BE ?[01]\d{3}[. ]?\d{3}/, trade);
    const quotes = one('SELECT COUNT(*) n FROM leads WHERE account_id=? AND quote_sent_at IS NOT NULL');
    const signed = one("SELECT COUNT(*) n FROM leads WHERE account_id=? AND status IN ('accepte','termine')");
    assert.ok(signed > 0 && signed < quotes * 0.7, `${trade} : ${signed} signés sur ${quotes}`);
  }
});

test('Démo : appeler ou écrire à un client fictif mène à une explication', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  await s.req('/demo', { metier: 'electricien' });
  const home = (await s.req('/app')).text;
  assert.match(home, /rappelez-moi\?de=demo/);
  const id = s.db.prepare("SELECT id FROM leads WHERE first_name='Sophie'").get().id;
  for (const page of [home, (await s.req(`/app/demandes/${id}`)).text]) assert.doesNotMatch(page, /(tel:|sms:|wa\.me\/)\+?324700000/);
  assert.match((await s.req(`/app/demandes/${id}/whatsapp`, { type: 'relance' })).location, /^\/demo\/contact\?via=whatsapp&text=./);
  assert.match((await s.req('/demo/contact?via=whatsapp&text=<script>')).text, /fictif[\s\S]*&lt;script&gt;/);
  assert.equal((await s.req('/demo/avis-google')).status, 200);
});

test('Site : aucun trou à compléter, formulaire relié au logiciel, images et vidéos présentes', () => {
  const dir = path.join(__dirname, '..', 'site'), read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  for (const f of ['index.html', 'mentions-legales.html', 'conditions-generales.html', 'confidentialite.html']) assert.doesNotMatch(read(f), /à compléter|@@|lorem/i, f);
  const home = read('index.html');
  assert.doesNotMatch(home, /places sur 5/);
  assert.doesNotMatch(home, /name="website"/); // nom que les navigateurs remplissent tout seuls
  assert.match(home, /action="https:\/\/app\.ouvrago\.be\/rappelez-moi"/);
  for (const [, f] of home.matchAll(/(?:src|poster)="([^":]+\.(?:webp|jpg|mp4|png))"/g)) assert.ok(fs.existsSync(path.join(dir, f)), f);
});
