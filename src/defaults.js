// Réglages et textes par défaut. Chaque artisan peut les modifier dans « Réglages ».
const DEFAULT_SETTINGS = {
  window: { start: 9, end: 19 },
  // appel / appel_jours : relance en deux temps. Les messages partent tout seuls, puis le devis arrive dans « À appeler aujourd'hui »
  // si le client n'a pas répondu N jours après l'envoi (ou s'il l'a ouvert plusieurs fois, ou s'il demande à être rappelé).
  relances: { enabled: true, days: [2, 7, 14], sms: true, email: true, appel: true, appel_jours: 4 },
  avis: { enabled: true, delay_hours: 3, reminder_days: 4, sms: false, email: true }, // SMS : seulement si l'artisan l'active
  appel: { enabled: true },
  // Créneaux de visite proposés dans le formulaire (jours : lun mar mer jeu ven sam dim)
  visites: { enabled: true, days: ['lun', 'mar', 'mer', 'jeu', 'ven'], slots: '8h-10h, 10h-12h, 13h-15h, 15h-17h', per_slot: 1, min_hours: 18, horizon_days: 14, closed_from: '', closed_to: '', block_jobs: true, confirm: false },
  entretien: { enabled: true, months: 12, sms: true, email: true, scope: 'installations' }, // scope : installations (chaudière, boiler, clim, ramonage…) ou tous (tous les chantiers) ; // rappel d'entretien après « Chantier terminé »
  confirmation: { enabled: true, sms: true, email: true },
  notif: { email: true, sms: false },
  rapport: { enabled: true },
  sms_footer: '', // Brevo ajoute lui-même « STOP au 3xxxx » aux SMS marketing (relances, avis)
  templates: {
    devis_sms: "Bonjour {prenom}, voici votre devis {entreprise}{montant_txt}. À lire et accepter en ligne : {lien}",
    devis_email_subject: "Votre devis {entreprise} {ref}",
    devis_email: "Bonjour {prenom},\n\nMerci pour votre confiance. Voici notre devis {ref} pour {travaux}{montant_txt}.\n\nVous pouvez le consulter en détail et l'accepter en ligne avec le bouton ci-dessous. Une question ? Appelez-moi ou répondez simplement à ce message.\n\nBien cordialement,\n{artisan}\n{entreprise} · {tel}",

    accord_email_subject: "Confirmation : vous avez accepté le devis {ref} de {entreprise}",
    accord_email: "Bonjour {prenom},\n\nNous confirmons votre accord sur {devis}, donné en ligne le {quand} par {signataire}.\n\nLa copie du devis accepté est jointe à cet e-mail : gardez-la. Vous la retrouvez aussi avec le bouton ci-dessous.{suite}\n\nNous vous contactons pour fixer la date. Si vous n'êtes pas à l'origine de cet accord, répondez tout de suite à ce message.\n\nMerci pour votre confiance,\n{artisan}\n{entreprise} · {tel}",
    acompte_whatsapp: "Bonjour {prenom}, pour confirmer vos travaux ({travaux}), voici l'acompte à verser : {acompte} sur le compte {iban}, communication « {communication} ». Merci ! {artisan}, {entreprise}",
    acompte_email_subject: "Acompte pour votre devis {ref}",
    acompte_email: "Bonjour {prenom},\n\nPour confirmer vos travaux ({travaux}), voici l'acompte prévu dans le devis {ref} :\n\nMontant : {acompte}\nCompte : {iban}\nCommunication : {communication}\n\nMerci pour votre confiance,\n{artisan}\n{entreprise} · {tel}",
    retractation_email_subject: "Accusé de réception de votre rétractation, devis {ref}",
    retractation_email: "Bonjour {prenom},\n\nNous avons bien reçu votre rétractation, envoyée en ligne le {quand} par {signataire}, concernant {devis}.\n\nGardez ce message : il prouve la date et l'heure de votre demande.\n\n{artisan}\n{entreprise} · {tel}",

    confirmation_sms: "Bonjour {prenom}, {entreprise} a bien reçu votre demande ({travaux}). Nous revenons vers vous très vite. Tél : {tel}",
    confirmation_email_subject: "Nous avons bien reçu votre demande",
    confirmation_email: "Bonjour {prenom},\n\nMerci pour votre demande concernant : {travaux}.\nNous l'étudions et revenons vers vous très rapidement pour convenir d'une visite ou vous envoyer un devis.\n\nÀ très vite,\n{artisan}\n{entreprise} · {tel}",

    relance_1_sms: "Bonjour {prenom}, avez-vous pu regarder notre devis ? Une question ? Répondez en 1 clic : {lien} {artisan}, {entreprise}",
    relance_1_email_subject: "Votre devis {entreprise} : avez-vous pu le consulter ?",
    relance_1_email: "Bonjour {prenom},\n\nJe me permets de revenir vers vous au sujet du devis {ref} ({travaux}{montant_txt}) que nous vous avons envoyé.\n\nAvez-vous pu le consulter ? Si vous avez la moindre question, je suis à votre disposition.\n\nBien cordialement,\n{artisan}\n{entreprise} · {tel}",

    relance_2_sms: "Bonjour {prenom}, un point à revoir dans notre devis ? Répondez ici : {lien} ou appelez le {tel}. {entreprise}",
    relance_2_email_subject: "Une question sur votre devis ?",
    relance_2_email: "Bonjour {prenom},\n\nJe reviens vers vous concernant votre projet ({travaux}). Si certains points du devis ne sont pas clairs ou si vous souhaitez l'ajuster (matériel, options, délais), je peux vous rappeler.\n\nUtilisez simplement les boutons ci-dessous pour me dire où vous en êtes.\n\nBien cordialement,\n{artisan}\n{entreprise} · {tel}",

    relance_3_sms: "Bonjour {prenom}, dernier message pour notre devis. Toujours d'actualité ? {lien} Sinon pas de souci ! {entreprise}",
    relance_3_email_subject: "Votre projet est-il toujours d'actualité ?",
    relance_3_email: "Bonjour {prenom},\n\nC'est mon dernier message au sujet du devis {ref} ({travaux}).\nSi votre projet est toujours d'actualité, nous pouvons fixer une date d'intervention. S'il a été reporté ou confié à quelqu'un d'autre, dites-le-moi simplement en un clic, je ne vous relancerai plus.\n\nMerci et bonne journée,\n{artisan}\n{entreprise} · {tel}",

    avis_sms: "Bonjour {prenom}, merci pour votre confiance ! Votre avis Google nous aiderait beaucoup : {lien_avis} {artisan}, {entreprise}",
    avis_email_subject: "Merci ! Votre avis compte pour nous",
    avis_email: "Bonjour {prenom},\n\nMerci d'avoir fait appel à {entreprise} ({travaux}).\nPourriez-vous prendre une minute pour donner votre avis sur notre travail, sur Google ? Cela aide énormément une entreprise locale comme la nôtre.\n\nMerci beaucoup,\n{artisan}",
    avis_relance_sms: "Bonjour {prenom}, petit rappel : si vous avez une minute, votre avis Google nous aiderait : {lien_avis} Merci ! {entreprise}",

    visite_sms: "Bonjour {prenom}, c'est noté : {entreprise} passera chez vous {visite}. Un empêchement ? Appelez le {tel}.",
    visite_email_subject: "Votre visite est confirmée : {visite}",
    visite_email: "Bonjour {prenom},\n\nMerci pour votre demande ({travaux}). Votre visite est confirmée :\n{visite}\n\nNous verrons ensemble votre installation pour vous remettre un devis précis.\nUn empêchement ? Appelez-nous au {tel}.\n\nÀ bientôt,\n{artisan}\n{entreprise}",
    visite_attente_sms: "Bonjour {prenom}, demande de visite notée : {visite}. {entreprise} vous confirme vite ce rendez-vous.",
    visite_attente_email_subject: "Demande de visite reçue : {visite}",
    visite_attente_email: "Bonjour {prenom},\n\nNous avons bien reçu votre demande ({travaux}). Vous avez choisi ce moment pour la visite :\n{visite}\n\nNous vous confirmons ce rendez-vous rapidement.\n\nÀ bientôt,\n{artisan}\n{entreprise}",
    visite_refusee_sms: "Bonjour {prenom}, {entreprise} n'est pas libre {visite}. Choisissez un autre moment : {lien_rdv}",
    visite_refusee_email_subject: "Choisissons un autre moment pour la visite",
    visite_refusee_email: "Bonjour {prenom},\n\nNous ne sommes finalement pas libres {visite}. Vous pouvez choisir un autre moment ici :\n{lien_rdv}\n\nOu appelez-nous au {tel}.\n\nMerci de votre compréhension,\n{artisan}\n{entreprise}",
    rappel_visite_email_subject: "Rappel : {entreprise} passe chez vous {visite}",
    rappel_visite_email: "Bonjour {prenom},\n\nPetit rappel : {entreprise} passe chez vous demain, {visite} ({travaux}).\n\nUn empêchement ? Appelez-nous dès que possible au {tel} ou répondez à ce message.\n\nÀ bientôt,\n{artisan}\n{entreprise} · {tel}",
    rappel_visite_sms: "Bonjour {prenom}, petit rappel : {entreprise} passe chez vous demain, {visite}. Un empêchement ? Appelez le {tel}.",

    intervention_sms: "Bonjour {prenom}, c'est noté : {entreprise} intervient chez vous {chantier}. Un empêchement ? Appelez le {tel}.",
    intervention_email_subject: "Date de votre chantier : {chantier}",
    intervention_email: "Bonjour {prenom},\n\nMerci pour votre confiance. Nous interviendrons chez vous {chantier} pour {travaux}.\n\nMerci de prévoir un accès dégagé à la zone de travail. Un empêchement ? Appelez-nous au {tel}.\n\nÀ bientôt,\n{artisan}\n{entreprise}",
    rappel_intervention_email_subject: "Rappel : votre chantier {chantier}",
    rappel_intervention_email: "Bonjour {prenom},\n\nPetit rappel : {entreprise} intervient chez vous demain, {chantier}, pour {travaux}.\n\nMerci de prévoir un accès dégagé à la zone de travail. Un empêchement ? Appelez-nous dès que possible au {tel}.\n\nÀ bientôt,\n{artisan}\n{entreprise} · {tel}",
    rappel_intervention_sms: "Bonjour {prenom}, petit rappel : {entreprise} intervient chez vous demain, {chantier}. Un empêchement ? Appelez le {tel}.",
    attestation_email_subject: "Votre attestation d'entretien {entreprise}",
    attestation_email: "Bonjour {prenom},\n\nMerci pour votre confiance. Vous trouverez votre attestation d'entretien avec le bouton ci-dessous. Conservez-la : elle peut vous être demandée par votre assureur ou lors d'un contrôle.\n\nNous vous recontacterons avant le prochain entretien.\n\nBien cordialement,\n{artisan}\n{entreprise} · {tel}",

    entretien_sms: "Bonjour {prenom}, c'est le moment de votre entretien. Un créneau : {lien_rdv} ou appelez le {tel}. {entreprise}",
    entretien_email_subject: "C'est le moment de l'entretien de votre installation",
    entretien_email: "Bonjour {prenom},\n\nVotre installation ({travaux}) arrive à la date de son entretien.\nUn entretien régulier garde votre installation sûre et économe, et il peut être exigé par la garantie ou par la réglementation.\n\nChoisissez simplement un jour et un créneau avec le bouton ci-dessous, nous vous confirmons le passage.\n\nÀ bientôt,\n{artisan}\n{entreprise} · {tel}",

    suivi_sms: "Bonjour {prenom}, {entreprise} ici. Une retouche, un projet ? Rendez-vous : {lien_rdv}",
    suivi_email_subject: "Des nouvelles de vos travaux ?",
    suivi_email: "Bonjour {prenom},\n\nNous avons travaillé chez vous ({travaux}) et nous voulions prendre des nouvelles. Tout va bien ?\n\nSi vous souhaitez un contrôle, une retouche, ou si vous avez un nouveau projet, choisissez un jour et un créneau avec le bouton ci-dessous.\n\nÀ bientôt,\n{artisan}\n{entreprise} · {tel}",

    appel_sms: "Bonjour, {entreprise}. Désolé, je suis en intervention. Laissez votre demande ici, je vous rappelle vite : {lien_rdv}",
    appel_vocal: "Bonjour, vous êtes bien chez {entreprise}. Nous sommes en intervention. Vous allez recevoir un SMS pour prendre rendez-vous. Merci et à très vite.",
  },
};

