// Métiers : chaque compte artisan choisit le sien (bâtiment, et quelques métiers de service à domicile).
// Le métier règle le formulaire (types de travaux, question spécifique), le mini-site,
// le délai du rappel d'entretien et les prestations proposées par défaut.
// Les valeurs enregistrées restent en français ; la 2e colonne est le libellé néerlandais.

const TRADES = {
  chauffagiste: {
    label: 'Chauffagiste', nl: 'Verwarmingsinstallateur',
    work: [
      ['Installation pompe à chaleur', 'Plaatsing warmtepomp'],
      ['Remplacement de chaudière', 'Vervanging verwarmingsketel'],
      ['Entretien ou dépannage chaudière', 'Onderhoud of herstelling ketel'],
      ['Entretien ou dépannage pompe à chaleur', 'Onderhoud of herstelling warmtepomp'],
      ['Chauffe-eau / ballon thermodynamique', 'Boiler / thermodynamische boiler'],
      ['Plancher chauffant / radiateurs', 'Vloerverwarming / radiatoren'],
      ['Climatisation', 'Airco'],
    ],
    // Question propre au métier dans le formulaire : [clé, libellé FR, libellé NL, préfixe dans la fiche]
    extra: ['energy', 'Chauffage actuel', 'Huidige verwarming', 'Chauffage actuel', [['Je ne sais pas', 'Weet ik niet'], ['Mazout / fioul', 'Stookolie'], ['Gaz', 'Aardgas'], ['Électrique', 'Elektrisch'], ['Bois / granulés', 'Hout / pellets'], ['Pompe à chaleur', 'Warmtepomp']]],
    services: 'Installation de pompes à chaleur\nRemplacement de chaudières\nEntretien et dépannage\nChauffe-eau thermodynamique',
    site: { fr: ['Votre chauffagiste', 'Installation, remplacement et entretien de votre chauffage. Devis gratuit et rapide, intervention soignée.'], nl: ['Uw verwarmingsvakman', 'Plaatsing, vervanging en onderhoud van uw verwarming. Snelle en gratis offerte, verzorgd werk.'] },
    entretien: 12,
  },
  plombier: {
    label: 'Plombier', nl: 'Loodgieter',
    work: [
      ['Fuite d\'eau', 'Waterlek'],
      ['Débouchage', 'Ontstopping'],
      ['Boiler / chauffe-eau', 'Boiler / warmwatertoestel'],
      ['Salle de bain / sanitaires', 'Badkamer / sanitair'],
      ['Remplacement de tuyauterie', 'Vervanging leidingen'],
      ['Robinetterie / WC', 'Kranen / wc'],
    ],
    extra: ['urgence', 'Situation', 'Situatie', 'Situation', [['Pas urgent', 'Niet dringend'], ['Fuite en cours', 'Lopend lek'], ['Plus d\'eau chaude', 'Geen warm water'], ['WC ou évier bouché', 'Wc of gootsteen verstopt']]],
    services: 'Recherche et réparation de fuites\nDébouchage\nBoilers et chauffe-eau\nRénovation de salles de bain',
    site: { fr: ['Votre plombier', 'Dépannage, débouchage, boilers et salles de bain. Devis gratuit et rapide, intervention soignée.'], nl: ['Uw loodgieter', 'Herstellingen, ontstoppingen, boilers en badkamers. Snelle en gratis offerte, verzorgd werk.'] },
    entretien: 24,
  },
  electricien: {
    label: 'Électricien', nl: 'Elektricien',
    work: [
      ['Mise en conformité / contrôle RGIE', 'Keuring / AREI-conformiteit'],
      ['Panne électrique', 'Elektrische panne'],
      ['Tableau électrique', 'Elektriciteitskast'],
      ['Rénovation de l\'installation', 'Renovatie van de installatie'],
      ['Éclairage / prises', 'Verlichting / stopcontacten'],
      ['Borne de recharge', 'Laadpaal'],
      ['Panneaux solaires', 'Zonnepanelen'],
    ],
    extra: ['age_install', 'Âge de l\'installation', 'Leeftijd van de installatie', 'Installation', [['Je ne sais pas', 'Weet ik niet'], ['Moins de 10 ans', 'Minder dan 10 jaar'], ['10 à 25 ans', '10 tot 25 jaar'], ['Plus de 25 ans', 'Meer dan 25 jaar']]],
    services: 'Mise en conformité RGIE\nDépannage électrique\nTableaux électriques\nBornes de recharge',
    site: { fr: ['Votre électricien', 'Installation, mise en conformité et dépannage électrique. Devis gratuit et rapide, travail soigné.'], nl: ['Uw elektricien', 'Installatie, keuring en herstellingen. Snelle en gratis offerte, verzorgd werk.'] },
    entretien: 0,
  },
  couvreur: {
    label: 'Couvreur', nl: 'Dakwerker',
    work: [
      ['Fuite de toiture', 'Daklek'],
      ['Réfection de toiture', 'Dakrenovatie'],
      ['Toiture plate', 'Plat dak'],
      ['Isolation de toiture', 'Dakisolatie'],
      ['Gouttières / zinguerie', 'Dakgoten / zinkwerk'],
      ['Velux / fenêtre de toit', 'Velux / dakraam'],
    ],
    extra: ['toit', 'Type de toiture', 'Type dak', 'Toiture', [['Je ne sais pas', 'Weet ik niet'], ['Tuiles', 'Pannen'], ['Ardoises', 'Leien'], ['Toit plat', 'Plat dak'], ['Zinc', 'Zink']]],
    services: 'Réparation de fuites\nRéfection de toitures\nToitures plates\nIsolation et zinguerie',
    site: { fr: ['Votre couvreur', 'Réparation, rénovation et isolation de votre toiture. Devis gratuit et rapide, travail soigné.'], nl: ['Uw dakwerker', 'Herstelling, renovatie en isolatie van uw dak. Snelle en gratis offerte, verzorgd werk.'] },
    entretien: 0,
  },
  menuisier: {
    label: 'Menuisier', nl: 'Schrijnwerker',
    work: [
      ['Châssis / fenêtres', 'Ramen / schrijnwerk'],
      ['Portes', 'Deuren'],
      ['Cuisine', 'Keuken'],
      ['Escalier', 'Trap'],
      ['Placard / dressing', 'Kast / dressing'],
      ['Parquet / plancher', 'Parket / vloer'],
    ],
    extra: null,
    services: 'Châssis et fenêtres\nPortes intérieures et extérieures\nCuisines et placards sur mesure\nEscaliers et parquets',
    site: { fr: ['Votre menuisier', 'Châssis, portes, cuisines et aménagements sur mesure. Devis gratuit et rapide, travail soigné.'], nl: ['Uw schrijnwerker', 'Ramen, deuren, keukens en maatwerk. Snelle en gratis offerte, verzorgd werk.'] },
    entretien: 0,
  },
  peintre: {
    label: 'Peintre', nl: 'Schilder',
    work: [
      ['Peinture intérieure', 'Binnenschilderwerk'],
      ['Peinture de façade', 'Gevelschilderwerk'],
      ['Papier peint / revêtement mural', 'Behang / wandbekleding'],
      ['Plafonnage', 'Pleisterwerk'],
      ['Traitement humidité', 'Vochtbehandeling'],
    ],
    extra: null,
    services: 'Peinture intérieure\nFaçades\nPlafonnage\nPapier peint et revêtements',
    site: { fr: ['Votre peintre', 'Peinture intérieure et extérieure, plafonnage et finitions. Devis gratuit et rapide, travail soigné.'], nl: ['Uw schilder', 'Binnen- en buitenschilderwerk, pleisterwerk en afwerking. Snelle en gratis offerte, verzorgd werk.'] },
    entretien: 0,
  },
  renovation: {
    label: 'Entreprise de rénovation', nl: 'Renovatiebedrijf',
    work: [
      ['Rénovation complète', 'Totaalrenovatie'],
      ['Salle de bain', 'Badkamer'],
      ['Cuisine', 'Keuken'],
      ['Gros œuvre / maçonnerie', 'Ruwbouw / metselwerk'],
      ['Isolation', 'Isolatie'],
      ['Carrelage', 'Tegelwerk'],
    ],
    extra: null,
    services: 'Rénovation complète\nSalles de bain et cuisines\nMaçonnerie\nIsolation et carrelage',
    site: { fr: ['Votre entreprise de rénovation', 'Rénovation de maisons et d\'appartements, de la salle de bain à la rénovation complète. Devis gratuit et rapide.'], nl: ['Uw renovatiebedrijf', 'Renovatie van huizen en appartementen, van badkamer tot totaalrenovatie. Snelle en gratis offerte.'] },
    entretien: 0,
  },
  // ---- Autres métiers du bâtiment ----
  carreleur: {
    label: 'Carreleur', nl: 'Tegelzetter',
    work: [['Carrelage de sol', 'Vloertegels'], ['Faïence murale / salle de bain', 'Wandtegels / badkamer'], ['Terrasse extérieure', 'Terras buiten'], ['Chape', 'Dekvloer'], ['Réparation de carrelage', 'Herstelling tegels']],
    extra: null, demo: [3800, 2600, 4200, 1900, 450],
    services: 'Carrelage de sol\nFaïence et salles de bain\nTerrasses\nChapes et réparations',
    site: { fr: ['Votre carreleur', 'Pose de carrelage, faïence, terrasses et chapes. Devis gratuit et rapide, finitions soignées.'], nl: ['Uw tegelzetter', 'Vloer- en wandtegels, terrassen en dekvloeren. Snelle en gratis offerte, verzorgde afwerking.'] },
    entretien: 0,
  },
  macon: {
    label: 'Maçon', nl: 'Metselaar',
    work: [['Ouverture de mur porteur', 'Opening dragende muur'], ['Construction / extension', 'Nieuwbouw / uitbreiding'], ['Mur de jardin / clôture', 'Tuinmuur / afsluiting'], ['Rejointoyage', 'Voegwerk'], ['Réparation de fissures / humidité', 'Herstelling scheuren / vocht']],
    extra: null, demo: [4200, 38000, 5600, 6800, 1800],
    services: 'Ouvertures de murs porteurs\nExtensions et gros œuvre\nRejointoyage de façades\nMurs et clôtures',
    site: { fr: ['Votre maçon', 'Gros œuvre, ouvertures de murs, extensions et rejointoyage. Devis gratuit et rapide, travail soigné.'], nl: ['Uw metselaar', 'Ruwbouw, muuropeningen, uitbreidingen en voegwerk. Snelle en gratis offerte, verzorgd werk.'] },
    entretien: 0,
  },
  plafonneur: {
    label: 'Plafonneur', nl: 'Stukadoor',
    work: [['Plafonnage de murs', 'Bepleistering muren'], ['Plafonds', 'Plafonds'], ['Cloisons / plaques de plâtre', 'Scheidingswanden / gipsplaten'], ['Enduit décoratif', 'Decoratieve pleister'], ['Réparations', 'Herstellingen']],
    extra: null, demo: [3400, 1800, 2900, 2400, 380],
    services: 'Plafonnage de murs et plafonds\nCloisons et plaques de plâtre\nEnduits décoratifs\nRéparations',
    site: { fr: ['Votre plafonneur', 'Plafonnage, cloisons et enduits pour des murs prêts à peindre. Devis gratuit et rapide.'], nl: ['Uw stukadoor', 'Bepleistering, scheidingswanden en sierpleister. Snelle en gratis offerte.'] },
    entretien: 0,
  },
  sols: {
    label: 'Parqueteur / poseur de sols', nl: 'Parketlegger / vloerder',
    work: [['Pose de parquet', 'Plaatsing parket'], ['Ponçage et vitrification', 'Schuren en vernissen'], ['Sol vinyle / stratifié', 'Vinyl / laminaat'], ['Sol coulé / béton ciré', 'Gietvloer / beton ciré'], ['Réparation de plancher', 'Herstelling plankenvloer']],
    extra: null, demo: [4600, 1900, 2400, 5200, 520],
    services: 'Pose de parquet\nPonçage et vitrification\nVinyle et stratifié\nSols coulés',
    site: { fr: ['Votre poseur de sols', 'Parquet, ponçage, vinyle et sols coulés. Devis gratuit et rapide, finitions soignées.'], nl: ['Uw vloerder', 'Parket, schuren, vinyl en gietvloeren. Snelle en gratis offerte, verzorgde afwerking.'] },
    entretien: 0,
  },
  facade: {
    label: 'Façadier', nl: 'Gevelwerker',
    work: [['Nettoyage de façade', 'Gevelreiniging'], ['Crépi / enduit de façade', 'Gevelbepleistering'], ['Isolation de façade', 'Gevelisolatie'], ['Hydrofuge', 'Waterafstotende behandeling'], ['Peinture de façade', 'Gevelschilderwerk']],
    extra: null, demo: [2900, 9800, 18500, 1900, 6400],
    services: 'Nettoyage et hydrofuge\nCrépi et enduits\nIsolation par l\'extérieur\nPeinture de façade',
    site: { fr: ['Votre façadier', 'Nettoyage, enduits, isolation et peinture de façades. Devis gratuit et rapide, travail soigné.'], nl: ['Uw gevelspecialist', 'Reiniging, bepleistering, isolatie en schilderwerk van gevels. Snelle en gratis offerte.'] },
    entretien: 0,
  },
  isolation: {
    label: 'Isolation', nl: 'Isolatie',
    work: [['Isolation de toiture / combles', 'Dak- / zolderisolatie'], ['Isolation des murs', 'Muurisolatie'], ['Isolation du sol / cave', 'Vloer- / kelderisolatie'], ['Insufflation', 'Inblazen van isolatie'], ['Ventilation', 'Ventilatie']],
    extra: null, demo: [6800, 8400, 3200, 2600, 4800],
    services: 'Isolation de toitures et combles\nIsolation des murs et sols\nInsufflation\nVentilation',
    site: { fr: ['Votre spécialiste isolation', 'Isolation de toitures, murs et sols, et ventilation. Devis gratuit et aide pour les primes.'], nl: ['Uw isolatiespecialist', 'Isolatie van daken, muren en vloeren, en ventilatie. Gratis offerte en hulp bij premies.'] },
    entretien: 0,
  },
  vitrier: {
    label: 'Vitrier', nl: 'Glazenmaker',
    work: [['Remplacement de vitre cassée', 'Vervanging gebroken ruit'], ['Double / triple vitrage', 'Dubbele / driedubbele beglazing'], ['Miroir / crédence', 'Spiegel / spatwand'], ['Paroi de douche', 'Douchewand'], ['Vitrage de sécurité', 'Veiligheidsglas']],
    extra: null, demo: [280, 1900, 650, 1100, 900],
    services: 'Remplacement de vitres\nDouble et triple vitrage\nMiroirs et crédences\nParois de douche',
    site: { fr: ['Votre vitrier', 'Remplacement de vitres, double vitrage, miroirs et parois de douche. Intervention rapide.'], nl: ['Uw glazenmaker', 'Vervanging van ruiten, dubbele beglazing, spiegels en douchewanden. Snelle interventie.'] },
    entretien: 0,
  },
  serrurier: {
    label: 'Serrurier', nl: 'Slotenmaker',
    work: [['Ouverture de porte', 'Deur openen'], ['Changement de serrure / cylindre', 'Vervanging slot / cilinder'], ['Porte blindée', 'Pantserdeur'], ['Sécurisation après effraction', 'Beveiliging na inbraak'], ['Boîte aux lettres / clés', 'Brievenbus / sleutels']],
    extra: ['urgence', 'Situation', 'Situatie', 'Situation', [['Pas urgent', 'Niet dringend'], ['Porte claquée / clés perdues', 'Deur dichtgevallen / sleutels kwijt'], ['Après une effraction', 'Na een inbraak']]],
    demo: [140, 220, 2600, 480, 120],
    services: 'Ouverture de portes\nChangement de serrures\nPortes blindées\nSécurisation après effraction',
    site: { fr: ['Votre serrurier', 'Ouverture de portes, serrures, portes blindées et sécurisation. Prix annoncé avant intervention.'], nl: ['Uw slotenmaker', 'Deuren openen, sloten, pantserdeuren en beveiliging. Prijs vooraf gekend.'] },
    entretien: 0,
  },
  cuisiniste: {
    label: 'Cuisiniste', nl: 'Keukeninstallateur',
    work: [['Cuisine complète', 'Volledige keuken'], ['Rénovation de cuisine', 'Keukenrenovatie'], ['Plan de travail', 'Werkblad'], ['Pose d\'électroménager encastré', 'Plaatsing inbouwtoestellen'], ['Meubles sur mesure', 'Maatmeubelen']],
    extra: null, demo: [14500, 7800, 1900, 450, 4200],
    services: 'Cuisines complètes sur mesure\nRénovation de cuisines\nPlans de travail\nPose d\'appareils encastrés',
    site: { fr: ['Votre cuisiniste', 'Conception et pose de cuisines, plans de travail et appareils encastrés. Devis gratuit.'], nl: ['Uw keukenspecialist', 'Ontwerp en plaatsing van keukens, werkbladen en inbouwtoestellen. Gratis offerte.'] },
    entretien: 0,
  },
  clim: {
    label: 'Frigoriste / climatisation', nl: 'Koeltechnicus / airco',
    work: [['Installation de climatisation', 'Plaatsing airco'], ['Entretien de climatisation', 'Onderhoud airco'], ['Dépannage', 'Herstelling'], ['Pompe à chaleur air-air', 'Lucht-luchtwarmtepomp'], ['Chambre froide / frigo pro', 'Koelcel / professionele koeling']],
    extra: null, demo: [2800, 180, 260, 3600, 5400],
    services: 'Installation de climatisation\nEntretien et dépannage\nPompes à chaleur air-air\nFroid professionnel',
    site: { fr: ['Votre frigoriste', 'Installation, entretien et dépannage de climatisations et pompes à chaleur air-air.'], nl: ['Uw koeltechnicus', 'Plaatsing, onderhoud en herstelling van airco\'s en lucht-luchtwarmtepompen.'] },
    entretien: 12,
  },
  ramoneur: {
    label: 'Ramoneur', nl: 'Schoorsteenveger',
    work: [['Ramonage de cheminée', 'Schoorsteenvegen'], ['Ramonage de poêle / insert', 'Vegen kachel / inzethaard'], ['Tubage', 'Buisvoering'], ['Inspection caméra', 'Camera-inspectie'], ['Chapeau / extracteur', 'Schoorsteenkap / trekker']],
    extra: null, demo: [85, 95, 1400, 160, 380],
    services: 'Ramonage de cheminées et poêles\nTubage\nInspection caméra\nAttestation de ramonage',
    site: { fr: ['Votre ramoneur', 'Ramonage, tubage et inspection de cheminées, avec attestation. Rendez-vous rapide.'], nl: ['Uw schoorsteenveger', 'Vegen, buisvoering en inspectie van schoorstenen, met attest. Snel een afspraak.'] },
    entretien: 12,
  },
  stores: {
    label: 'Stores, volets et portes de garage', nl: 'Zonwering, rolluiken en garagepoorten',
    work: [['Volets roulants', 'Rolluiken'], ['Stores / tentes solaires', 'Zonwering / zonnetent'], ['Porte de garage', 'Garagepoort'], ['Motorisation', 'Motorisatie'], ['Réparation', 'Herstelling']],
    extra: null, demo: [2400, 1900, 2800, 650, 220],
    services: 'Volets roulants\nStores et tentes solaires\nPortes de garage\nMotorisation et réparation',
    site: { fr: ['Votre spécialiste volets et stores', 'Volets roulants, stores, portes de garage, motorisation et réparation. Devis gratuit.'], nl: ['Uw specialist zonwering', 'Rolluiken, zonwering, garagepoorten, motorisatie en herstelling. Gratis offerte.'] },
    entretien: 0,
  },
  terrassement: {
    label: 'Terrassement et égouttage', nl: 'Grondwerken en riolering',
    work: [['Égouttage / raccordement', 'Riolering / aansluiting'], ['Débouchage et inspection caméra', 'Ontstopping en camera-inspectie'], ['Terrassement', 'Grondwerken'], ['Citerne / fosse septique', 'Regenput / septische put'], ['Allée / pavage', 'Oprit / bestrating']],
    extra: null, demo: [4800, 290, 3600, 3900, 5800],
    services: 'Égouttage et raccordements\nDébouchage et inspection caméra\nTerrassement\nCiternes et pavage',
    site: { fr: ['Votre spécialiste égouttage', 'Égouttage, débouchage, terrassement, citernes et pavage. Devis gratuit et rapide.'], nl: ['Uw specialist riolering', 'Riolering, ontstopping, grondwerken, regenputten en bestrating. Snelle en gratis offerte.'] },
    entretien: 0,
  },
  multiservice: {
    label: 'Petits travaux / homme à tout faire', nl: 'Klusjesman',
    work: [['Montage de meubles', 'Meubels monteren'], ['Fixations / étagères / tringles', 'Bevestigingen / rekken / gordijnroeden'], ['Petite plomberie', 'Klein loodgieterswerk'], ['Petite électricité', 'Klein elektriciteitswerk'], ['Petits travaux de peinture', 'Klein schilderwerk'], ['Réparations diverses', 'Diverse herstellingen']],
    extra: null, demo: [120, 90, 140, 150, 380, 160],
    services: 'Montage de meubles\nFixations et petites réparations\nPetite plomberie et électricité\nPetits travaux de peinture',
    site: { fr: ['Vos petits travaux', 'Montage, fixations, petites réparations, plomberie et électricité. Un seul numéro pour tout ce qui traîne.'], nl: ['Uw klusjesman', 'Montage, bevestigingen, kleine herstellingen, loodgieterij en elektriciteit. Eén nummer voor alles.'] },
    entretien: 0,
  },
  // ---- Services à domicile ----
  jardinier: {
    label: 'Jardinier / paysagiste', nl: 'Tuinier / tuinaanlegger', vat: 21,
    work: [['Entretien de jardin', 'Tuinonderhoud'], ['Taille de haies / arbres', 'Snoeien hagen / bomen'], ['Aménagement de jardin', 'Tuinaanleg'], ['Pelouse / gazon', 'Gazon'], ['Clôture / terrasse bois', 'Afsluiting / houten terras']],
    extra: null, demo: [180, 320, 6800, 1400, 3200],
    services: 'Entretien de jardins\nTaille de haies et d\'arbres\nAménagement et pelouses\nClôtures et terrasses',
    site: { fr: ['Votre jardinier', 'Entretien, taille, aménagement de jardins et terrasses. Devis gratuit et rapide.'], nl: ['Uw tuinier', 'Onderhoud, snoeiwerk, tuinaanleg en terrassen. Snelle en gratis offerte.'] },
    entretien: 0,
  },
  nettoyage: {
    label: 'Nettoyage', nl: 'Schoonmaak', vat: 21,
    work: [['Nettoyage après travaux', 'Schoonmaak na werken'], ['Nettoyage de fin de bail', 'Schoonmaak einde huur'], ['Vitres', 'Ramen'], ['Bureaux / communs', 'Kantoren / gemeenschappelijke delen'], ['Tapis / canapés', 'Tapijten / zetels']],
    extra: null, demo: [450, 380, 120, 290, 160],
    services: 'Nettoyage après travaux\nFin de bail\nVitres\nBureaux et parties communes',
    site: { fr: ['Votre entreprise de nettoyage', 'Nettoyage après travaux, fin de bail, vitres et bureaux. Devis gratuit et rapide.'], nl: ['Uw schoonmaakbedrijf', 'Schoonmaak na werken, einde huur, ramen en kantoren. Snelle en gratis offerte.'] },
    entretien: 0,
  },
  electromenager: {
    label: 'Technicien électroménager', nl: 'Hersteller huishoudtoestellen', vat: 21,
    work: [
      ['Lave-linge / sèche-linge', 'Wasmachine / droogkast'],
      ['Lave-vaisselle', 'Vaatwasser'],
      ['Frigo / congélateur', 'Koelkast / diepvriezer'],
      ['Four / cuisinière / taque', 'Oven / fornuis / kookplaat'],
      ['Micro-ondes / hotte', 'Microgolfoven / dampkap'],
      ['Installation / raccordement d\'un appareil', 'Plaatsing / aansluiting van een toestel'],
    ],
    extra: ['panne', 'Situation', 'Situatie', 'Situation', [['Ne fonctionne plus du tout', 'Werkt helemaal niet meer'], ['Fonctionne mal / bruit', 'Werkt slecht / lawaai'], ['Fuite d\'eau', 'Waterlek'], ['Code erreur affiché', 'Foutcode op het scherm'], ['Installation d\'un appareil neuf', 'Plaatsing van een nieuw toestel']]],
    services: 'Réparation de lave-linge et sèche-linge\nLave-vaisselle, frigos et congélateurs\nFours, cuisinières et taques\nInstallation et raccordement d\'appareils',
    site: { fr: ['Votre réparateur électroménager', 'Dépannage et réparation de vos appareils à domicile : lave-linge, lave-vaisselle, frigo, four. Devis clair avant intervention.'], nl: ['Uw hersteller van huishoudtoestellen', 'Herstelling van uw toestellen aan huis: wasmachine, vaatwasser, koelkast, oven. Duidelijke offerte vooraf.'] },
    entretien: 0,
    visit: { fr: ['Choisissez un créneau pour l\'intervention', 'Le technicien passe chez vous dans ce créneau. Le prix vous est confirmé avant la réparation.'], nl: ['Kies een tijdslot voor de interventie', 'De technicus komt in dit tijdslot langs. De prijs wordt vóór de herstelling bevestigd.'] },
  },
  demenageur: {
    label: 'Déménageur', nl: 'Verhuizer', vat: 21,
    work: [
      ['Déménagement complet', 'Volledige verhuis'],
      ['Petit déménagement / studio', 'Kleine verhuis / studio'],
      ['Transport d\'un meuble ou d\'un objet', 'Transport van een meubel of voorwerp'],
      ['Monte-meubles / lift', 'Verhuislift'],
      ['Débarras / évacuation', 'Ontruiming / afvoer'],
      ['Garde-meubles', 'Meubelopslag'],
    ],
    extra: ['acces', 'Accès', 'Toegang', 'Accès', [['Rez-de-chaussée', 'Gelijkvloers'], ['Étage avec ascenseur', 'Verdieping met lift'], ['Étage sans ascenseur', 'Verdieping zonder lift'], ['Monte-meubles nécessaire', 'Verhuislift nodig']]],
    visit: { fr: ['Choisissez un créneau pour la visite (gratuite)', 'Nous passons évaluer le volume et l\'accès pour vous remettre un prix précis. Pour un petit volume, indiquez-le dans le message : un devis à distance suffit souvent.'], nl: ['Kies een tijdslot voor het (gratis) bezoek', 'We komen het volume en de toegang bekijken voor een precieze prijs. Bij een klein volume volstaat vaak een offerte op afstand: vermeld het in uw bericht.'] },
    services: 'Déménagements complets et petits volumes\nTransport de meubles et d\'objets\nMonte-meubles\nDébarras et garde-meubles',
    site: { fr: ['Votre déménageur', 'Déménagements, transport de meubles et monte-meubles. Devis gratuit et rapide, équipe soigneuse.'], nl: ['Uw verhuizer', 'Verhuizen, meubeltransport en verhuislift. Snelle en gratis offerte, zorgvuldige ploeg.'] },
    entretien: 0,
  },
};

