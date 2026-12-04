// Enregistre la vidéo de démo Ouvrago pour un métier (Playwright, démo locale).
// Usage (depuis la racine du dépôt) :
//   DATABASE_FILE=/tmp/ov/db.sqlite BASE_URL=https://app.ouvrago.be npm start        (appli locale, autre terminal)
//   DATABASE_FILE=/tmp/ov/db.sqlite node scripts/video/record.js electricien out-electricien
//   bash scripts/video/mux.sh electricien     -> final/ouvrago-electricien.mp4 (+ affiche .jpg)
const { chromium } = require('playwright');
const { DatabaseSync } = require('node:sqlite');
const TR = require('../../src/trades');
const trade = process.argv[2], outDir = process.argv[3];
const BASE = 'http://localhost:3000';
const W = 1280, H = 720;
const T = TR.TRADES[trade];
const PLURAL = { electricien: 'électriciens', plombier: 'plombiers', chauffagiste: 'chauffagistes', renovation: 'entreprises de rénovation' }[trade];
const works = T.work.slice(0, 3).map((w) => w[0].toLowerCase());
const entretien = T.entretien > 0;
const CAP = [
  ['1. Vos clients demandent un devis en ligne, à votre nom', `${works[0][0].toUpperCase() + works[0].slice(1)}, ${works[1]}, ${works[2]}… en français ou en néerlandais, avec photos`],
  ['2. Tout arrive dans votre tableau de bord', "Demandes, devis en cours, relances : vous voyez quoi faire en un coup d'œil"],
  ['3. Un appel manqué ? Le client reçoit un SMS tout de suite', "Il décrit son besoin sans avoir besoin de vous rappeler"],
  ['4. Le devis se fait en quelques minutes', 'Lignes, TVA 21 %, 6 % ou autoliquidation, totaux calculés'],
  ['5. Le client le reçoit par SMS et par e-mail', "Il l'ouvre sur son téléphone et l'accepte en un clic"],
  ['6. Sans réponse ? Les relances partent toutes seules', "À J+2, J+7 et J+14, et tout s'arrête dès que le client répond"],
  ['7. Visites et chantiers dans votre agenda', 'Le client réserve son créneau, et reçoit un rappel la veille'],
  ["8. Chantier terminé : la demande d'avis Google part seule", entretien ? "Plus d'avis, sans y penser. Et le rappel d'entretien au bon moment" : "Plus d'avis Google, sans y penser"],
  ['9. Vos anciens clients importés en deux minutes', 'Depuis votre téléphone, Gmail, Outlook ou Excel. Aucun message envoyé'],
  ['10. Et chaque mois, votre bilan', 'Demandes reçues, devis signés grâce aux relances, avis Google'],
];

const OVERLAY = `(() => {
  const css = '.demobar{display:none!important}#ov-cur{position:fixed;z-index:2147483647;width:22px;height:22px;pointer-events:none;left:-50px;top:-50px;transition:none}#ov-cap{position:fixed;z-index:2147483646;left:50%;bottom:34px;transform:translateX(-50%);background:rgba(17,17,17,.92);color:#fff;font:600 19px/1.3 Inter,system-ui,sans-serif;padding:12px 22px 12px;border-radius:12px;text-align:center;max-width:1000px;box-shadow:0 8px 30px rgba(0,0,0,.25);pointer-events:none;opacity:0;transition:opacity .35s}#ov-cap small{display:block;font-weight:400;font-size:14.5px;opacity:.85;margin-top:3px}';
  const add = () => { if (document.getElementById('ov-cur') || !document.body) return;
    const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
    const c = document.createElement('div'); c.id = 'ov-cur'; c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7.5 19 2.6-7.6L21 10.8z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'; document.body.appendChild(c);
    const p = document.createElement('div'); p.id = 'ov-cap'; document.body.appendChild(p);
    if (window.__pos) { c.style.left = window.__pos[0] + 'px'; c.style.top = window.__pos[1] + 'px'; }
    document.addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    document.documentElement.style.scrollBehavior = 'auto';
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();`;

