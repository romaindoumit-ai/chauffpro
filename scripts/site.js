// Génère les pages du site vitrine (fonctions, métiers, tarifs, à propos), la rubrique « Conseils » et le plan du site pour Google.
// Usage : npm run site   (à relancer après une modification de scripts/site-pages.js ou scripts/conseils-articles.js)
//   site/<slug>.html              une page par fonction, par métier, etc.
//   site/conseils.html            liste des articles
//   site/conseils/<slug>.html     un fichier par article
//   site/sitemap.xml              toutes les pages, à jour
const fs = require('node:fs');
const path = require('node:path');
const ARTICLES = require('./conseils-articles');
const { PAGES, SHOTS } = require('./site-pages');

const SITE = 'https://ouvrago.be';
const out = path.join(__dirname, '..', 'site');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const frDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-BE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Brussels' });
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

const LOGO = '<svg viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#2b54d4"/><path d="M100 250 L256 116 L412 250" fill="none" stroke="#fff" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/><circle cx="256" cy="320" r="72" fill="none" stroke="#fff" stroke-width="40"/></svg>';
const CSS = `:root{--c:#2b54d4;--c2:#1e3fa8;--soft:#eef2fd;--txt:#1f2328;--mut:#5f6673;--line:#e5e7eb;--bg:#fff;color-scheme:light}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:var(--txt);background:var(--bg);font-size:18px;line-height:1.65}
a{color:var(--c)}.in{max-width:740px;margin:0 auto;padding:0 18px}
header{border-bottom:1px solid var(--line)}header .in{display:flex;align-items:center;justify-content:space-between;height:64px;max-width:1060px;gap:12px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px;color:var(--txt);text-decoration:none}.logo svg{width:32px;height:32px;flex:none}
nav{display:flex;gap:18px;align-items:center;font-size:15px}nav a{color:var(--mut);text-decoration:none}nav a:hover{color:var(--txt)}
.btn{display:inline-block;background:var(--c);color:#fff!important;border-radius:10px;padding:11px 18px;font-weight:700;text-decoration:none;font-size:16px}.btn:hover{background:var(--c2)}
.btn.sec{background:#fff;color:var(--c)!important;border:2px solid var(--c);padding:9px 16px}
main{padding:36px 0 56px}h1{font-size:36px;line-height:1.18;margin:0 0 12px;letter-spacing:-.01em}h2{font-size:24px;line-height:1.3;margin:36px 0 10px}
.meta{color:var(--mut);font-size:15px;margin:0 0 28px}.crumbs{font-size:14px;color:var(--mut);margin:0 0 14px}.crumbs a{color:var(--mut)}
blockquote{margin:16px 0;padding:14px 18px;background:var(--soft);border-left:4px solid var(--c);border-radius:0 10px 10px 0;font-size:17px}
ul{padding-left:22px}li{margin:6px 0}
.cta{margin:44px 0 0;padding:24px;border:1px solid var(--line);border-radius:16px;background:#f6f7f9}.cta h2{margin:0 0 8px;font-size:21px}.cta p{margin:0 0 16px;color:var(--mut);font-size:16px}.cta .btns{display:flex;gap:10px;flex-wrap:wrap}
.list{list-style:none;padding:0;margin:0}.list li{margin:0 0 14px;padding:20px 22px;border:1px solid var(--line);border-radius:14px}
.list h2{font-size:21px;margin:0 0 6px}.list h2 a{color:var(--txt);text-decoration:none}.list h2 a:hover{color:var(--c)}.list p{margin:0;color:var(--mut);font-size:16px}
.more{margin-top:40px}.more h2{font-size:19px}
footer{border-top:1px solid var(--line);color:var(--mut);font-size:14px;padding:22px 0}footer a{color:var(--mut)}footer .in{max-width:1060px}
@media(max-width:860px){nav a.hide{display:none}}
@media(max-width:600px){body{font-size:17px}h1{font-size:28px}h2{font-size:21px}}`;

