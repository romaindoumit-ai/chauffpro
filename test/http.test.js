// Tests « de bout en bout » : on lance vraiment le serveur et on ouvre les pages.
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
  // Petit client qui garde le cookie de session
  let cookie = '';
  const req = async (path, { method = 'GET', form, json, headers = {} } = {}) => {
    const h = { ...headers, cookie };
    let body;
    if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
    if (json) { body = JSON.stringify(json); h['content-type'] = 'application/json'; }
    const r = await fetch(base + path, { method, body, headers: h, redirect: 'manual' });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, location: r.headers.get('location'), text: await r.text(), headers: r.headers };
  };
  const login = (email, password) => req('/connexion', { method: 'POST', form: { email, password, remember: '1' } }); // case « Rester connecté » cochée, comme par défaut
  // Mot de passe provisoire affiché une seule fois sur /admin (jamais dans l'adresse)
  const pw = async (r) => { const m = (await req(r.location)).text.match(/mot de passe <b>([^<]+)<\/b>/); return m && m[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&'); };
  return { db, server, req, login, base, pw, resetCookie: () => { cookie = ''; } };
}

test('parcours complet : admin crée un artisan belge, un client remplit le formulaire', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  let r = await s.login('admin@test.be', 'admin-secret');
  assert.equal(r.location, '/admin');
  r = await s.req('/admin');
  assert.match(r.text, /Ajouter un artisan/);
  r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Dubois', email: 'dubois@test.be', phone: '0470 11 22 33', country: 'BE' } });
  const pw = await s.pw(r);
  assert.ok(pw);
  const acc = s.db.prepare("SELECT * FROM accounts WHERE email='dubois@test.be'").get();
  assert.equal(acc.country, 'BE');
  assert.equal(acc.phone, '+32470112233');

  s.resetCookie();
  r = await s.req('/f/chauffage-dubois');
  assert.equal(r.status, 200);
  assert.match(r.text, /0470 12 34 56/);
  r = await s.req('/f/chauffage-dubois', { method: 'POST', form: { work_type: 'Remplacement de chaudière', first_name: 'Lotte', phone: '0478 12 34 56', postal_code: '1050', consent: '1' } });
  assert.equal(r.status, 302);
  const lead = s.db.prepare('SELECT * FROM leads').get();
  assert.equal(lead.phone, '+32478123456');

  r = await s.req('/s/chauffage-dubois/confidentialite');
  assert.match(r.text, /Autorité de protection des données/);

  r = await s.login('dubois@test.be', pw);
  assert.equal(r.location, '/app');
  for (const p of ['/app', '/app/demandes', `/app/demandes/${lead.id}`, '/app/messages', '/app/rapport', '/app/integration', '/app/reglages']) {
    r = await s.req(p);
    assert.equal(r.status, 200, p);
  }
  assert.match((await s.req('/app/reglages')).text, /N° d'entreprise \(BCE\)/);
});

test('démo en ligne : un compte fictif par visiteur, rien de réel envoyé, effacé après 24 h', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  let r = await s.req('/demo');
  assert.match(r.text, /Ouvrir la démo/);
  r = await s.req('/demo', { method: 'POST' });
  assert.equal(r.location, '/app');
  r = await s.req('/app');
  assert.match(r.text, /Compte de démonstration/);
  assert.match(r.text, /Julie Lefèvre/);
  const a = s.db.prepare('SELECT * FROM accounts WHERE is_demo=1').get();
  assert.ok(s.db.prepare("SELECT COUNT(*) n FROM leads WHERE account_id=?").get(a.id).n >= 8);
  // Même avec une vraie clé Brevo, un compte démo n'envoie rien.
  process.env.BREVO_API_KEY = 'fausse-cle';
  try {
    const E = require('../src/engine');
    const lead = s.db.prepare("SELECT * FROM leads WHERE account_id=? AND status='nouveau'").get(a.id);
    const id = E.schedule(s.db, a, lead, 'confirmation', 'sms', new Date(), { respectWindow: false });
    await E.processDue(s.db);
    assert.equal(s.db.prepare('SELECT status FROM messages WHERE id=?').get(id).status, 'simule');
  } finally { delete process.env.BREVO_API_KEY; }
  // 2 jours plus tard, le compte a été effacé
  await require('../src/engine').processDue(s.db, new Date(Date.now() + 2 * 86400000));
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM accounts WHERE is_demo=1').get().n, 0);
  // Les démos n'apparaissent pas dans l'administration
  await s.login('admin@test.be', 'admin-secret');
  assert.doesNotMatch((await s.req('/admin')).text, /Dupont Chauffage/);
});

test("ancien client ajouté à la main -> rappel d'entretien ; il reprend RDV -> nouvelle fiche", async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  let r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Dubois', email: 'dubois@test.be', country: 'BE' } });
  const pw = await s.pw(r);
  await s.login('dubois@test.be', pw);
  r = await s.req('/app/demandes', { method: 'POST', form: { first_name: 'Jan', phone: '0478 11 22 33', work_type: 'Remplacement de chaudière', last_service: '2025-12-10', consent: '1' } });
  assert.match(decodeURIComponent(r.location), /rappel d'entretien est programmé/);
  const lead = s.db.prepare('SELECT * FROM leads').get();
  assert.equal(lead.status, 'termine');
  const m = s.db.prepare("SELECT * FROM messages WHERE kind='entretien'").get();
  assert.ok(m.scheduled_at >= '2026-12-10');
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE kind LIKE 'avis%'").get().n, 0);
  // Le client clique sur le lien du SMS et choisit un créneau
  s.resetCookie();
  r = await s.req(`/rdv/chauffage-dubois?l=${lead.token}`);
  assert.match(r.text, /value="Entretien ou dépannage chaudière" selected/);
  await s.req('/rdv/chauffage-dubois', { method: 'POST', form: { l: lead.token, work_type: 'Entretien ou dépannage chaudière', first_name: 'Jan', phone: '0478112233', city: '1000', day: 'lundi', slot: 'Matin (8h-12h)', consent: '1' } });
  const leads = s.db.prepare('SELECT * FROM leads ORDER BY id').all();
  assert.equal(leads.length, 2);
  assert.equal(leads[0].work_type, 'Remplacement de chaudière');
  assert.equal(leads[1].source, 'rdv');
});

test('appli installable + notification envoyée au téléphone à chaque nouvelle demande', async (t) => {
  const webpush = require('web-push');
  const sent = [];
  const orig = webpush.sendNotification;
  webpush.sendNotification = async (sub, payload) => { sent.push({ sub, payload: JSON.parse(payload) }); return {}; };
  t.after(() => { webpush.sendNotification = orig; });
  const s = await boot();
  t.after(() => s.server.close());
  assert.equal((await s.req('/manifest.webmanifest')).status, 200);
  assert.equal((await s.req('/sw.js')).status, 200);
  await s.login('admin@test.be', 'admin-secret');
  let r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Dubois', email: 'dubois@test.be', country: 'BE' } });
  await s.login('dubois@test.be', await s.pw(r));
  r = await s.req('/app/appli');
  assert.match(r.text, /Activer les notifications/);
  assert.match(r.text, /manifest\.webmanifest/);
  const key = (await s.req('/app/push/cle')).text;
  assert.ok(key.length > 60);
  assert.equal((await s.req('/app/push/cle')).text, key); // clé stable
  r = await s.req('/app/push/abonner', { method: 'POST', json: { endpoint: 'http://pas-https', keys: { p256dh: 'a', auth: 'b' } }, headers: { origin: s.base } });
  assert.equal(JSON.parse(r.text).ok, false);
  r = await s.req('/app/push/abonner', { method: 'POST', json: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'cle', auth: 'auth' } }, headers: { origin: s.base } });
  assert.equal(JSON.parse(r.text).ok, true);
  s.resetCookie();
  await s.req('/f/chauffage-dubois', { method: 'POST', form: { work_type: 'Remplacement de chaudière', first_name: 'Lotte', phone: '0478 12 34 56', postal_code: '1050', consent: '1' } });
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(sent.length, 1);
  assert.match(sent[0].payload.title, /Nouvelle demande : Lotte/);
  assert.match(sent[0].payload.url, /^\/app\/demandes\/\d+$/);
});

