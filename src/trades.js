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
    entretien: 36,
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
    entretien: 12,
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
    entretien: 24,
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
    entretien: 60,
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
    services: 'Déménagements complets et petits volumes\nTransport de meubles et d\'objets\nMonte-meubles\nDébarras et garde-meubles',
    site: { fr: ['Votre déménageur', 'Déménagements, transport de meubles et monte-meubles. Devis gratuit et rapide, équipe soigneuse.'], nl: ['Uw verhuizer', 'Verhuizen, meubeltransport en verhuislift. Snelle en gratis offerte, zorgvuldige ploeg.'] },
    entretien: 0,
  },
};

const OTHER = ['Autre demande', 'Andere aanvraag'];
const DEFAULT_TRADE = 'chauffagiste'; // comptes créés avant le choix du métier (ex-ChauffPro)

const tradeKey = (k) => (TRADES[k] ? k : DEFAULT_TRADE);
const tradeOf = (account) => TRADES[tradeKey(account && account.trade)];
/** Types de travaux du formulaire : [[valeur FR, libellé NL], …] */
function customWork(account) {
  let s = {}; try { s = JSON.parse((account && account.settings) || '{}') || {}; } catch {}
  const list = String(s.work_types || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30);
  return list.length ? list.map((w) => [w.slice(0, 80), WORK_NL[w] || w.slice(0, 80)]) : null;
}
// Prestations personnalisées (Réglages) si l'artisan en a saisi, sinon celles de son métier.
const workTypes = (account) => [...(customWork(account) || tradeOf(account).work), OTHER];

// Toutes les traductions, pour afficher un type de travaux enregistré quel que soit le métier.
const WORK_NL = Object.fromEntries([...Object.values(TRADES).flatMap((t) => t.work), OTHER]);
const EXTRA_NL = Object.fromEntries(Object.values(TRADES).flatMap((t) => (t.extra ? t.extra[4] : [])));

const tradeOptions = (selected) => Object.entries(TRADES).map(([k, t]) => `<option value="${k}" ${k === tradeKey(selected) ? 'selected' : ''}>${t.label}</option>`).join('');

module.exports = { TRADES, DEFAULT_TRADE, tradeKey, tradeOf, workTypes, WORK_NL, EXTRA_NL, tradeOptions };
