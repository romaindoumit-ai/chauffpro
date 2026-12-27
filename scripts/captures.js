// Refait les captures du site vitrine (site/captures) à partir de la vraie démo, avec des clients fictifs.
// Usage, depuis la racine du dépôt :
//   DATABASE_FILE=/tmp/ov/db.sqlite BASE_URL=http://localhost:3000 npm start     (appli locale, autre terminal)
//   DATABASE_FILE=/tmp/ov/db.sqlite node scripts/captures.js /tmp/captures        (images PNG, à convertir en WebP dans site/captures)
// L'appli limite à 10 démos par heure et par adresse : relancez-la avant une nouvelle série.
// Playwright doit être installé sur la machine (ce n'est pas une dépendance de l'appli).
// Règle : ne montrer que ce que le logiciel fait vraiment aujourd'hui (pas de SMS tant qu'ils ne sont pas actifs).
const { chromium } = require('playwright');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const APP = process.env.APP || 'http://localhost:3000';
const OUT = process.argv[2] || 'captures-png';
const HIDE = '.demobar,.tour{display:none!important}';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--lang=fr-BE'], env: { ...process.env, LANGUAGE: 'fr', LANG: 'fr_BE.UTF-8' } });
  const db = new DatabaseSync(process.env.DATABASE_FILE || '/tmp/ov/db.sqlite', { readOnly: true });
  const base = { locale: 'fr-BE', timezoneId: 'Europe/Brussels' };

  /** Ouvre une démo du métier : une fenêtre d'ordinateur et un téléphone, dans le même compte. */
  async function demo(trade) {
    const pc = await browser.newContext({ ...base, viewport: { width: 1000, height: 640 }, deviceScaleFactor: 1.6 });
    const page = await pc.newPage();
    await page.goto(`${APP}/demo?metier=${trade}`);
    await Promise.all([page.waitForURL('**/app'), page.click('.demo-form button')]);
    const slug = (await page.getAttribute('a[href^="/f/"]', 'href')).split('/')[2];
    const tel = await browser.newContext({ ...base, viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await tel.addCookies(await pc.cookies());
    return { page, tel: await tel.newPage(), slug, acc: db.prepare('SELECT id, company_name FROM accounts WHERE slug=?').get(slug) };
  }
  const save = async (page, name) => { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); console.log(name); };
  /** Ouvre une page et, si `text` est donné, la fait défiler jusqu'à ce texte. */
  async function shot(page, url, name, text, above = 90) {
    await page.goto(APP + url);
    await page.addStyleTag({ content: HIDE });
    if (text) await page.evaluate(([t, d]) => { const el = [...document.querySelectorAll('body *')].find((x) => x.children.length < 4 && x.textContent.trim().startsWith(t)); scrollTo(0, el.getBoundingClientRect().top + scrollY - d); }, [text, above]);
    await save(page, name);
  }
  /** E-mail reçu par le client, tel qu'il s'affiche sur son téléphone. */
  async function mail({ tel, acc }, kind, name) {
    const m = db.prepare("SELECT subject, html FROM messages WHERE account_id=? AND kind=? AND channel='email' AND html IS NOT NULL ORDER BY lead_id LIMIT 1").get(acc.id, kind);
    await tel.setContent(`<meta name="viewport" content="width=device-width"><div style="font:15px/1.4 system-ui,sans-serif;padding:18px 18px 14px;border-bottom:1px solid #ddd"><b style="font-size:19px">${m.subject}</b><br><span style="color:#555">De : ${acc.company_name}</span></div>${m.html}`);
    await save(tel, name);
  }

  const pl = await demo('plombier');
  await mail(pl, 'relance_1', 'relance-email');
  await mail(pl, 'avis', 'avis-email');
  await shot(pl.page, '/app/demandes', 'demandes');
  await shot(pl.page, '/app/rapport', 'bilan');
  await shot(pl.tel, `/f/${pl.slug}`, 'formulaire-demande');
  await shot(pl.tel, `/s/${pl.slug}`, 'mini-site-plombier');
  await shot(pl.tel, '/app', 'appli-telephone');
  await pl.page.setViewportSize({ width: 1240, height: 800 });
  await shot(pl.page, `/app/demandes/${db.prepare("SELECT id FROM leads WHERE account_id=? AND first_name='Sophie'").get(pl.acc.id).id}/devis`, 'devis-editeur', 'Dicter', 68);

  const ch = await demo('chauffagiste');
  await shot(ch.page, `/app/entretiens/${db.prepare('SELECT id FROM maintenances WHERE account_id=?').get(ch.acc.id).id}/attestation`, 'attestation-entretien', "Attestation d'entretien");
  await shot(ch.tel, `/f/${ch.slug}`, 'formulaire-chauffagiste');

  const el = await demo('electricien');
  await shot(el.tel, `/f/${el.slug}`, 'formulaire-electricien');

  const re = await demo('renovation');
  await shot(re.page, '/app/demandes', 'demandes-renovation');
  await shot(re.tel, `/s/${re.slug}`, 'mini-site-renovation');

  await browser.close(); db.close();
})().catch((e) => { console.error(e); process.exit(1); });