test('appli mobile : manifeste complet, service worker sans cache HTTP, page hors connexion, encart, session glissante, devis ouvert', async (t) => {
  const fs = require('node:fs'); const path = require('node:path');
  const webpush = require('web-push');
  const sent = [];
  const orig = webpush.sendNotification;
  webpush.sendNotification = async (sub, payload) => { sent.push(JSON.parse(payload)); return {}; };
  t.after(() => { webpush.sendNotification = orig; });
  const s = await boot();
  t.after(() => s.server.close());
  // Manifeste : tout ce qu'Android et iPhone demandent pour proposer l'installation.
  let r = await s.req('/manifest.webmanifest');
  assert.match(r.headers.get('content-type'), /manifest\+json/);
  const m = JSON.parse(r.text);
  assert.equal(m.display, 'standalone');
  assert.ok(m.id && m.start_url.startsWith('/app'));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  assert.ok(m.icons.some((i) => i.sizes === '192x192'));
  for (const f of [...m.icons, ...m.screenshots]) {
    const file = path.join(__dirname, '..', 'public', f.src);
    assert.ok(fs.existsSync(file), f.src);
    if (f.type === 'image/png') {
      const b = fs.readFileSync(file);
      assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, f.sizes, f.src);
    }
  }
  assert.ok(m.screenshots.some((x) => x.form_factor === 'narrow') && m.screenshots.some((x) => x.form_factor === 'wide'));
  r = await s.req('/sw.js');
  assert.equal(r.headers.get('cache-control'), 'no-cache');
  for (const f of r.text.match(/SHELL = (\[.*\])/)[1].match(/'[^']+'/g).map((x) => x.slice(1, -1))) assert.equal((await s.req(f)).status, 200, f);
  r = await s.req('/offline.html');
  assert.match(r.text, /Pas de connexion/);
  assert.match((await s.req('/connexion')).text, /serviceWorker\.register/);

  await s.login('admin@test.be', 'admin-secret');
  r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Plomberie Peeters', email: 'peeters@test.be', country: 'BE' } });
  await s.login('peeters@test.be', await s.pw(r));
  r = await s.req('/app');
  assert.match(r.text, /Pour bien démarrer/, 'compte neuf : le guide de démarrage propose déjà d\'installer l\'appli');
  await s.req('/app/demarrage/masquer', { method: 'POST', form: {} });
  r = await s.req('/app');
  assert.match(r.text, /id="pwa-nudge"/);
  assert.match(r.text, /viewport-fit=cover/);
  assert.match((await s.req('/app/appli')).text, /Sur l'écran d'accueil/);

  // Session glissante : proche de l'expiration, elle est prolongée d'un an (« Rester connecté »).
  const acc = s.db.prepare("SELECT * FROM accounts WHERE email='peeters@test.be'").get();
  const sess = s.db.prepare('SELECT * FROM sessions WHERE account_id=?').get(acc.id);
  s.db.prepare('UPDATE sessions SET expires_at=? WHERE id=?').run(U.iso(U.addDays(new Date(), 5)), sess.id);
  r = await s.req('/app');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie') || '', /Max-Age=31536000/);
  assert.ok(s.db.prepare('SELECT expires_at FROM sessions WHERE id=?').get(sess.id).expires_at > U.iso(U.addDays(new Date(), 364)));

  // Le client ouvre le devis pour la première fois : notification sur le téléphone (une seule fois).
  await s.req('/app/push/abonner', { method: 'POST', json: { endpoint: 'https://fcm.googleapis.com/fcm/send/xyz', keys: { p256dh: 'cle', auth: 'auth' } }, headers: { origin: s.base } });
  const E = require('../src/engine');
  const leadId = E.createLead(s.db, acc, { first_name: 'Sofie', last_name: 'Janssens', phone: '0478 22 33 44', work_type: 'Fuite' }, { notify: false, confirm: false }).id ?? s.db.prepare('SELECT id FROM leads WHERE account_id=?').get(acc.id).id;
  s.db.prepare("UPDATE leads SET quote_ref='D-2026-001', quote_amount=850, quote_sent_at=? WHERE id=?").run(U.iso(new Date()), leadId);
  sent.length = 0;
  E.quoteViewed(s.db, E.getLead(s.db, leadId));
  E.quoteViewed(s.db, E.getLead(s.db, leadId));
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(sent.length, 1);
  assert.match(sent[0].title, /Sofie Janssens vient d'ouvrir votre devis/);
  assert.equal(sent[0].url, `/app/demandes/${leadId}`);
});

test('le client réserve un créneau de visite dans le formulaire ; le créneau disparaît ; rappel la veille', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  let r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Dubois', email: 'dubois@test.be', country: 'BE' } });
  const pw = await s.pw(r);
  s.resetCookie();
  r = await s.req('/f/chauffage-dubois');
  assert.match(r.text, /Choisissez un créneau pour la visite/);
  const slots = [...r.text.matchAll(/name="visit" value="([^"]+)"/g)].map((m) => m[1]).filter(Boolean);
  assert.ok(slots.length >= 8, `${slots.length} créneaux`);
  const pick = slots[3];
  const form = { work_type: 'Remplacement de chaudière', first_name: 'Lotte', phone: '0478 12 34 56', email: 'lotte@x.be', postal_code: '1050', address: 'Louizalaan 10', consent: '1', visit: pick };
  r = await s.req('/f/chauffage-dubois', { method: 'POST', form });
  assert.equal(r.status, 302);
  const lead = s.db.prepare('SELECT * FROM leads').get();
  assert.equal(lead.status, 'rdv');
  assert.equal(lead.visit_at, pick);
  r = await s.req(r.location);
  assert.match(r.text, /Votre visite est réservée/);
  const m = s.db.prepare('SELECT kind, channel, body FROM messages WHERE lead_id=?').all(lead.id);
  assert.ok(m.some((x) => x.kind === 'visite' && x.channel === 'sms' && /passera chez vous/.test(x.body)));
  assert.ok(m.some((x) => x.kind === 'notif' && /Visite réservée/.test(x.body)));
  // Le créneau n'est plus proposé, et une 2e réservation du même créneau est refusée
  assert.doesNotMatch((await s.req('/f/chauffage-dubois')).text, new RegExp(`value="${pick}"`));
  r = await s.req('/f/chauffage-dubois', { method: 'POST', form: { ...form, first_name: 'Jan', phone: '0479 00 00 00' } });
  assert.equal(r.status, 400);
  assert.match(r.text, /vient d(&#39;|')être réservé/);
  // L'artisan voit la visite et peut la déplacer
  await s.login('dubois@test.be', pw);
  r = await s.req(`/app/demandes/${lead.id}`);
  assert.match(r.text, /calendar\.google\.com/);
  r = await s.req(`/app/demandes/${lead.id}/visite`, { method: 'POST', form: { visit: slots[6] } });
  assert.match(decodeURIComponent(r.location), /Visite enregistrée/);
  assert.equal(s.db.prepare('SELECT visit_at FROM leads').get().visit_at, slots[6]);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM messages WHERE kind='rappel_visite' AND status='en_attente'").get().n <= 2, true, 'un SMS et un e-mail au plus');
  assert.match((await s.req('/app')).text, /Prochaines visites/);
});

test("assistant IA : invisible sans clé, résumé et brouillons avec clé, limite par jour", async (t) => {
  const AI = require('../src/ai');
  const s = await boot();
  t.after(() => { s.server.close(); AI._client = null; });
  await s.login('admin@test.be', 'admin-secret');
  let r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Dubois', email: 'dubois@test.be', country: 'BE' } });
  const pw = await s.pw(r);
  s.resetCookie();
  await s.req('/f/chauffage-dubois', { method: 'POST', form: { work_type: 'Remplacement de chaudière', first_name: 'Lotte', phone: '0478 12 34 56', email: 'lotte@x.be', postal_code: '1050', consent: '1', message: 'Ma chaudière Vaillant fait du bruit' } });
  const lead = s.db.prepare('SELECT * FROM leads').get();
  await s.login('dubois@test.be', pw);
  r = await s.req(`/app/demandes/${lead.id}`);
  assert.doesNotMatch(r.text, /Assistant IA/); // pas de clé : rien ne s'affiche
  // Avec une clé (client simulé)
  const calls = [];
  AI._client = { beta: { messages: { create: async (p) => { calls.push(p); return { stop_reason: 'end_turn', content: [{ type: 'text', text: '• Remplacement de chaudière, normal\n• À vérifier : modèle exact' }] }; } } } };
  r = await s.req(`/app/demandes/${lead.id}`);
  assert.match(r.text, /Assistant IA/);
  await s.req(`/app/demandes/${lead.id}/ia/resume`, { method: 'POST', form: {} });
  assert.match(s.db.prepare('SELECT ai_summary FROM leads').get().ai_summary, /chaudière/);
  assert.equal(calls[0].model, 'claude-opus-5-5');
  assert.match(calls[0].messages[0].content, /Vaillant/);
  assert.match(calls[0].messages[0].content, /<client>/);
  await s.req(`/app/demandes/${lead.id}/ia/reponse`, { method: 'POST', form: { channel: 'sms', instruction: 'proposer jeudi matin' } });
  assert.match(calls[1].messages[0].content, /proposer jeudi matin/);
  r = await s.req('/app/avis-google', { method: 'POST', form: { stars: '2', review: 'Arrivé en retard' } });
  assert.match(r.text, /Réponse proposée/);
  assert.match(calls[2].messages[0].content, /2 étoile/);
  // Refus du modèle -> message clair, pas de plantage
  AI._client.beta.messages.create = async () => ({ stop_reason: 'refusal', content: [] });
  r = await s.req(`/app/demandes/${lead.id}/ia/resume`, { method: 'POST', form: {} });
  assert.match(decodeURIComponent(r.location), /err=L'assistant IA n'a pas pu/);
  // Limite quotidienne
  process.env.AI_DAILY_LIMIT = '4';
  try {
    r = await s.req(`/app/demandes/${lead.id}/ia/resume`, { method: 'POST', form: {} });
    assert.match(decodeURIComponent(r.location), /Limite de 4/);
  } finally { delete process.env.AI_DAILY_LIMIT; }
});

test('formulaire en néerlandais : page, données en français pour l\'artisan, messages au client en néerlandais', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Dubois', email: 'dubois@test.be', country: 'BE' } });
  s.resetCookie();
  let r = await s.req('/f/chauffage-dubois?lang=nl');
  assert.match(r.text, /<html lang="nl">/);
  assert.match(r.text, /Gratis offerte aanvragen/);
  assert.match(r.text, /Vervanging verwarmingsketel/);
  assert.match(r.text, /Kies een tijdslot/);
  // Détection automatique via la langue du téléphone
  r = await s.req('/f/chauffage-dubois', { headers: { 'accept-language': 'nl-BE,nl;q=0.9' } });
  assert.match(r.text, /Gratis offerte aanvragen/);
  assert.match((await s.req('/f/chauffage-dubois')).text, /Demande de devis gratuit/);
  // Erreur affichée en néerlandais
  r = await s.req('/f/chauffage-dubois', { method: 'POST', form: { lang: 'nl', work_type: 'Remplacement de chaudière', first_name: 'Jan', phone: '123', postal_code: '1000', consent: '1' } });
  assert.match(r.text, /telefoonnummer is onvolledig/);
  r = await s.req('/f/chauffage-dubois', { method: 'POST', form: { lang: 'nl', work_type: 'Remplacement de chaudière', housing: 'Maison', energy: 'Mazout / fioul', first_name: 'Jan', phone: '0478 12 34 56', email: 'jan@x.be', postal_code: '1000', consent: '1' } });
  assert.match(r.location, /lang=nl/);
  assert.match((await s.req(r.location)).text, /Aanvraag verstuurd/);
  const lead = s.db.prepare('SELECT * FROM leads').get();
  assert.equal(lead.lang, 'nl');
  assert.equal(lead.work_type, 'Remplacement de chaudière'); // l'artisan lit en français
  assert.match(lead.message, /Mazout/);
  const sms = s.db.prepare("SELECT body FROM messages WHERE kind='confirmation' AND channel='sms'").get().body;
  assert.match(sms, /^Beste Jan, Chauffage Dubois heeft uw aanvraag goed ontvangen \(Vervanging verwarmingsketel\)/);
  const mail = s.db.prepare("SELECT html FROM messages WHERE kind='confirmation' AND channel='email'").get().html;
  assert.match(mail, /Geen herinneringen meer ontvangen/);
  // Relance : boutons en néerlandais, page de réponse en néerlandais
  const E = require('../src/engine');
  const a = s.db.prepare('SELECT * FROM accounts WHERE slug=?').get('chauffage-dubois');
  E.setStatus(s.db, a, lead.id, 'devis_envoye', { quote_amount: 4500 });
  assert.match(s.db.prepare("SELECT html FROM messages WHERE kind='relance_1' AND channel='email'").get().html, /Ik aanvaard de offerte/);
  assert.match((await s.req(`/c/${lead.token}`)).text, /Uw offerte/);
  assert.match((await s.req('/s/chauffage-dubois/confidentialite?lang=nl')).text, /Gegevensbeschermingsautoriteit/);
  assert.match((await s.req('/s/chauffage-dubois?lang=nl')).text, /Onze diensten/);
});

test('inscription sans Stripe : compte « à valider », l\'admin valide', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  let r = await s.req('/inscription');
  assert.match(r.text, /Complet/);
  assert.match(r.text, /49 €/);
  assert.match(r.text, /1er mois et mise en place offerts/); // 5 premiers clients
  const form = { plan: 'complet', company_name: 'Thermo Plus', owner_name: 'Ali Ben', email: 'ali@thermo.be', phone: '0478 11 22 33', password: 'motdepasse1', cgv: '1', country: 'BE', siret: '0123.456.789' };
  r = await s.req('/inscription', { method: 'POST', form });
  assert.match(r.text, /\(BCE\) semble incorrect/); // 0123.456.789 : clé de contrôle fausse
  form.siret = 'BE 0123.456.749';
  r = await s.req('/inscription', { method: 'POST', form });
  assert.match(r.text, /Merci, c'est noté/);
  assert.equal(s.db.prepare("SELECT siret FROM accounts WHERE email='ali@thermo.be'").get().siret, '0123.456.749');
  const a = s.db.prepare("SELECT * FROM accounts WHERE email='ali@thermo.be'").get();
  assert.match(a.cgv_accepted, /version du /); // acceptation des conditions enregistrée
  assert.equal(a.active, 0); assert.equal(a.billing_status, 'a_valider'); assert.equal(a.plan, 'complet'); assert.equal(a.monthly_price, 49); assert.equal(a.setup_fee, 0); assert.equal(a.trial_days, 30); // offre Pionniers
  assert.ok(s.db.prepare("SELECT 1 FROM messages WHERE subject LIKE 'Nouvelle inscription%'").get());
  r = await s.login('ali@thermo.be', 'motdepasse1');
  assert.match(r.text, /nous vous appelons pour ouvrir votre compte/);
  assert.equal((await s.req('/inscription', { method: 'POST', form })).status, 400); // e-mail déjà pris
  await s.login('admin@test.be', 'admin-secret');
  assert.match((await s.req('/admin')).text, /Inscrit, à valider/);
  assert.match((await s.req('/admin/clients')).text, /À valider/);
  await s.req(`/admin/comptes/${a.id}/actif`, { method: 'POST', form: {} });
  r = await s.login('ali@thermo.be', 'motdepasse1');
  assert.equal(r.location, '/app');
});

test('inscription avec Stripe (mode test) : paiement, activation, impayé, résiliation', async (t) => {
  const Stripe = require('stripe');
  const B = require('../src/billing');
  const real = new Stripe('sk_test_fake');
  const created = [], customers = [], listed = [];
  const invoices = [
    { id: 'in_2', number: 'OUV-0002', amount_paid: 12900, created: 1767500000, status_transitions: { paid_at: 1767500000 }, customer_name: 'Thermo Plus', customer_email: 'ali@thermo.be', customer_tax_ids: [{ type: 'eu_vat', value: 'BE0123456749' }], invoice_pdf: 'https://pay.stripe.test/in_2/pdf' },
    { id: 'in_1', number: 'OUV-0001', amount_paid: 61900, created: 1767400000, status_transitions: { paid_at: 1767400000 }, customer_name: 'Thermo Plus', customer_email: 'ali@thermo.be', customer_tax_ids: [{ type: 'eu_vat', value: 'BE0123456749' }], invoice_pdf: 'https://pay.stripe.test/in_1/pdf' },
    { id: 'in_0', number: 'OUV-0000', amount_paid: 0, created: 1767300000, customer_name: 'Essai gratuit' },
  ];
  B._fetchPdf = async (inv) => Buffer.from(`%PDF-1.4 ${inv.number}`);
  B._stripe = {
    customers: { create: async (p) => { customers.push(p); return { id: 'cus_123' }; } },
    invoices: { list: async (p) => { listed.push(p); return { data: invoices, has_more: false }; } },
    checkout: { sessions: {
      create: async (p) => { created.push(p); return { url: 'https://checkout.stripe.test/c/pay/cs_test_123' }; },
      retrieve: async (id) => ({ id, status: 'complete', payment_status: 'paid', client_reference_id: String(created[0].client_reference_id), customer: 'cus_123', subscription: 'sub_123' }),
    } },
    webhooks: real.webhooks,
    billingPortal: { sessions: { create: async () => ({ url: 'https://billing.stripe.test/p/session' }) } },
  };
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  const s = await boot();
  process.env.INVOICE_ISSUER_BCE = '1012.345.678';
  process.env.PIONEER_PLACES = '0'; // offre Pionniers terminée : prix complet
  t.after(() => { s.server.close(); B._stripe = null; B._fetchPdf = null; delete process.env.STRIPE_WEBHOOK_SECRET; delete process.env.INVOICE_ISSUER_BCE; delete process.env.PIONEER_PLACES; });
  let r = await s.req('/inscription', { method: 'POST', form: { plan: 'complet', company_name: 'Thermo Plus', owner_name: 'Ali Ben', email: 'ali@thermo.be', phone: '0478 11 22 33', password: 'motdepasse1', cgv: '1', country: 'BE', siret: '0123456749' } });
  assert.equal(r.status, 303);
  assert.match(r.location, /checkout\.stripe\.test/);
  // Client Stripe créé avant le paiement : n° de TVA (pour Peppol), mention de franchise et BCE d'Ouvrago sur chaque facture
  assert.equal(customers.length, 1);
  assert.deepEqual(customers[0].tax_id_data, [{ type: 'eu_vat', value: 'BE0123456749' }]);
  assert.match(customers[0].invoice_settings.footer, /Régime particulier de franchise des petites entreprises/);
  assert.deepEqual(customers[0].invoice_settings.custom_fields, [{ name: "N° d'entreprise Ouvrago", value: '1012.345.678' }]);
  const p = created[0];
  assert.equal(p.mode, 'subscription');
  assert.equal(p.customer, 'cus_123'); assert.equal(p.customer_email, undefined); assert.equal(p.billing_address_collection, 'required');
  assert.deepEqual(p.line_items.map((l) => [l.price_data.unit_amount, !!l.price_data.recurring]), [[4900, true], [4500, false]]);
  let a = s.db.prepare("SELECT * FROM accounts WHERE email='ali@thermo.be'").get();
  assert.equal(a.active, 0);
  // Connexion avant d'avoir payé -> renvoyé vers le paiement
  r = await s.login('ali@thermo.be', 'motdepasse1');
  assert.match(r.location, /checkout\.stripe\.test/);
  assert.equal(customers.length, 1); // pas de second client Stripe en reprenant le paiement
  assert.equal(created[1].customer, 'cus_123');
  // Retour de Stripe
  r = await s.req('/inscription/merci?session_id=cs_test_123');
  assert.match(r.location, /^\/app\?ok=/);
  a = s.db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id);
  assert.equal(a.active, 1); assert.equal(a.billing_status, 'actif'); assert.equal(a.stripe_customer_id, 'cus_123');
  assert.match((await s.req('/app/abonnement')).text, /Complet/);
  assert.match((await s.req('/app/abonnement/portail', { method: 'POST', form: {}, headers: { origin: s.base } })).location, /billing\.stripe\.test/);
  // Webhooks signés
  const post = async (event, sig) => {
    const payload = JSON.stringify(event);
    const res = await fetch(s.base + '/webhooks/stripe', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sig || real.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' }) }, body: payload });
    return res.status;
  };
  assert.equal(await post({ type: 'invoice.payment_failed', data: { object: { subscription: 'sub_123', customer: 'cus_123' } } }, 't=1,v1=faux'), 400); // fausse signature
  assert.equal(await post({ type: 'invoice.payment_failed', data: { object: { subscription: 'sub_123', customer: 'cus_123' } } }), 200);
  assert.equal(s.db.prepare('SELECT billing_status FROM accounts WHERE id=?').get(a.id).billing_status, 'impaye');
  // Facture payée : copie envoyée à l'administrateur
  assert.equal(await post({ type: 'invoice.paid', data: { object: { subscription: 'sub_123', customer: 'cus_123', number: 'OUV-0002', amount_paid: 12900, invoice_pdf: 'https://pay.stripe.test/in_2/pdf' } } }), 200);
  const copy = s.db.prepare("SELECT * FROM messages WHERE subject LIKE 'Facture Ouvrago%' AND channel='email'").get();
  // Paiement Stripe enregistré une seule fois dans les revenus, même si Stripe renvoie l'événement
  await post({ type: 'invoice.paid', data: { object: { subscription: 'sub_123', customer: 'cus_123', number: 'OUV-0002', amount_paid: 12900, invoice_pdf: 'https://pay.stripe.test/in_2/pdf' } } });
  assert.deepEqual(s.db.prepare('SELECT amount_cents, method FROM payments WHERE account_id=?').all(a.id).map((x) => ({ ...x })), [{ amount_cents: 12900, method: 'stripe' }]);
  assert.ok(copy); assert.match(copy.subject, /OUV-0002 : Thermo Plus/); assert.match(copy.body, /129,00 €/); assert.match(copy.body, /in_2\/pdf/);
  assert.equal(s.db.prepare('SELECT billing_status FROM accounts WHERE id=?').get(a.id).billing_status, 'actif');
  await post({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_123', customer: 'cus_123', status: 'canceled' } } });
  a = s.db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id);
  assert.equal(a.active, 0); assert.equal(a.billing_status, 'resilie');
  // Dossier des factures (administration)
  s.resetCookie();
  assert.equal((await s.req('/admin/factures')).status, 302); // non connecté
  await s.login('admin@test.be', 'admin-secret');
  r = await s.req('/admin/factures?mois=2026-01');
  assert.equal(r.status, 200);
  assert.match(r.text, /OUV-0001/); assert.match(r.text, /OUV-0002/); assert.doesNotMatch(r.text, /OUV-0000/); // facture à 0 € ignorée
  assert.match(r.text, /748,00 €/);
  assert.equal(listed[0].status, 'paid'); assert.ok(listed[0].created.lt > listed[0].created.gte);
  r = await s.req('/admin/factures/csv?mois=2026-01');
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.match(r.text, /"OUV-0001";"2026-01-03";"Thermo Plus";"ali@thermo.be";"BE0123456749";"619,00";"Franchise \(0 %\)"/);
  r = await s.req('/admin/factures/zip?mois=2026-01');
  assert.equal(r.headers.get('content-type'), 'application/zip');
  assert.match(r.headers.get('content-disposition'), /factures-ouvrago-2026-01\.zip/);
  assert.ok(r.text.startsWith('PK')); assert.match(r.text, /OUV-0001_thermo-plus\.pdf/); assert.match(r.text, /%PDF-1\.4 OUV-0002/);
});

test('numéro d\'entreprise belge (BCE) et fichier ZIP', () => {
  const B = require('../src/billing');
  assert.equal(B.normalizeBce('BE 0123.456.749'), 'BE0123456749');
  assert.equal(B.normalizeBce('123456749'), 'BE0123456749'); // ancien format à 9 chiffres
  assert.equal(B.normalizeBce('0123.456.789'), null);
  assert.equal(B.normalizeBce('abc'), null);
  assert.equal(B.displayBce('BE0123456749'), '0123.456.749');
  const { zip, crc32 } = require('../src/zip');
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926); // valeur de référence
  const z = zip([{ name: 'a.pdf', data: Buffer.from('bonjour') }]);
  assert.equal(z.readUInt32LE(0), 0x04034b50); assert.equal(z.readUInt32LE(z.length - 22), 0x06054b50);
});

test('Ouvrago multi-métiers : un plombier a son propre formulaire, son mini-site et son délai d\'entretien', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  let r = await s.req('/admin/clients');
  assert.match(r.text, /<select name="trade">/);
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Plomberie Janssens', email: 'janssens@test.be', phone: '0470 99 88 77', country: 'BE', trade: 'plombier' } });
  const acc = s.db.prepare("SELECT * FROM accounts WHERE email='janssens@test.be'").get();
  assert.equal(acc.trade, 'plombier');
  assert.equal(require('../src/engine').settingsOf(acc).entretien.months, 24);

  s.resetCookie();
  r = await s.req('/f/plomberie-janssens');
  assert.match(r.text, /Débouchage/);
  assert.doesNotMatch(r.text, /chaudière|Chauffage actuel/);
  assert.match(r.text, /name="urgence"/);
  r = await s.req('/f/plomberie-janssens?lang=nl');
  assert.match(r.text, /Ontstopping/);
  r = await s.req('/f/plomberie-janssens', { method: 'POST', headers: { 'x-forwarded-for': '10.9.9.9' }, form: { work_type: 'Fuite d\'eau', urgence: 'Fuite en cours', first_name: 'An', phone: '0478 12 34 56', postal_code: '1090', consent: '1' } });
  assert.equal(r.status, 302);
  assert.match(s.db.prepare('SELECT message FROM leads').get().message, /Situation : Fuite en cours/);
  r = await s.req('/s/plomberie-janssens');
  assert.match(r.text, /Votre plombier/);
  assert.match(r.text, /Débouchage/);

  // Un ancien compte sans métier reste chauffagiste (ex-ChauffPro)
  assert.equal(require('../src/trades').tradeOf({}).label, 'Chauffagiste');
  // Un entrepreneur en rénovation n'a pas de rappel d'entretien par défaut
  assert.equal(require('../src/engine').settingsOf({ trade: 'renovation', settings: '{}' }).entretien.enabled, false);
});

