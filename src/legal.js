// Pages légales d'Ouvrago : mentions légales, politique de confidentialité, conditions générales d'abonnement.
// Une seule source pour l'appli (app.ouvrago.be) et pour le site vitrine (ouvrago.be, pages générées par
// `npm run pages-legales` dans le dossier site/).
//
// À COMPLÉTER : l'adresse et le numéro BCE ci-dessous. Tant que l'un des deux manque, les pages disent franchement
// que l'entreprise n'est pas encore inscrite et que rien n'est encaissé. Une fois les deux remplis, les textes
// s'adaptent tout seuls. Après modification : `npm run pages-legales`, puis commit.
// Ces textes sont un modèle de départ, pas un avis juridique : à faire relire (UCM, comptable, juriste).
const { esc } = require('./util');

const EDITEUR = {
  nom: 'Romain Doumit',
  nomCommercial: 'Ouvrago',
  adresse: '', // ex. « Rue de l'Exemple 1, 1000 Bruxelles, Belgique »
  bce: '', // ex. « 1012.345.678 » (inscription en cours via le guichet UCM, début d'activité prévu le 1/1/2027)
  email: 'contact@ouvrago.be',
  tel: '0478 75 36 18',
  site: 'https://ouvrago.be',
  appli: 'https://app.ouvrago.be',
};
const VERSION = '27 décembre 2026'; // date de la dernière mise à jour des textes (enregistrée avec l'acceptation des CG)

const bce = () => EDITEUR.bce || process.env.INVOICE_ISSUER_BCE || '';
/** L'entreprise est enregistrée quand l'adresse et le numéro BCE sont connus. */
const enregistree = () => !!(EDITEUR.adresse && bce());
const identite = () => (enregistree() ? `${EDITEUR.nom} (${EDITEUR.nomCommercial}), ${esc(EDITEUR.adresse)}, BCE ${esc(bce())}` : `${EDITEUR.nom} (${EDITEUR.nomCommercial}), Bruxelles, entreprise pas encore inscrite à la BCE`);
const mail = `<a href="mailto:${EDITEUR.email}">${EDITEUR.email}</a>`;