// Messages aux clients néerlandophones (mêmes variables). Modifiables dans Réglages.
DEFAULT_SETTINGS.templates_nl = {
  suivi_sms: 'Beste {prenom}, {entreprise} hier. Een aanpassing of project? Afspraak: {lien_rdv}',
  suivi_email_subject: 'Alles in orde met uw werken?',
  suivi_email: 'Beste {prenom},\n\nWe hebben bij u gewerkt ({travaux}) en horen graag of alles in orde is.\n\nWenst u een controle of een kleine aanpassing, of heeft u een nieuw project? Kies een dag en een tijdslot via de knop hieronder.\n\nTot binnenkort,\n{artisan}\n{entreprise} · {tel}',
  devis_sms: 'Beste {prenom}, hier is uw offerte van {entreprise}{montant_txt}. Bekijk en aanvaard ze online: {lien}',
  devis_email_subject: 'Uw offerte van {entreprise} {ref}',
  devis_email: 'Beste {prenom},\n\nBedankt voor uw vertrouwen. Hier is onze offerte {ref} voor {travaux}{montant_txt}.\n\nU kunt ze in detail bekijken en online aanvaarden via de knop hieronder. Een vraag? Bel me of antwoord gewoon op dit bericht.\n\nMet vriendelijke groeten,\n{artisan}\n{entreprise} · {tel}',
  confirmation_sms: 'Beste {prenom}, {entreprise} heeft uw aanvraag goed ontvangen ({travaux}). We nemen snel contact met u op. Tel: {tel}',
  confirmation_email_subject: 'We hebben uw aanvraag goed ontvangen',
  confirmation_email: 'Beste {prenom},\n\nBedankt voor uw aanvraag over: {travaux}.\nWe bekijken ze en nemen snel contact met u op om een bezoek af te spreken of u een offerte te bezorgen.\n\nTot binnenkort,\n{artisan}\n{entreprise} · {tel}',
  relance_1_sms: 'Beste {prenom}, heeft u onze offerte al bekeken? Een vraag? Antwoord met 1 klik: {lien} {artisan}, {entreprise}',
  relance_1_email_subject: 'Uw offerte van {entreprise}: al kunnen bekijken?',
  relance_1_email: 'Beste {prenom},\n\nIk kom even terug op offerte {ref} ({travaux}{montant_txt}) die we u bezorgd hebben.\n\nHeeft u ze al kunnen bekijken? Heeft u nog vragen, dan help ik u graag verder.\n\nMet vriendelijke groeten,\n{artisan}\n{entreprise} · {tel}',
  relance_2_sms: 'Beste {prenom}, iets aan te passen aan onze offerte? Antwoord hier: {lien} of bel {tel}. {entreprise}',
  relance_2_email_subject: 'Een vraag over uw offerte?',
  relance_2_email: 'Beste {prenom},\n\nIk kom even terug op uw project ({travaux}). Is iets in de offerte niet duidelijk of wilt u ze aanpassen (materiaal, opties, termijnen), dan bel ik u graag.\n\nLaat het ons gewoon weten met de knoppen hieronder.\n\nMet vriendelijke groeten,\n{artisan}\n{entreprise} · {tel}',
  relance_3_sms: 'Beste {prenom}, laatste bericht over onze offerte. Nog actueel? {lien} Zo niet, geen probleem! {entreprise}',
  relance_3_email_subject: 'Is uw project nog actueel?',
  relance_3_email: 'Beste {prenom},\n\nDit is mijn laatste bericht over offerte {ref} ({travaux}).\nIs uw project nog actueel, dan kunnen we een datum voor de werken vastleggen. Werd het uitgesteld of aan iemand anders toevertrouwd, laat het me dan gewoon weten met één klik: ik stuur u dan geen herinneringen meer.\n\nBedankt en nog een fijne dag,\n{artisan}\n{entreprise} · {tel}',
  avis_sms: 'Beste {prenom}, bedankt voor uw vertrouwen! Uw Google-review helpt ons enorm: {lien_avis} {artisan}, {entreprise}',
  avis_email_subject: 'Bedankt! Uw mening telt voor ons',
  avis_email: 'Beste {prenom},\n\nBedankt dat u {entreprise} gekozen heeft voor {travaux}.\nZou u even de tijd willen nemen om uw mening over ons werk te geven via een Google-review? Dat helpt een lokaal bedrijf als het onze enorm.\n\nHartelijk dank,\n{artisan}',
  avis_relance_sms: 'Beste {prenom}, een kleine herinnering: uw Google-review zou ons echt helpen: {lien_avis} Bedankt! {entreprise}',
  visite_sms: 'Beste {prenom}, genoteerd: {entreprise} komt langs op {visite} ({travaux}). Verhinderd? Bel {tel}.',
  visite_email_subject: 'Uw bezoek is bevestigd: {visite}',
  visite_email: 'Beste {prenom},\n\nBedankt voor uw aanvraag ({travaux}). Uw bezoek is bevestigd:\n{visite}\n\nWe bekijken samen uw installatie om u een nauwkeurige offerte te bezorgen.\nVerhinderd? Bel ons op {tel}.\n\nTot binnenkort,\n{artisan}\n{entreprise}',
  visite_attente_sms: 'Beste {prenom}, uw aanvraag voor {visite} is genoteerd. {entreprise} bevestigt deze afspraak snel.',
  visite_attente_email_subject: 'Aanvraag voor een bezoek ontvangen: {visite}',
  visite_attente_email: 'Beste {prenom},\n\nWe hebben uw aanvraag ({travaux}) goed ontvangen. U koos dit moment voor het bezoek:\n{visite}\n\nWe bevestigen deze afspraak snel.\n\nTot binnenkort,\n{artisan}\n{entreprise}',
  visite_refusee_sms: 'Beste {prenom}, {entreprise} is niet vrij op {visite}. Kies een ander moment: {lien_rdv}',
  visite_refusee_email_subject: 'Laten we een ander moment kiezen voor het bezoek',
  visite_refusee_email: 'Beste {prenom},\n\nWe zijn toch niet vrij op {visite}. Kies hier een ander moment:\n{lien_rdv}\n\nOf bel ons op {tel}.\n\nBedankt voor uw begrip,\n{artisan}\n{entreprise}',
  rappel_visite_email_subject: 'Herinnering: {entreprise} komt langs op {visite}',
  rappel_visite_email: 'Beste {prenom},\n\nEen kleine herinnering: {entreprise} komt morgen bij u langs, {visite} ({travaux}).\n\nVerhinderd? Bel ons zo snel mogelijk op {tel} of antwoord op dit bericht.\n\nTot binnenkort,\n{artisan}\n{entreprise} · {tel}',
  rappel_visite_sms: 'Beste {prenom}, een kleine herinnering: {entreprise} komt morgen bij u langs, {visite}. Verhinderd? Bel {tel}.',
  accord_email_subject: 'Bevestiging: u hebt offerte {ref} van {entreprise} aanvaard',
  accord_email: 'Beste {prenom},\n\nWij bevestigen uw akkoord met {devis}, online gegeven op {quand} door {signataire}.\n\nDe kopie van de aanvaarde offerte zit in bijlage: bewaar ze goed. U vindt ze ook via de knop hieronder.{suite}\n\nWe nemen contact met u op om een datum af te spreken. Hebt u dit akkoord niet zelf gegeven? Antwoord dan meteen op dit bericht.\n\nBedankt voor uw vertrouwen,\n{artisan}\n{entreprise} · {tel}',
  acompte_whatsapp: 'Beste {prenom}, om uw werken ({travaux}) te bevestigen, vragen we een voorschot van {acompte} op rekening {iban}, mededeling "{communication}". Bedankt! {artisan}, {entreprise}',
  acompte_email_subject: 'Voorschot voor uw offerte {ref}',
  acompte_email: 'Beste {prenom},\n\nOm uw werken ({travaux}) te bevestigen, vindt u hier het voorschot uit offerte {ref}:\n\nBedrag: {acompte}\nRekening: {iban}\nMededeling: {communication}\n\nBedankt voor uw vertrouwen,\n{artisan}\n{entreprise} · {tel}',
  retractation_email_subject: 'Ontvangstbevestiging van uw herroeping, offerte {ref}',
  retractation_email: 'Beste {prenom},\n\nWij hebben uw herroeping goed ontvangen, online verstuurd op {quand} door {signataire}, voor {devis}.\n\nBewaar dit bericht: het bewijst de datum en het uur van uw verzoek.\n\n{artisan}\n{entreprise} · {tel}',
  intervention_sms: 'Beste {prenom}, genoteerd: {entreprise} komt bij u langs op {chantier} ({travaux}). Verhinderd? Bel {tel}.',
  intervention_email_subject: 'Datum van uw werken: {chantier}',
  intervention_email: 'Beste {prenom},\n\nBedankt voor uw vertrouwen. We komen bij u langs op {chantier} voor {travaux}.\n\nGelieve de werkzone vrij toegankelijk te houden. Verhinderd? Bel ons op {tel}.\n\nTot binnenkort,\n{artisan}\n{entreprise}',
  rappel_intervention_email_subject: 'Herinnering: uw werken op {chantier}',
  rappel_intervention_email: 'Beste {prenom},\n\nEen kleine herinnering: {entreprise} komt morgen bij u langs, {chantier}, voor {travaux}.\n\nGelieve de werkzone vrij toegankelijk te houden. Verhinderd? Bel ons zo snel mogelijk op {tel}.\n\nTot binnenkort,\n{artisan}\n{entreprise} · {tel}',
  rappel_intervention_sms: 'Beste {prenom}, een kleine herinnering: {entreprise} komt morgen bij u langs, {chantier}. Verhinderd? Bel {tel}.',
  attestation_email_subject: 'Uw onderhoudsattest van {entreprise}',
  attestation_email: 'Beste {prenom},\n\nBedankt voor uw vertrouwen. Via de knop hieronder vindt u uw onderhoudsattest. Bewaar het goed: uw verzekeraar of een controleur kan erom vragen.\n\nWe nemen contact met u op vóór het volgende onderhoud.\n\nMet vriendelijke groeten,\n{artisan}\n{entreprise} · {tel}',
  entretien_sms: 'Beste {prenom}, tijd voor uw onderhoud. Kies hier een tijdslot: {lien_rdv} of bel {tel}. {entreprise}',
  entretien_email_subject: 'Tijd voor het onderhoud van uw installatie',
  entretien_email: 'Beste {prenom},\n\nUw installatie ({travaux}) is aan haar onderhoud toe.\nEen regelmatig onderhoud houdt uw installatie veilig en zuinig, en kan verplicht zijn voor de garantie of door de regelgeving.\n\nKies gewoon een dag en een tijdslot met de knop hieronder, wij bevestigen het bezoek.\n\nTot binnenkort,\n{artisan}\n{entreprise} · {tel}',
};

