// Guide « Mon mini-site sur Google » : le lien à copier et les étapes à suivre sur la fiche d'établissement Google.
// Libellés vérifiés dans l'aide de Google en décembre 2026 (support.google.com/business, réponses 3039617, 6218037 et 7039811).
// Google varie entre « Modifier le profil » et « Modifier la fiche » selon l'appareil : le guide donne les deux.
const U = require('./util');
const E = require('./engine');
const { pageHead } = require('./views');

const EDIT = '<b>Modifier le profil</b> (ou « Modifier la fiche »)';
const out = (href, label, cls = 'sec') => `<a class="btn sm ${cls}" style="flex:0 0 auto" target="_blank" rel="noopener" href="${U.esc(href)}">${label}</a>`;
const copy = (url, id, label, main) => `<div class="copy"><input id="${id}" readonly value="${U.esc(url)}" aria-label="Lien à copier"><button type="button" class="btn sm${main ? '' : ' sec'}" data-copy="${id}">${label}</button></div>`;

/** Ce qui manque encore sur le mini-site avant de le montrer sur Google. */
function missing(db, a) {
  const works = require('./images').ofSite(db, a.id).some((x) => x.kind === 'photo');
  return [!a.phone && ['votre téléphone', '/app/reglages'], !a.city && ['votre commune', '/app/reglages/site'], !a.about && ['votre présentation', '/app/reglages/site'], !works && ['des photos de chantiers', '/app/reglages/site#photos']].filter(Boolean);
}

function page(db, a) {
  const todo = a.is_demo ? [] : missing(db, a), site = E.siteUrl(a);
  return `${pageHead('Mon mini-site sur Google', 'Vos clients vous trouvent sur Google, ouvrent votre page et demandent un devis. Comptez 5 minutes.')}
${a.is_demo ? '<div class="banner">Ceci est une démonstration : ne mettez pas ce lien sur une vraie fiche Google.</div>' : ''}
${todo.length ? `<div class="banner info">Votre page sera plus convaincante avec ${todo.map(([l, h]) => `<a href="${h}">${l}</a>`).join(', ').replace(/, ([^,]*)$/, ' et $1')}. Vous pouvez aussi le faire après.</div>` : ''}
<div class="card" style="max-width:760px"><h3>1. Copiez votre lien</h3>${copy(site, 'l-site', 'Copier mon lien', true)}
<p class="row">${out(site, 'Voir mon mini-site')}</p></div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>2. Collez-le sur votre fiche Google</h3>
<p><b>Sur ordinateur, ou dans le navigateur du téléphone</b></p>
<ol class="steps"><li>Connectez-vous au compte Google qui gère votre fiche.</li><li>Cherchez <b>my business</b> sur Google, ou le nom de votre entreprise et votre commune.</li><li>Choisissez ${EDIT}.</li><li>Dans les coordonnées, trouvez <b>Site Web</b> et collez votre lien.</li><li>Choisissez <b>Enregistrer</b>.</li></ol>
<p class="row">${out('https://www.google.com/search?q=my+business', 'Ouvrir ma fiche Google', '')}</p>
<p><b>Dans l'appli Google Maps</b></p>
<ol class="steps"><li>Touchez <b>Établissement</b> (ou « Entreprise »), en bas à droite.</li><li>Touchez ${EDIT}, puis <b>Site Web</b>.</li><li>Collez votre lien, puis touchez <b>Enregistrer</b>.</li></ol>
<p class="small muted">Google vérifie les modifications avant de les afficher : votre lien peut ne pas apparaître tout de suite.</p></div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>3. Vérifiez</h3><p>Cherchez votre entreprise sur Google comme le ferait un client, touchez <b>Site Web</b> : votre mini-site doit s'ouvrir.</p>
<p class="small muted">Si vous changez un jour l'adresse de votre mini-site, refaites l'étape 2 avec le nouveau lien : l'ancien ne marchera plus.</p></div>
<div class="card" style="max-width:760px;margin-top:14px"><h3>Votre situation est différente ?</h3>
<details><summary>J'ai déjà un site</summary><p>Gardez-le dans « Site Web ». Si votre fiche propose <b>Réservations</b>, choisissez <b>Ajouter un lien</b> et collez celui-ci : le client y demande une visite. Google ne propose pas ce bouton à tous les métiers.</p>${copy(`${E.BASE()}/rdv/${a.slug}`, 'l-rdv', 'Copier')}</details>
<details><summary>Je n'ai pas encore de fiche Google</summary><p>Elle est gratuite. Google vous demande de prouver que l'entreprise est à vous, souvent par une vidéo. Vous travaillez chez vos clients ? Indiquez vos communes comme zone desservie, sans afficher votre adresse.</p><p class="row">${out('https://support.google.com/business/answer/7039811?hl=fr', "Voir l'aide de Google")}</p></details>
<details><summary>Je ne vois pas « Modifier le profil »</summary><p>Vous n'êtes sans doute pas connecté avec le bon compte Google, ou votre fiche n'est pas encore validée. Si quelqu'un d'autre l'a créée, demandez-lui de vous ajouter.</p></details></div>`;
}
module.exports = { page, missing };
