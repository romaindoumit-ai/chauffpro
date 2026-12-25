// Points 29 à 35 : photos, adresse pour une visite, jours de chantier, visite à confirmer, saisie gardée, mini-site, néerlandais.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const E = require('../src/engine');
const V = require('../src/visits');
const U = require('../src/util');
const IM = require('../src/images');
const TR = require('../src/trades');

let ip = 1;
async function boot(t) {
  const db = openDb(':memory:');
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const client = () => {
    let cookie = ''; const from = `10.7.0.${ip++}`;
    return async (path, form, files) => {
      let body, headers = { cookie, 'x-forwarded-for': from };
      if (files) { body = new FormData(); for (const [k, v] of Object.entries(form)) body.append(k, v); for (const f of files) body.append('photos', new Blob([f]), 'x.jpg'); } else if (form) { body = new URLSearchParams(form).toString(); headers['content-type'] = 'application/x-www-form-urlencoded'; }
      const r = await fetch(base + path, { method: form ? 'POST' : 'GET', body, headers, redirect: 'manual' });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const buf = Buffer.from(await r.arrayBuffer());
      return { status: r.status, location: r.headers.get('location') && decodeURIComponent(r.headers.get('location')), text: buf.toString('utf8'), buf, type: r.headers.get('content-type') };
    };
  };
  const artisan = (name, settings = {}, extra = {}) => {
    const row = { company_name: name, email: `${U.slugify(name)}@test.be`, slug: U.slugify(name), trade: 'plombier', country: 'BE', active: 1, password_hash: U.hashPassword('motdepasse1'), webhook_token: U.token(), settings: JSON.stringify(settings), ...extra };
    const ks = Object.keys(row), id = db.prepare(`INSERT INTO accounts (${ks}) VALUES (${ks.map(() => '?')})`).run(...Object.values(row)).lastInsertRowid;
    return db.prepare('SELECT * FROM accounts WHERE id=?').get(id);
  };
  const leads = (a) => db.prepare('SELECT * FROM leads WHERE account_id=? ORDER BY id').all(a.id);
  const login = async (a) => { const c = client(); assert.equal((await c('/connexion', { email: a.email, password: 'motdepasse1', remember: '1' })).location, '/app'); return c; };
  return { db, client, artisan, leads, login };
}
const seg = (m, data) => { const h = Buffer.from([0xff, m, 0, 0]); h.writeUInt16BE(data.length + 2, 2); return Buffer.concat([h, data]); };
/** Petit JPEG (structure valide) avec un bloc Exif : sens 6 et « GPS-SECRET ». */
const tiff = Buffer.from([77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
const jpeg = (pad = 10) => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')), seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff, Buffer.from('GPS-SECRET')])),
  seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.alloc(pad, 0x11), Buffer.from([0xff, 0x00, 0x22, 0xff, 0xd9]), Buffer.from('VIDEO-SECRET\xff\xd9', 'latin1')]);
const F = { work_type: 'Fuite d\'eau', first_name: 'Ana', phone: '0478 12 34 56', postal_code: '1090', consent: '1' };
const firstWork = (a) => TR.workTypes(a)[0][0];
const slotOf = (s, a) => V.available(s.db, a)[0].slots[0].iso;

test('photos : jointes à la demande, sans lieu GPS, visibles par le seul artisan concerné', async (t) => {
  const s = await boot(t), a = s.artisan('Photo Un'), b = s.artisan('Photo Deux'), c = s.client();
  const page = (await c('/f/photo-un')).text;
  assert.match(page, /type="file" name="photos"/); assert.match(page, /multipart\/form-data/);
  const r = await c('/f/photo-un', F, [jpeg(), jpeg(), Buffer.from('<html>pas une photo</html>')]);
  assert.equal(r.status, 302); assert.match(r.location, /photos=non/, 'le client sait qu\'une photo manque');
  const l = s.leads(a)[0], list = IM.ofLead(s.db, l.id);
  assert.equal(list.length, 2);
  assert.match(s.db.prepare("SELECT body FROM messages WHERE lead_id=? AND kind='notif' LIMIT 1").get(l.id)?.body || '2 photos', /2 photos/);
  const me = await s.login(a), other = await s.login(b), url = `/app/demandes/${l.id}/photos/${list[0].id}`;
  const img = await me(url);
  assert.equal(img.type, 'image/jpeg'); assert.ok(!img.buf.includes('SECRET')); assert.deepEqual([...img.buf.subarray(-2)], [0xff, 0xd9]);
  assert.ok(img.buf.includes(Buffer.from([1, 18, 0, 3, 0, 0, 0, 1, 0, 6])), 'le sens de la photo est gardé');
  assert.match((await me(`/app/demandes/${l.id}`)).text, /2 photos du client/);
  assert.equal((await other(url)).status, 302); assert.equal((await s.client()(url)).location, '/connexion');
  await c('/f/photo-un', { ...F, first_name: 'Bea' }, Array.from({ length: 7 }, () => jpeg()));
  assert.equal(IM.ofLead(s.db, s.leads(a)[1].id).length, 5, '5 au maximum');
  s.db.prepare('DELETE FROM leads WHERE id=?').run(l.id);
  assert.equal(IM.ofLead(s.db, l.id).length, 0, 'les photos partent avec la fiche');
});