const OTHER = ['Autre demande', 'Andere aanvraag'];
const DEFAULT_TRADE = 'chauffagiste'; // comptes créés avant le choix du métier (ex-ChauffPro)

const tradeKey = (k) => (TRADES[k] ? k : DEFAULT_TRADE);
const tradeOf = (account) => TRADES[tradeKey(account && account.trade)];
// Autres métiers de l'artisan (jusqu'à 3), en plus du métier principal : leurs prestations s'ajoutent au formulaire et au mini-site.
const MAX_EXTRA = 3;
const extraKeys = (account) => [...new Set(String((account && account.trades_extra) || '').split(',').map((x) => x.trim()))]
  .filter((k) => TRADES[k] && k !== tradeKey(account && account.trade)).slice(0, MAX_EXTRA);
const cleanExtra = (list, primary) => [...new Set([].concat(list || []).flatMap((x) => String(x).split(',')).map((x) => x.trim()))].filter((k) => TRADES[k] && k !== tradeKey(primary)).slice(0, MAX_EXTRA).join(',');
const allTrades = (account) => [tradeOf(account), ...extraKeys(account).map((k) => TRADES[k])];
/** « Technicien électroménager + Déménageur » */
const tradeLabel = (account, lang = 'fr') => allTrades(account).map((t) => (lang === 'nl' ? t.nl : t.label)).join(' + ');
/** Prestations par défaut du mini-site : celles de tous les métiers de l'artisan. */
// Prestations par défaut, telles qu'affichées sur le mini-site en néerlandais.
const SERVICE_NL = {
  'Installation de pompes à chaleur': 'Plaatsing van warmtepompen', 'Remplacement de chaudières': 'Vervanging van ketels', 'Entretien et dépannage': 'Onderhoud en herstelling',
  'Chauffe-eau thermodynamique': 'Warmtepompboiler', 'Recherche et réparation de fuites': 'Lekken opsporen en herstellen', 'Débouchage': 'Ontstopping',
  'Boilers et chauffe-eau': 'Boilers en waterverwarmers', 'Rénovation de salles de bain': 'Renovatie van badkamers', 'Mise en conformité RGIE': 'Conform maken volgens AREI',
  'Dépannage électrique': 'Elektrische herstellingen', 'Tableaux électriques': 'Elektrische zekeringkasten', 'Bornes de recharge': 'Laadpalen',
  'Réparation de fuites': 'Herstelling van lekken', 'Réfection de toitures': 'Dakrenovatie', 'Toitures plates': 'Platte daken',
  'Isolation et zinguerie': 'Isolatie en zinkwerk', 'Châssis et fenêtres': 'Ramen en kozijnen', 'Portes intérieures et extérieures': 'Binnen- en buitendeuren',
  'Cuisines et placards sur mesure': 'Keukens en kasten op maat', 'Escaliers et parquets': 'Trappen en parket', 'Peinture intérieure': 'Binnenschilderwerk',
  'Façades': 'Gevels', 'Plafonnage': 'Pleisterwerk', 'Papier peint et revêtements': 'Behang en wandbekleding',
  'Rénovation complète': 'Totaalrenovatie', 'Salles de bain et cuisines': 'Badkamers en keukens', 'Maçonnerie': 'Metselwerk',
  'Isolation et carrelage': 'Isolatie en tegelwerk', 'Carrelage de sol': 'Vloertegels', 'Faïence et salles de bain': 'Wandtegels en badkamers',
  'Terrasses': 'Terrassen', 'Chapes et réparations': 'Dekvloeren en herstellingen', 'Ouvertures de murs porteurs': 'Openingen in draagmuren',
  'Extensions et gros œuvre': 'Uitbreidingen en ruwbouw', 'Rejointoyage de façades': 'Voegwerk van gevels', 'Murs et clôtures': 'Muren en omheiningen',
  'Plafonnage de murs et plafonds': 'Pleisterwerk van muren en plafonds', 'Cloisons et plaques de plâtre': 'Tussenwanden en gipsplaten', 'Enduits décoratifs': 'Decoratieve afwerking',
  'Réparations': 'Herstellingen', 'Pose de parquet': 'Plaatsing van parket', 'Ponçage et vitrification': 'Schuren en vernissen',
  'Vinyle et stratifié': 'Vinyl en laminaat', 'Sols coulés': 'Gietvloeren', 'Nettoyage et hydrofuge': 'Reiniging en waterafstotende behandeling',
  'Crépi et enduits': 'Crepi en bepleistering', 'Isolation par l\'extérieur': 'Buitengevelisolatie', 'Peinture de façade': 'Gevelschilderwerk',
  'Isolation de toitures et combles': 'Isolatie van daken en zolders', 'Isolation des murs et sols': 'Isolatie van muren en vloeren', 'Insufflation': 'Inblaasisolatie',
  'Ventilation': 'Ventilatie', 'Remplacement de vitres': 'Vervanging van ruiten', 'Double et triple vitrage': 'Dubbel en driedubbel glas',
  'Miroirs et crédences': 'Spiegels en spatwanden', 'Parois de douche': 'Douchewanden', 'Ouverture de portes': 'Deuren openen',
  'Changement de serrures': 'Sloten vervangen', 'Portes blindées': 'Gepantserde deuren', 'Sécurisation après effraction': 'Beveiliging na inbraak',
  'Cuisines complètes sur mesure': 'Volledige keukens op maat', 'Rénovation de cuisines': 'Renovatie van keukens', 'Plans de travail': 'Werkbladen',
  'Pose d\'appareils encastrés': 'Plaatsing van inbouwtoestellen', 'Installation de climatisation': 'Plaatsing van airconditioning', 'Pompes à chaleur air-air': 'Lucht-luchtwarmtepompen',
  'Froid professionnel': 'Professionele koeling', 'Ramonage de cheminées et poêles': 'Vegen van schoorstenen en kachels', 'Tubage': 'Schoorsteenbuizen plaatsen',
  'Inspection caméra': 'Camera-inspectie', 'Attestation de ramonage': 'Attest van schoorsteenvegen', 'Volets roulants': 'Rolluiken',
  'Stores et tentes solaires': 'Zonwering en zonnetenten', 'Portes de garage': 'Garagepoorten', 'Motorisation et réparation': 'Motorisatie en herstelling',
  'Égouttage et raccordements': 'Riolering en aansluitingen', 'Débouchage et inspection caméra': 'Ontstopping en camera-inspectie', 'Terrassement': 'Grondwerken',
  'Citernes et pavage': 'Regenputten en bestrating', 'Montage de meubles': 'Montage van meubelen', 'Fixations et petites réparations': 'Ophangwerk en kleine herstellingen',
  'Petite plomberie et électricité': 'Klein loodgieterswerk en elektriciteit', 'Petits travaux de peinture': 'Klein schilderwerk', 'Entretien de jardins': 'Tuinonderhoud',
  'Taille de haies et d\'arbres': 'Snoeien van hagen en bomen', 'Aménagement et pelouses': 'Tuinaanleg en gazons', 'Clôtures et terrasses': 'Omheiningen en terrassen',
  'Nettoyage après travaux': 'Schoonmaak na werken', 'Fin de bail': 'Schoonmaak bij einde huur', 'Vitres': 'Ramen wassen',
  'Bureaux et parties communes': 'Kantoren en gemeenschappelijke delen', 'Réparation de lave-linge et sèche-linge': 'Herstelling van wasmachines en droogkasten', 'Lave-vaisselle, frigos et congélateurs': 'Vaatwassers, koelkasten en diepvriezers',
  'Fours, cuisinières et taques': 'Ovens, fornuizen en kookplaten', 'Installation et raccordement d\'appareils': 'Plaatsing en aansluiting van toestellen', 'Déménagements complets et petits volumes': 'Volledige verhuizingen en kleine volumes',
  'Transport de meubles et d\'objets': 'Vervoer van meubelen en voorwerpen', 'Monte-meubles': 'Verhuislift', 'Débarras et garde-meubles': 'Ontruiming en meubelbewaring',
};
/** Prestations affichées. En néerlandais : la version de l'artisan, sinon la traduction ligne par ligne de ce que nous connaissons. */
const servicesOf = (account, lang = 'fr') => {
  const fr = (account && account.services) || allTrades(account).map((t) => t.services).join('\n');
  return lang === 'nl' ? (account && account.services_nl) || fr.split('\n').map((x) => SERVICE_NL[x.trim()] || x).join('\n') : fr;
};
/**
 * Ces travaux demandent-ils un entretien régulier ? Oui pour une chaudière, un boiler, une clim, une cheminée… quel que soit le métier ;
 * sinon seulement pour les métiers d'entretien (chauffage, clim, ramonage), sauf travaux d'un autre métier de l'artisan (carrelage…).
 */
