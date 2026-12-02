// Import des contacts (CSV Gmail / Outlook, Excel, vCard) : lecture, correspondance des colonnes, doublons, import sans message.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const { ensureAdmin } = require('../src/auth');
const I = require('../src/import');
const { crc32 } = require('../src/zip');

const BE = { id: 0, country: 'BE', settings: '{}' };

test('CSV Google Contacts : colonnes reconnues, GSM préféré au fixe, plusieurs numéros', () => {
  const csv = 'First Name,Middle Name,Last Name,Organization Name,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value,Phone 2 - Label,Phone 2 - Value,Address 1 - Formatted,Address 1 - Street,Address 1 - City,Address 1 - Postal Code,Address 1 - Country,Notes\n'
    + 'Sophie,,Lambert,,* Home,sophie.l@exemple.be,Home,02 512 34 56,Mobile,0475 12 34 56 ::: +32 476 00 00 00,"Rue Haute 5\n1000 Bruxelles",Rue Haute 5,Bruxelles,1000,Belgique,Chaudière Vaillant\n';
  const p = I.parseFile(Buffer.from(csv), 'contacts.csv');
  assert.equal(p.kind, 'csv');
  const m = Object.fromEntries(p.columns.map((c, i) => [c, p.mapping[i]]));
  assert.equal(m['First Name'], 'first_name');
  assert.equal(m['Last Name'], 'last_name');
  assert.equal(m['E-mail 1 - Label'], '');
  assert.equal(m['E-mail 1 - Value'], 'email');
  assert.equal(m['Phone 2 - Value'], 'phone');
  assert.equal(m['Address 1 - Formatted'], 'address_full');
  assert.equal(m['Address 1 - City'], 'city');
  assert.equal(m['Address 1 - Country'], '');
  assert.equal(m['Middle Name'], '');
  const c = I.buildContact(p.rows[0], p.mapping, p.columns, BE);
  assert.equal(c.first_name, 'Sophie');
  assert.equal(c.phone, '+32475123456');
  assert.match(c.notes, /Autres numéros : .*2 512 34 56.*476/);
  assert.match(c.notes, /Chaudière Vaillant/);
  assert.equal(c.postal_code, '1000');
  assert.equal(c.city, 'Bruxelles');
});

test('CSV Outlook en français (Excel, point-virgule, Windows-1252) et date du dernier passage', () => {
  const csv = 'Prénom;Nom;Société;Téléphone mobile;Adresse de messagerie;Rue (domicile);Code postal (domicile);Ville (domicile);Dernier entretien\r\n'
    + 'Hélène;Dupré;;0478/11.22.33;HELENE@EXEMPLE.BE;Avenue Louise 10;1050;Ixelles;15/03/2025\r\n'
    + ';;Boulangerie Martin;02 640 00 00;;;;;\r\n';
  const p = I.parseFile(Buffer.from(new TextEncoder().encode('x').length && require('node:buffer').transcode(Buffer.from(csv), 'utf8', 'latin1')), 'contacts.csv');
  assert.deepEqual(p.mapping, ['first_name', 'last_name', 'company', 'phone', 'email', 'address', 'postal_code', 'city', 'last_service']);
  const c = I.buildContact(p.rows[0], p.mapping, p.columns, BE);
  assert.equal(c.first_name, 'Hélène');
  assert.equal(c.phone, '+32478112233');
  assert.equal(c.email, 'helene@exemple.be');
  assert.equal(c.last_service, '2025-03-15');
  const firm = I.buildContact(p.rows[1], p.mapping, p.columns, BE);
  assert.equal(firm.last_name, 'Boulangerie Martin');
  assert.equal(firm.phone, '+3226400000');
});

test('dates : formats courants et numéro de jour Excel', () => {
  assert.equal(I.parseDate('2024-11-05'), '2024-11-05');
  assert.equal(I.parseDate('5/11/24'), '2024-11-05');
  assert.equal(I.parseDate('05.11.2024'), '2024-11-05');
  assert.equal(I.parseDate('45601'), '2024-11-05');
  assert.equal(I.parseDate('31/02/2024'), '');
  assert.equal(I.parseDate('bientôt'), '');
});

