// Devis faits dans un autre logiciel, bouton WhatsApp, démo au nom d'un prospect.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const U = require('../src/util');

async function boot() {
  process.env.ADMIN_EMAIL = 'admin@test.be';
  process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:');
  ensureAdmin(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (path, { method = 'GET', form, multipart, headers = {} } = {}) => {
    const h = { ...headers, cookie };
    let body;
    if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
    if (multipart) body = multipart;
    const r = await fetch(base + path, { method, body, headers: h, redirect: 'manual' });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, location: r.headers.get('location'), text: buf.toString('utf8'), buf, headers: r.headers };
  };
  return { db, server, req, resetCookie: () => { cookie = ''; } };
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

async function artisan(s) {
  await s.req('/connexion', { method: 'POST', form: { email: 'admin@test.be', password: 'admin-secret' } });
  const r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Rénov Alain', email: 'alain@test.be', phone: '0470 11 22 33', trade: 'renovation', google_review_url: 'https://g.page/r/test/review' } });
  const pw = (await s.req(r.location)).text.match(/mot de passe <b>([^<]+)<\/b>/)[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  s.resetCookie();
  await s.req('/connexion', { method: 'POST', form: { email: 'alain@test.be', password: pw } });
  return s.db.prepare("SELECT * FROM accounts WHERE email='alain@test.be'").get();
}

test('devis fait ailleurs : PDF joint, relances comptées depuis la date d\'envoi, page client', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  const a = await artisan(s);
  let r = await s.req('/app/devis-externe');
  assert.equal(r.status, 200);
  assert.match(r.text, /Trust Up/);
  // Devis envoyé il y a 5 jours : la relance J+2 est sautée, restent J+7 et J+14.
  const sent = new Date(Date.now() - 5 * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
  const fd = new FormData();
  for (const [k, v] of Object.entries({ first_name: 'Claire', last_name: 'Dubois', phone: '0475 12 34 56', email: 'claire@exemple.be', work_type: 'Salle de bain', quote_amount: '4 850,50', quote_ref: 'TU-2026-118', sent_on: sent, consent: '1', next: 'fiche' })) fd.append(k, v);
  fd.append('file', new Blob([PDF], { type: 'application/pdf' }), 'Devis TU-118.pdf');
  r = await s.req('/app/devis-externe', { method: 'POST', multipart: fd });
  assert.equal(r.status, 302, r.text);
  const l = s.db.prepare('SELECT * FROM leads WHERE account_id=?').get(a.id);
  assert.equal(l.status, 'devis_envoye');
  assert.equal(l.source, 'devis_externe');
  assert.equal(l.quote_amount, 4850.5);
  assert.equal(l.quote_ref, 'TU-2026-118');
  assert.ok(new Date(l.quote_sent_at) < new Date(Date.now() - 4 * 86400000));
  const kinds = s.db.prepare("SELECT DISTINCT kind FROM messages WHERE lead_id=? AND status='en_attente' AND kind LIKE 'relance%' ORDER BY kind").all(l.id).map((m) => m.kind);
  assert.deepEqual(kinds, ['relance_2', 'relance_3']);
  // Aucune relance n'est datée dans le passé (pas de rafale).
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND scheduled_at < ?").get(l.id, U.iso(new Date())).n, 0);
  // Fiche : fichier joint visible et téléchargeable par l'artisan.
  r = await s.req(`/app/demandes/${l.id}`);
  assert.match(r.text, /Devis TU-118\.pdf/);
  r = await s.req(`/app/demandes/${l.id}/fichier`);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  // Page du client (lien des relances) : bouton PDF, ouverture comptée.
  s.resetCookie();
  r = await s.req(`/c/${l.token}`);
  assert.match(r.text, /Voir le devis \(PDF\)/);
  assert.match(r.text, /4.850,50/);
  r = await s.req(`/c/${l.token}/devis`);
  assert.equal(r.status, 200);
  assert.ok(r.buf.subarray(0, 5).toString() === '%PDF-');
  assert.equal(s.db.prepare('SELECT quote_views FROM leads WHERE id=?').get(l.id).quote_views, 1);
});

test('devis fait ailleurs : refus des fichiers non PDF/photo et devis très ancien = une seule relance', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  const a = await artisan(s);
  let fd = new FormData();
  for (const [k, v] of Object.entries({ first_name: 'Paul', phone: '0476 00 11 22', quote_amount: '900' })) fd.append(k, v);
  fd.append('file', new Blob(['<script>alert(1)</script>'], { type: 'application/pdf' }), 'piege.pdf');
  let r = await s.req('/app/devis-externe', { method: 'POST', multipart: fd });
  assert.match(decodeURIComponent(r.location), /Format non reconnu/);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM leads WHERE account_id=?').get(a.id).n, 0);
  // Sans mobile ni e-mail : refusé.
  fd = new FormData(); fd.append('first_name', 'Paul'); fd.append('quote_amount', '900');
  r = await s.req('/app/devis-externe', { method: 'POST', multipart: fd });
  assert.match(decodeURIComponent(r.location), /mobile ou l'e-mail/);
  // Devis envoyé il y a 30 jours : toutes les dates sont passées, une seule relance part.
  const old = new Date(Date.now() - 30 * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
  fd = new FormData();
  for (const [k, v] of Object.entries({ first_name: 'Paul', phone: '0476 00 11 22', quote_amount: '900', sent_on: old })) fd.append(k, v);
  r = await s.req('/app/devis-externe', { method: 'POST', multipart: fd });
  const l = s.db.prepare('SELECT * FROM leads WHERE account_id=?').get(a.id);
  // (en journée, elle part tout de suite : on compte les relances programmées ou déjà parties, pas seulement « en attente »)
  const pending = s.db.prepare("SELECT kind FROM messages WHERE lead_id=? AND status<>'annule' AND kind LIKE 'relance%'").all(l.id);
  assert.deepEqual(pending.map((m) => m.kind), ['relance_1']);
  // Le formulaire de la fiche (devis déjà suivi) accepte aussi un fichier : une photo PNG.
  fd = new FormData(); fd.append('quote_amount', '950'); fd.append('file', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])]), 'photo.png');
  r = await s.req(`/app/demandes/${l.id}/devis-externe`, { method: 'POST', multipart: fd });
  assert.equal(r.status, 302);
  assert.equal(s.db.prepare('SELECT mime FROM quote_files WHERE lead_id=?').get(l.id).mime, 'image/png');
  assert.equal(s.db.prepare('SELECT quote_amount FROM leads WHERE id=?').get(l.id).quote_amount, 950);
  // Un autre artisan ne voit pas le fichier.
  s.resetCookie();
  r = await s.req(`/app/demandes/${l.id}/fichier`);
  assert.notEqual(r.headers.get('content-type'), 'image/png');
});