// Anciens textes de demande d'avis (« si vous êtes satisfait… ») : contraires aux règles de Google, remplacés
// automatiquement chez les artisans qui ne les avaient pas modifiés.
const OLD_REVIEW_TEMPLATES = {
  templates: { avis_sms: "Bonjour {prenom}, merci pour votre confiance ! Si vous êtes satisfait de l'intervention, un avis Google nous aiderait beaucoup (1 minute) : {lien_avis} {artisan}, {entreprise}", avis_email: "Bonjour {prenom},\n\nMerci d'avoir fait appel à {entreprise} ({travaux}).\nSi vous êtes satisfait de notre travail, pourriez-vous prendre une minute pour laisser un avis Google ? Cela aide énormément une entreprise locale comme la nôtre.\n\nMerci beaucoup,\n{artisan}" },
  templates_nl: { avis_sms: 'Beste {prenom}, bedankt voor uw vertrouwen! Bent u tevreden over de werken? Een Google-review helpt ons enorm (1 minuut): {lien_avis} {artisan}, {entreprise}', avis_email: 'Beste {prenom},\n\nBedankt dat u {entreprise} gekozen heeft voor {travaux}.\nBent u tevreden over ons werk, zou u dan even de tijd willen nemen voor een Google-review? Dat helpt een lokaal bedrijf als het onze enorm.\n\nHartelijk dank,\n{artisan}' },
};