test('démo par métier et inscription avec choix du métier', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  let r = await s.req('/demo');
  assert.match(r.text, /name="metier"/);
  r = await s.req('/demo', { method: 'POST', form: { metier: 'electricien' } });
  assert.equal(r.location, '/app');
  const demo = s.db.prepare('SELECT * FROM accounts WHERE is_demo=1').get();
  assert.equal(demo.trade, 'electricien');
  assert.equal(demo.company_name, 'Dupont Électricité');
  r = await s.req('/app/demandes');
  assert.match(r.text, /RGIE|Tableau électrique|Panneaux solaires/);
  assert.match(r.text, /Ouvrago/);

  s.resetCookie();
  r = await s.req('/inscription?metier=couvreur');
  assert.match(r.text, /<option value="couvreur" selected>/);
  r = await s.req('/inscription', { method: 'POST', form: { plan: 'complet', trade: 'couvreur', company_name: 'Toitures Leroy', owner_name: 'Paul Leroy', email: 'leroy@test.be', phone: '0471 22 33 44', country: 'BE', siret: '0456789034', password: 'motdepasse1', cgv: '1' } });
  assert.equal(s.db.prepare("SELECT trade FROM accounts WHERE email='leroy@test.be'").get().trade, 'couvreur');
});

test('devis fait dans l\'appli : lignes, TVA 6 %, envoi, ouverture et acceptation en un clic', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  let r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Plomberie Devis', email: 'devis@test.be', phone: '0470 55 44 33', country: 'BE', trade: 'plombier' } });
  const pw = await s.pw(r);
  s.resetCookie();
  await s.req('/f/plomberie-devis', { method: 'POST', headers: { 'x-forwarded-for': '10.9.9.10' }, form: { work_type: 'Débouchage', first_name: 'Eva', last_name: 'Claes', phone: '0478 22 33 44', email: 'eva@test.be', postal_code: '1050', city: 'Ixelles', consent: '1' } });
  const l = s.db.prepare('SELECT * FROM leads').get();
  await s.login('devis@test.be', pw);
  r = await s.req(`/app/demandes/${l.id}`);
  assert.match(r.text, /Préparer le devis/);
  r = await s.req(`/app/demandes/${l.id}/devis`);
  assert.match(r.text, /<option value="6" selected>6 %/);
  assert.match(r.text, /value="\d{4}-001"/);

  const body = new URLSearchParams();
  for (const [d, q, u, p] of [['Débouchage canalisation', '1', 'forfait', '180'], ['Caméra d\'inspection', '1,5', 'h', '90,50'], ['', '', '', '']]) { body.append('desc', d); body.append('qty', q); body.append('unit', u); body.append('price', p); }
  body.append('vat', '6'); body.append('valid', '30'); body.append('ref', '2026-001'); body.append('notes', 'Paiement à la fin du chantier.'); body.append('action', 'send');
  r = await s.req(`/app/demandes/${l.id}/devis`, { method: 'POST', form: body });
  assert.equal(r.status, 302);
  let lead = s.db.prepare('SELECT * FROM leads WHERE id=?').get(l.id);
  assert.equal(lead.status, 'devis_envoye');
  assert.equal(lead.quote_ref, '2026-001');
  assert.equal(lead.quote_vat, 6);
  // 180 + 1,5 × 90,50 = 315,75 HTVA ; TVA 6 % = 18,95 ; TVAC 334,70
  assert.equal(lead.quote_amount, 334.7);
  const msgs = s.db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind='devis'`).all(l.id);
  assert.equal(msgs.length, 2);
  assert.match(msgs.find((m) => m.channel === 'sms').body, new RegExp(`/c/${lead.token}`));
  assert.ok(s.db.prepare(`SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%'`).get(l.id).n >= 3);

  // L'artisan regarde son devis : ne compte pas comme une ouverture
  r = await s.req(`/c/${lead.token}`);
  assert.equal(s.db.prepare('SELECT quote_views FROM leads WHERE id=?').get(l.id).quote_views, 0);
  // Le client l'ouvre
  s.resetCookie();
  r = await s.req(`/c/${lead.token}`);
  assert.match(r.text, /Débouchage canalisation/);
  assert.match(r.text, /315,75/);
  assert.match(r.text, /334,70/);
  assert.match(r.text, /plus de 10 ans/);
  assert.match(r.text, /Paiement à la fin du chantier/);
  r = await s.req(`/c/${lead.token}?lang=nl`);
  assert.match(r.text, /Totaal incl. btw/);
  assert.equal(s.db.prepare('SELECT quote_views FROM leads WHERE id=?').get(l.id).quote_views, 2);
  r = await s.req(`/c/${lead.token}`, { method: 'POST', form: { choix: 'ok', v: s.db.prepare('SELECT id FROM quote_versions').get().id, nom: 'Eva Claes', accord: '1' } });
  lead = s.db.prepare('SELECT * FROM leads WHERE id=?').get(l.id);
  assert.equal(lead.status, 'accepte');
  assert.equal(s.db.prepare(`SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status='en_attente'`).get(l.id).n, 0);
});

