// Pages du site vitrine par fonction et par métier, tarifs et à propos (ouvrago.be/<slug>.html).
// Pour modifier : changer le texte ici, mettre la date dans `updated`, puis « npm run site ».
// Le texte est du HTML simple. Chaque phrase doit être vraie dans le logiciel d'aujourd'hui : pas de SMS, pas de chiffre inventé, pas de faux témoignage.
//   nav   = texte du lien vers la page        h1 / lead = haut de page        shot = capture du haut (voir SHOTS)
//   parts = sections [titre, html, capture facultative]        faq = [question, réponse]        links = pages liées

// Captures : [largeur, hauteur, texte alternatif]. Largeur < hauteur = téléphone.
const SHOTS = {
  'tableau-de-bord': [1600, 1000, "Tableau de bord d'Ouvrago : demandes reçues, devis envoyés, chiffre signé et clients à appeler"],
  'relance-email': [780, 1328, 'E-mail de relance d\'un devis de plomberie, reçu par le client sur son téléphone, avec les boutons « J\'accepte le devis », « Rappelez-moi » et « Je ne donne pas suite »'],
  'avis-email': [780, 1328, 'E-mail de demande d\'avis Google envoyé au nom de l\'artisan après le chantier'],
  demandes: [1600, 1024, 'Liste des demandes et des devis d\'un plombier dans Ouvrago, avec leur statut et leur montant'],
  bilan: [1600, 1024, 'Bilan du mois dans Ouvrago : devis signés après une relance, chiffre d\'affaires signé et taux de signature'],
  'formulaire-demande': [780, 1328, 'Formulaire de demande de devis au nom d\'un plombier, en français et en néerlandais, sur téléphone'],
  'mini-site-plombier': [780, 1328, 'Mini-site d\'un plombier à Bruxelles créé avec Ouvrago, sur téléphone'],
  'appli-telephone': [780, 1328, 'Écran d\'accueil d\'Ouvrago sur le téléphone de l\'artisan'],
  'devis-editeur': [1984, 1280, 'Éditeur de devis d\'Ouvrago avec un taux de TVA par ligne, une remise et un acompte'],
  'devis-client-mobile': [780, 1328, 'Devis tel que le client le voit sur son téléphone'],
  'attestation-entretien': [1600, 1024, 'Attestation d\'entretien d\'une chaudière avec les mesures de combustion, faite dans Ouvrago'],
  'formulaire-chauffagiste': [780, 1328, 'Formulaire de demande de devis d\'un chauffagiste, avec la question sur le chauffage actuel'],
  'formulaire-electricien': [780, 1328, 'Formulaire de demande de devis d\'un électricien, avec la question sur l\'âge de l\'installation'],
  'demandes-renovation': [1600, 1024, 'Liste des demandes et des devis d\'une entreprise de rénovation dans Ouvrago'],
  'mini-site-renovation': [780, 1328, 'Mini-site d\'une entreprise de rénovation à Bruxelles créé avec Ouvrago, sur téléphone'],
};

const PRICE = ['Combien coûte Ouvrago ?', '49 € par mois, sans engagement, et 45 € de mise en place, une seule fois. Avec le mini-site sur votre propre nom de domaine : 74,99 € par mois. Aucune TVA n\'est ajoutée.'];
const BILLING = ['Dois-je changer de logiciel de facturation ?', 'Non. Ouvrago ne fait ni les factures ni Peppol. Il s\'occupe de ce qui vient avant la facture, et vous gardez votre logiciel.'];