// Pages par fonction et par métier : même style, sur toute la largeur, avec des captures.
const WIDE = `:focus-visible{outline:3px solid var(--c);outline-offset:2px;border-radius:4px}
main{padding:0}main .in{max-width:1060px;padding:0 20px}img{max-width:100%;height:auto}h1,h2{text-wrap:balance}
.crumbs{margin:0 0 16px}.top{background:var(--soft);padding:34px 0 56px}.top h1{font-size:42px;margin:0 0 16px}.top .lead{font-size:20px;line-height:1.5;margin:0 0 22px}
.split{display:grid;grid-template-columns:1fr 1fr;gap:52px;align-items:center}.split.pc{grid-template-columns:1fr 1.25fr}.split.pc.rev{grid-template-columns:1.25fr 1fr}.solo{max-width:740px}
.rev figure{order:-1}
.btns{display:flex;gap:12px;flex-wrap:wrap}.price1{font-size:16px;margin:16px 0 0}
section{padding:52px 0;border-top:1px solid var(--line)}.top+section{border-top:0}section h2{font-size:29px;line-height:1.22;margin:0 0 12px;letter-spacing:-.01em}section p{margin:0 0 14px}section ul,section ol{margin:0 0 14px;padding-left:22px}
figure{margin:0}figure a{display:block;cursor:zoom-in}figure img{display:block}figcaption{font-size:13.5px;color:var(--mut);margin-top:10px}
figure.pc img{width:100%;border:1px solid var(--line);border-radius:12px;box-shadow:0 14px 38px rgba(30,63,168,.13)}
figure.tel{text-align:center}figure.tel a{max-width:270px;margin:0 auto}figure.tel img{width:100%;border:6px solid #1f2328;border-radius:28px;background:#1f2328}
.photo img{display:block;border-radius:18px;max-width:330px;width:100%;margin:0 auto}
video{display:block;width:100%;height:auto;border-radius:14px;border:1px solid var(--line);background:var(--soft)}
.tbl{overflow-x:auto;margin:0 0 14px}table{border-collapse:collapse;width:100%;font-size:16.5px;line-height:1.4}th,td{text-align:left;vertical-align:top;padding:13px 14px 13px 0;border-bottom:1px solid var(--line)}tbody th{font-weight:500;color:var(--mut)}td{min-width:130px}
details{border-top:1px solid var(--line);max-width:780px}details:last-of-type{border-bottom:1px solid var(--line)}summary{cursor:pointer;font-weight:700;padding:15px 0}details p{color:var(--mut);margin:0;padding:0 0 18px}
.links{list-style:none;padding:0!important;margin:0!important;display:grid;grid-template-columns:repeat(3,1fr);gap:0 32px}.links li{margin:0;border-top:1px solid var(--line);padding:16px 0}.links a{font-weight:700}.links p{margin:4px 0 0;color:var(--mut);font-size:15.5px;line-height:1.45}
.end{background:var(--c2);color:#fff;border:0}.end .btn{background:#fff;color:var(--c2)!important}.end .btn:hover{background:var(--soft)}.end .btn.sec{background:none;color:#fff!important;border:2px solid #fff}.end a:not(.btn){color:#fff}
.zoom{border:0;border-radius:14px;padding:14px;max-width:96vw;max-height:94vh;background:#fff}.zoom::backdrop{background:rgba(15,20,35,.72)}.zoom img{display:block;width:auto;height:auto;max-width:100%;max-height:calc(94vh - 80px);margin:0 auto}.zoom button{display:block;margin:0 0 10px auto;font:inherit;font-size:15px;font-weight:700;border:1px solid var(--line);background:#fff;color:var(--txt);border-radius:8px;padding:7px 14px;cursor:pointer}
@media(max-width:860px){.split,.split.pc,.split.pc.rev,.links{grid-template-columns:1fr}.split{gap:30px}.rev figure{order:0}.top{padding:22px 0 40px}.top h1{font-size:31px}.top .lead{font-size:18px}section{padding:38px 0}section h2{font-size:24px}figure.tel a{max-width:230px}}
@media(max-width:480px){.btns .btn{width:100%;text-align:center}}`;

