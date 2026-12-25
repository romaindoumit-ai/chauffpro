// Corrections issues du diagnostic du 25/12/2026 : montants à la belge, clé interne, PDF piégé.
process.removeAllListeners('warning');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { openDb } = require('../src/db');
const { createApp } = require('../src/server');
const U = require('../src/util');
const Q = require('../src/quotes');
const { pdfText } = require('../src/quoteread');

const CASES = [['1.250,50', 1250.5], ['1 250,50', 1250.5], ['1,250.50', 1250.5], ['1.250', 1250], ['1.250.000', 1250000], ['1250,5', 1250.5], ['1250.50', 1250.5], ['0.125', 0.125], ['12,345', 12.345], ['4.350,00 €', 4350], ['-1.250,50', -1250.5], ['-50', -50]];

test('montants : « 1.250,50 » vaut 1250,50 et non 1,25', () => {
  for (const [saisie, attendu] of CASES) assert.equal(U.parseNumber(saisie), attendu, saisie);
  for (const x of ['', null, undefined, 'abc', ',', '1.2.3,4,5']) assert.ok(Number.isNaN(U.parseNumber(x)), String(x));
  const lines = Q.linesFromForm({ desc: ['Chaudière', 'Tuyau'], qty: ['1', '1,125'], unit: ['pc', 'm'], price: ['1.250,50', '10'] });
  assert.equal(lines[0].price, 1250.5);
  assert.equal(lines[1].qty, 1.125);
  assert.equal(Q.totals(lines, 0).ht, 1261.75, 'une quantité 1.125 déjà enregistrée reste 1,125');
});

test("montants : le total affiché pendant la saisie suit la même règle que le serveur", () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const num = new Function(`${src.match(/const num = \(v\) => \{[\s\S]*?\n  \};/)[0]}; return num;`)();
  for (const [saisie, attendu] of CASES) assert.equal(num(saisie), attendu, saisie);
});

test("intégration : la clé des messages entrants n'est jamais montrée dans une démo publique", async () => {
  const before = process.env.INBOUND_KEY;
  process.env.INBOUND_KEY = 'cle-interne-de-test';
  const server = createApp(openDb(':memory:')).listen(0);
  try {
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const demo = await fetch(`${base}/demo`, { method: 'POST', redirect: 'manual', headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' }, body: 'metier=plombier' });
    const page = await fetch(`${base}/app/integration`, { headers: { cookie: demo.headers.get('set-cookie').split(';')[0] } });
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /Formulaire de devis/);
    assert.doesNotMatch(html, /cle-interne-de-test|sms-entrant/);
  } finally {
    server.close();
    if (before === undefined) delete process.env.INBOUND_KEY; else process.env.INBOUND_KEY = before;
  }
});

test('PDF piégé : la décompression est plafonnée', () => {
  const bomb = zlib.deflateSync(Buffer.alloc(200 * 1024 * 1024, 32));
  const obj = (i) => Buffer.concat([Buffer.from(`${i} 0 obj<</Length ${bomb.length}/Filter/FlateDecode>>stream\n`), bomb, Buffer.from('\nendstream endobj\n')]);
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), obj(1), obj(2), obj(3), obj(4)]);
  const start = process.memoryUsage().rss;
  assert.equal(pdfText(pdf), '');
  assert.ok(process.memoryUsage().rss - start < 150 * 1024 * 1024);
});