// Anciens SMS, trop longs (2 à 3 SMS facturés au lieu d'un) : remplacés chez les artisans qui ne les avaient pas modifiés.
const OLD_SMS_TEMPLATES = {
  templates: {
    intervention_sms: "Bonjour {prenom}, c'est noté : {entreprise} intervient chez vous {chantier} ({travaux}). Un empêchement ? Appelez le {tel}.",
    visite_sms: "Bonjour {prenom}, c'est noté : {entreprise} passera chez vous {visite} ({travaux}). Un empêchement ? Appelez le {tel}.",
    devis_sms: "Bonjour {prenom}, voici votre devis {ref} de {entreprise} ({travaux}{montant_txt}). Consultez-le et acceptez-le en 1 clic : {lien}",
    relance_1_sms: "Bonjour {prenom}, c'est {artisan} de {entreprise}. Avez-vous pu regarder notre devis ({travaux}) ? Vous pouvez me répondre en 1 clic : {lien}",
    relance_2_sms: "Bonjour {prenom}, je reviens vers vous pour le devis {travaux}. Une question ou un ajustement à faire ? Répondez ici : {lien} ou appelez le {tel}. {entreprise}",
    relance_3_sms: "Bonjour {prenom}, dernier petit message pour notre devis {travaux}. Si le projet est toujours d'actualité, on peut caler une date : {lien}. Sinon pas de souci ! {entreprise}",
    avis_sms: "Bonjour {prenom}, merci pour votre confiance ! Votre avis sur notre intervention nous aiderait beaucoup, sur Google (1 minute) : {lien_avis} {artisan}, {entreprise}",
    avis_relance_sms: "Bonjour {prenom}, petit rappel : si vous avez une minute, votre avis Google nous aiderait vraiment : {lien_avis} Merci ! {entreprise}",
    entretien_sms: "Bonjour {prenom}, c'est {artisan} de {entreprise}. C'est le moment de prévoir l'entretien de votre installation ({travaux}). Choisissez un créneau ici : {lien_rdv} ou appelez le {tel}.",
    appel_sms: "Bonjour, c'est {entreprise}. Désolé, je suis en intervention et n'ai pas pu décrocher. Indiquez votre besoin et vos disponibilités ici, je vous rappelle vite : {lien_rdv}",
  },
  templates_nl: {
    devis_sms: 'Beste {prenom}, hier is uw offerte {ref} van {entreprise} ({travaux}{montant_txt}). Bekijk en aanvaard ze met 1 klik: {lien}',
    relance_1_sms: 'Beste {prenom}, {artisan} van {entreprise} hier. Heeft u onze offerte ({travaux}) al kunnen bekijken? U kunt met 1 klik antwoorden: {lien}',
    relance_2_sms: 'Beste {prenom}, ik kom even terug op de offerte voor {travaux}. Een vraag of iets aan te passen? Antwoord hier: {lien} of bel {tel}. {entreprise}',
    relance_3_sms: 'Beste {prenom}, nog een laatste berichtje over onze offerte voor {travaux}. Is het project nog actueel? Dan plannen we een datum: {lien}. Zo niet, geen probleem! {entreprise}',
    avis_sms: 'Beste {prenom}, bedankt voor uw vertrouwen! Uw mening over de werken helpt ons enorm, via een Google-review (1 minuut): {lien_avis} {artisan}, {entreprise}',
    avis_relance_sms: 'Beste {prenom}, een kleine herinnering: als u even tijd heeft, zou uw Google-review ons echt helpen: {lien_avis} Bedankt! {entreprise}',
    entretien_sms: 'Beste {prenom}, {artisan} van {entreprise} hier. Het is tijd voor het onderhoud van uw installatie ({travaux}). Kies hier een tijdslot: {lien_rdv} of bel {tel}.',
  },
};