test('agenda : visite et chantier planifié ; pack chauffagiste : appareil, entretien, attestation et rappel', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  let r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Agenda', email: 'agenda@test.be', phone: '0470 66 55 44', country: 'BE', trade: 'chauffagiste' } });
  const pw = await s.pw(r);
  s.resetCookie();
  await s.login('agenda@test.be', pw);
  r = await s.req('/app/demandes', { method: 'POST', form: { first_name: 'Luc', last_name: 'Martens', phone: '0478 98 76 54', email: 'luc@test.be', work_type: 'Remplacement de chaudière', consent: '1', quote_amount: '5200' } });
  const l = s.db.prepare("SELECT * FROM leads WHERE last_name='Martens'").get();
  assert.equal(l.status, 'devis_envoye');

  // Chantier dans 3 jours, 2 jours de travaux
  const d = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  r = await s.req(`/app/demandes/${l.id}/chantier`, { method: 'POST', form: { date: d, hour: '8', days: '2' } });
  let lead = s.db.prepare('SELECT * FROM leads WHERE id=?').get(l.id);
  assert.ok(lead.job_at);
  assert.equal(lead.job_days, 2);
  assert.equal(lead.status, 'accepte');
  assert.equal(s.db.prepare(`SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status='en_attente'`).get(l.id).n, 0);
  assert.equal(s.db.prepare(`SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind='intervention'`).get(l.id).n, 2);
  assert.match(s.db.prepare(`SELECT body FROM messages WHERE lead_id=? AND kind='intervention' AND channel='sms'`).get(l.id).body, /à 8h \(2 jours\)/);
  r = await s.req('/app/agenda');
  assert.match(r.text, /Chantier · Luc Martens/);
  assert.match(r.text, /Jour 2\/2/);

  // Pack chauffagiste
  r = await s.req(`/app/demandes/${l.id}`);
  assert.match(r.text, /Appareils et entretiens/);
  await s.req(`/app/demandes/${l.id}/appareils`, { method: 'POST', form: { kind: 'Chaudière', fuel: 'Gaz naturel', brand: 'Vaillant', model: 'ecoTEC plus', power_kw: '24', installed_year: '2019' } });
  const eq = s.db.prepare('SELECT * FROM equipments').get();
  assert.equal(eq.brand, 'Vaillant');
  r = await s.req(`/app/demandes/${l.id}/entretien?appareil=${eq.id}`);
  assert.match(r.text, /Mesures de combustion/);
  const next = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  r = await s.req(`/app/demandes/${l.id}/entretien?appareil=${eq.id}`, { method: 'POST', form: { done_on: new Date().toISOString().slice(0, 10), technician: 'Marc', works: 'Nettoyage', co_ppm: '12', efficiency: '97,5', result: 'conforme', next_on: next, send: '1' } });
  const m = s.db.prepare('SELECT * FROM maintenances').get();
  assert.equal(m.efficiency, 97.5);
  assert.match(m.ref, /^E\d{4}-001$/);
  const rem = s.db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind='entretien' AND status='en_attente'`).all(l.id);
  assert.ok(rem.length >= 1);
  assert.equal(rem[0].scheduled_at.slice(0, 10), next);
  const att = s.db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind='attestation'`).get(l.id);
  assert.ok(att.html.includes(`/attestation/${m.token}`));
  s.resetCookie();
  r = await s.req(`/attestation/${m.token}`);
  assert.match(r.text, /Attestation d&#39;entretien|Attestation d'entretien/);
  assert.match(r.text, /Vaillant ecoTEC plus/);
  assert.match(r.text, /97,5 %/);

  // Pas de pack chauffage pour un plombier
  assert.equal(require('../src/routes/chauffage').enabled({ trade: 'plombier' }), false);
});

