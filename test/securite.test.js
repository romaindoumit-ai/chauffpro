// Tests de sécurité : en-têtes, connexion, sessions, CSRF, isolation entre artisans, sauvegarde.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const { sha256 } = require('../src/security');
const E = require('../src/engine');
const I = require('../src/import');

async function boot() {
  process.env.ADMIN_EMAIL = 'admin@test.be';
  process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:');
  ensureAdmin(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    const req = async (path, { method = 'GET', form, json, headers = {}, ip } = {}) => {
      const h = { ...headers, cookie };
      if (ip) h['x-forwarded-for'] = ip;
      let body;
      if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
      if (json) { body = JSON.stringify(json); h['content-type'] = 'application/json'; }
      const r = await fetch(base + path, { method, body, headers: h, redirect: 'manual' });
      const sc = r.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      const buf = Buffer.from(await r.arrayBuffer());
      return { status: r.status, location: r.headers.get('location'), text: buf.toString('utf8'), buf, headers: r.headers };
    };
    return { req, cookie: () => cookie, login: (email, password, ip) => req('/connexion', { method: 'POST', form: { email, password, remember: '1' }, ip }) };
  };
  const admin = client();
  await admin.login('admin@test.be', 'admin-secret', '10.0.0.1');
  const newArtisan = async (company, email) => {
    const r = await admin.req('/admin/comptes', { method: 'POST', form: { company_name: company, email, country: 'BE' } });
    assert.match(r.location, /^\/admin\?identifiants=/);
    assert.doesNotMatch(r.location, /pw=|@/, "le mot de passe provisoire n'est jamais dans l'adresse");
    const page = (await admin.req(r.location)).text;
    const pw = page.match(/mot de passe <b>([^<]+)<\/b>/)[1];
    // Affiché une seule fois
    assert.doesNotMatch((await admin.req(r.location)).text, /Identifiants à transmettre/);
    return { pw, acc: db.prepare('SELECT * FROM accounts WHERE email=?').get(email) };
  };
  return { db, server, base, client, admin, newArtisan };
}

test('en-têtes de sécurité : CSP, anti-iframe sauf formulaire intégrable, HSTS en https', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.newArtisan('Chauffage Dubois', 'dubois@test.be');
  const c = s.client();
  let r = await c.req('/connexion');
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  assert.match(r.headers.get('content-security-policy'), /object-src 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(r.headers.get('permissions-policy'));
  assert.equal(r.headers.get('strict-transport-security'), null, 'pas de HSTS en http local');
  r = await c.req('/connexion', { headers: { 'x-forwarded-proto': 'https' } });
  assert.match(r.headers.get('strict-transport-security'), /max-age=31536000/);
  // Le formulaire de devis s'intègre sur le site de l'artisan
  r = await c.req('/f/chauffage-dubois?embed=1');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-frame-options'), null);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors \*/);
  // …mais pas le mini-site ni l'espace artisan
  r = await c.req('/s/chauffage-dubois');
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
});

test('connexion : blocage après trop d\'essais sur un même compte, même en changeant de connexion', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  const { pw } = await s.newArtisan('Chauffage Dubois', 'dubois@test.be');
  const c = s.client();
  for (let i = 0; i < 8; i++) assert.equal((await c.login('dubois@test.be', 'mauvais-' + i, `10.1.0.${i}`)).status, 401);
  // Le bon mot de passe est refusé pendant 15 minutes, quelle que soit l'adresse IP
  const r = await c.login('dubois@test.be', pw, '10.9.9.9');
  assert.equal(r.status, 429);
  // Un autre compte n'est pas bloqué
  assert.equal((await s.client().login('admin@test.be', 'admin-secret', '10.9.9.8')).status, 302);
});