/**
 * Texte de demande d'avis contraire aux règles de Google ? Google interdit de ne solliciter que les clients satisfaits
 * (ou de décourager les avis négatifs) et d'offrir une contrepartie. Renvoie la raison, ou null.
 */
function reviewTextIssue(text) {
  const t = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/si vous (etes|avez ete) (satisfait|content)|si vous (etes|avez ete) (pleinement |tres )?(satisfait|content)|als u tevreden|indien u tevreden|seulement si|uniquement si|alleen als|5 etoiles|cinq etoiles|5 sterren|vijf sterren|bon avis|avis positif|positieve review|goede review/.test(t))
    return 'il ne vise que les clients satisfaits ou oriente vers un avis positif';
  if (/reduction|remise|cadeau|bon d.achat|ristourne|offert|gratuit|korting|geschenk|cadeaubon|gratis/.test(t))
    return 'il promet une contrepartie (réduction, cadeau…)';
  return null;
}

const STATUSES = {
  nouveau: { label: 'Nouvelle demande', color: '#1c7ed6' },
  rdv: { label: 'Visite prévue', color: '#7048e8' },
  devis_envoye: { label: 'Devis envoyé (relances actives)', color: '#f08c00' },
  accepte: { label: 'Devis signé', color: '#2f9e44' },
  termine: { label: 'Chantier terminé', color: '#0b7285' },
  refuse: { label: 'Refusé', color: '#868e96' },
  perdu: { label: 'Sans suite', color: '#868e96' },
};