test('électroménager et déménagement : formulaire, TVA 21 % par défaut, démo ; prestations personnalisées pour plusieurs métiers', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Fix Ménager', email: 'fix@test.be', phone: '0470 99 88 77', country: 'BE', trade: 'electromenager' } });
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Move It', email: 'move@test.be', phone: '0470 99 88 76', country: 'BE', trade: 'demenageur' } });
  const fix = s.db.prepare("SELECT * FROM accounts WHERE email='fix@test.be'").get();
  assert.equal(fix.trade, 'electromenager');
  assert.equal(require('../src/quotes').defaultRate(fix), 21);
  assert.equal(require('../src/engine').settingsOf(fix).entretien.enabled, false);
  s.resetCookie();
  let r = await s.req('/f/fix-menager');
  assert.match(r.text, /Lave-linge/); assert.doesNotMatch(r.text, /chaudière/);
  r = await s.req('/f/move-it');
  assert.match(r.text, /Déménagement complet/); assert.match(r.text, /Étage sans ascenseur/);
  r = await s.req('/s/move-it');
  assert.match(r.text, /Votre déménageur/);
  // Démo des deux nouveaux métiers
  for (const m of ['electromenager', 'demenageur']) {
    s.resetCookie();
    r = await s.req('/demo', { method: 'POST', form: { metier: m }, headers: { 'x-forwarded-for': `10.7.7.${m.length}` } });
    assert.equal(r.status, 302);
    assert.equal((await s.req('/app')).status, 200);
  }
  // Un artisan qui fait les deux : il saisit ses propres choix dans Réglages
  s.resetCookie();
  await s.login('admin@test.be', 'admin-secret');
  const pw = await s.pw(await s.req('/admin/comptes/' + fix.id + '/mot-de-passe', { method: 'POST', form: {} }));
  s.resetCookie();
  await s.login('fix@test.be', pw);
  r = await s.req('/app/reglages/site');
  assert.match(r.text, /name="work_types"/);
  r = await s.req('/app/reglages/site', { method: 'POST', form: { work_types: 'Réparation lave-linge\nDéménagement\n\nTransport de meubles' } });
  assert.equal(r.status, 302);
  s.resetCookie();
  r = await s.req('/f/fix-menager');
  assert.match(r.text, /Réparation lave-linge/); assert.match(r.text, /Transport de meubles/); assert.match(r.text, /Autre demande/);
  assert.doesNotMatch(r.text, /Lave-vaisselle/);
});