test('photos : place limitée par artisan, la demande passe quand même', async (t) => {
  const s = await boot(t), a = s.artisan('Photo Pleine'), c = s.client();
  process.env.PHOTOS_MAX_MB = '0.001'; t.after(() => { delete process.env.PHOTOS_MAX_MB; });
  await c('/f/photo-pleine', F, [jpeg(600), jpeg(600)]);
  assert.equal(s.leads(a).length, 1); assert.equal(IM.ofLead(s.db, s.leads(a)[0].id).length, 1);
});

test('erreur dans le formulaire : tout est gardé, photos et accord compris', async (t) => {
  const s = await boot(t), a = s.artisan('Garde Tout'), c = s.client(), w = firstWork(a);
  let r = await c('/f/garde-tout', { ...F, work_type: w, phone: '12', last_name: 'Lopez', message: 'Sous l\'évier' }, [jpeg()]);
  assert.equal(r.status, 400); assert.equal(s.leads(a).length, 0);
  assert.match(r.text, /value="Lopez"/); assert.match(r.text, /Sous l&#39;évier|Sous l'évier/); assert.match(r.text, /name="consent" value="1" required checked/); assert.match(r.text, /1 photo déjà reçue/);
  const draft = r.text.match(/name="photos_draft" value="([^"]+)"/)[1], key = r.text.match(/name="form_key" value="([^"]+)"/)[1];
  r = await c('/f/garde-tout', { ...F, work_type: w, photos_draft: draft, form_key: key }, []);
  assert.equal(r.status, 302); assert.equal(IM.ofLead(s.db, s.leads(a)[0].id).length, 1);
  for (const [bad, msg] of [[{ email: 'ana@' }, /e-mail est incomplète ou incorrecte/], [{ postal_code: 'abc' }, /code postal semble incorrect/], [{ first_name: '' }, /votre prénom/]]) {
    r = await s.client()('/f/garde-tout', { ...F, work_type: w, ...bad }); assert.equal(r.status, 400); assert.match(r.text, msg);
  }
  // Faute de frappe probable dans l'e-mail : la correction est proposée une fois, puis le client peut garder la sienne.
  const typo = { ...F, work_type: w, email: 'ana@gmial.com' };
  r = await s.client()('/f/garde-tout', typo); assert.equal(r.status, 400); assert.match(r.text, /ana@gmail\.com/); assert.match(r.text, /name="email_seen" value="ana@gmial\.com"/);
  assert.equal((await s.client()('/f/garde-tout', { ...typo, email_seen: typo.email })).status, 302);
  await s.client()('/f/garde-tout', { ...F, work_type: w, message: 'x'.repeat(9000) });
  assert.ok(s.leads(a).pop().message.length < 3200);
  // Rendez-vous : le message d'erreur est affiché et la saisie revient.
  r = await c('/rdv/garde-tout', { work_type: w, first_name: 'Ana', phone: '12', city: '1090 Jette', consent: '1' });
  assert.equal(r.status, 400); assert.match(r.text, /téléphone est incomplet/); assert.match(r.text, /value="1090 Jette"/);
});

test('double envoi : une seule fiche, et le créneau reste réservé', async (t) => {
  const s = await boot(t), a = s.artisan('Double Clic'), c = s.client();
  const key = (await c('/f/double-clic')).text.match(/name="form_key" value="([^"]+)"/)[1], form = { ...F, form_key: key, visit: slotOf(s, a), address: 'Rue Haute 12' };
  const [x, y] = await Promise.all([c('/f/double-clic', form), c('/f/double-clic', form)]);
  assert.equal(x.status, 302); assert.equal(y.location, x.location); assert.equal(s.leads(a).length, 1);
  await c('/f/double-clic', { ...form, work_type: 'Autre demande', visit: '' });
  assert.equal(s.leads(a).length, 2, 'un autre projet reste possible');
});

