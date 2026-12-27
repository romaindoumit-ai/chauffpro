// Génère les pages légales du site vitrine (site/*.html) à partir de src/legal.js.
// Usage : npm run pages-legales   (à relancer après chaque modification de src/legal.js)
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/legal');

const LOGO = '<svg viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#2b54d4"/><path d="M100 250 L256 116 L412 250" fill="none" stroke="#fff" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/><circle cx="256" cy="320" r="72" fill="none" stroke="#fff" stroke-width="40"/></svg>';
const CSS = `:root{--c:#2b54d4;--txt:#1f2328;--mut:#5f6673;--line:#e5e7eb;--bg:#fff;color-scheme:light}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:var(--txt);background:var(--bg);font-size:16px;line-height:1.6}
a{color:var(--c)}.in{max-width:780px;margin:0 auto;padding:0 16px}
header{border-bottom:1px solid var(--line)}header .in{display:flex;align-items:center;justify-content:space-between;height:64px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px;color:var(--txt);text-decoration:none}.logo svg{width:32px;height:32px}
main{padding:32px 0 48px}h1{font-size:30px;line-height:1.2;margin:0 0 18px}h2{font-size:19px;margin:30px 0 8px}ul{padding-left:20px}li{margin:4px 0}
table{width:100%;border-collapse:collapse;font-size:14px;margin:10px 0;display:block;overflow-x:auto}th,td{text-align:left;vertical-align:top;border-bottom:1px solid var(--line);padding:8px 6px}
.legal-note{color:var(--mut);font-size:14px;margin-top:30px}.legal-links{font-size:14px}
footer{border-top:1px solid var(--line);color:var(--mut);font-size:14px;padding:22px 0}footer a{color:var(--mut)}`;

const DESCRIPTIONS = {
  'mentions-legales': "Éditeur, hébergement, contact et droit applicable du site ouvrago.be et du logiciel Ouvrago.",
  confidentialite: "Quelles données Ouvrago traite, pourquoi, où elles sont stockées et comment exercer vos droits.",
  'conditions-generales': "Conditions de l'abonnement au logiciel Ouvrago : prix, durée, résiliation, données et responsabilités.",
};
const out = path.join(__dirname, '..', 'site');
for (const slug of Object.keys(L.PAGES)) {
  const p = L.render(slug, 'site');
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${p.title} · Ouvrago</title>
<meta name="description" content="${DESCRIPTIONS[slug]}">
<link rel="canonical" href="https://ouvrago.be/${slug}.html">
<link rel="icon" href="favicon.ico" sizes="48x48">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<!-- Fichier généré par « npm run pages-legales » à partir de src/legal.js : ne pas modifier à la main. -->
<style>${CSS}</style>
</head>
<body>
<header><div class="in"><a class="logo" href="index.html">${LOGO}Ouvrago</a><span><a href="conseils.html">Conseils</a> · <a href="index.html">Retour au site</a></span></div></header>
<main><div class="in">
${p.html}
</div></main>
<footer><div class="in">© 2026 Ouvrago · <a href="mailto:contact@ouvrago.be">contact@ouvrago.be</a> · <a href="mentions-legales.html">Mentions légales</a> · <a href="confidentialite.html">Confidentialité</a> · <a href="conditions-generales.html">Conditions générales</a></div></footer>
<script src="/visites.js" defer></script>
</body>
</html>
`;
  fs.writeFileSync(path.join(out, `${slug}.html`), html);
  console.log(`site/${slug}.html`);
}