test('Stripe : mise en place offerte (0 €), compte validé à la main qui passe ensuite au paiement par carte', async (t) => {
  const Stripe = require('stripe');
  const B = require('../src/billing');
  const created = [];
  B._stripe = {
    customers: { create: async () => ({ id: 'cus_9' }) },
    checkout: { sessions: { create: async (p) => { if (p.customer === 'cus_test_ancien') throw Object.assign(new Error('No such customer'), { code: 'resource_missing', param: 'customer' }); created.push(p); return { url: 'https://checkout.stripe.test/c/pay/cs_test_9' }; },
      retrieve: async (id) => ({ id, status: 'complete', payment_status: 'paid', client_reference_id: String(created[created.length - 1].client_reference_id), customer: 'cus_9', subscription: 'sub_9' }) } },
    webhooks: new Stripe('sk_test_fake').webhooks,
  };
  const s = await boot();
  t.after(() => { s.server.close(); B._stripe = null; });
  // Artisan créé par l'admin avant Stripe (paiement « manuel »), mise en place offerte
  await s.login('admin@test.be', 'admin-secret');
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Premier Client', email: 'premier@test.be', phone: '0470 11 11 11', country: 'BE', plan: 'complet', trade: 'electromenager' } });
  const a = s.db.prepare("SELECT * FROM accounts WHERE email='premier@test.be'").get();
  assert.equal(a.setup_fee, 0);
  let r = await s.req(`/admin/comptes/${a.id}/tarif`, { method: 'POST', form: { monthly_price: '79', setup_fee: '0' } });
  assert.match(decodeURIComponent(r.location), /Prix enregistrés/);
  assert.equal(s.db.prepare('SELECT setup_fee FROM accounts WHERE id=?').get(a.id).setup_fee, 0);
  // L'artisan se connecte et active le paiement par carte
  const pw = await s.pw(await s.req('/admin/comptes/' + a.id + '/mot-de-passe', { method: 'POST', form: {} }));
  s.resetCookie();
  await s.login('premier@test.be', pw);
  r = await s.req('/app/abonnement');
  assert.match(r.text, /Activer le paiement mensuel/); assert.doesNotMatch(r.text, /mise en place \(une fois\)/);
  s.db.prepare("UPDATE accounts SET stripe_customer_id='cus_test_ancien' WHERE id=?").run(a.id); // client créé en mode test, clés réelles depuis
  r = await s.req('/app/abonnement/activer', { method: 'POST', form: {}, headers: { origin: s.base } });
  assert.equal(created[0].customer, 'cus_9'); // client Stripe recréé automatiquement
  assert.match(r.location, /checkout\.stripe\.test/);
  assert.deepEqual(created[0].line_items.map((l) => [l.price_data.unit_amount, !!l.price_data.recurring]), [[7900, true]]); // pas de ligne « mise en place »
  r = await s.req('/inscription/merci?session_id=cs_test_9');
  const after = s.db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id);
  assert.equal(after.billing_status, 'actif'); assert.equal(after.stripe_subscription_id, 'sub_9');
  r = await s.req('/app/abonnement');
  assert.doesNotMatch(r.text, /Activer le paiement/);
});