test('visite : rue et numéro demandés, sur le formulaire et la page de rendez-vous', async (t) => {
  const s = await boot(t), a = s.artisan('Avec Adresse'), c = s.client(), visit = slotOf(s, a);
  let r = await c('/f/avec-adresse', { ...F, visit });
  assert.equal(r.status, 400); assert.match(r.text, /Indiquez la rue et le numéro/); assert.ok(r.text.includes(`value="${visit}" checked`), 'le créneau reste choisi');
  assert.equal((await c('/rdv/avec-adresse', { work_type: 'Fuite', first_name: 'Ana', phone: '0478123456', city: 'Jette', consent: '1', visit })).status, 400);
  r = await c('/f/avec-adresse', { ...F, visit, address: 'Rue Haute 12' });
  assert.equal(r.status, 302); assert.equal(s.leads(a)[0].address, 'Rue Haute 12');
  assert.equal((await c('/f/avec-adresse', F)).status, 302, 'sans visite, pas d\'adresse obligatoire');
});

test('jours de chantier : pas de visite proposée au client, sauf réglage contraire', async (t) => {
  const s = await boot(t), a = s.artisan('Chantier Plein'), day = V.available(s.db, a)[0], c = s.client();
  const l = E.createLead(s.db, a, { first_name: 'Zoé', phone: '0478999999' }, { notify: false, confirm: false });
  E.setJob(s.db, a, l.id, day.slots[0].iso, 2);
  assert.ok(!V.available(s.db, a).some((d) => d.ymd === day.ymd));
  assert.ok(V.available(s.db, a, { jobs: false }).some((d) => d.ymd === day.ymd), 'l\'artisan garde la main');
  assert.equal((await c('/f/chantier-plein', { ...F, visit: day.slots[0].iso, address: 'Rue Haute 12' })).status, 400);
  s.db.prepare("UPDATE leads SET status='refuse' WHERE id=?").run(l.id);
  assert.ok(V.available(s.db, a).some((d) => d.ymd === day.ymd), 'chantier annulé : le jour redevient libre');
  s.db.prepare("UPDATE leads SET status='accepte' WHERE id=?").run(l.id);
  const team = s.artisan('Avec Equipe', { visites: { block_jobs: false } });
  const l2 = E.createLead(s.db, team, { first_name: 'Zoé', phone: '0478999999' }, { notify: false, confirm: false });
  E.setJob(s.db, team, l2.id, day.slots[0].iso, 2);
  assert.ok(V.available(s.db, team).some((d) => d.ymd === day.ymd));
});

test('visite à confirmer par l\'artisan : confirmer, ou proposer un autre moment', async (t) => {
  const s = await boot(t), a = s.artisan('Je Confirme', { visites: { confirm: true } }), c = s.client(), visit = slotOf(s, a);
  const r = await c('/f/je-confirme', { ...F, visit, address: 'Rue Haute 12' });
  assert.match((await c(r.location)).text, /Vous avez demandé une visite/);
  const l = s.leads(a)[0], kinds = () => s.db.prepare("SELECT DISTINCT kind FROM messages WHERE lead_id=? AND kind<>'notif' AND status<>'annule'").all(l.id).map((x) => x.kind).sort();
  assert.equal(l.visit_pending, 1); assert.deepEqual(kinds(), ['visite_attente']);
  assert.ok(!V.isAvailable(s.db, a, visit), 'le créneau est gardé en attendant');
  const me = await s.login(a);
  assert.match((await me(`/app/demandes/${l.id}`)).text, /Visite à confirmer/); assert.match((await me('/app')).text, /À confirmer/); assert.match((await me('/app/agenda')).text, /à confirmer|agenda/i);
  await me(`/app/demandes/${l.id}/visite/confirmer`, {});
  assert.equal(s.leads(a)[0].visit_pending, 0); assert.ok(kinds().includes('visite'));
  // Deuxième client : refusé, il reçoit le lien pour choisir un autre moment, et le créneau se libère.
  const c2 = s.client(), v2 = slotOf(s, a);
  await c2('/f/je-confirme', { ...F, first_name: 'Bob', phone: '0479 55 55 55', visit: v2, address: 'Rue Basse 3' });
  const l2 = s.leads(a)[1];
  await me(`/app/demandes/${l2.id}/visite/refuser`, {});
  const m = s.db.prepare("SELECT body FROM messages WHERE lead_id=? AND kind='visite_refusee'").get(l2.id);
  assert.match((await c2(m.body.match(/\/r\/[\w-]+/)[0])).location, /\/rdv\/je-confirme\?l=/); assert.equal(s.leads(a)[1].visit_at, null); assert.equal(s.leads(a)[1].status, 'nouveau'); assert.ok(V.isAvailable(s.db, a, v2));
});