test('sessions : seule une empreinte est gardée en base ; anciennes sessions converties ; admin 30 jours', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  const { pw, acc } = await s.newArtisan('Chauffage Dubois', 'dubois@test.be');
  const c = s.client();
  await c.login('dubois@test.be', pw, '10.2.0.1');
  const sid = c.cookie().split('=')[1];
  assert.ok(sid);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM sessions WHERE id=?').get(sid).n, 0, 'le jeton brut n\'est pas en base');
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM sessions WHERE id=?').get(sha256(sid)).n, 1);
  assert.equal((await c.req('/app')).status, 200);
  // Session créée avant la mise à jour (jeton en clair) : toujours valable, puis convertie
  s.db.prepare("INSERT INTO sessions (id, account_id, expires_at, days, persist) VALUES ('ancien-jeton-en-clair', ?, ?, 365, 1)").run(acc.id, new Date(Date.now() + 86400000 * 100).toISOString());
  const old = await fetch(s.base + '/app', { headers: { cookie: 'sid=ancien-jeton-en-clair' }, redirect: 'manual' });
  assert.equal(old.status, 200);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM sessions WHERE id='ancien-jeton-en-clair'").get().n, 0);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM sessions WHERE id=?').get(sha256('ancien-jeton-en-clair')).n, 1);
  // Administrateur : 30 jours au plus, même pour une ancienne session d'un an
  const adminSess = s.db.prepare('SELECT s.* FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE a.is_admin=1').get();
  assert.equal(adminSess.days, 30);
  const admin = s.db.prepare('SELECT id FROM accounts WHERE is_admin=1').get();
  s.db.prepare("INSERT INTO sessions (id, account_id, expires_at, days, persist) VALUES (?, ?, ?, 365, 1)").run(sha256('admin-long'), admin.id, new Date(Date.now() + 86400000 * 300).toISOString());
  const ra = await fetch(s.base + '/admin', { headers: { cookie: 'sid=admin-long' }, redirect: 'manual' });
  assert.equal(ra.status, 200);
  const left = new Date(s.db.prepare('SELECT expires_at FROM sessions WHERE id=?').get(sha256('admin-long')).expires_at) - Date.now();
  assert.ok(left <= 30 * 86400000 + 60000, 'ramenée à 30 jours');
  // Déconnexion : la session disparaît
  await c.req('/deconnexion', { method: 'POST', headers: { origin: s.base } });
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM sessions WHERE id=?').get(sha256(sid)).n, 0);
});

test('changer son mot de passe : ancien mot de passe exigé, autres appareils déconnectés', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  const { pw } = await s.newArtisan('Chauffage Dubois', 'dubois@test.be');
  const phone = s.client(), laptop = s.client();
  await phone.login('dubois@test.be', pw, '10.3.0.1');
  await laptop.login('dubois@test.be', pw, '10.3.0.2');
  let r = await laptop.req('/app/mot-de-passe', { method: 'POST', form: { current: 'faux', password: 'nouveau-mdp-123' } });
  assert.match(decodeURIComponent(r.location), /actuel incorrect/);
  r = await laptop.req('/app/mot-de-passe', { method: 'POST', form: { current: pw, password: 'court' } });
  assert.match(decodeURIComponent(r.location), /10 caractères/);
  r = await laptop.req('/app/mot-de-passe', { method: 'POST', form: { current: pw, password: 'nouveau-mdp-123' } });
  assert.match(decodeURIComponent(r.location), /Mot de passe modifié/);
  assert.equal((await laptop.req('/app')).status, 200, 'cet appareil reste connecté');
  assert.equal((await phone.req('/app')).status, 302, 'l\'autre appareil est déconnecté');
  assert.equal((await s.client().login('dubois@test.be', 'nouveau-mdp-123', '10.3.0.3')).status, 302);
});