test('tous les métiers : formulaire, mini-site et démo fonctionnent ; adresse du mini-site modifiable avec vérification', async (t) => {
  const TR = require('../src/trades');
  const s = await boot();
  t.after(() => s.server.close());
  const keys = Object.keys(TR.TRADES);
  assert.ok(keys.length >= 25);
  for (const k of keys) {
    const T = TR.TRADES[k];
    assert.ok(T.work.length >= 5 && T.site.fr && T.site.nl && T.services, k);
    assert.ok(T.work.every(([fr, nl]) => fr && nl), k);
    const a = await require('../src/demo').createDemoAccount(s.db, k);
    assert.equal(a.trade, k);
    s.db.prepare('UPDATE accounts SET is_demo=0 WHERE id=?').run(a.id); // le mini-site d'une démo est aussi public, on vérifie comme un vrai compte
    s.resetCookie();
    let r = await s.req('/f/' + a.slug);
    assert.equal(r.status, 200, k); assert.ok(r.text.includes(U.esc(T.work[0][0])), k);
    r = await s.req('/s/' + a.slug);
    assert.equal(r.status, 200, k); assert.ok(r.text.includes(U.esc(T.site.fr[0])), k);
    r = await s.req('/s/' + a.slug + '?lang=nl');
    assert.equal(r.status, 200, k);
    assert.ok(s.db.prepare("SELECT COUNT(*) n FROM leads WHERE account_id=? AND quote_lines IS NOT NULL").get(a.id).n > 5, k);
  }
  // Adresse du mini-site
  s.resetCookie();
  await s.login('admin@test.be', 'admin-secret');
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Karim Services', email: 'karim@test.be', country: 'BE', trade: 'electromenager' } });
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Pris Déjà', email: 'pris@test.be', country: 'BE', trade: 'plombier' } });
  const a = s.db.prepare("SELECT * FROM accounts WHERE email='karim@test.be'").get();
  const pw = await s.pw(await s.req('/admin/comptes/' + a.id + '/mot-de-passe', { method: 'POST', form: {} }));
  s.resetCookie();
  await s.login('karim@test.be', pw);
  // Électroménager : le créneau proposé est l'intervention elle-même
  assert.match((await s.req('/f/karim-services')).text, /créneau pour l(&#39;|')intervention/);
  let r = await s.req('/app/reglages/site');
  assert.match(r.text, /name="slug" value="karim-services"/);
  assert.match((await s.req('/app')).text, /Votre mini-site est en ligne/);
  assert.deepEqual(JSON.parse((await s.req('/app/adresse-dispo?v=Pris%20D%C3%A9j%C3%A0')).text).ok, false);
  assert.deepEqual(JSON.parse((await s.req('/app/adresse-dispo?v=admin')).text).ok, false);
  const ok = JSON.parse((await s.req('/app/adresse-dispo?v=Karim%20D%C3%A9pannage')).text);
  assert.equal(ok.ok, true); assert.equal(ok.slug, 'karim-depannage');
  r = await s.req('/app/reglages/site', { method: 'POST', form: { slug: 'pris-deja', about: 'Texte à garder' } });
  assert.equal(r.status, 400);
  assert.match(r.text, /déjà prise/); assert.match(r.text, /Texte à garder/, 'la saisie est gardée');
  r = await s.req('/app/reglages/site', { method: 'POST', form: { slug: 'Karim Dépannage' } });
  assert.match(decodeURIComponent(r.location), /karim-depannage/);
  s.resetCookie();
  assert.equal((await s.req('/s/karim-depannage')).status, 200);
  assert.equal((await s.req('/f/karim-services')).status, 404);
});

test('plusieurs métiers : électroménager + déménagement dans le formulaire, le mini-site et l\'inscription', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  // Inscription avec un 2e métier
  let r = await s.req('/inscription');
  assert.match(r.text, /name="trade2"/);
  r = await s.req('/inscription', { method: 'POST', headers: { 'x-forwarded-for': '10.5.5.5' }, form: { plan: 'complet', company_name: 'Karim Multi', owner_name: 'Karim', email: 'multi@test.be', phone: '0478 11 22 44', password: 'motdepasse1', cgv: '1', country: 'BE', siret: '0403170701', trade: 'electromenager', trade2: 'demenageur' } });
  assert.equal(r.status, 200);
  let a = s.db.prepare("SELECT * FROM accounts WHERE email='multi@test.be'").get();
  assert.equal(a.trade, 'electromenager'); assert.equal(a.trades_extra, 'demenageur');
  s.db.prepare('UPDATE accounts SET active=1 WHERE id=?').run(a.id);
  r = await s.req('/f/karim-multi');
  assert.match(r.text, /Lave-linge/); assert.match(r.text, /Déménagement complet/);
  assert.equal((r.text.match(/>Autre demande</g) || []).length, 1);
  r = await s.req('/s/karim-multi');
  assert.match(r.text, /Technicien électroménager \+ Déménageur/);
  assert.match(r.text, /Réparation de lave-linge/); assert.match(r.text, /Monte-meubles/);
  // Réglages : on change les autres métiers (le métier principal n'est jamais compté deux fois, 3 maximum)
  await s.login('multi@test.be', 'motdepasse1');
  r = await s.req('/app/reglages');
  assert.match(r.text, /name="trades_extra" value="demenageur" checked/);
  await s.req('/app/reglages', { method: 'POST', form: { company_name: 'Karim Multi', email: 'multi@test.be', trade: 'electromenager', trades_extra_sent: '1', trades_extra: ['electromenager', 'demenageur', 'nettoyage', 'vitrier', 'serrurier'] } });
  a = s.db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id);
  assert.equal(a.trades_extra, 'demenageur,nettoyage,vitrier');
  assert.match((await s.req('/app')).text, /Technicien électroménager \+ Déménageur \+ Nettoyage \+ Vitrier/);
  await s.req('/app/reglages', { method: 'POST', form: { company_name: 'Karim Multi', email: 'multi@test.be', trade: 'electromenager', trades_extra_sent: '1' } });
  assert.equal(s.db.prepare('SELECT trades_extra FROM accounts WHERE id=?').get(a.id).trades_extra, '');
});

test('clé Brevo copiée « emballée » (base64 JSON) : elle est déballée', () => {
  const P = require('../src/providers');
  const old = process.env.BREVO_API_KEY;
  try {
    process.env.BREVO_API_KEY = Buffer.from(JSON.stringify({ api_key: 'xkeysib-abc-123' })).toString('base64');
    assert.strictEqual(P.brevoKey(), 'xkeysib-abc-123');
    process.env.BREVO_API_KEY = ' "xkeysib-def" ';
    assert.strictEqual(P.brevoKey(), 'xkeysib-def');
  } finally { if (old === undefined) delete process.env.BREVO_API_KEY; else process.env.BREVO_API_KEY = old; }
});

test('pages légales : appli, liens en pied de page, case des conditions, copie du site à jour', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  for (const [path, title] of [['/mentions-legales', 'Mentions légales'], ['/confidentialite', 'Politique de confidentialité'], ['/conditions-generales', "Conditions générales d'abonnement"]]) {
    const r = await s.req(path);
    assert.equal(r.status, 200);
    assert.ok(r.text.includes(title.replace("'", '&#39;')) || r.text.includes(title), path);
    assert.match(r.text, /contact@ouvrago\.be/);
  }
  assert.match((await s.req('/mentions-legales')).text, /Render Services/);
  assert.match((await s.req('/confidentialite')).text, /Brevo[\s\S]*Stripe[\s\S]*Billit/);
  assert.match((await s.req('/conditions-generales')).text, /suspendre le compte/);
  // Pied de page sur les pages d'Ouvrago, case obligatoire avec lien à l'inscription
  assert.match((await s.req('/connexion')).text, /href="\/mentions-legales"/);
  const ins = (await s.req('/inscription')).text;
  assert.match(ins, /name="cgv" value="1" required/);
  assert.match(ins, /href="\/conditions-generales"/);
  const form = { plan: 'complet', company_name: 'Sans CG', owner_name: 'X', email: 'sanscg@test.be', phone: '0478 11 22 55', password: 'motdepasse1', country: 'BE', siret: '0403170701' };
  assert.match((await s.req('/inscription', { method: 'POST', form })).text, /accepter les conditions/);
  // Les pages du site vitrine sont générées depuis src/legal.js : elles doivent être à jour.
  const fs = require('node:fs'); const path = require('node:path'); const L = require('../src/legal');
  for (const slug of Object.keys(L.PAGES)) {
    const file = fs.readFileSync(path.join(__dirname, '..', 'site', `${slug}.html`), 'utf8');
    assert.ok(file.includes(L.render(slug, 'site').html), `site/${slug}.html pas à jour : lancez npm run pages-legales`);
  }
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'site', 'index.html'), 'utf8'), /href="mentions-legales\.html"/);
});

test('connexion : « Rester connecté » = 1 an prolongé à chaque visite, sinon cookie de navigateur', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Long', email: 'long@test.be', country: 'BE' } });
  const a = s.db.prepare("SELECT * FROM accounts WHERE email='long@test.be'").get();
  s.db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(U.hashPassword('motdepasse1'), a.id);
  s.resetCookie();
  // Case cochée (par défaut sur la page) : cookie d'un an
  assert.match((await s.req('/connexion')).text, /name="remember" value="1" checked/);
  let r = await s.req('/connexion', { method: 'POST', form: { email: 'long@test.be', password: 'motdepasse1', remember: '1' } });
  assert.match(r.headers.get('set-cookie'), /Max-Age=31536000/);
  let sess = s.db.prepare('SELECT * FROM sessions WHERE account_id=? AND admin_id IS NULL').get(a.id);
  assert.equal(sess.days, 365);
  // 200 jours plus tard (session à moitié écoulée), une visite la prolonge d'un an
  s.db.prepare('UPDATE sessions SET expires_at=? WHERE id=?').run(U.iso(U.addDays(new Date(), 165)), sess.id);
  r = await s.req('/app');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie') || '', /Max-Age=31536000/);
  sess = s.db.prepare('SELECT * FROM sessions WHERE id=?').get(sess.id);
  assert.ok(new Date(sess.expires_at) > U.addDays(new Date(), 364));
  assert.ok(s.db.prepare('SELECT last_seen_at FROM accounts WHERE id=?').get(a.id).last_seen_at);
  // Case décochée : cookie sans durée (effacé à la fermeture du navigateur), 24 h au plus
  s.resetCookie();
  r = await s.req('/connexion', { method: 'POST', form: { email: 'long@test.be', password: 'motdepasse1' } });
  assert.doesNotMatch(r.headers.get('set-cookie'), /Max-Age/);
  assert.equal(s.db.prepare('SELECT days FROM sessions WHERE account_id=? ORDER BY rowid DESC').get(a.id).days, 1);
});

