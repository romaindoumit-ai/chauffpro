// Site vitrine : pages générées à jour, balises uniques, liens internes et ancres valides, données structurées lisibles.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { PAGES } = require('../scripts/site-pages');
const { PAGES: COUNTED } = require('../src/visites');

const ROOT = path.join(__dirname, '..', 'site');
const files = [...fs.readdirSync(ROOT), ...fs.readdirSync(path.join(ROOT, 'conseils')).map((f) => `conseils/${f}`)].filter((f) => f.endsWith('.html'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('chaque page a un seul H1, un titre et une description uniques', () => {
  const seen = new Set();
  for (const f of files) {
    const html = read(f);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${f} : un seul H1`);
    const title = (html.match(/<title>([^<]+)<\/title>/) || [])[1];
    const desc = (html.match(/<meta name="description" content="([^"]+)"/) || [])[1];
    assert.ok(title && desc, `${f} : titre et description`);
    for (const v of [title, desc]) { assert.ok(!seen.has(v), `${f} : déjà utilisé, ${v}`); seen.add(v); }
  }
});

test('liens internes, images et ancres existent', () => {
  for (const f of files) {
    for (const [, url] of read(f).replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/(?:href|src|poster)="([^"]+)"/g)) {
      if (/^(?:https?:|mailto:|tel:|data:)/.test(url)) continue;
      const u = new URL(url, `http://site/${f}`);
      const target = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname.slice(1));
      assert.ok(fs.existsSync(path.join(ROOT, target)), `${f} : ${url} n'existe pas`);
      if (u.hash.length > 1) assert.ok(read(target).includes(`id="${u.hash.slice(1)}"`), `${f} : ancre ${url} absente`);
    }
  }
});

test('les pages fonctions et métiers sont générées, comptées et dans le plan du site', () => {
  const sitemap = read('sitemap.xml');
  for (const p of PAGES) {
    assert.ok(files.includes(`${p.slug}.html`), `${p.slug} : lancez npm run site`);
    assert.ok(sitemap.includes(`https://ouvrago.be/${p.slug}.html`), `${p.slug} absent du plan du site`);
    assert.ok(JSON.stringify(COUNTED).includes(p.slug), `${p.slug} absent du compteur de visites`);
  }
});

test('données structurées : JSON valide et références définies sur l\'accueil', () => {
  const blocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1]));
  const home = blocks(read('index.html')).map((x) => x['@id']);
  for (const id of ['#site', '#organisation', '#logiciel']) assert.ok(home.includes(`https://ouvrago.be/${id}`), id);
  for (const f of files) blocks(read(f));
});
