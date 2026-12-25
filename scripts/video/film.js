// Fabrique les vidéos du site (30 s, sans voix) à partir de vraies pages de la démo locale.
// Usage, depuis la racine du dépôt :
//   DATABASE_FILE=/tmp/ov/db.sqlite BASE_URL=https://app.ouvrago.be npm start          (appli locale, autre terminal)
//   DATABASE_FILE=/tmp/ov/db.sqlite node scripts/video/film.js plombier h sortie.mp4   (h = paysage 1920×1080, v = vertical 1080×1920)
//   Ajouter « --general » pour « les artisans du bâtiment » au lieu du métier, « --planche » pour une image de contrôle (sortie.jpg).
//   MUSIQUE=chemin.mp3 pour changer la musique.
// Playwright et ffmpeg doivent être installés sur la machine (ils ne sont pas des dépendances de l'appli).
// Règle : n'annoncer ici que ce que le logiciel fait vraiment aujourd'hui (pas de SMS tant qu'ils ne sont pas actifs).
const { chromium } = require('playwright');
const { DatabaseSync } = require('node:sqlite');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const TR = require('../../src/trades');

const [trade = 'plombier', format = 'h', out = 'film.mp4'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const GENERAL = process.argv.includes('--general'), SHEET = process.argv.includes('--planche');
const APP = process.env.APP || 'http://localhost:3000';
const MUSIC = process.env.MUSIQUE || '/mnt/project-files/ouvrago-site/preuves/musique-demo.mp3';
const FPS = 30, V = format === 'v', W = V ? 1080 : 1920, H = V ? 1920 : 1080;
const PLURAL = { electricien: 'électriciens', plombier: 'plombiers', chauffagiste: 'chauffagistes', renovation: 'entreprises de rénovation', couvreur: 'couvreurs', menuisier: 'menuisiers', peintre: 'peintres' };
const FOR = GENERAL ? 'artisans du bâtiment' : PLURAL[trade] || `artisans (${TR.TRADES[trade].label.toLowerCase()})`;
const SCREEN = { w: 390, h: 720 }; // écran du téléphone, en pixels CSS

/** Photographie les vraies pages de la démo (pages entières, on les fait défiler ensuite dans le film). */
async function capture(browser) {
  const opts = { viewport: { width: SCREEN.w, height: SCREEN.h }, deviceScaleFactor: 2.5, isMobile: true, hasTouch: true, locale: 'fr-BE', timezoneId: 'Europe/Brussels' };
  const artisan = await browser.newContext(opts), client = await browser.newContext(opts);
  const a = await artisan.newPage(), c = await client.newPage();
  await a.goto(`${APP}/demo?metier=${trade}`);
  await Promise.all([a.waitForURL('**/app'), a.click('.demo-form button')]);
  const slug = (await a.getAttribute('a[href^="/f/"]', 'href')).split('/')[2];
  const db = new DatabaseSync(process.env.DATABASE_FILE || '/tmp/ov/db.sqlite', { readOnly: true });
  const acc = db.prepare('SELECT id, company_name FROM accounts WHERE slug=?').get(slug);
  const lead = db.prepare("SELECT id, token FROM leads WHERE account_id=? AND first_name='Sophie'").get(acc.id);
  const mailOf = (kind) => db.prepare("SELECT subject, html FROM messages WHERE account_id=? AND kind=? AND channel='email' AND html IS NOT NULL ORDER BY lead_id LIMIT 1").get(acc.id, kind);
  const shots = {};
  const shoot = async (page, name) => {
    await page.addStyleTag({ content: '.demobar,.tour,.tabbar{display:none!important}' });
    await page.evaluate(() => document.fonts.ready);
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    shots[name] = { src: `data:image/jpeg;base64,${(await page.screenshot({ fullPage: true, type: 'jpeg', quality: 92 })).toString('base64')}`, h };
  };
  const mail = async (name, kind) => {
    const m = mailOf(kind);
    await c.setContent(`<meta name="viewport" content="width=device-width"><div style="font:15px/1.4 system-ui,sans-serif;padding:18px 18px 14px;border-bottom:1px solid #ddd"><b style="font-size:19px">${m.subject}</b><br><span style="color:#555">De : ${acc.company_name}</span></div>${m.html}`);
    await shoot(c, name);
  };
  await c.goto(`${APP}/f/${slug}`);
  await c.selectOption('select[name=work_type]', { index: 1 });
  await c.fill('input[name=first_name]', 'Sophie'); await c.evaluate(() => document.activeElement.blur());
  await shoot(c, 'formulaire');
  await mail('relance', 'relance_1');
  await mail('avis', 'avis');
  await a.goto(`${APP}/app/rapport`); await shoot(a, 'bilan');
  await c.goto(`${APP}/c/${lead.token}`);
  const box = await c.locator('button.ok').boundingBox();
  const ok = { x: box.x + box.width / 2, y: box.y + box.height / 2 + (await c.evaluate(() => scrollY)) };
  await shoot(c, 'devis');
  await c.click('button.ok'); await c.waitForLoadState(); await shoot(c, 'merci');
  await artisan.close(); await client.close(); db.close();
  return { shots, ok, company: acc.company_name };
}

/** Scènes : durée en secondes, texte, écran, défilement [instant, position], appui [instant, x, y, écran suivant]. */
function storyboard({ shots, ok }) {
  const max = (n, y) => Math.max(0, Math.min(y, shots[n].h - SCREEN.h));
  const okY = max('devis', ok.y - 430);
  return [
    { d: 3.2, card: `<p class="for">Pour les ${FOR}</p><h1>Un devis sans réponse\u00a0?<br><em>Ouvrago le relance.</em></h1><p class="note">Images de la démo. Clients et montants fictifs.</p>` },
    { d: 4, t: 'Votre client demande un devis', s: 'Un formulaire à votre nom, en français et en néerlandais.', img: 'formulaire', scroll: [[1.2, 0], [2.8, max('formulaire', 420)]] },
    { d: 4.2, t: 'Il reçoit votre devis', s: 'Fait dans Ouvrago ou dans votre logiciel habituel.', img: 'devis', scroll: [[1.6, 0], [3, max('devis', 200)]] },
    { d: 5, t: 'Pas de réponse\u00a0?<br>Ouvrago le relance', s: 'Par e-mail, à votre nom, après 2, 7 et 14 jours.', img: 'relance', scroll: [[2.6, 0], [3.8, max('relance', 160)]] },
    { d: 4.6, t: 'Il accepte en un clic', s: 'Les relances s\'arrêtent, vous êtes prévenu.', img: 'devis', scroll: [[0, okY], [1, okY]], tap: [1.7, ok.x, ok.y - okY, 'merci'] },
    { d: 4.4, t: 'Chantier fini\u00a0?<br>Il demande l\'avis Google', s: 'À tous vos clients, sans tri. L\'avis reste sur votre fiche.', img: 'avis', scroll: [[2.4, 0], [3.4, max('avis', 120)]] },
    { d: 4.4, t: 'Chaque mois, votre bilan en euros', s: 'Dont les devis signés après une relance.', img: 'bilan', scroll: [[2.4, 0], [3.6, max('bilan', 50)]] },
    { d: 3.8, card: '<h1>Essayez la démo,<br><em>sans inscription.</em></h1><p class="url">app.ouvrago.be/demo</p><p class="for">49 € par mois, sans engagement · 0478 75 36 18</p>' },
  ];
}

const LOGO = '<svg viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#2b54d4"/><path d="M100 250 L256 116 L412 250" fill="none" stroke="#fff" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/><circle cx="256" cy="320" r="72" fill="none" stroke="#fff" stroke-width="40"/></svg>';
function stage(scenes, shots) {
  const font = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'fonts', 'inter.woff2')).toString('base64');
  const k = (V ? 1240 : 930) / SCREEN.h; // agrandissement du téléphone
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,${font}) format("woff2")}
*{box-sizing:border-box}body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#eef2fd;font-family:Inter;color:#1f2328;position:relative}
.sc{position:absolute;inset:0;opacity:0}
.logo{position:absolute;display:flex;align-items:center;gap:16px;font-weight:800;font-size:${V ? 44 : 40}px;${V ? 'left:80px;top:96px' : 'left:120px;top:90px'}}.logo svg{width:60px;height:60px}
.txt{position:absolute;${V ? 'left:80px;right:80px;top:200px' : 'left:120px;width:960px;top:50%;transform:translateY(-50%)'}}
.txt h2{margin:0 0 22px;font-size:${V ? 72 : 80}px;line-height:1.08;letter-spacing:-.025em;font-weight:800;text-wrap:balance}
.txt p{margin:0;font-size:${V ? 38 : 38}px;line-height:1.35;color:#454c58;text-wrap:balance}
.tel{position:absolute;width:${SCREEN.w * k + 28}px;height:${SCREEN.h * k + 28}px;border:14px solid #1f2328;border-radius:70px;overflow:hidden;background:#fff;${V ? 'left:50%;margin-left:-' + (SCREEN.w * k + 28) / 2 + 'px;top:560px' : 'right:250px;top:61px'};box-shadow:0 30px 80px rgba(30,63,168,.25)}
.tel .pg{position:absolute;left:0;top:0;width:${SCREEN.w}px;height:${SCREEN.h}px;transform-origin:0 0;transform:scale(${k})}
.tel img{position:absolute;left:0;top:0;width:${SCREEN.w}px}
.tap{position:absolute;width:56px;height:56px;margin:-28px;border-radius:50%;background:rgba(43,84,212,.4);border:3px solid #2b54d4;opacity:0}
.card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 70px}
.card h1{font-size:${V ? 96 : 116}px;line-height:1.08;letter-spacing:-.03em;font-weight:800;margin:26px 0 34px}.card em{font-style:normal;color:#2b54d4}
.card p{margin:0;font-size:${V ? 36 : 38}px;color:#454c58}.card .for{font-weight:600;color:#1e3fa8}.card .url{font-size:${V ? 58 : 66}px;font-weight:800;color:#fff;background:#2b54d4;border-radius:22px;padding:22px 44px;margin:0 0 40px}
</style><body>${scenes.map((s) => `<div class="sc">${s.card ? `<div class="card">${s.card}</div>` : `<div class="txt"><h2>${s.t}</h2><p>${s.s}</p></div><div class="tel"><div class="pg"><img class="i1" src="${shots[s.img].src}">${s.tap ? `<img class="i2" src="${shots[s.tap[3]].src}" style="opacity:0"><div class="tap" style="left:${s.tap[1]}px;top:${s.tap[2]}px"></div>` : ''}</div></div>`}</div>`).join('')}<div class="logo">${LOGO}Ouvrago</div>
<script>
const S=${JSON.stringify(scenes.map(({ d, scroll, tap }) => ({ d, scroll, tap: tap && tap[0] })))},E=[...document.querySelectorAll('.sc')];
const c=(x)=>Math.max(0,Math.min(1,x)),e=(x)=>{x=c(x);return x*x*(3-2*x)};
// Place l'image à l'instant t et renvoie un résumé de l'état : deux instants identiques donnent la même image.
window.seek=(t)=>{let b=0,key='';E.forEach((el,i)=>{const s=S[i],u=t-b;b+=s.d;
  const o=u<0||u>=s.d+.3?0:i&&u<.3?e(u/.3):1;el.style.opacity=o;if(!o)return;key+=i+':'+o.toFixed(3);
  if(s.scroll){const [[t0,y0],[t1,y1]]=s.scroll,y=y0+(y1-y0)*e((u-t0)/(t1-t0));el.querySelector('.i1').style.transform='translateY('+-y+'px)';key+='/'+y.toFixed(2)}
  if(s.tap){const k=u-s.tap,r=el.querySelector('.tap'),a=k<0?0:k<.15?k/.15:c(1-(k-.35)/.2),q=e((k-.45)/.25);r.style.opacity=a;r.style.transform='scale('+(1.5-.5*e(k/.2))+')';el.querySelector('.i2').style.opacity=q;key+='/'+a.toFixed(2)+q.toFixed(2)}
});document.querySelector('.logo').style.opacity=1;return key};
</script>`;
}

(async () => {
  const browser = await chromium.launch();
  const cap = await capture(browser);
  const scenes = storyboard(cap), total = scenes.reduce((n, s) => n + s.d, 0);
  const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  await page.setContent(stage(scenes, cap.shots));
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())); });
  const frame = (t) => page.evaluate((x) => window.seek(x), t);
  const shot = () => page.screenshot({ type: 'jpeg', quality: 93 });
  const poster = out.replace(/\.mp4$/, '-affiche.jpg');
  if (SHEET) {
    const pics = []; let b = 0;
    for (const s of scenes) { for (const u of s.card ? [1] : [1, s.d - 0.3]) { await frame(b + u); pics.push((await shot()).toString('base64')); } b += s.d; }
    await page.setViewportSize({ width: V ? 1960 : 1960, height: V ? 1010 : 850 });
    await page.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap;gap:8px;background:#777">${pics.map((p) => `<img src="data:image/jpeg;base64,${p}" style="width:${V ? 272 : 484}px">`).join('')}`);
    await page.screenshot({ path: out.replace(/\.mp4$/, '.jpg'), type: 'jpeg', fullPage: true });
    return browser.close();
  }
  await frame(1.5); fs.writeFileSync(poster, await page.screenshot({ type: 'jpeg', quality: 80 }));
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-i', MUSIC,
    '-filter_complex', `[0:v]scale=in_range=pc:out_range=tv,format=yuv420p[v];[1:a]atrim=0:${total},asetpts=PTS-STARTPTS,afade=t=out:st=${total - 2}:d=2[a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '96k', '-t', String(total), out], { stdio: ['pipe', 'inherit', 'inherit'] });
  let last = null, buf = null;
  for (let i = 0; i < Math.round(total * FPS); i++) {
    const key = await frame(i / FPS);
    if (key !== last) { buf = await shot(); last = key; }
    if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
  }
  ff.stdin.end();
  const [code] = await once(ff, 'close');
  await browser.close();
  if (code) process.exit(code);
  console.log(`${out} · ${total.toFixed(1)} s`);
})();