const PUBLISHER = { '@type': 'Organization', name: 'Ouvrago', url: `${SITE}/`, logo: { '@type': 'ImageObject', url: `${SITE}/logo-ouvrago.png`, width: 512, height: 512 } };

// Espaces insécables du français (« 49 € », « ? », numéro de téléphone), seulement dans le texte : pas dans les balises, styles et scripts.
const typo = (html) => html.split(/(<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]*>)/).map((t, i) => (i % 2 ? t : t
  .replace(/(\S) (?=[:?!€%»;])/g, '$1\u00a0').replace(/« /g, '«\u00a0').replace(/0478 75 36 18/g, '0478\u00a075\u00a036\u00a018'))).join('');

function page({ title, description, canonical, body, ld, type = 'article', wide }) {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${type}">
<meta property="og:locale" content="fr_BE">
<meta property="og:site_name" content="Ouvrago">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE}/partage.png">
<meta name="theme-color" content="#2b54d4">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
${ld.map(jsonLd).join('\n')}
<!-- Fichier généré par « npm run site » à partir de scripts/${wide ? 'site-pages' : 'conseils-articles'}.js : ne pas modifier à la main. -->
<style>${CSS}${wide ? `\n${WIDE}` : ''}</style>
</head>
<body>
<header><div class="in"><a class="logo" href="/">${LOGO}Ouvrago</a><nav aria-label="Navigation"><a class="hide" href="/#fonctions">Fonctions</a><a class="hide" href="/#metiers">Métiers</a><a class="hide" href="/tarifs.html">Tarifs</a><a class="hide" href="/conseils.html">Conseils</a><a class="btn" href="/#contact">Rappelez-moi</a></nav></div></header>
<main>${wide ? '' : '<div class="in">'}
${body}
${wide ? '' : '</div>'}</main>
<footer><div class="in"><p>${['fonction', 'metier', 'autre'].flatMap((g) => PAGES.filter((p) => p.group === g)).map((p) => `<a href="/${p.slug}.html">${p.nav}</a>`).join(' · ')} · <a href="/conseils.html">Conseils</a></p>© 2026 Ouvrago · Bruxelles · <a href="mailto:contact@ouvrago.be">contact@ouvrago.be</a> · <a href="tel:+32478753618">0478 75 36 18</a> · <a href="/mentions-legales.html">Mentions légales</a> · <a href="/confidentialite.html">Confidentialité</a> · <a href="/conditions-generales.html">Conditions générales</a></div></footer>
${wide ? '<script src="/site.js" defer></script>\n' : ''}<script src="/visites.js" defer></script>
</body>
</html>
`;
}

const CTA = `<aside class="cta"><h2>Et si vos relances partaient toutes seules ?</h2><p>Ouvrago est un logiciel pour les artisans du bâtiment en Belgique : <a href="/demande-devis-mini-site.html">formulaire de devis à votre nom</a>, <a href="/relance-devis.html">relances par e-mail à J+2, J+7 et J+14</a> (même pour un devis fait dans un autre logiciel) et <a href="/avis-google.html">demande d'avis Google</a> après le chantier. L'envoi de SMS n'est pas encore disponible. 49 € par mois, sans engagement.</p><div class="btns"><a class="btn" href="https://app.ouvrago.be/demo">Essayer la démo</a><a class="btn sec" href="/#contact">Être rappelé</a></div></aside>`;

fs.mkdirSync(path.join(out, 'conseils'), { recursive: true });
const sorted = [...ARTICLES].sort((a, b) => b.date.localeCompare(a.date));