const MAINTENANCE_TRADES = new Set(['chauffagiste', 'clim', 'ramoneur']);
const MAINTENANCE_WORK = /chaudi[eè]re|boiler|chauffe-eau|ballon thermo|pompes? [àa] chaleur|clim|airco|ramon|po[eê]le [àa]|insert|adoucisseur|ventilation|\bvmc\b/i;
function needsMaintenance(account, work) {
  if (MAINTENANCE_WORK.test(work || '')) return true;
  const inTrade = (k) => TRADES[k].work.some(([w]) => w === work);
  const main = tradeKey(account && account.trade), extra = extraKeys(account);
  if (extra.some((k) => MAINTENANCE_TRADES.has(k) && inTrade(k))) return true;
  return MAINTENANCE_TRADES.has(main) && (inTrade(main) || !extra.some(inTrade));
}
/** Types de travaux du formulaire : [[valeur FR, libellé NL], …] */
function customWork(account) {
  let s = {}; try { s = JSON.parse((account && account.settings) || '{}') || {}; } catch {}
  const list = String(s.work_types || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30);
  return list.length ? list.map((w) => [w.slice(0, 80), WORK_NL[w] || w.slice(0, 80)]) : null;
}
// Prestations personnalisées (Réglages) si l'artisan en a saisi, sinon celles de son métier.
const workTypes = (account) => {
  const seen = new Set();
  return [...(customWork(account) || allTrades(account).flatMap((t) => t.work)), OTHER].filter(([w]) => !seen.has(w) && seen.add(w));
};

// Toutes les traductions, pour afficher un type de travaux enregistré quel que soit le métier.
const WORK_NL = Object.fromEntries([...Object.values(TRADES).flatMap((t) => t.work), OTHER]);
const EXTRA_NL = Object.fromEntries(Object.values(TRADES).flatMap((t) => (t.extra ? t.extra[4] : [])));

const tradeOptions = (selected) => Object.entries(TRADES).sort((x, y) => x[1].label.localeCompare(y[1].label, 'fr')).map(([k, t]) => `<option value="${k}" ${k === tradeKey(selected) ? 'selected' : ''}>${t.label}</option>`).join('');

module.exports = { SERVICE_NL, needsMaintenance, MAINTENANCE_TRADES, TRADES, DEFAULT_TRADE, MAX_EXTRA, tradeKey, tradeOf, extraKeys, cleanExtra, allTrades, tradeLabel, servicesOf, workTypes, WORK_NL, EXTRA_NL, tradeOptions };