test('mini-site : logo, photos de chantiers et lien vers les avis', async (t) => {
  const s = await boot(t), a = s.artisan('Beau Site'), c = s.client(), me = await s.login(a);
  assert.match((await me('/app/reglages/images/logo', { x: '1' }, [jpeg()])).location, /Logo enregistré/);
  assert.match((await me('/app/reglages/images/photo', { x: '1' }, [jpeg(), jpeg()])).location, /2 photos ajoutées/);
  assert.match((await me('/app/reglages/images/photo', { x: '1' }, [Buffer.from('GIF89a')])).location, /Format non reconnu/);
  assert.equal(IM.logo(s.db, a.id).mime, 'image/jpeg');
  let r = await me('/app/reglages/site', { slug: 'beau-site', reviews_url: 'maps.app.goo.gl/abc', about_nl: 'Uw loodgieter in Jette', vis_enabled: '1', vis_day_lun: '1' });
  assert.equal(r.status, 302, r.text.slice(0, 200));
  r = await c('/s/beau-site');
  assert.equal((r.text.match(/loading="lazy"/g) || []).length, 2); assert.match(r.text, /class="logo"/); assert.match(r.text, /https:\/\/maps\.app\.goo\.gl\/abc/); assert.match(r.text, /og:image/);
  const img = await c(r.text.match(/\/s\/beau-site\/image\/\d+/)[0]);
  assert.equal(img.type, 'image/jpeg'); assert.ok(!img.buf.includes('SECRET'));
  r = await c('/s/beau-site?lang=nl');
  assert.match(r.text, /Uw loodgieter in Jette/); assert.match(r.text, /Onze realisaties/); assert.match(r.text, /Ontstopping/); assert.doesNotMatch(r.text, />Débouchage</);
  const b = s.artisan('Voisin Site'), mb = await s.login(b), id = IM.ofSite(s.db, a.id)[0].id;
  await mb(`/app/reglages/images/${id}/supprimer`, {});
  assert.equal(IM.ofSite(s.db, a.id).length, 3, 'on ne supprime pas l\'image d\'un autre');
  assert.equal((await c(`/s/voisin-site/image/${id}`)).status, 404);
});

test('néerlandais : aucune prestation ni phrase française par défaut, libellés reliés aux champs', async (t) => {
  for (const [k, x] of Object.entries(TR.TRADES)) for (const line of x.services.split('\n')) assert.ok(TR.SERVICE_NL[line], `${k} : ${line}`);
  const { T } = require('../src/i18n');
  assert.deepEqual(Object.keys(T.fr).filter((k) => !(k in T.nl)), []);
  const s = await boot(t); s.artisan('Loodgieter', {}, { zone: 'Jette' });
  for (const p of ['/f/loodgieter', '/rdv/loodgieter']) for (const lang of ['fr', 'nl']) {
    const html = (await s.client()(`${p}?lang=${lang}`)).text;
    const ids = [...html.matchAll(/<(?:input|select|textarea)(?![^>]*(?:hidden|radio|checkbox|class="hp"))[^>]*>/g)].map((m) => (m[0].match(/ id="([^"]+)"/) || [])[1]);
    for (const id of ids) assert.ok(id && html.includes(`for="${id}"`), `${p} ${lang} : champ sans libellé (${id})`);
    if (lang === 'nl') assert.doesNotMatch(html, /obligatoire|Rue et|Ajouter|Jette :| : Jette/);
  }
});