test('WhatsApp : devis, relance et avis ouvrent WhatsApp avec le message écrit et notent l\'envoi', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  const a = await artisan(s);
  await s.req('/app/demandes', { method: 'POST', form: { first_name: 'Nina', phone: '0477 22 33 44', email: 'nina@exemple.be', work_type: 'Cuisine', consent: '1' } });
  const l = s.db.prepare('SELECT * FROM leads WHERE account_id=?').get(a.id);
  await s.req(`/app/demandes/${l.id}/devis`, { method: 'POST', form: { desc: 'Pose cuisine', qty: '1', price: '3000', vat: '6', action: 'save' } });
  let r = await s.req(`/app/demandes/${l.id}`);
  assert.match(r.text, /Envoyer par WhatsApp/);
  assert.match(r.text, /href="https:\/\/wa\.me\/32477223344"/);
  r = await s.req(`/app/demandes/${l.id}/whatsapp`, { method: 'POST', form: { type: 'devis' } });
  assert.equal(r.status, 303);
  const u = new URL(r.location);
  assert.equal(u.host, 'wa.me');
  assert.equal(u.pathname, '/32477223344');
  assert.match(u.searchParams.get('text'), /Bonjour Nina, voici votre devis/);
  assert.match(u.searchParams.get('text'), new RegExp(`/c/${l.token}`));
  let fresh = s.db.prepare('SELECT * FROM leads WHERE id=?').get(l.id);
  assert.equal(fresh.status, 'devis_envoye');
  assert.ok(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status='en_attente'").get(l.id).n > 0);
  assert.ok(s.db.prepare("SELECT 1 FROM events WHERE lead_id=? AND detail LIKE '%par WhatsApp%'").get(l.id));
  // Relance manuelle : texte de la relance 1, la relance automatique des 2 prochains jours est annulée.
  r = await s.req(`/app/demandes/${l.id}/whatsapp`, { method: 'POST', form: { type: 'relance' } });
  assert.match(new URL(r.location).searchParams.get('text'), /Avez-vous pu regarder notre devis/);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind='relance_1' AND status='en_attente'").get(l.id).n, 0);
  // Avis Google après le chantier.
  await s.req(`/app/demandes/${l.id}/statut`, { method: 'POST', form: { status: 'termine' } });
  r = await s.req(`/app/demandes/${l.id}`);
  assert.match(r.text, /Demander par WhatsApp/);
  r = await s.req(`/app/demandes/${l.id}/whatsapp`, { method: 'POST', form: { type: 'avis' } });
  assert.match(new URL(r.location).searchParams.get('text'), new RegExp(`/avis/${l.token}`));
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind='avis' AND status='en_attente'").get(l.id).n, 0);
  // Pas de mobile : pas de bouton.
  await s.req('/app/demandes', { method: 'POST', form: { first_name: 'Fixe', phone: '02 512 34 56', consent: '1' } });
  const fixe = s.db.prepare("SELECT * FROM leads WHERE first_name='Fixe'").get();
  r = await s.req(`/app/demandes/${fixe.id}`);
  assert.doesNotMatch(r.text, /wa\.me/);
  // La politique de sécurité autorise la redirection vers WhatsApp.
  assert.match(r.headers.get('content-security-policy'), /form-action[^;]*https:\/\/wa\.me/);
});