test('vCard iPhone / Android : lignes repliées, quoted-printable, plusieurs numéros', () => {
  const vcf = 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Peeters;Jan;;;\r\nFN:Jan Peeters\r\nitem1.TEL;type=CELL;type=VOICE;type=pref:+32 470 99 88 77\r\nTEL;TYPE=HOME:02 345 67 89\r\nEMAIL;type=INTERNET:jan@exemple.be\r\nADR;TYPE=HOME:;;Kerkstraat 3;Anderlecht;;1070;België\r\nNOTE:Ketel in de kelder\\, toegang via tuin\r\nPHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHR\r\n 8eHx4dGhwcICQuJyAiLCMcHCg3KSwwMTQ0NB8nOT04MjwuMzQy\r\nEND:VCARD\r\n'
    + 'BEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Fran=C3=A7ois;Andr=C3=A9;;;\r\nTEL;CELL:0499123456\r\nEND:VCARD\r\n'
    + 'BEGIN:VCARD\r\nVERSION:4.0\r\nFN:Plomberie Ixelles\r\nTEL;VALUE=uri;TYPE=work:tel:+32-2-555-12-12\r\nEND:VCARD\r\n';
  const p = I.parseFile(Buffer.from(vcf), 'Contacts.vcf');
  assert.equal(p.kind, 'vcard');
  assert.equal(p.rows.length, 3);
  const [jan, fr, plo] = p.rows.map((r) => I.buildContact(r, p.mapping, p.columns, BE));
  assert.equal(jan.first_name, 'Jan');
  assert.equal(jan.last_name, 'Peeters');
  assert.equal(jan.phone, '+32470998877');
  assert.equal(jan.city, 'Anderlecht');
  assert.equal(jan.postal_code, '1070');
  assert.equal(jan.address, 'Kerkstraat 3');
  assert.match(jan.notes, /Ketel in de kelder, toegang via tuin/);
  assert.match(jan.notes, /2 345 67 89/);
  assert.equal(fr.first_name, 'André');
  assert.equal(fr.last_name, 'François');
  assert.equal(plo.first_name, 'Plomberie');
  assert.equal(plo.phone, '+3225551212');
});