(async () => {
  const browser = await chromium.launch();
  // Compte démo du métier
  const setup = await browser.newContext();
  const sp = await setup.newPage();
  await sp.goto(`${BASE}/demo?metier=${trade}`);
  await sp.click(`input[value=${trade}]`, { force: true });
  await Promise.all([sp.waitForURL('**/app'), sp.click('form[action="/demo"] button')]);
  // Appel manqué tout frais : le SMS au client apparaît en tête des messages.
  await sp.evaluate(async () => { const b = new URLSearchParams({ from: '0478 21 43 65' }); await fetch('/app/integration/test-appel', { method: 'POST', body: b }); });
  const cookies = await setup.cookies();
  await setup.close();
  const db = new DatabaseSync(process.env.DATABASE_FILE || '/tmp/ov/db.sqlite', { readOnly: true });
  const acc = db.prepare('SELECT id, slug FROM accounts WHERE is_demo=1 ORDER BY id DESC').get();
  const leads = db.prepare('SELECT id, first_name, status, token FROM leads WHERE account_id=? ORDER BY id').all(acc.id);
  const L = (fn) => leads.find((l) => l.first_name === fn);
  const sophie = L('Sophie'), nadia = L('Nadia');

  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: outDir, size: { width: W, height: H } }, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  await ctx.addCookies(cookies);
  await ctx.addInitScript(OVERLAY);
  const page = await ctx.newPage();
  const t0 = Date.now();
  const marks = [];
  const wait = (ms) => page.waitForTimeout(ms);
  let pos = [W / 2, H / 2];
  async function move(x, y, ms = 700) {
    const steps = Math.max(8, Math.round(ms / 25));
    const [x0, y0] = pos;
    for (let i = 1; i <= steps; i++) {
      const k = i / steps, e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
      await wait(ms / steps);
    }
    pos = [x, y];
    await page.evaluate((p) => { window.__pos = p; }, pos);
  }
  async function moveTo(sel, ms) {
    const el = page.locator(sel).first();
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const b = await el.boundingBox(); if (!b) return;
    await move(b.x + Math.min(b.width / 2, 60), b.y + b.height / 2, ms);
  }
  async function scroll(dy, ms = 1200) {
    const steps = Math.round(ms / 30);
    for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, dy / steps); await wait(30); }
  }
  async function go(url) {
    await page.goto(BASE + url, { waitUntil: 'load' });
    await page.mouse.move(pos[0], pos[1]);
  }
  async function cap(i) {
    const [a, b] = CAP[i];
    await page.evaluate(([a, b]) => { const p = document.getElementById('ov-cap'); if (!p) return; p.innerHTML = a + '<small>' + b + '</small>'; requestAnimationFrame(() => { p.style.opacity = 1; }); }, [a, b]);
  }
  async function card(html) {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
      body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:linear-gradient(180deg,#f6f8ff,#fff);font-family:Inter,system-ui,sans-serif;color:#111;text-align:center}
      .logo{display:inline-flex;align-items:center;gap:10px;font-weight:700;font-size:30px;margin-bottom:22px}
      .logo i{width:38px;height:38px;border-radius:10px;background:#2453d4;display:inline-block;position:relative}
      .logo i:after{content:'';position:absolute;left:9px;top:10px;width:20px;height:18px;border:3px solid #fff;border-top:none;border-radius:0 0 4px 4px}
      h1{font-size:44px;line-height:1.15;margin:0 0 16px;letter-spacing:-.02em}h1 b{color:#2453d4;font-weight:700}
      .tag{display:inline-block;background:#eaf0ff;color:#2453d4;font-weight:600;font-size:17px;padding:7px 16px;border-radius:99px;margin-bottom:22px}
      p{font-size:20px;color:#444;margin:6px 0}.small{font-size:15px;color:#2453d4;font-weight:600;margin-top:18px}
      .fade{animation:f .6s ease both}@keyframes f{from{opacity:0;transform:translateY(8px)}to{opacity:1}}</style></head><body><div class="fade">${html}</div></body></html>`);
  }
  const mark = (n) => marks.push([n, (Date.now() - t0) / 1000]);

  // Carte d'ouverture
  mark('intro');
  await card(`<div class="logo"><i></i>Ouvrago</div><br><span class="tag">Pour les ${PLURAL}</span><h1>Plus de devis signés,<br><b>sans y passer vos soirées.</b></h1><p>Le logiciel des ${PLURAL}, en une minute et quelques secondes.</p><p class="small">Images de la démo en ligne · ${db.prepare('SELECT company_name FROM accounts WHERE id=?').get(acc.id).company_name}, entreprise fictive</p>`);
  await wait(4200);

  // 1. Formulaire
  mark('form');
  await go(`/f/${acc.slug}`); await cap(0); await wait(700);
  await moveTo('select[name=work_type]', 900); await wait(300);
  await page.selectOption('select[name=work_type]', { index: 1 }).catch(() => {}); await wait(900);
  await scroll(420, 1500); await wait(800);
  await scroll(500, 1500); await wait(1000);

  // 2. Tableau de bord
  mark('dash');
  await go('/app'); await cap(1); await wait(1200);
  await move(420, 380, 900); await wait(1500);
  await move(900, 300, 900); await wait(1300);

  // 3. Messages (appel manqué)
  mark('msg');
  await go('/app/messages?statut=simule'); await cap(2); await wait(1000);
  await moveTo('table tr:nth-child(2) td:nth-child(3)', 900); await wait(2200);
  await move(700, 420, 900); await wait(1800);

  // 4. Devis
  mark('devis');
  await go(`/app/demandes/${sophie.id}/devis`); await cap(3); await wait(1000);
  await move(700, 300, 800); await wait(800);
  const add = page.locator('text=Ajouter une ligne').first();
  if (await add.count()) { await moveTo('text=Ajouter une ligne', 800); await wait(300); }
  await scroll(300, 1200); await wait(1800);

  // 5. Devis vu par le client (mobile-like)
  mark('client');
  await go(`/c/${sophie.token}`); await cap(4); await wait(1000);
  await scroll(300, 1400); await wait(700);
  await moveTo('button.ok', 900); await wait(2200);

  // 6. Relances sur la fiche
  mark('relances');
  await go(`/app/demandes/${sophie.id}`); await cap(5); await wait(1200);
  await move(1000, 420, 900); await wait(800);
  await scroll(350, 1400); await wait(2300);

  // 7. Agenda
  mark('agenda');
  await go('/app/agenda'); await cap(6); await wait(1200);
  await move(800, 450, 900); await wait(1500);
  await scroll(260, 1400); await wait(2000);

  // 8. Avis Google
  mark('avis');
  await go(`/app/demandes/${nadia.id}`); await cap(7); await wait(800);
  const av = page.locator('h3:has-text("Avis Google")').first();
  if (await av.count()) { await page.evaluate(() => { const h = [...document.querySelectorAll('h3')].find((x) => /Avis Google/.test(x.textContent)); if (h) { const y = h.getBoundingClientRect().top + scrollY - 180; const s = scrollY, t = performance.now(); const f = (n) => { const k = Math.min(1, (n - t) / 1200); scrollTo(0, s + (y - s) * (k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2)); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); } }); await wait(1300); }
  await move(420, 300, 900); await wait(1000);
  await move(1000, 380, 900); await wait(2200);

  // 9. Import
  mark('import');
  await go('/app/importer'); await cap(8); await wait(1200);
  await move(600, 330, 900); await wait(1200);
  await scroll(250, 1000); await wait(2200);

  // 10. Bilan
  mark('bilan');
  await go('/app/rapport'); await cap(9); await wait(1200);
  await move(560, 300, 900); await wait(800);
  await scroll(400, 1500); await wait(2200);

  // Fin
  mark('fin');
  await card(`<div class="logo"><i></i>Ouvrago</div><h1>Essayez-le vous-même</h1><p>Démo ${{ electricien: 'électricien', plombier: 'plombier', chauffagiste: 'chauffagiste', renovation: 'rénovation' }[trade]} en ligne, sans inscription : <b>app.ouvrago.be/demo</b></p><p class="small">ouvrago.be · 0478 75 36 18</p>`);
  await wait(4500);
  mark('end');
  const vpath = await page.video().path();
  await ctx.close(); await browser.close();
  require('fs').writeFileSync(`${outDir}/marks.json`, JSON.stringify({ video: vpath, marks }));
  console.log(vpath, marks.map((m) => m.join('@')).join(' '));
})();