test('tableau de bord propriétaire : clients, prix spécial hors Stripe, paiements et revenus', async (t) => {
  const s = await boot(); t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Premier Client', email: 'premier@test.be', country: 'BE', plan: 'complet', monthly_price: '49', setup_fee: '80' } });
  const a = s.db.prepare("SELECT * FROM accounts WHERE email='premier@test.be'").get();
  assert.equal(a.monthly_price, 49); assert.equal(a.setup_fee, 80); assert.ok(a.activated_at);
  let r = await s.req('/admin');
  assert.match(r.text, /Premier Client/);
  const list = (await s.req('/admin/clients')).text; assert.match(list, /Prix spécial/); assert.match(list, /Hors Stripe/);
  assert.match(r.text, /49 €/); // revenu mensuel récurrent
  assert.match(r.text, /abonnement à encaisser/); // rien payé encore
  // Paiements reçus par virement : mise en place + 1 mois
  r = await s.req(`/admin/comptes/${a.id}/paiements`, { method: 'POST', form: { paid_on: new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' }), amount: '80', kind: 'mise_en_place', method: 'virement' } });
  assert.match(r.location, /ok=/);
  await s.req(`/admin/comptes/${a.id}/paiements`, { method: 'POST', form: { amount: '49', kind: 'abonnement', months: '1', method: 'virement' } });
  await s.req(`/admin/comptes/${a.id}/paiements`, { method: 'POST', form: { amount: '-5', kind: 'autre' } }); // refusé
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM payments WHERE account_id=?').get(a.id).n, 2);
  r = await s.req('/admin');
  assert.match(r.text, /129\s€/); // encaissé (80 € + 49 €, espace insécable)
  assert.doesNotMatch(r.text, /abonnement à encaisser/);
  r = await s.req(`/admin/comptes/${a.id}`);
  assert.match(r.text, /Payé jusqu/); assert.match(r.text, /Mise en place/); assert.match(r.text, /Virement/);
  // Notes, prix, suspension depuis la fiche
  await s.req(`/admin/comptes/${a.id}/notes`, { method: 'POST', form: { admin_notes: 'Accord : 80 € + 49 €/mois' } });
  assert.match((await s.req(`/admin/comptes/${a.id}`)).text, /Accord : 80 €/);
  r = await s.req(`/admin/comptes/${a.id}/actif`, { method: 'POST', form: { back: `/admin/comptes/${a.id}` } });
  assert.match(r.location, new RegExp(`^/admin/comptes/${a.id}\\?ok=`));
  assert.equal((await s.req('/admin?f=suspendus')).location, '/admin/clients?f=suspendus'); // ancienne adresse
  r = await s.req('/admin/clients?f=suspendus');
  assert.match(r.text, /Premier Client/);
  assert.doesNotMatch((await s.req('/admin/clients?f=actifs')).text, /Premier Client<\/b>/);
  // Suppression d'un paiement saisi à la main
  const pid = s.db.prepare('SELECT id FROM payments WHERE account_id=? ORDER BY id LIMIT 1').get(a.id).id;
  await s.req(`/admin/comptes/${a.id}/paiements/${pid}/supprimer`, { method: 'POST', form: {} });
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM payments WHERE account_id=?').get(a.id).n, 1);
  // Un artisan n'a pas accès au tableau de bord
  s.db.prepare('UPDATE accounts SET active=1, password_hash=? WHERE id=?').run(U.hashPassword('motdepasse1'), a.id);
  s.resetCookie(); await s.login('premier@test.be', 'motdepasse1');
  assert.equal((await s.req('/admin')).status, 403);
  assert.equal((await s.req(`/admin/comptes/${a.id}`)).status, 403);
});

test("avis Google : lien vérifié dans les réglages, carte sur la fiche, envoi à la main", async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  let r = await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Plomberie Avis', email: 'avis@test.be', country: 'BE' } });
  const pw = await s.pw(r);
  await s.login('avis@test.be', pw);
  r = await s.req('/app/reglages');
  assert.match(r.text, /Demander des avis/);
  r = await s.req('/app/reglages', { method: 'POST', form: { company_name: 'Plomberie Avis', email: 'avis@test.be', google_review_url: 'mon avis' } });
  assert.equal(r.status, 400);
  assert.match(r.text, /doit commencer par https/);
  r = await s.req('/app/reglages', { method: 'POST', form: { company_name: 'Plomberie Avis', email: 'avis@test.be', google_review_url: 'https://g.page/r/abc/review' } });
  assert.match(decodeURIComponent(r.location), /Réglages enregistrés/);
  r = await s.req('/app/reglages/avis-test', { method: 'POST', form: {} });
  assert.match(decodeURIComponent(r.location), /Exemple envoyé à avis@test.be/);

  r = await s.req('/app/demandes', { method: 'POST', form: { first_name: 'Inès', email: 'ines@test.be', work_type: 'Fuite', consent: '1' } });
  const lead = s.db.prepare("SELECT * FROM leads WHERE email='ines@test.be'").get();
  r = await s.req(`/app/demandes/${lead.id}/statut`, { method: 'POST', form: { status: 'termine' } });
  assert.match(decodeURIComponent(r.location), /la demande d'avis Google part par e-mail/);
  r = await s.req(`/app/demandes/${lead.id}`);
  assert.match(r.text, /Demande programmée/);
  r = await s.req(`/app/demandes/${lead.id}/avis`, { method: 'POST', form: {} });
  assert.match(decodeURIComponent(r.location), /Demande d'avis Google envoyée|envoi prévu le/);
  s.resetCookie();
  r = await s.req(`/avis/${lead.token}`);
  assert.equal(r.location, 'https://g.page/r/abc/review');
});

test('référencement : mini-site prêt pour Google, « Propulsé par Ouvrago », démos et pages privées cachées', async (t) => {
  const s = await boot();
  t.after(() => s.server.close());
  await s.login('admin@test.be', 'admin-secret');
  await s.req('/admin/comptes', { method: 'POST', form: { company_name: 'Plomberie </script> Martin', email: 'martin@test.be', phone: '0470 11 22 33', country: 'BE' } });
  const acc = s.db.prepare("SELECT * FROM accounts WHERE email='martin@test.be'").get();
  s.db.prepare("UPDATE accounts SET city='Ixelles', about='Dépannage et salles de bain.' WHERE id=?").run(acc.id);
  s.resetCookie();

  let r = await s.req('/s/' + acc.slug);
  assert.equal(r.status, 200);
  assert.match(r.text, /<meta name="description" content="[^"]+Ixelles/);
  assert.match(r.text, new RegExp(`<link rel="canonical" href="[^"]+/s/${acc.slug}">`));
  assert.match(r.text, /hreflang="nl"/);
  const ld = r.text.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
  assert.ok(ld, 'données structurées présentes');
  const biz = JSON.parse(ld[1]); // le « </script> » du nom est neutralisé, le JSON reste lisible
  assert.equal(biz['@type'], 'HomeAndConstructionBusiness');
  assert.equal(biz.name, 'Plomberie </script> Martin');
  assert.equal(biz.telephone, '+32470112233');
  assert.match(r.text, /Site propulsé par <a href="https:\/\/ouvrago\.be\/\?utm_source=minisite[^"]*"[^>]*>Ouvrago<\/a>/);
  assert.doesNotMatch(r.text, /noindex/);
  assert.match(r.text, /rel="icon" href="\/favicon\.ico"/);
  assert.match((await s.req('/s/' + acc.slug + '?lang=nl')).text, /Website mogelijk gemaakt door/);

  r = await s.req('/f/' + acc.slug);
  assert.match(r.text, /<meta name="robots" content="noindex">/); // le mini-site est la page à faire connaître
  assert.match(r.text, /Formulaire propulsé par/);

  const demo = await require('../src/demo').createDemoAccount(s.db, 'plombier');
  r = await s.req('/s/' + demo.slug);
  assert.match(r.text, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(r.text, /application\/ld\+json/);

  r = await s.req('/robots.txt');
  assert.match(r.text, /Allow: \/s\//);
  assert.match(r.text, /Disallow: \/\n?$/m);
  assert.equal((await s.req('/favicon.ico')).status, 200);
});