const SOURCES = { formulaire: 'Formulaire de devis', site: 'Site web', appel: 'Appel manqué', rdv: 'Demande de RDV', manuel: 'Saisie manuelle', import: 'Import de contacts', devis_externe: 'Devis fait dans un autre logiciel' };

const KINDS = {
  confirmation: 'Accusé de réception', devis: 'Envoi du devis', accord: "Confirmation de l'accord", acompte: "Demande d'acompte", retractation: 'Accusé de rétractation', relance_1: 'Relance 1', relance_2: 'Relance 2', relance_3: 'Relance 3',
  avis: "Demande d'avis", avis_relance: "Rappel d'avis", entretien: "Rappel d'entretien", appel: 'SMS appel manqué', visite: 'Confirmation de visite', visite_attente: 'Visite demandée', visite_refusee: 'Autre moment proposé', rappel_visite: 'Rappel de visite (veille)', intervention: 'Confirmation du chantier', rappel_intervention: 'Rappel du chantier (veille)', attestation: "Attestation d'entretien", notif: 'Alerte artisan', compte: 'Votre compte Ouvrago', facturation: 'Devis accepté, à facturer', rapport: 'Bilan mensuel', a_appeler: "Devis à appeler aujourd'hui",
};

/** Réglages de l'artisan. `trade` (métier) fixe le délai du rappel d'entretien par défaut. */
function mergeSettings(raw, trade) {
  let s = {};
  try { s = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {}; } catch { s = {}; }
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  if (trade) {
    const m = require('./trades').tradeOf({ trade }).entretien;
    out.entretien = m > 0 ? { ...out.entretien, months: m } : { ...out.entretien, enabled: false };
  }
  for (const k of Object.keys(s)) {
    if (out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) Object.assign(out[k], s[k]);
    else out[k] = s[k];
  }
  // Textes par défaut enregistrés tels quels depuis une ancienne version : on passe aux nouveaux (avis conformes à Google, SMS plus courts).
  for (const [group, olds] of [...Object.entries(OLD_REVIEW_TEMPLATES), ...Object.entries(OLD_SMS_TEMPLATES)])
    for (const [key, txt] of Object.entries(olds)) if (out[group][key] === txt) out[group][key] = DEFAULT_SETTINGS[group][key];
  return out;
}

module.exports = { DEFAULT_SETTINGS, STATUSES, SOURCES, KINDS, mergeSettings, reviewTextIssue };