for (const a of ARTICLES) {
  const url = `${SITE}/conseils/${a.slug}.html`;
  const others = sorted.filter((x) => x.slug !== a.slug).slice(0, 3);
  const body = `<p class="crumbs"><a href="/">Accueil</a> › <a href="/conseils.html">Conseils</a></p>
<article>
<h1>${esc(a.title)}</h1>
<p class="meta">Par Romain Doumit, Ouvrago · ${frDate(a.date)} · ${a.minutes} min de lecture</p>
${a.body.trim()}
</article>
${CTA}
${others.length ? `<div class="more"><h2>À lire aussi</h2><ul>${others.map((o) => `<li><a href="/conseils/${o.slug}.html">${esc(o.title)}</a></li>`).join('')}</ul></div>` : ''}`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'Article', headline: a.title, description: a.description, datePublished: a.date, dateModified: a.updated || a.date, inLanguage: 'fr-BE', mainEntityOfPage: url, image: `${SITE}/partage.png`, author: { '@type': 'Person', name: 'Romain Doumit', url: `${SITE}/#qui` }, publisher: PUBLISHER },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Accueil', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: 'Conseils', item: `${SITE}/conseils.html` }, { '@type': 'ListItem', position: 3, name: a.short || a.title }] },
  ];
  fs.writeFileSync(path.join(out, 'conseils', `${a.slug}.html`), typo(page({ title: `${a.title} · Ouvrago`, description: a.description, canonical: url, body, ld })));
  console.log(`site/conseils/${a.slug}.html`);
}