const PAGES = [
  {
    slug: 'relance-devis', group: 'fonction', updated: '2026-12-27', nav: 'Relance de devis',
    title: 'Relance automatique de devis pour artisans | Ouvrago',
    description: 'Un devis sans réponse ? Ouvrago relance votre client par e-mail, à votre nom, après 2, 7 et 14 jours. Même si le devis vient d\'un autre logiciel.',
    h1: 'Relancer vos devis sans réponse, automatiquement',
    lead: 'Vous envoyez le devis. Si le client ne répond pas, Ouvrago lui écrit à votre place, à votre nom, après 2, 7 et 14 jours.',
    shot: 'relance-email', demo: true,
    parts: [
      ['Trois relances, puis on arrête', `<ol><li><b>Après 2 jours :</b> le devis est-il bien arrivé, y a-t-il une question ?</li><li><b>Après 7 jours :</b> un rappel poli, avec le devis à portée de main.</li><li><b>Après 14 jours :</b> un dernier message qui laisse la porte ouverte.</li></ol><p>Les e-mails partent du lundi au samedi, en journée, jamais un jour férié. Vous pouvez changer les textes.</p>`],
      ['Le client répond en un clic', '<p>Chaque relance contient trois boutons : « J\'accepte le devis », « Rappelez-moi » et « Je ne donne pas suite ». Dès qu\'il clique, les relances s\'arrêtent et vous êtes prévenu. S\'il vous répond par téléphone, vous l\'indiquez dans Ouvrago et tout s\'arrête aussi.</p>'],
      ['Un devis fait dans un autre logiciel ? Il est relancé aussi', '<p>Vous n\'avez pas à refaire vos devis. Cliquez sur « Relancer un devis fait ailleurs », ajoutez le PDF, le nom du client et le montant. Ouvrago s\'occupe de la suite.</p>', 'demandes'],
      ['Vous savez qui appeler aujourd\'hui', '<p>Le tableau de bord montre les clients qui ont ouvert le devis plusieurs fois, ceux qui demandent un rappel et ceux qui ne répondent plus. Vous appelez au bon moment, pas au hasard.</p>'],
    ],
    faq: [
      ['Que se passe-t-il si mon client n\'a pas d\'e-mail ?', 'La relance automatique part par e-mail. Sans adresse, Ouvrago prépare le message WhatsApp et vous l\'envoyez de votre téléphone.'],
      ['Mon client verra-t-il le nom d\'Ouvrago ?', 'Le message est écrit et signé à votre nom, avec le nom de votre entreprise. S\'il y répond, sa réponse arrive dans votre boîte e-mail.'],
      ['Puis-je arrêter une relance ?', 'Oui. Vous pouvez annuler un message prévu ou changer le statut du devis à tout moment.'],
      BILLING,
    ],
    links: ['devis-en-ligne', 'avis-google', 'logiciel-chauffagiste'], article: 'relancer-un-devis',
  },
  {
    slug: 'avis-google', group: 'fonction', updated: '2026-12-27', nav: 'Avis Google',
    title: 'Obtenir plus d\'avis Google pour artisans | Ouvrago',
    description: 'Chantier terminé ? Ouvrago envoie à votre client une demande d\'avis Google par e-mail, à votre nom. À tous vos clients, sans tri, comme Google l\'exige.',
    h1: 'Demander un avis Google après chaque chantier',
    lead: 'Vous cliquez sur « Chantier terminé ». Votre client reçoit un e-mail à votre nom, avec un bouton vers votre fiche Google.',
    shot: 'avis-email', demo: true,
    parts: [
      ['Un clic, et la demande part', '<p>Plus besoin d\'y penser le soir. Le client arrive directement à l\'endroit où l\'on écrit un avis. S\'il n\'a pas ouvert le lien, il reçoit un seul rappel, puis plus rien.</p>'],
      ['Conforme aux règles de Google', '<ul><li>La demande part à tous les clients, contents ou non.</li><li>Vous ne payez pas les avis et n\'offrez rien en échange.</li><li>Les avis restent sur votre fiche Google, même si vous arrêtez Ouvrago.</li></ul>'],
      ['Vos anciens clients aussi', '<p>Vous pouvez importer vos anciens clients et leur demander un avis. C\'est souvent le moyen le plus simple de commencer quand la fiche est presque vide.</p>'],
      ['Votre mini-site sur votre fiche Google', '<p>Ouvrago vous guide pour ajouter votre mini-site et son bouton « Demander un devis » à votre fiche Google. Celui qui lit vos avis peut alors vous écrire tout de suite.</p>', 'mini-site-plombier'],
    ],
    faq: [
      ['Est-ce autorisé de demander des avis Google ?', 'Oui, si on le demande à tous les clients, sans les trier et sans rien offrir en échange. C\'est ce que fait Ouvrago.'],
      ['Ouvrago peut-il supprimer un mauvais avis ?', 'Non. Seul Google peut retirer un avis qui enfreint ses règles. Le plus utile est d\'y répondre calmement.'],
      ['Faut-il déjà avoir une fiche Google ?', 'Oui, il faut une fiche d\'établissement Google. Elle est gratuite et l\'appli explique où la créer.'],
      ['Combien d\'avis vais-je recevoir ?', 'Personne ne peut le promettre. Ouvrago fait en sorte que la demande parte à chaque fois ; le client reste libre.'],
    ],
    links: ['relance-devis', 'demande-devis-mini-site', 'logiciel-plombier'], article: 'avis-google-artisan',
  },
  {
    slug: 'demande-devis-mini-site', group: 'fonction', updated: '2026-12-27', nav: 'Demandes et mini-site',
    title: 'Mini-site et formulaire de devis pour artisans | Ouvrago',
    description: 'Un mini-site et un formulaire « Demander un devis » à votre nom, en français et en néerlandais, avec photos. Vous êtes prévenu à chaque demande.',
    h1: 'Un mini-site et un formulaire de devis à votre nom',
    lead: 'Vos clients décrivent leurs travaux, joignent des photos et choisissent un moment pour la visite. Vous retrouvez tout au même endroit.',
    shot: 'mini-site-plombier', demo: true,
    parts: [
      ['Des demandes claires dès le départ', '<p>Le formulaire pose les bonnes questions selon votre métier : type de travaux, logement, délai, commune. Le client peut ajouter jusqu\'à cinq photos et proposer un créneau de visite. Quand vous le rappelez, vous savez déjà de quoi il s\'agit.</p>', 'formulaire-demande'],
      ['En français et en néerlandais', '<p>À Bruxelles, beaucoup de clients écrivent en néerlandais. Le formulaire et les messages existent dans les deux langues, et le client choisit la sienne.</p>'],
      ['Avec ou sans site internet', '<ul><li><b>Vous n\'avez pas de site :</b> votre mini-site présente vos services, votre zone, vos photos de chantier et votre numéro.</li><li><b>Vous avez déjà un site :</b> gardez-le. On y ajoute un bouton « Demander un devis ».</li><li><b>Vous voulez votre propre adresse :</b> avec la formule à 74,99 € par mois, le mini-site est à votre nom de domaine, par exemple plomberie-dupont.be. Le domaine en .be est compris et vous appartient.</li></ul>'],
      ['Vous êtes prévenu tout de suite', '<p>Chaque demande arrive par e-mail et, si vous l\'activez, en notification sur votre téléphone. Le client reçoit un message qui confirme que sa demande est bien arrivée, puis un rappel par e-mail la veille de la visite.</p>', 'appli-telephone'],
    ],
    faq: [
      ['Le mini-site est-il compris dans le prix ?', 'Oui, à une adresse Ouvrago, dans la formule à 49 € par mois. Sur votre propre nom de domaine, la formule est à 74,99 € par mois.'],
      ['Qui met le mini-site en place ?', 'On le fait ensemble. Vous donnez vos services, votre zone et quelques photos.'],
      ['À qui appartient le nom de domaine ?', 'À vous. Il est enregistré à votre nom et vous le gardez si vous arrêtez.'],
      ['Ouvrago m\'apporte-t-il des clients ?', 'Non. Ouvrago n\'est pas un annuaire et ne vend pas de contacts. Il vous aide à ne pas perdre les clients qui vous trouvent déjà.'],
    ],
    links: ['avis-google', 'relance-devis', 'logiciel-electricien'], article: 'appel-manque-artisan',
  },
  {
    slug: 'devis-en-ligne', group: 'fonction', updated: '2026-12-27', nav: 'Devis en ligne',
    title: 'Logiciel de devis pour artisans en Belgique | Ouvrago',
    description: 'Faites vos devis avec un taux de TVA par ligne. Votre client les lit sur son téléphone et les accepte en ligne. Sans réponse, Ouvrago le relance.',
    h1: 'Des devis en ligne que le client accepte sur son téléphone',
    lead: 'Vous préparez le devis dans Ouvrago, le client le reçoit par e-mail et donne son accord en ligne. Sinon, les relances partent.',
    shot: 'devis-editeur', demo: true,
    parts: [
      ['Pensé pour les devis belges', '<ul><li>TVA à 21 % ou 6 %, choisie ligne par ligne.</li><li>Régimes d\'autoliquidation et de franchise.</li><li>Une alerte si une chaudière gaz ou mazout est mise à 6 %.</li><li>Remise, acompte, options au choix du client et conditions.</li></ul><p>Vous restez responsable du taux que vous appliquez.</p>'],
      ['Plus vite que sur un tableur', '<p>Gardez une liste de vos prix, copiez un ancien devis, ou dictez les lignes à votre téléphone. Le devis part avec un vrai PDF.</p>'],
      ['Un accord avec une trace', '<p>Le client accepte en écrivant son nom et peut signer au doigt. Ouvrago garde la date, l\'heure et la version exacte du devis, et envoie une copie aux deux. Si vous modifiez le devis ensuite, le client doit accepter la nouvelle version.</p>', 'devis-client-mobile'],
      ['Et après l\'accord ?', '<p>Le chantier entre dans l\'agenda. Le devis accepté peut partir par e-mail vers votre logiciel ou votre comptable, avec le PDF, pour faire la facture.</p>'],
    ],
    faq: [
      BILLING,
      ['Suis-je obligé de faire mes devis dans Ouvrago ?', 'Non. Vous pouvez continuer avec votre logiciel et ajouter seulement le PDF dans Ouvrago pour qu\'il soit relancé.'],
      ['L\'accord en ligne remplace-t-il une signature sur papier ?', 'Ouvrago garde des preuves de l\'accord : nom, date, heure et version du devis. Pour un gros montant ou un cas particulier, demandez conseil à un juriste.'],
      PRICE,
    ],
    links: ['relance-devis', 'logiciel-renovation', 'tarifs'],
  },
  {
    slug: 'logiciel-chauffagiste', group: 'metier', trade: 'chauffagiste', updated: '2026-12-27', nav: 'Chauffagiste',
    title: 'Logiciel pour chauffagiste en Belgique | Ouvrago',
    description: 'Relance de devis, rappel d\'entretien annuel et attestation d\'entretien : Ouvrago aide les chauffagistes à Bruxelles et en Wallonie. 49 € par mois.',
    h1: 'Le logiciel des chauffagistes qui relance devis et entretiens',
    lead: 'Un devis de pompe à chaleur se décide rarement en un jour. Ouvrago relance le client, puis le rappelle pour l\'entretien.',
    shot: 'attestation-entretien', demo: true, video: 'ouvrago-chauffagiste',
    parts: [
      ['L\'entretien revient tout seul', '<p>Vous notez l\'appareil du client : marque, modèle, énergie, année. Un an après, il reçoit un e-mail pour reprendre rendez-vous. La page « Entretiens » vous montre ceux qui approchent et ceux qui sont en retard.</p>'],
      ['L\'attestation d\'entretien en quelques minutes', '<p>Travaux réalisés, CO, CO₂, température des fumées, rendement, remarques : vous remplissez, et le client reçoit son attestation par e-mail. Elle ne remplace pas le formulaire officiel du contrôle périodique quand il est exigé.</p>'],
      ['Un formulaire qui demande le chauffage actuel', '<p>Gaz, mazout, électrique, bois ou pompe à chaleur : le client le précise dès sa demande, avec des photos. Il choisit entre installation, remplacement, entretien, dépannage, boiler ou climatisation.</p>', 'formulaire-chauffagiste'],
      ['La TVA des chaudières, sans mauvaise surprise', '<p>Une chaudière gaz ou mazout est en principe à 21 %, alors que les radiateurs peuvent rester à 6 % en rénovation. Dans Ouvrago, le taux se choisit ligne par ligne, et une alerte s\'affiche si une chaudière gaz ou mazout est mise à 6 %. En cas de doute, demandez à votre comptable.</p>', 'devis-editeur'],
    ],
    faq: [
      ['L\'attestation d\'Ouvrago est-elle le document officiel ?', 'Non. C\'est une attestation d\'entretien pour votre client. Pour le contrôle périodique réglementaire, utilisez aussi le formulaire officiel lorsqu\'il est exigé.'],
      ['Puis-je importer mes anciens clients ?', 'Oui, depuis Excel, Gmail, Outlook ou les contacts du téléphone.'],
      ['Les rappels d\'entretien partent-ils automatiquement ?', 'Oui, par e-mail. Pour un client sans e-mail, il faut l\'appeler ou lui écrire vous-même.'],
      PRICE,
    ],
    links: ['relance-devis', 'devis-en-ligne', 'avis-google'],
  },
  {
    slug: 'logiciel-plombier', group: 'metier', trade: 'plombier', updated: '2026-12-27', nav: 'Plombier',
    title: 'Logiciel pour plombier en Belgique | Ouvrago',
    description: 'Demandes avec photos, devis relancés, avis Google après chaque dépannage : Ouvrago aide les plombiers à Bruxelles et en Wallonie. 49 € par mois.',
    h1: 'Le logiciel des plombiers, du dépannage à la salle de bain',
    lead: 'Une fuite se règle le jour même. Une salle de bain se décide en trois semaines. Ouvrago suit les deux sans que vous y pensiez.',
    shot: 'demandes', demo: true, video: 'ouvrago-plombier',
    parts: [
      ['L\'urgence se voit tout de suite', '<p>Le formulaire demande la situation : pas urgent, fuite en cours, plus d\'eau chaude, WC ou évier bouché. Avec les photos, vous savez qui rappeler en premier et quoi mettre dans la camionnette.</p>', 'mini-site-plombier'],
      ['Les devis de salle de bain ne s\'oublient plus', '<p>Ce sont les devis les plus longs à faire et les plus faciles à perdre. Ouvrago relance le client après 2, 7 et 14 jours, et vous montre qui a rouvert le devis.</p>', 'relance-email'],
      ['Un avis Google après chaque dépannage', '<p>Quand l\'eau coule à nouveau, le client est content. C\'est le bon moment : un clic sur « Chantier terminé » et la demande d\'avis part.</p>'],
      ['Le boiler revient à l\'entretien', '<p>Pour un boiler, un chauffe-eau ou un adoucisseur, Ouvrago peut rappeler l\'entretien au client. Vous réglez le délai.</p>'],
    ],
    faq: [
      ['Ouvrago répond-il à mes appels quand je suis sous un évier ?', 'Non. L\'envoi automatique d\'un message après un appel manqué n\'est pas encore disponible. Votre formulaire reçoit les demandes jour et nuit.'],
      ['Est-ce utile si je fais surtout des dépannages ?', 'Oui pour les avis Google et le formulaire. Si vous faites très peu de devis, la relance vous servira moins : dites-le-moi avant de vous abonner.'],
      BILLING,
      PRICE,
    ],
    links: ['demande-devis-mini-site', 'relance-devis', 'avis-google'],
  },
  {
    slug: 'logiciel-electricien', group: 'metier', trade: 'electricien', updated: '2026-12-27', nav: 'Électricien',
    title: 'Logiciel pour électricien en Belgique | Ouvrago',
    description: 'Mise en conformité, tableau, borne de recharge : Ouvrago reçoit vos demandes et relance vos devis d\'électricien à Bruxelles et en Wallonie. 49 € par mois.',
    h1: 'Le logiciel des électriciens pour suivre chaque devis',
    lead: 'Mise en conformité, tableau, borne de recharge, panneaux solaires : le client compare plusieurs offres. Ouvrago garde la vôtre en tête de pile.',
    shot: 'formulaire-electricien', demo: true, video: 'ouvrago-electricien',
    parts: [
      ['Les bonnes informations avant la visite', '<p>Le client indique le type de travaux et l\'âge de son installation : moins de 10 ans, 10 à 25 ans, plus de 25 ans. Il peut joindre une photo du tableau. Vous préparez la visite avant de partir.</p>'],
      ['Après un contrôle RGIE négatif, soyez celui qui suit', '<p>Le client qui vend ou loue a souvent un délai et plusieurs devis sur la table. Une relance polie après 2 jours, puis après 7, montre que vous êtes organisé.</p>', 'relance-email'],
      ['Des options claires pour une borne ou un tableau', '<p>Vous ajoutez des options au devis, par exemple une protection supplémentaire. Le client coche ce qu\'il veut et le total se met à jour.</p>', 'devis-editeur'],
      ['Votre semaine dans l\'agenda', '<p>Visites et chantiers sont dans le même agenda, relié à celui de votre téléphone. Le client reçoit un rappel par e-mail la veille.</p>'],
    ],
    faq: [
      ['Ouvrago fait-il les schémas ou le dossier RGIE ?', 'Non. Ouvrago gère les demandes, les devis, les relances et les avis. Les schémas et le contrôle restent dans vos outils et chez l\'organisme agréé.'],
      ['Puis-je donner un accès à un ouvrier ?', 'Oui. Un ouvrier peut voir son planning sans accéder à vos réglages.'],
      BILLING,
      PRICE,
    ],
    links: ['devis-en-ligne', 'demande-devis-mini-site', 'relance-devis'],
  },
  {
    slug: 'logiciel-renovation', group: 'metier', trade: 'renovation', updated: '2026-12-27', nav: 'Rénovation',
    title: 'Logiciel pour entreprise de rénovation | Ouvrago',
    description: 'Gros devis, longue réflexion : Ouvrago suit et relance les devis des petites entreprises de rénovation à Bruxelles et en Wallonie. 49 € par mois.',
    h1: 'Le logiciel des petites entreprises de rénovation',
    lead: 'Un devis de rénovation prend des heures à faire. Ouvrago veille à ce qu\'il ne reste pas sans réponse.',
    shot: 'demandes-renovation', demo: true, video: 'ouvrago-renovation',
    parts: [
      ['Voir d\'un coup d\'œil ce qui est en jeu', '<p>Chaque projet a son statut et son montant : demande, visite prévue, devis envoyé, signé, terminé. Le bilan du mois montre en euros ce qui est signé, ce qui attend, et ce qui a été signé après une relance.</p>', 'bilan'],
      ['Des devis structurés, avec des options', '<p>Séparez les postes par des titres : démolition, maçonnerie, carrelage, finitions. Proposez des options, demandez un acompte et choisissez la TVA ligne par ligne.</p>', 'devis-editeur'],
      ['Plusieurs projets pour un même client', '<p>La salle de bain cette année, la cuisine l\'an prochain : les projets restent sur la même fiche, avec leur historique.</p>'],
      ['Une petite équipe, chacun son accès', '<p>Un associé peut suivre les devis, un ouvrier voit son planning. Les jours de chantier sont bloqués dans l\'agenda, pour ne pas y accepter une visite.</p>', 'mini-site-renovation'],
    ],
    faq: [
      ['Ouvrago gère-t-il le suivi de chantier et les achats ?', 'Non. Pas de gestion de stock, de pointage ni de rentabilité par chantier. Ouvrago s\'arrête au devis signé, à l\'agenda et à l\'avis Google.'],
      ['À partir de quelle taille est-ce utile ?', 'Ouvrago est pensé pour un indépendant ou une petite équipe. Une grande entreprise aura besoin d\'un logiciel de gestion complet.'],
      BILLING,
      PRICE,
    ],
    links: ['devis-en-ligne', 'relance-devis', 'tarifs'],
  },
  {
    slug: 'tarifs', group: 'autre', updated: '2026-12-27', nav: 'Tarifs',
    title: 'Prix du logiciel Ouvrago : 49 € par mois, sans engagement',
    description: 'Ouvrago coûte 49 € par mois, ou 74,99 € avec votre propre nom de domaine. Mise en place : 45 €, une seule fois. Sans engagement. Ce qui est compris et ce qui ne l\'est pas.',
    h1: 'Combien coûte Ouvrago ?',
    lead: '49 € par mois, tout compris, sans engagement. 74,99 € si vous voulez le mini-site sur votre propre nom de domaine.',
    parts: [
      ['Les deux formules', `<div class="tbl"><table><thead><tr><th></th><th>Complet</th><th>Complet + votre domaine</th></tr></thead><tbody>
<tr><th>Prix par mois</th><td><b>49 €</b></td><td><b>74,99 €</b></td></tr>
<tr><th>Mise en place, une seule fois</th><td>45 €</td><td>45 €</td></tr>
<tr><th>Relances, demandes, devis, avis, agenda, bilan</th><td>Compris</td><td>Compris</td></tr>
<tr><th>Mini-site en français et en néerlandais</th><td>À une adresse Ouvrago</td><td>À votre adresse, par exemple plomberie-dupont.be</td></tr>
<tr><th>Nom de domaine en .be</th><td>Non</td><td>Compris, à votre nom</td></tr>
<tr><th>Engagement</th><td>Aucun</td><td>Aucun</td></tr></tbody></table></div><p>Aucune TVA n'est ajoutée à ces prix.</p>`],
      ['Pour les 5 premiers artisans', '<ul><li>La mise en place est offerte.</li><li>Le premier mois est offert.</li><li>Votre prix est garanti pendant 12 mois.</li></ul><p>En échange, deux appels de 20 minutes pour me dire ce qui coince.</p>'],
      ['Vous ne payez rien aujourd\'hui', '<p>La facturation commence quand mon entreprise est enregistrée. Je vous préviens avant, et vous décidez si vous continuez.</p>'],
      ['Ce qui n\'est pas compris', '<ul><li>Les factures et l\'envoi Peppol : gardez votre logiciel de facturation.</li><li>L\'envoi de SMS, pas encore disponible.</li><li>La publicité et l\'achat de contacts : Ouvrago n\'est pas un annuaire.</li></ul>'],
    ],
    faq: [
      ['Comment arrêter ?', 'Un e-mail suffit. Vous gardez l\'accès jusqu\'à la fin du mois payé, et vous pouvez télécharger vos données.'],
      ['Y a-t-il un prix par utilisateur ?', 'Non. Le prix est le même si un associé ou un ouvrier utilise aussi Ouvrago.'],
      ['Puis-je essayer avant ?', 'Oui. La démo est gratuite et sans inscription, avec des clients fictifs.'],
    ],
    links: ['relance-devis', 'demande-devis-mini-site', 'devis-en-ligne'],
    signup: true,
  },
  {
    slug: 'a-propos', group: 'autre', updated: '2026-12-27', nav: 'À propos',
    title: 'À propos d\'Ouvrago et de Romain Doumit, son fondateur',
    description: 'Ouvrago est un logiciel en ligne pour les artisans du bâtiment, créé à Bruxelles en 2026 par Romain Doumit. Qui répond, ce que fait le logiciel, ce qu\'il ne fait pas.',
    h1: 'Qui est derrière Ouvrago ?',
    lead: 'Ouvrago est un logiciel en ligne pour les artisans du bâtiment à Bruxelles et en Wallonie. Je l\'ai créé en 2026, et c\'est moi qui vous réponds.',
    photo: true,
    parts: [
      ['Moi, c\'est Romain', '<p>J\'ai 21 ans et je suis étudiant à Bruxelles. J\'ai toujours voulu lancer mon entreprise, et j\'ai toujours voulu travailler dans la construction. J\'ai combiné les deux : c\'est Ouvrago.</p><p>J\'installe votre compte avec vous et je réponds moi-même, par téléphone, WhatsApp ou e-mail.</p>'],
      ['Ce que fait Ouvrago', '<p>Il relance les devis sans réponse, reçoit les demandes de devis et demande un avis Google après chaque chantier. Il s\'occupe de ce qui vient avant la facture. Il ne fait pas les factures.</p>'],
      ['Où en est le projet', '<p>Ouvrago est tout jeune. Vous ne trouverez pas de témoignages ici, parce que je n\'en invente pas. Je cherche mes 5 premiers artisans, et je les suis un par un. Le logiciel, lui, fonctionne : la démo est ouverte à tous, sans inscription.</p>'],
      ['Ouvrago ou OuvraGo ?', '<p>Ouvrago (ouvrago.be) n\'a aucun lien avec OuvraGo (ouvrago.com), un logiciel de suivi de chantier destiné à l\'Afrique.</p>'],
    ],
    faq: [],
    links: ['tarifs', 'relance-devis', 'demande-devis-mini-site'],
  },
];

module.exports = { PAGES, SHOTS };
