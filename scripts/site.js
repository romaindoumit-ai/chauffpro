// Génère la rubrique « Conseils » du site vitrine et le plan du site pour Google.
// Usage : npm run site   (à relancer après avoir ajouté ou modifié un article dans scripts/conseils-articles.js)
//   site/conseils.html            liste des articles
//   site/conseils/<slug>.html     un fichier par article
//   site/sitemap.xml              toutes les pages, à jour
const fs = require('node:fs');
const path = require('node:path');
const ARTICLES = require('./conseils-articles');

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
@media(max-width:600px){body{font-size:17px}h1{font-size:28px}h2{font-size:21px}nav a.hide{display:none}}`;

const PUBLISHER = { '@type': 'Organization', name: 'Ouvrago', url: `${SITE}/`, logo: { '@type': 'ImageObject', url: `${SITE}/logo-ouvrago.png`, width: 512, height: 512 } };

function page({ title, description, canonical, body, ld, type = 'article', root = '' }) {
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
<!-- Fichier généré par « npm run site » à partir de scripts/conseils-articles.js : ne pas modifier à la main. -->
<style>${CSS}</style>
</head>
<body>
<header><div class="in"><a class="logo" href="/">${LOGO}Ouvrago</a><nav aria-label="Navigation"><a class="hide" href="/#comment">Comment ça marche</a><a class="hide" href="/#tarifs">Tarifs</a><a href="/conseils.html">Conseils</a><a class="btn" href="/#contact">Rappelez-moi</a></nav></div></header>
<main><div class="in">
${body}
</div></main>
<footer><div class="in">© 2026 Ouvrago · Bruxelles · <a href="mailto:contact@ouvrago.be">contact@ouvrago.be</a> · <a href="tel:+32478753618">0478 75 36 18</a> · <a href="/mentions-legales.html">Mentions légales</a> · <a href="/confidentialite.html">Confidentialité</a> · <a href="/conditions-generales.html">Conditions générales</a></div></footer>
<script src="/visites.js" defer></script>
</body>
</html>
`;
}

const CTA = `<aside class="cta"><h2>Et si vos relances partaient toutes seules ?</h2><p>Ouvrago est un logiciel pour les artisans du bâtiment en Belgique : formulaire de devis à votre nom, relances par e-mail à J+2, J+7 et J+14 (même pour un devis fait dans un autre logiciel) et demande d'avis Google après le chantier. L'envoi de SMS n'est pas encore disponible. 49 € par mois, sans engagement.</p><div class="btns"><a class="btn" href="https://app.ouvrago.be/demo">Essayer la démo</a><a class="btn sec" href="/#contact">Être rappelé</a></div></aside>`;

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
  fs.writeFileSync(path.join(out, 'conseils', `${a.slug}.html`), page({ title: `${a.title} · Ouvrago`, description: a.description, canonical: url, body, ld }));
  console.log(`site/conseils/${a.slug}.html`);
}

const listBody = `<h1>Conseils pour les artisans</h1>
<p class="meta">Des conseils concrets pour gagner plus de chantiers sans y passer vos soirées : appels manqués, devis, relances, avis Google.</p>
<ul class="list">${sorted.map((a) => `<li><h2><a href="/conseils/${a.slug}.html">${esc(a.title)}</a></h2><p>${esc(a.description)}</p></li>`).join('')}</ul>
${CTA}`;
fs.writeFileSync(path.join(out, 'conseils.html'), page({ title: 'Conseils pour les artisans du bâtiment · Ouvrago', description: 'Conseils pratiques pour les artisans du bâtiment en Belgique : appels manqués, relance des devis, avis Google.', canonical: `${SITE}/conseils.html`, body: listBody, type: 'website', ld: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Conseils pour les artisans', url: `${SITE}/conseils.html`, publisher: PUBLISHER }] }));
console.log('site/conseils.html');

// Plan du site : Google s'en sert pour découvrir les pages et voir lesquelles ont changé.
const HOME_UPDATED = '2026-12-25'; // à changer quand la page d'accueil (site/index.html) change vraiment
const latest = sorted[0] ? sorted[0].updated || sorted[0].date : HOME_UPDATED;
const urls = [
  ['/', HOME_UPDATED],
  ['/conseils.html', latest],
  ...sorted.map((a) => [`/conseils/${a.slug}.html`, a.updated || a.date]),
  ['/mentions-legales.html', '2026-12-02'],
  ['/confidentialite.html', '2026-12-02'],
  ['/conditions-generales.html', '2026-12-02'],
];
fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, d]) => `  <url>\n    <loc>${SITE}${u}</loc>\n    <lastmod>${d}</lastmod>\n  </url>`).join('\n')}
</urlset>
`);
console.log('site/sitemap.xml');