const PAGES = {
  'mentions-legales': {
    title: 'Mentions légales',
    body: () => `
<h2>1. Éditeur</h2>
${enregistree() ? `<p>Le site ouvrago.be et l'application app.ouvrago.be sont édités par <b>${EDITEUR.nom}</b>, entrepreneur indépendant en personne physique, sous le nom commercial <b>${EDITEUR.nomCommercial}</b>.</p>` : `<p>Le site ouvrago.be et l'application app.ouvrago.be sont édités par <b>${EDITEUR.nom}</b>, à Bruxelles, sous le nom <b>${EDITEUR.nomCommercial}</b>.</p>
<p><b>L'entreprise n'est pas encore inscrite à la Banque-Carrefour des Entreprises (BCE).</b> Son adresse et son numéro d'entreprise seront publiés ici dès l'inscription. Jusque-là, ${EDITEUR.nomCommercial} ne facture rien et n'encaisse rien.</p>`}
<ul>
${enregistree() ? `<li>Adresse : ${esc(EDITEUR.adresse)}</li>
<li>Numéro d'entreprise (BCE) : ${esc(bce())}</li>
<li>TVA : régime de la franchise des petites entreprises, TVA non applicable</li>
` : ''}<li>E-mail : ${mail}</li>
<li>Téléphone : <a href="tel:+32478753618">${EDITEUR.tel}</a></li>
<li>Responsable de la publication : ${EDITEUR.nom}</li>
</ul>
<h2>2. Hébergement</h2>
<p>Le site et l'application sont hébergés par <b>Render Services, Inc.</b>, San Francisco, Californie, États-Unis (<a href="https://render.com" rel="noopener">render.com</a>). Les données de l'application sont hébergées à Francfort, en Allemagne.</p>
<h2>3. Service et public concerné</h2>
<p>${EDITEUR.nomCommercial} est un logiciel en ligne par abonnement, réservé aux professionnels. Les prix, la durée et la résiliation figurent dans les <a href="${link('conditions-generales')}">conditions générales</a>.</p>
<h2>4. Propriété intellectuelle</h2>
<p>Les textes, le logo, les images et le logiciel sont protégés. Leur reproduction demande une autorisation écrite. Les contenus ajoutés par les artisans (textes, photos, logos) restent leur propriété.</p>
<h2>5. Captures et exemples</h2>
<p>Les captures et les vidéos montrent le vrai logiciel, avec des entreprises, des clients et des montants fictifs.</p>
<h2>6. Données personnelles et cookies</h2>
<p>Le site n'utilise aucun cookie et compte ses visites sans identifier les visiteurs. L'application utilise un seul cookie, indispensable pour rester connecté. Le détail figure dans la <a href="${link('confidentialite')}">politique de confidentialité</a>.</p>
<h2>7. Responsabilité</h2>
<p>${EDITEUR.nomCommercial} veille à l'exactitude du site et corrige les erreurs signalées. Les articles de conseils sont généraux : ils ne remplacent pas un avis juridique, fiscal ou comptable.</p>
<h2>8. Droit applicable</h2>
<p>Le droit belge s'applique. Pour les abonnés, les règles en cas de litige figurent dans les conditions générales.</p>
<h2>9. Contact et réclamations</h2>
<p>${mail} ou <a href="tel:+32478753618">${EDITEUR.tel}</a>.</p>`,
  },

  confidentialite: {
    title: 'Politique de confidentialité',
    body: () => `
<p>Cette page explique quelles données ${EDITEUR.nomCommercial} traite, pourquoi, avec qui, et comment exercer vos droits (règlement européen 2016/679, « RGPD », et loi belge du 30 juillet 2018).</p>
<h2>1. Qui est responsable ?</h2>
<p>${identite()}, ${mail}.</p>
<p>${EDITEUR.nomCommercial} intervient de deux façons :</p>
<ul>
<li><b>Responsable du traitement</b> pour les données des artisans clients d'${EDITEUR.nomCommercial} et des visiteurs du site et de la démo.</li>
<li><b>Sous-traitant</b> (au sens de l'article 28 du RGPD) pour les données des clients des artisans (demandes de devis, rendez-vous, messages). C'est alors l'artisan qui est responsable du traitement : chaque artisan publie sa propre page de confidentialité sur son formulaire et son mini-site. Le cadre de cette sous-traitance figure à l'article 12 des <a href="${link('conditions-generales')}">conditions générales</a>.</li>
</ul>
<h2>2. Données des artisans (nos clients)</h2>
<ul>
<li><b>Données :</b> nom de l'entreprise, nom du gérant, e-mail, téléphone, commune, adresse de facturation, numéro BCE/TVA, métier, réglages et textes du compte, mot de passe (stocké chiffré, jamais lisible), historique d'abonnement et factures.</li>
<li><b>Finalités :</b> créer et faire fonctionner le compte, facturer l'abonnement, assurer le support, envoyer les informations de service.</li>
<li><b>Base légale :</b> exécution du contrat (art. 6.1.b) ; obligations comptables et fiscales pour les factures (art. 6.1.c).</li>
<li><b>Conservation :</b> pendant l'abonnement. Nous supprimons ensuite le compte dans les 30 jours suivant sa fin. Les factures et pièces comptables sont conservées pendant la durée imposée par la loi belge (jusqu'à 10 ans).</li>
</ul>
<h2>3. Données des clients des artisans</h2>
<ul>
<li><b>Données :</b> prénom, nom, téléphone, e-mail, code postal ou adresse du chantier, description des travaux, photos jointes à la demande, devis (y compris le PDF ou la photo d'un devis joint par l'artisan), rendez-vous, messages envoyés et réponses. Quand un client accepte un devis en ligne : nom, date, heure, adresse IP, type d'appareil et, s'il signe, sa signature, gardés comme preuve de l'accord.</li>
<li><b>Utilisation :</b> uniquement pour le compte de l'artisan et selon ses réglages (réponse à la demande, devis, relances, rappel de visite, demande d'avis, rappel d'entretien). ${EDITEUR.nomCommercial} ne vend, ne loue et n'exploite jamais ces données pour son propre compte.</li>
<li><b>Conservation :</b> décidée par l'artisan, qui peut supprimer une fiche à tout moment. Les fiches ne s'effacent pas toutes seules pendant l'abonnement. À la fin de celui-ci, nous les supprimons avec le compte, dans les 30 jours.</li>
<li>Pour exercer vos droits sur ces données, adressez-vous d'abord à l'artisan. Vous pouvez aussi écrire à ${mail} : nous transmettrons et aiderons l'artisan à répondre.</li>
</ul>
<h2>4. Visiteurs du site et de la démo</h2>
<ul>
<li>Le site ouvrago.be ne dépose aucun cookie et n'utilise aucun outil de publicité.</li>
<li>Nous comptons les visites du site avec notre propre compteur, hébergé avec l'application. Il ne dépose et ne garde rien sur votre appareil. À l'ouverture d'une page, il reçoit l'adresse de la page et le nom du site d'où vous venez. Nous n'enregistrons que des totaux par jour, par page et par provenance : ni adresse IP, ni appareil, ni identifiant. Votre adresse IP est lue au passage, en mémoire et pendant une heure au plus, pour empêcher les abus. Si vous êtes déjà connecté à l'application, le cookie de connexion sert à ne pas vous compter.</li>
<li>L'application dépose un seul cookie technique (« sid ») pour garder la session ouverte. Il est indispensable et ne nécessite donc pas de consentement.</li>
<li>La démo crée un compte rempli de clients fictifs, effacé automatiquement après 24 heures avec tout ce que vous y avez tapé. Quand nous vous envoyons un lien de démo préparé pour vous, nous enregistrons le nom de votre entreprise, votre nom, votre métier, votre commune et, si nous l'avons, votre numéro, ainsi que la date d'ouverture du lien.</li>
<li>Si vous demandez à être rappelé, nous enregistrons votre nom, votre numéro, votre métier, le moment choisi et votre message, uniquement pour vous rappeler. Ces demandes sont effacées automatiquement au bout d'un an.</li>
<li>Comme tout serveur web, l'hébergeur enregistre des journaux techniques (adresse IP, date, page demandée) pour la sécurité, conservés peu de temps.</li>
<li>Si vous nous écrivez (e-mail, téléphone, WhatsApp), vos messages servent à vous répondre et sont conservés le temps de l'échange et d'un éventuel suivi commercial (au plus 3 ans sans nouveau contact).</li>
</ul>
<h2>5. Prestataires (sous-traitants)</h2>
<table>
<thead><tr><th>Prestataire</th><th>Rôle</th><th>Lieu</th></tr></thead>
<tbody>
<tr><td>Render Services, Inc.</td><td>Hébergement du site, de l'application et de la base de données</td><td>Serveurs à Francfort (Allemagne) ; société américaine</td></tr>
<tr><td>Brevo (Sendinblue SAS)</td><td>Envoi des e-mails (notifications, relances, rappels) et, quand ils seront activés, des SMS</td><td>France (UE)</td></tr>
<tr><td>Stripe Payments Europe, Ltd.</td><td>Paiement de l'abonnement par carte, dès que la facturation aura commencé (Ouvrago ne voit jamais votre numéro de carte)</td><td>Irlande (UE)</td></tr>
<tr><td>Billit NV</td><td>Envoi des factures d'Ouvrago par Peppol et archivage, dès que la facturation aura commencé</td><td>Belgique (UE)</td></tr>
<tr><td>Anthropic</td><td>Assistant IA facultatif (proposition de textes), uniquement s'il est activé pour le compte</td><td>États-Unis</td></tr>
<tr><td>Services de notification d'Apple, Google ou Mozilla</td><td>Transmission des notifications sur le téléphone de l'artisan, s'il les active</td><td>Selon l'appareil</td></tr>
</tbody>
</table>
<p>Vos données sont stockées sur des serveurs situés dans l'Union européenne, mais certains prestataires sont des sociétés américaines. Quand un prestataire est établi ou accède aux données hors de l'Union européenne, le transfert est encadré par les clauses contractuelles types de la Commission européenne ou par le cadre de protection des données UE–États-Unis.</p>
<h2>6. Sécurité</h2>
<p>Connexions chiffrées (HTTPS), mots de passe chiffrés, comptes des artisans cloisonnés entre eux, sauvegarde quotidienne de la base, accès limité à l'éditeur. En cas de violation de données présentant un risque, nous prévenons les personnes concernées et l'Autorité de protection des données dans les délais prévus par le RGPD.</p>
<h2>7. Vos droits</h2>
<p>Vous pouvez demander l'accès à vos données, leur rectification, leur effacement, leur portabilité, la limitation du traitement ou vous y opposer, en écrivant à ${mail}. Nous répondons dans un délai d'un mois.</p>
<p>Vous pouvez aussi introduire une plainte auprès de l'<b>Autorité de protection des données</b>, rue de la Presse 35, 1000 Bruxelles, <a href="https://www.autoriteprotectiondonnees.be" rel="noopener">autoriteprotectiondonnees.be</a>.</p>
<h2>8. Modifications</h2>
<p>Cette politique peut évoluer. La date de dernière mise à jour figure en bas de page ; les artisans sont prévenus par e-mail en cas de changement important.</p>`,
  },

  'conditions-generales': {
    title: "Conditions générales d'abonnement",
    body: () => `
<h2>1. Objet</h2>
<p>Les présentes conditions encadrent l'abonnement au logiciel en ligne ${EDITEUR.nomCommercial} (formulaire de demande de devis, devis, relances, agenda, avis Google, mini-site, notifications), fourni par ${identite()} (« ${EDITEUR.nomCommercial} »), à un professionnel (« l'artisan »). ${EDITEUR.nomCommercial} s'adresse uniquement aux professionnels agissant dans le cadre de leur activité.</p>
<h2>2. Acceptation</h2>
<p>L'artisan accepte ces conditions en cochant la case prévue lors de l'inscription ou en signant le bon de commande. Une condition particulière convenue par écrit (prix, mise en place offerte, durée d'essai) prévaut sur ces conditions générales. Les conditions générales de l'artisan ne s'appliquent pas.</p>
<h2>3. Formules et prix</h2>
<ul>
<li>Formule Complet : 49 € par mois. Formule Complet + votre domaine : 74,99 € par mois ; elle ajoute le mini-site sur le nom de domaine de l'artisan. Un prix particulier peut être convenu par écrit.</li>
<li>Frais de mise en place, payés une seule fois au démarrage : 45 €, sauf accord écrit.</li>
<li>Offre de lancement : pour les cinq premiers clients, la mise en place et le premier mois d'abonnement sont offerts, et le prix mensuel de la formule choisie est garanti pendant les douze premiers mois, même si les tarifs augmentent. L'abonnement reste sans engagement. Le témoignage ou les recommandations éventuellement demandés au client restent libres et ne conditionnent pas ce prix.</li>
<li>Les prix sont des montants finaux : aucune TVA n'est ajoutée (régime belge de la franchise pour les petites entreprises). Si ce régime change, la TVA due sera ajoutée et l'artisan prévenu à l'avance.</li>
<li>Les prix peuvent être modifiés avec un préavis d'au moins 30 jours par e-mail. L'artisan qui refuse le nouveau prix peut résilier avant son entrée en vigueur.</li>
</ul>
<h2>4. Mise en place</h2>
<p>Nom de domaine (formule Complet + votre domaine) : un nom en .be au tarif normal du vendeur est compris. ${EDITEUR.nomCommercial} l'enregistre au nom de l'artisan, qui en est le titulaire, paie l'achat et le renouvellement tant que la formule est en cours, et le relie au mini-site. Un domaine que l'artisan possède déjà peut être relié ; il reste alors géré et payé par l'artisan. Si l'artisan arrête ou change de formule, il garde son domaine, qui n'affiche plus le mini-site, et prend en charge les renouvellements suivants ; ${EDITEUR.nomCommercial} lui remet les accès nécessaires.</p>
<p>La mise en place comprend le paramétrage du compte avec l'artisan (métier, textes, formulaire, lien d'avis Google, mini-site selon la formule), en général lors d'un appel d'environ 20 minutes. Une fois réalisée, elle n'est pas remboursable.</p>
<h2>5. Durée et résiliation</h2>
<ul>
<li>L'abonnement est mensuel, sans engagement de durée, et se renouvelle automatiquement chaque mois.</li>
<li>L'artisan peut résilier à tout moment, par simple e-mail à ${mail} ou depuis la page Abonnement de son espace lorsqu'elle est affichée. La résiliation est confirmée par écrit. Elle prend effet à la fin du mois déjà payé ; le mois entamé n'est pas remboursé.</li>
<li>${EDITEUR.nomCommercial} peut mettre fin à l'abonnement avec un préavis de 30 jours, ou sans préavis en cas de manquement grave de l'artisan (article 9).</li>
</ul>
<h2>6. Paiement et factures</h2>
<ul>${enregistree() ? '' : `
<li>Tant que l'entreprise n'est pas inscrite à la BCE (article 1), aucune somme n'est demandée. L'artisan est prévenu par e-mail avant le premier paiement et reste libre d'arrêter sans rien devoir.</li>`}
<li>L'abonnement est payable chaque mois d'avance, par carte via Stripe ou, si convenu, par virement à réception de facture (délai : 15 jours).</li>
<li>Une facture est émise pour chaque paiement et envoyée à l'artisan, notamment par le réseau Peppol.</li>
</ul>
<h2>7. Non-paiement et suspension</h2>
<ul>
<li>En cas d'échec du prélèvement, Stripe retente automatiquement le paiement et l'artisan est invité à mettre sa carte à jour ; le compte reste actif pendant ce délai.</li>
<li>Si la somme reste impayée 15 jours après un rappel par e-mail, ${EDITEUR.nomCommercial} peut <b>suspendre le compte</b> : l'accès à l'espace est bloqué, le formulaire et le mini-site sont mis hors ligne et les messages programmés ne partent plus. Les données sont conservées.</li>
<li>Le compte est réactivé dès le paiement des sommes dues. Sans paiement 30 jours après la suspension, l'abonnement peut être résilié et les données supprimées dans les conditions de l'article 11.</li>
<li>Toute somme impayée à l'échéance peut porter les intérêts de retard prévus par la loi du 2 août 2002 concernant la lutte contre le retard de paiement dans les transactions commerciales.</li>
</ul>
<h2>8. Service fourni par ${EDITEUR.nomCommercial}</h2>
<ul>
<li>${EDITEUR.nomCommercial} met tout en œuvre pour que le service soit accessible en permanence (obligation de moyens). Des interruptions courtes peuvent avoir lieu pour la maintenance ou en cas de panne d'un prestataire (hébergement, e-mails, SMS).</li>
<li>${EDITEUR.nomCommercial} ne garantit pas un résultat commercial (nombre de demandes, de devis signés ou d'avis).</li>
<li>L'envoi des SMS et e-mails dépend des opérateurs : ${EDITEUR.nomCommercial} ne garantit pas leur réception.</li>
<li>Support par e-mail (${mail}), par téléphone ou par WhatsApp (${EDITEUR.tel}), assuré par ${EDITEUR.nom}.</li>
</ul>
<h2>9. Engagements de l'artisan</h2>
<ul>
<li>Fournir des informations exactes (entreprise, BCE, coordonnées) et garder son mot de passe confidentiel.</li>
<li>Rester seul responsable de ses devis, de ses prix, de la TVA qu'il applique et des textes envoyés en son nom.</li>
<li>Ne contacter que des personnes qui lui ont demandé un devis ou sont déjà ses clients, respecter leur demande de ne plus être contactées, et respecter les règles de Google pour les demandes d'avis.</li>
<li>Ne pas utiliser ${EDITEUR.nomCommercial} pour envoyer de la publicité non sollicitée ou des contenus illicites.</li>
</ul>
<h2>10. Responsabilité</h2>
<p>La responsabilité de ${EDITEUR.nomCommercial} est limitée aux dommages directs prouvés et, au total, au montant payé par l'artisan au cours des 12 derniers mois. ${EDITEUR.nomCommercial} n'est pas responsable des dommages indirects (perte de chiffre d'affaires, de clientèle ou de données due à l'artisan) ni des cas de force majeure. Ces limites ne s'appliquent pas en cas de fraude ou de faute intentionnelle.</p>
<h2>11. Données, fin de contrat et export</h2>
<ul>
<li>L'artisan reste propriétaire de ses données et peut les exporter à tout moment (liste de ses clients au format CSV). Les devis et leur contenu sont remis sur simple demande par e-mail.</li>
<li>À la fin de l'abonnement, l'artisan dispose de 30 jours pour demander un export ; les données sont ensuite supprimées, sauf les factures conservées par obligation légale.</li>
</ul>
<h2>12. Traitement des données pour le compte de l'artisan (article 28 du RGPD)</h2>
<p>Pour les données des clients de l'artisan, l'artisan est responsable du traitement et ${EDITEUR.nomCommercial} est son sous-traitant. ${EDITEUR.nomCommercial} s'engage à :</p>
<ul>
<li>traiter ces données uniquement pour fournir le service et selon les réglages et instructions de l'artisan ;</li>
<li>garantir la confidentialité des données et des mesures de sécurité adaptées (voir la <a href="${link('confidentialite')}">politique de confidentialité</a>) ;</li>
<li>ne faire appel qu'aux prestataires listés dans la politique de confidentialité, liés par des obligations équivalentes, et prévenir l'artisan avant tout nouveau prestataire (l'artisan peut alors résilier) ;</li>
<li>aider l'artisan à répondre aux demandes des personnes concernées et à respecter ses obligations de sécurité ;</li>
<li>prévenir l'artisan sans délai injustifié de toute violation de données ;</li>
<li>supprimer les données à la fin du contrat (article 11) et fournir à l'artisan les informations nécessaires pour démontrer le respect de ces obligations.</li>
</ul>
<p>L'artisan garantit que les données qu'il ajoute ou collecte via ${EDITEUR.nomCommercial} le sont légalement et que ses clients sont informés (une page de confidentialité à son nom est fournie avec son formulaire).</p>
<h2>13. Modification des conditions</h2>
<p>${EDITEUR.nomCommercial} peut modifier ces conditions en prévenant l'artisan par e-mail au moins 30 jours avant. L'artisan qui n'accepte pas la modification peut résilier avant son entrée en vigueur.</p>
<h2>14. Droit applicable et litiges</h2>
<p>Ces conditions sont soumises au droit belge. En cas de désaccord, les parties cherchent d'abord une solution amiable. À défaut, les tribunaux de l'arrondissement judiciaire de Bruxelles sont seuls compétents.</p>`,
  },
};

// Liens relatifs : « /mentions-legales » dans l'appli, « mentions-legales.html » sur le site statique.
let linkMode = 'app';
const link = (slug) => (linkMode === 'site' ? `${slug}.html` : `/${slug}`);

const NOTE = `<p class="legal-note">Dernière mise à jour : ${VERSION}.</p>`;
const LINKS = (cls = 'legal-links') => `<nav class="${cls}" aria-label="Informations légales"><a href="${link('mentions-legales')}">Mentions légales</a> · <a href="${link('confidentialite')}">Confidentialité</a> · <a href="${link('conditions-generales')}">Conditions générales</a></nav>`;

/** Contenu HTML d'une page (pour l'appli). */
function render(slug, mode = 'app') {
  const p = PAGES[slug]; if (!p) return null;
  linkMode = mode;
  try { return { title: p.title, html: `<h1>${esc(p.title)}</h1>${p.body()}${NOTE}${LINKS()}` }; } finally { linkMode = 'app'; }
}

/** Pied de page des pages publiques d'Ouvrago (connexion, inscription, démo). */
const footer = () => `<footer class="ouvrago-legal">© ${new Date().getFullYear()} ${EDITEUR.nomCommercial} · ${LINKS('')}</footer>`;

/** Express : /mentions-legales, /confidentialite, /conditions-generales. */
function routes() {
  const express = require('express');
  const { publicLayout } = require('./views');
  const r = express.Router();
  for (const slug of Object.keys(PAGES)) {
    r.get(`/${slug}`, (req, res) => { const p = render(slug); res.send(publicLayout(`${p.title} · ${EDITEUR.nomCommercial}`, `<div class="card legal">${p.html}</div>`, { wide: true })); });
  }
  return r;
}

module.exports = { EDITEUR, VERSION, PAGES, render, footer, routes };