// Petit .xlsx compressé (comme ceux d'Excel), fabriqué à la main.
function xlsx(sheetRows) {
  const shared = [];
  const si = (s) => { let k = shared.indexOf(s); if (k < 0) { shared.push(s); k = shared.length - 1; } return k; };
  const col = (i) => String.fromCharCode(65 + i);
  const sheet = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => (v === null ? '' : typeof v === 'number' ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="s"><v>${si(v)}</v></c>`)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const files = {
    'xl/workbook.xml': '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Clients" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/clients.xml"/></Relationships>',
    'xl/worksheets/clients.xml': sheet,
    'xl/sharedStrings.xml': `<sst>${shared.map((s) => `<si><t>${s.replace(/&/g, '&amp;')}</t></si>`).join('')}</sst>`,
  };
  const parts = [], central = []; let off = 0;
  for (const [n, txt] of Object.entries(files)) {
    const name = Buffer.from(n), raw = Buffer.from(txt), data = zlib.deflateRawSync(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, name, data); central.push(c, name); off += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

test('Excel .xlsx : feuille lue, GSM sans 0 (perdu par Excel) corrigé, date Excel', () => {
  const buf = xlsx([['Nom complet', 'GSM', 'Adresse', 'Dernier passage'], ['Marc Janssens', 470123456, 'Rue Neuve 1, 1000 Bruxelles', 45601], ['Ana & Co', null, null, null]]);
  const p = I.parseFile(buf, 'clients.xlsx');
  assert.equal(p.kind, 'xlsx');
  assert.deepEqual(p.mapping, ['full_name', 'phone', 'address', 'last_service']);
  const c = I.buildContact(p.rows[0], p.mapping, p.columns, BE);
  assert.equal(c.first_name, 'Marc');
  assert.equal(c.last_name, 'Janssens');
  assert.equal(c.phone, '+32470123456');
  assert.equal(c.last_service, '2024-11-05');
  assert.equal(I.buildContact(p.rows[1], p.mapping, p.columns, BE).first_name, 'Ana');
});

test('fichier refusé avec un message clair (.xls, vide)', () => {
  assert.throws(() => I.parseFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), 'vieux.xls'), /xlsx/);
  assert.throws(() => I.parseFile(Buffer.alloc(0), 'a.csv'), /vide/);
});

test("parcours : envoi du fichier, colonnes, aperçu avec doublons, import sans aucun message, rappels d'entretien", async (t) => {
  process.env.ADMIN_EMAIL = 'admin@test.be';
  process.env.ADMIN_PASSWORD = 'admin-secret';
  const db = openDb(':memory:');
  ensureAdmin(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (path, { method = 'GET', form, body, headers = {} } = {}) => {
    const h = { ...headers, cookie };
    if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
    const r = await fetch(base + path, { method, body, headers: h, redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, location: r.headers.get('location'), text: await r.text() };
  };
  await req('/connexion', { method: 'POST', form: { email: 'admin@test.be', password: 'admin-secret' } });
  let r = await req('/admin/comptes', { method: 'POST', form: { company_name: 'Chauffage Dubois', email: 'dubois@test.be', country: 'BE' } });
  const pw = (await req(r.location)).text.match(/mot de passe <b>([^<]+)<\/b>/)[1];
  await req('/connexion', { method: 'POST', form: { email: 'dubois@test.be', password: pw } });
  const acc = db.prepare("SELECT * FROM accounts WHERE email='dubois@test.be'").get();

  // Un client existe déjà (même GSM qu'une ligne du fichier, sans e-mail)
  await req('/app/demandes', { method: 'POST', form: { first_name: 'Sophie', last_name: 'Lambert', phone: '0475 12 34 56', work_type: 'Remplacement de chaudière' } });
  r = await req('/app');
  assert.match(r.text, /Importez vos anciens clients/);
  r = await req('/app/importer');
  assert.match(r.text, /contacts\.google\.com/);

  const d = new Date(Date.now() - 60 * 86400000), recent = `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
  const csv = 'Nom;Prénom;GSM;E-mail;Code postal;Commune;Dernier entretien;Remarque\n'
    + `Lambert;Sophie;0475123456;sophie@exemple.be;1000;Bruxelles;${recent};\n` // déjà dans Ouvrago
    + 'Maes;Pieter;0476 22 33 44;;1030;Schaerbeek;01/06/2023;Chaudière au grenier\n' // entretien en retard
    + 'Maes;Pieter;0476223344;;1030;Schaerbeek;;\n' // en double dans le fichier
    + 'Dewit;Lucie;;lucie@exemple.be;1180;Uccle;;\n' // sans date
    + 'Tante;Odette;0477 00 11 22;;;;;\n' // à décocher
    + ';;;;;;;\n';
  r = await req('/app/importer/fichier', { method: 'POST', body: csv, headers: { 'content-type': 'application/octet-stream', 'x-filename': encodeURIComponent('clients été.csv'), origin: base } });
  const j = JSON.parse(r.text);
  assert.ok(j.ok, r.text);
  assert.match(j.url, /\/colonnes$/);
  r = await req(j.url);
  assert.match(r.text, /<option value="last_service" selected>/);
  const token = j.url.split('/')[3];
  r = await req(j.url, { method: 'POST', form: { m0: 'last_name', m1: 'first_name', m2: 'phone', m3: 'email', m4: 'postal_code', m5: 'city', m6: 'last_service', m7: 'notes' } });
  assert.equal(r.location, `/app/importer/${token}`);
  r = await req(r.location);
  assert.match(r.text, /Déjà dans Ouvrago/);
  assert.match(r.text, /En double dans le fichier/);
  assert.match(r.text, /clients été\.csv/);
  assert.match(r.text, /Programmer le <b>rappel d'entretien<\/b> pour les 2 contacts/);

  // L'artisan décoche « Tante Odette » (ligne 4) ; il garde la fiche existante cochée pour la compléter.
  r = await req(`/app/importer/${token}/importer`, { method: 'POST', form: { sel: '0,1,2,3', reminders: '1' } });
  assert.match(decodeURIComponent(r.location), /2 contacts importés, 1 fiche complétée, 2 rappels d'entretien programmés \(dont 1 en retard/);
  const leads = db.prepare('SELECT * FROM leads WHERE account_id=? ORDER BY id').all(acc.id);
  assert.equal(leads.length, 3);
  assert.equal(leads[0].email, 'sophie@exemple.be'); // champ vide complété
  assert.equal(leads[0].status, 'nouveau'); // statut existant non modifié
  assert.deepEqual(leads.slice(1).map((l) => [l.first_name, l.status, l.source]), [['Pieter', 'termine', 'import'], ['Lucie', 'termine', 'import']]);
  assert.equal(leads[1].notes, 'Chaudière au grenier');
  assert.equal(leads[1].completed_at.slice(0, 10), '2023-06-01');
  // Aucun message tout de suite : seulement les rappels d'entretien, dans le futur (le retard étalé sur 30 jours).
  const msgs = db.prepare('SELECT * FROM messages WHERE account_id=?').all(acc.id);
  assert.ok(msgs.every((m) => m.kind === 'entretien' && m.status === 'en_attente'));
  const now = new Date().toISOString();
  assert.ok(msgs.every((m) => m.scheduled_at > now));
  const pieter = msgs.filter((m) => m.lead_id === leads[1].id);
  assert.ok(pieter.length && pieter[0].scheduled_at < new Date(Date.now() + 31 * 86400000).toISOString());
  const sophie = msgs.filter((m) => m.lead_id === leads[0].id);
  assert.ok(sophie.length && sophie[0].scheduled_at > new Date(Date.now() + 250 * 86400000).toISOString()); // 12 mois après le passage
  assert.equal(db.prepare('SELECT COUNT(*) n FROM import_batches').get().n, 0);
  // Les contacts importés ne gonflent pas les demandes du mois.
  const E = require('../src/engine');
  const [f, to] = E.monthRange(E.currentMonth());
  assert.equal(E.stats(db, acc.id, f, to).demandes, 1);
  // Un autre compte ne voit pas l'import d'un autre
  r = await req(`/app/importer/${token}`);
  assert.match(r.location, /expir/);
});