test('démo au nom d\'un prospect : lien créé par l\'admin, page d\'accueil, compte à son nom, alerte', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  await s.req('/connexion', { method: 'POST', form: { email: 'admin@test.be', password: 'admin-secret' } });
  let r = await s.req('/admin/demos');
  assert.equal(r.status, 200);
  r = await s.req('/admin/demos', { method: 'POST', form: { company_name: 'Dalicia', owner_name: 'Alain Dehaemers', trade: 'renovation', city: 'Uccle', phone: '0485 20 03 93', note: 'Trust Up Pro' } });
  const token = new URL('http://x' + r.location).searchParams.get('lien');
  assert.ok(token);
  r = await s.req(r.location);
  assert.match(r.text, /Lien prêt pour <b>Dalicia<\/b>/);
  assert.match(r.text, new RegExp(`/demo/p/${token}`));
  s.resetCookie();
  // La page d'accueil (aperçu des liens WhatsApp/Gmail) ne crée rien.
  r = await s.req(`/demo/p/${token}`);
  assert.match(r.text, /Bonjour Alain, voici Dalicia avec Ouvrago/);
  assert.equal(s.db.prepare('SELECT opens FROM demo_links WHERE token=?').get(token).opens, 0);
  r = await s.req(`/demo/p/${token}`, { method: 'POST' });
  assert.equal(r.location, '/app');
  const link = s.db.prepare('SELECT * FROM demo_links WHERE token=?').get(token);
  assert.equal(link.opens, 1);
  const acc = s.db.prepare('SELECT * FROM accounts WHERE id=?').get(link.account_id);
  assert.equal(acc.company_name, 'Dalicia');
  assert.equal(acc.owner_name, 'Alain Dehaemers');
  assert.equal(acc.is_demo, 1);
  assert.equal(acc.trade, 'renovation');
  assert.match(acc.slug, /^dalicia-demo/);
  assert.match(acc.about, /Uccle/);
  // Les messages fictifs portent le nom du prospect.
  assert.ok(s.db.prepare("SELECT 1 FROM messages WHERE account_id=? AND body LIKE '%Dalicia%'").get(acc.id));
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE account_id=? AND body LIKE '%Dupont%'").get(acc.id).n, 0);
  r = await s.req('/app');
  assert.match(r.text, /Bienvenue Alain/);
  r = await s.req(`/s/${acc.slug}`);
  assert.match(r.text, /Dalicia/);
  // Romain est prévenu.
  const admin = s.db.prepare('SELECT * FROM accounts WHERE is_admin=1').get();
  assert.ok(s.db.prepare("SELECT 1 FROM messages WHERE account_id=? AND kind='notif' AND subject='Dalicia a ouvert sa démo'").get(admin.id));
  // Deuxième ouverture : même compte, pas de nouvelle alerte dans les 6 h.
  s.resetCookie();
  await s.req(`/demo/p/${token}`, { method: 'POST' });
  const l2 = s.db.prepare('SELECT * FROM demo_links WHERE token=?').get(token);
  assert.equal(l2.opens, 2);
  assert.equal(l2.account_id, link.account_id);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE account_id=? AND kind='notif' AND subject LIKE '%ouvert sa démo'").get(admin.id).n, 1);
  // Compte effacé (24 h) : recréé à l'ouverture suivante.
  s.db.prepare('DELETE FROM accounts WHERE id=?').run(link.account_id);
  await s.req(`/demo/p/${token}`, { method: 'POST' });
  assert.notEqual(s.db.prepare('SELECT account_id FROM demo_links WHERE token=?').get(token).account_id, link.account_id);
  // Lien inconnu.
  r = await s.req('/demo/p/inconnu');
  assert.equal(r.status, 404);
  // Un artisan ne peut pas créer de lien.
  s.resetCookie();
  r = await s.req('/admin/demos');
  assert.notEqual(r.status, 200);
});