test('CSRF : une requête venant d\'un autre site est refusée', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  const { pw } = await s.newArtisan('Chauffage Dubois', 'dubois@test.be');
  const c = s.client();
  await c.login('dubois@test.be', pw, '10.4.0.1');
  let r = await c.req('/app/demandes', { method: 'POST', form: { first_name: 'Pirate', phone: '0470 00 00 00', work_type: 'x' }, headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(r.status, 403);
  r = await c.req('/app/demandes', { method: 'POST', form: { first_name: 'Pirate', phone: '0470 00 00 00', work_type: 'x' }, headers: { origin: 'https://site-pirate.example' } });
  assert.equal(r.status, 403);
  r = await c.req('/deconnexion', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(r.status, 403);
  r = await c.req('/app/demandes', { method: 'POST', form: { first_name: 'Vrai', phone: '0470 00 00 01', work_type: 'x' }, headers: { 'sec-fetch-site': 'same-origin', origin: s.base } });
  assert.equal(r.status, 302);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM leads WHERE first_name='Pirate'").get().n, 0);
});

test('isolation : un artisan ne voit jamais la fiche d\'un client d\'un autre artisan', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  const A = await s.newArtisan('Chauffage Dubois', 'dubois@test.be');
  const B = await s.newArtisan('Plomberie Martin', 'martin@test.be');
  const leadA = E.createLead(s.db, A.acc, { first_name: 'Sophie', last_name: 'Secret', phone: '0475 12 34 56', city: 'Uccle' }, { notify: false, confirm: false });
  const cb = s.client();
  await cb.login('martin@test.be', B.pw, '10.5.0.1');
  for (const path of [`/app/demandes/${leadA.id}`, `/app/demandes/${leadA.id}/devis`]) {
    const r = await cb.req(path);
    assert.doesNotMatch(r.text, /Secret/, path);
  }
  let r = await cb.req(`/app/demandes/${leadA.id}/supprimer`, { method: 'POST', headers: { origin: s.base } });
  assert.ok(s.db.prepare('SELECT 1 FROM leads WHERE id=?').get(leadA.id), 'la fiche de A existe toujours');
  // Page de RDV de B avec le lien d'un client de A : rien n'est pré-rempli
  r = await s.client().req(`/rdv/plomberie-martin?l=${leadA.token}`);
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.text, /Sophie|Secret|Uccle/);
  // Nouvelle demande de RDV : la page de remerciement montre la fiche de CE client
  const visitor = s.client();
  r = await visitor.req('/rdv/plomberie-martin', { method: 'POST', form: { first_name: 'Paul', phone: '0476 11 22 33', city: '1000', work_type: 'Fuite', consent: '1' }, ip: '10.5.0.9' });
  const tok = new URL(r.location, s.base).searchParams.get('l');
  assert.equal(s.db.prepare('SELECT first_name FROM leads WHERE token=?').get(tok).first_name, 'Paul');
  // Le compte administrateur n'est pas accessible à un artisan
  assert.equal((await cb.req('/admin')).status, 403);
  assert.equal((await cb.req('/admin/sauvegarde')).status, 403);
});

test('liens externes : agenda en ligne en https seulement ; notifications vers les vrais services seulement', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  const { pw } = await s.newArtisan('Chauffage Dubois', 'dubois@test.be');
  const c = s.client();
  await c.login('dubois@test.be', pw, '10.6.0.1');
  const settings = (await c.req('/app/reglages')).text;
  assert.match(settings, /name="booking_url"/);
  let r = await c.req('/app/reglages', { method: 'POST', form: { company_name: 'Chauffage Dubois', email: 'dubois@test.be', booking_url: 'javascript:alert(1)' }, headers: { origin: s.base } });
  assert.match(decodeURIComponent(r.location), /https:\/\//);
  s.db.prepare("UPDATE accounts SET booking_url='javascript:alert(1)' WHERE email='dubois@test.be'").run();
  r = await s.client().req('/rdv/chauffage-dubois');
  assert.equal(r.status, 200, 'pas de redirection vers un lien piégé');
  r = await c.req('/app/push/abonner', { method: 'POST', json: { endpoint: 'https://169.254.169.254/latest', keys: { p256dh: 'a', auth: 'b' } }, headers: { origin: s.base } });
  assert.equal(JSON.parse(r.text).ok, false);
  r = await c.req('/app/push/abonner', { method: 'POST', json: { endpoint: 'https://web.push.apple.com/QGxyz', keys: { p256dh: 'a', auth: 'b' } }, headers: { origin: s.base } });
  assert.equal(JSON.parse(r.text).ok, true);
});

test('sauvegarde : l\'administrateur télécharge une copie complète de la base', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.newArtisan('Chauffage Dubois', 'dubois@test.be');
  const r = await s.admin.req('/admin/sauvegarde');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /ouvrago-sauvegarde-.*\.db/);
  assert.equal(r.buf.subarray(0, 15).toString(), 'SQLite format 3');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('import : un faux fichier .xlsx « bombe » est refusé sans saturer la mémoire', () => {
  // ZIP minimal dont le contenu se décompresse en 100 Mo de zéros
  const big = zlib.deflateRawSync(Buffer.alloc(100 * 1024 * 1024));
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(big.length, 18); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(big.length, 20); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(0, 42);
  const cdOff = 30 + name.length + big.length;
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10); eocd.writeUInt32LE(46 + name.length, 12); eocd.writeUInt32LE(cdOff, 16);
  const file = Buffer.concat([local, name, big, central, name, eocd]);
  assert.throws(() => I.parseFile(file, 'bombe.xlsx'));
});