const listBody = `<h1>Conseils pour les artisans</h1>
<p class="meta">Des conseils concrets pour gagner plus de chantiers sans y passer vos soirées : appels manqués, devis, relances, avis Google.</p>
<ul class="list">${sorted.map((a) => `<li><h2><a href="/conseils/${a.slug}.html">${esc(a.title)}</a></h2><p>${esc(a.description)}</p></li>`).join('')}</ul>
${CTA}`;
fs.writeFileSync(path.join(out, 'conseils.html'), typo(page({ title: 'Conseils pour les artisans du bâtiment · Ouvrago', description: 'Conseils pratiques pour les artisans du bâtiment en Belgique : appels manqués, relance des devis, avis Google.', canonical: `${SITE}/conseils.html`, body: listBody, type: 'website', ld: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Conseils pour les artisans', url: `${SITE}/conseils.html`, publisher: PUBLISHER }] })));
console.log('site/conseils.html');

// ---- Pages par fonction, par métier, tarifs, à propos ----
const bySlug = Object.fromEntries(PAGES.map((p) => [p.slug, p]));
const isTel = (k) => SHOTS[k][0] < SHOTS[k][1];
const figure = (k, first) => {
  const [w, h, alt] = SHOTS[k];
  return `<figure class="${isTel(k) ? 'tel' : 'pc'}"><a href="/captures/${k}.webp" data-zoom><img src="/captures/${k}.webp" width="${w}" height="${h}" alt="${esc(alt)}"${first ? ' fetchpriority="high"' : ' loading="lazy"'}></a><figcaption>Le vrai logiciel, avec des clients fictifs.</figcaption></figure>`;
};
const GROUPS = { fonction: 'Fonctions', metier: 'Métiers' };

for (const p of PAGES) {
  const url = `${SITE}/${p.slug}.html`;
  const demo = `https://app.ouvrago.be/demo${p.trade ? `?metier=${p.trade}` : ''}`;
  const group = GROUPS[p.group];
  const buttons = `<div class="btns">${p.signup ? '<a class="btn" href="https://app.ouvrago.be/inscription">Créer mon compte</a>' : '<a class="btn" href="/#contact">Rappelez-moi</a>'}<a class="btn sec" href="${demo}">Essayer la démo</a></div>`;
  const side = p.photo ? '<div class="photo"><img src="/romain.webp" width="680" height="850" alt="Romain Doumit, fondateur d\'Ouvrago" fetchpriority="high"></div>' : p.shot ? figure(p.shot, true) : '';
  const parts = p.parts.map(([t, html, shot], i) => {
    const words = `<div><h2>${esc(t)}</h2>${html}</div>`;
    return `<section><div class="in">${shot ? `<div class="split${isTel(shot) ? '' : ' pc'}${i % 2 ? '' : ' rev'}">${words}${figure(shot)}</div>` : `<div class="solo">${words}</div>`}</div></section>`;
  }).join('\n');
  const body = `<div class="top"><div class="in"><p class="crumbs"><a href="/">Accueil</a> › ${group ? `<a href="/#${p.group === 'metier' ? 'metiers' : 'fonctions'}">${group}</a> › ` : ''}${p.nav}</p>
<div class="${side ? `split${p.shot && !isTel(p.shot) ? ' pc' : ''}` : 'solo'}"><div><h1>${esc(p.h1)}</h1><p class="lead">${esc(p.lead)}</p>${buttons}<p class="price1"><b>49 € par mois</b>, sans engagement. La démo est sans inscription.</p></div>${side}</div></div></div>
${parts}
${p.video ? `<section><div class="in"><div class="split pc"><div><h2>La démo ${esc(p.nav.toLowerCase())} en 30 secondes</h2><p>Une demande arrive, le devis part, le client oublie de répondre. Tout est écrit à l'écran, le son n'est pas nécessaire.</p></div><video controls playsinline preload="none" poster="/demo/${p.video}-affiche.jpg" width="1280" height="720"><source src="/demo/${p.video}.mp4" type="video/mp4"></video></div></div></section>` : ''}
${p.faq.length ? `<section><div class="in"><h2>Questions fréquentes</h2>${p.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>` : ''}
<section><div class="in"><h2>À voir aussi</h2><ul class="links">${p.links.map((k) => `<li><a href="/${k}.html">${bySlug[k].nav}</a><p>${esc(bySlug[k].lead)}</p></li>`).join('')}</ul>${p.article ? `<p style="margin:18px 0 0">Notre conseil à lire : <a href="/conseils/${p.article}.html">${esc(ARTICLES.find((a) => a.slug === p.article).title)}</a></p>` : ''}</div></section>
<section class="end"><div class="in"><h2>On en parle 15 minutes ?</h2><p>On regarde votre cas : votre métier, votre commune, un de vos vrais devis. Vous pouvez aussi m'appeler au <a href="tel:+32478753618">0478 75 36 18</a>.</p><div class="btns"><a class="btn" href="/#contact">Rappelez-moi</a><a class="btn sec" href="${demo}">Essayer la démo</a></div></div></section>`;
  const crumbs = [['Accueil', `${SITE}/`], [p.nav, url]];
  const ld = [
    { '@context': 'https://schema.org', '@type': p.slug === 'a-propos' ? 'AboutPage' : 'WebPage', '@id': url, url, name: p.h1, description: p.description, inLanguage: 'fr-BE', dateModified: p.updated, isPartOf: { '@id': `${SITE}/#site` }, about: { '@id': p.slug === 'a-propos' ? `${SITE}/#organisation` : `${SITE}/#logiciel` }, ...(p.shot ? { primaryImageOfPage: `${SITE}/captures/${p.shot}.webp` } : {}) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) },
  ];
  fs.writeFileSync(path.join(out, `${p.slug}.html`), typo(page({ title: p.title, description: p.description, canonical: url, body, ld, type: 'website', wide: true })));
  console.log(`site/${p.slug}.html`);
}

// Plan du site : Google s'en sert pour découvrir les pages et voir lesquelles ont changé.
const HOME_UPDATED = '2026-12-27'; // à changer quand la page d'accueil (site/index.html) change vraiment
const LEGAL_UPDATED = '2026-12-27'; // à changer avec VERSION dans src/legal.js
const latest = sorted[0] ? sorted[0].updated || sorted[0].date : HOME_UPDATED;
const urls = [
  ['/', HOME_UPDATED],
  ...PAGES.map((p) => [`/${p.slug}.html`, p.updated]),
  ['/conseils.html', latest],
  ...sorted.map((a) => [`/conseils/${a.slug}.html`, a.updated || a.date]),
  ...['mentions-legales', 'confidentialite', 'conditions-generales'].map((slug) => [`/${slug}.html`, LEGAL_UPDATED]),
];
fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, d]) => `  <url>\n    <loc>${SITE}${u}</loc>\n    <lastmod>${d}</lastmod>\n  </url>`).join('\n')}
</urlset>
`);
console.log('site/sitemap.xml');
