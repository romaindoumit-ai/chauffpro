// Textes des pages vues par les clients, en français et en néerlandais.
// Les données enregistrées (type de projet, détails) restent en français pour l'artisan.
const LANGS = ['fr', 'nl'];

// Valeur enregistrée (FR) -> libellé affiché au client en NL (tous métiers confondus, voir trades.js)
const { WORK_NL: WORK_TYPES_NL } = require('./trades');
// Choix du formulaire : [valeur enregistrée, libellé NL]
const OPTIONS = {
  housing: [['Maison', 'Huis'], ['Appartement', 'Appartement'], ['Local professionnel', 'Bedrijfsruimte']],
  delay: [['Urgent (panne)', 'Dringend (panne)'], ['Dans le mois', 'Binnen de maand'], ['Dans les 3 mois', 'Binnen 3 maanden'], ['Je me renseigne', 'Ik win informatie in']],
  slot: [['Matin (8h-12h)', 'Voormiddag (8u-12u)'], ['Après-midi (13h-18h)', 'Namiddag (13u-18u)'], ['Rappelez-moi dès que possible', 'Bel me zo snel mogelijk terug']],
};

const T = {
  fr: {
    not_found: 'Page introuvable', not_found_txt: "Ce lien n'existe pas ou a expiré.",
    quote_title: 'Demande de devis gratuit', quick: 'Réponse rapide', zone: 'Intervention',
    project: 'Votre projet', choose: 'Choisir…', housing: 'Type de logement', surface: 'Surface (m²)', delay: 'Délai souhaité',
    first_name: 'Prénom', last_name: 'Nom', mobile: 'Téléphone mobile', phone: 'Téléphone', email: 'E-mail', postal: 'Code postal', city: 'Ville', postal_city: 'Code postal / ville',
    details: 'Précisions (marque, problème, disponibilités…)', details_short: 'Précisions',
    consent: (c) => `J'accepte que ${c} me recontacte par téléphone, SMS ou e-mail au sujet de ma demande.`, privacy: 'Données personnelles',
    submit_quote: 'Recevoir mon devis gratuit', submit: 'Envoyer ma demande',
    too_many: 'Trop de demandes envoyées. Réessayez plus tard ou appelez-nous.', too_many_t: 'Trop de demandes',
    err_required: 'Merci de remplir les champs obligatoires.', err_phone: 'Le numéro de téléphone semble incorrect.', err_consent: 'Merci de cocher la case de consentement.',
    err_slot: "Ce créneau vient d'être réservé. Choisissez-en un autre.",
    thanks: 'Merci !', sent: '✅ Demande envoyée !', sent_txt: (c) => `Merci, ${c} a bien reçu votre demande et vous recontacte très vite.`,
    visit_booked: 'Votre visite est réservée :', visit_conf: 'Vous allez recevoir une confirmation.', urgent: 'Pour une urgence :',
    visit_legend: 'Choisissez un créneau pour la visite', optional: 'facultatif', visit_help: 'Nous passons voir votre projet sur place pour établir un devis précis.',
    more_dates: 'Plus de dates', no_pref: 'Pas de préférence, rappelez-moi',
    rdv_title: 'Être rappelé ou prendre rendez-vous', need: 'Votre besoin', day: 'Jour souhaité', slot: 'Créneau', rdv_consent: (c) => `J'accepte d'être recontacté par ${c} au sujet de ma demande.`,
    site_in: (city) => (city ? `à ${city}` : 'de confiance'),
    site_cta: 'Demander un devis gratuit', services: 'Nos prestations', zone_title: "Zone d'intervention", reviews: 'Voir nos avis clients sur Google', legal: 'Mentions légales et données personnelles', powered: 'Site propulsé par', powered_form: 'Formulaire propulsé par',
    quote: 'Votre devis', see_pdf: 'Voir le devis (PDF)', see_photo: 'Voir le devis', amount: 'Montant', ref: 'Réf.', answered: 'Votre réponse a bien été prise en compte. Merci !', where: 'Dites-nous simplement où vous en êtes :',
    c_ok: "J'accepte le devis, contactez-moi pour fixer la date", c_rappel: "J'ai une question, rappelez-moi", c_non: 'Je ne donne pas suite', or_call: 'Ou appelez directement le',
    m_ok: "Merci pour votre confiance ! Nous vous appelons très vite pour fixer la date d'intervention.", m_rappel: "C'est noté, nous vous rappelons rapidement.", m_non: "C'est noté, merci de nous avoir répondu. Nous ne vous relancerons plus.",
    unsub_t: 'Désinscription', unsub_h: 'Ne plus recevoir de relances', unsub_txt: (c) => `${c} ne vous enverra plus de relances, de demandes d'avis ni de rappels d'entretien, par e-mail ou par SMS. Les messages liés à vos propres demandes (devis, rendez-vous) continuent d'arriver.`, unsub_btn: 'Confirmer la désinscription', unsub_done_h: "C'est fait", unsub_done: 'Votre désinscription est enregistrée.',
    // e-mails
    e_unsub: 'Ne plus recevoir de relances', e_ok: "✔ J'accepte le devis", e_rappel: 'Rappelez-moi', e_non: 'Je ne donne pas suite', e_avis: '⭐ Laisser un avis Google', e_slot: '📅 Choisir un créneau', e_quote: 'Voir et accepter le devis', e_attest: "📄 Voir mon attestation d'entretien", print: 'Imprimer ou enregistrer en PDF', accept_note: 'En acceptant, vous confirmez votre accord sur ce devis.',
    your_work: 'vos travaux',
    address: 'Rue et numéro', address_why: 'Nécessaire si vous choisissez un moment de visite.', required_fields: '* obligatoire',
    photos: (n) => `Photos (${n} maximum)`, photos_help: 'Une photo du problème ou de la pièce aide à faire un prix juste.', photos_add: 'Ajouter des photos', photos_wait: 'Préparation des photos…', photos_over: (n) => `${n} photos au maximum.`, photos_remove: 'Retirer la photo',
    photos_kept: (n) => (n > 1 ? `${n} photos déjà reçues, pas besoin de les remettre.` : '1 photo déjà reçue, pas besoin de la remettre.'), photos_skipped: 'Certaines photos n\'ont pas pu être jointes, mais votre demande est bien partie.',
    err_address: 'Indiquez la rue et le numéro pour la visite.', err_email: "L'adresse e-mail semble incorrecte.", err_postal: 'Le code postal semble incorrect.', err_city: 'Indiquez votre commune.', err_first_name: 'Indiquez votre prénom.', err_work: 'Choisissez votre projet.',
    visit_asked: 'Vous avez demandé une visite :', visit_asked_conf: (c) => `${c} vous confirme ce moment rapidement.`,
    works: 'Nos réalisations', works_alt: (c) => `Réalisation de ${c}`, contact: 'Contact', logo_of: (c) => `Logo de ${c}`,
  },
  nl: {
    not_found: 'Pagina niet gevonden', not_found_txt: 'Deze link bestaat niet of is verlopen.',
    quote_title: 'Gratis offerte aanvragen', quick: 'Snel antwoord', zone: 'Werkgebied',
    project: 'Uw project', choose: 'Kies…', housing: 'Type woning', surface: 'Oppervlakte (m²)', delay: 'Gewenste termijn',
    first_name: 'Voornaam', last_name: 'Naam', mobile: 'Gsm-nummer', phone: 'Telefoon', email: 'E-mail', postal: 'Postcode', city: 'Gemeente', postal_city: 'Postcode / gemeente',
    details: 'Meer info (merk, probleem, beschikbaarheid…)', details_short: 'Meer info',
    consent: (c) => `Ik ga ermee akkoord dat ${c} mij per telefoon, sms of e-mail contacteert over mijn aanvraag.`, privacy: 'Persoonsgegevens',
    submit_quote: 'Mijn gratis offerte ontvangen', submit: 'Aanvraag versturen',
    too_many: 'Te veel aanvragen verstuurd. Probeer later opnieuw of bel ons.', too_many_t: 'Te veel aanvragen',
    err_required: 'Vul de verplichte velden in.', err_phone: 'Het telefoonnummer lijkt niet correct.', err_consent: 'Vink het toestemmingsvakje aan.',
    err_slot: 'Dit tijdslot werd net gereserveerd. Kies een ander.',
    thanks: 'Bedankt!', sent: '✅ Aanvraag verstuurd!', sent_txt: (c) => `Bedankt, ${c} heeft uw aanvraag goed ontvangen en neemt snel contact met u op.`,
    visit_booked: 'Uw bezoek is gereserveerd:', visit_conf: 'U ontvangt een bevestiging.', urgent: 'Dringend?',
    visit_legend: 'Kies een tijdslot voor het bezoek', optional: 'optioneel', visit_help: 'We komen uw project ter plaatse bekijken om een nauwkeurige offerte op te maken.',
    more_dates: 'Meer data', no_pref: 'Geen voorkeur, bel me terug',
    rdv_title: 'Teruggebeld worden of een afspraak maken', need: 'Wat heeft u nodig?', day: 'Gewenste dag', slot: 'Tijdslot', rdv_consent: (c) => `Ik ga ermee akkoord dat ${c} mij contacteert over mijn aanvraag.`,
    site_in: (city) => (city ? `in ${city}` : 'om op te rekenen'),
    site_cta: 'Gratis offerte aanvragen', services: 'Onze diensten', zone_title: 'Werkgebied', reviews: 'Bekijk onze klantenreviews op Google', legal: 'Wettelijke vermeldingen en persoonsgegevens', powered: 'Website mogelijk gemaakt door', powered_form: 'Formulier mogelijk gemaakt door',
    quote: 'Uw offerte', see_pdf: 'Offerte bekijken (pdf)', see_photo: 'Offerte bekijken', amount: 'Bedrag', ref: 'Ref.', answered: 'Uw antwoord werd goed ontvangen. Bedankt!', where: 'Laat ons gewoon weten hoe het staat:',
    c_ok: 'Ik aanvaard de offerte, contacteer me om een datum te plannen', c_rappel: 'Ik heb een vraag, bel me terug', c_non: 'Ik ga er niet op in', or_call: 'Of bel rechtstreeks naar',
    m_ok: 'Bedankt voor uw vertrouwen! We bellen u snel om een datum af te spreken.', m_rappel: 'Genoteerd, we bellen u snel terug.', m_non: 'Genoteerd, bedankt voor uw antwoord. We sturen u geen herinneringen meer.',
    unsub_t: 'Uitschrijven', unsub_h: 'Geen herinneringen meer ontvangen', unsub_txt: (c) => `${c} stuurt u geen herinneringen, vragen om een review of onderhoudsherinneringen meer, per e-mail of sms. Berichten over uw eigen aanvragen (offerte, afspraak) blijft u ontvangen.`, unsub_btn: 'Uitschrijving bevestigen', unsub_done_h: 'Gelukt', unsub_done: 'Uw uitschrijving is geregistreerd.',
    e_unsub: 'Geen herinneringen meer ontvangen', e_ok: '✔ Ik aanvaard de offerte', e_rappel: 'Bel me terug', e_non: 'Ik ga er niet op in', e_avis: '⭐ Laat een Google-review achter', e_slot: '📅 Kies een tijdslot', e_quote: 'Offerte bekijken en aanvaarden', e_attest: '📄 Mijn onderhoudsattest bekijken', print: 'Afdrukken of opslaan als pdf', accept_note: 'Door te aanvaarden bevestigt u uw akkoord met deze offerte.',
    your_work: 'uw werken',
    address: 'Straat en nummer', address_why: 'Nodig als u een moment voor een bezoek kiest.', required_fields: '* verplicht',
    photos: (n) => `Foto's (maximaal ${n})`, photos_help: 'Een foto van het probleem of de ruimte helpt om een juiste prijs te geven.', photos_add: "Foto's toevoegen", photos_wait: "Foto's worden voorbereid…", photos_over: (n) => `Maximaal ${n} foto's.`, photos_remove: 'Foto verwijderen',
    photos_kept: (n) => (n > 1 ? `${n} foto's al ontvangen, u hoeft ze niet opnieuw toe te voegen.` : '1 foto al ontvangen, u hoeft ze niet opnieuw toe te voegen.'), photos_skipped: "Sommige foto's konden niet worden toegevoegd, maar uw aanvraag is goed verstuurd.",
    err_address: 'Vul de straat en het nummer in voor het bezoek.', err_email: 'Het e-mailadres lijkt niet correct.', err_postal: 'De postcode lijkt niet correct.', err_city: 'Vul uw gemeente in.', err_first_name: 'Vul uw voornaam in.', err_work: 'Kies uw project.',
    visit_asked: 'U hebt een bezoek aangevraagd:', visit_asked_conf: (c) => `${c} bevestigt dit moment snel.`,
    works: 'Onze realisaties', works_alt: (c) => `Realisatie van ${c}`, contact: 'Contact', logo_of: (c) => `Logo van ${c}`,
  },
};

const PRIVACY = {
  fr: (a) => ({
    title: 'Mentions légales et données personnelles',
    rows: [
      ['Éditeur', a.editor], ['Données collectées', "nom, prénom, téléphone, e-mail, adresse, description et photos de votre projet, uniquement pour répondre à votre demande (devis, prise de rendez-vous, suivi de votre devis, demande d'avis après intervention). Si vous acceptez un devis en ligne : votre nom, la date, l'heure, l'adresse IP et, si vous signez, votre signature, gardés comme preuve de l'accord."],
      ['Base légale', 'votre consentement et les mesures précontractuelles prises à votre demande.'], ['Durée de conservation', 'le temps de traiter votre demande et de suivre vos travaux. Vous pouvez demander la suppression de vos données à tout moment.'],
      ['Destinataires', `${a.company} et ses sous-traitants techniques (hébergement, envoi de SMS et d'e-mails), avec des serveurs situés dans l'Union européenne. Vos données ne sont jamais vendues.`],
      ['Vos droits', `accès, rectification, effacement, opposition. Écrivez à ${a.email}. Vous pouvez arrêter les relances à tout moment avec le lien présent en bas de chaque e-mail, ou sur simple demande. Vous pouvez aussi introduire une réclamation auprès de ${a.authority}.`],
    ],
  }),
  nl: (a) => ({
    title: 'Wettelijke vermeldingen en persoonsgegevens',
    rows: [
      ['Uitgever', a.editor], ['Verzamelde gegevens', 'naam, voornaam, telefoon, e-mail, adres, beschrijving en foto\'s van uw project, enkel om uw aanvraag te beantwoorden (offerte, afspraak, opvolging van uw offerte, vraag om een review na de werken). Aanvaardt u een offerte online: uw naam, de datum, het uur, het IP-adres en, als u tekent, uw handtekening, bewaard als bewijs van het akkoord.'],
      ['Rechtsgrond', 'uw toestemming en de precontractuele maatregelen op uw verzoek.'], ['Bewaartermijn', 'zolang nodig om uw aanvraag te behandelen en uw werken op te volgen. U kunt op elk moment vragen om uw gegevens te wissen.'],
      ['Ontvangers', `${a.company} en zijn technische onderaannemers (hosting, verzending van sms'en en e-mails), met servers in de Europese Unie. Uw gegevens worden nooit verkocht.`],
      ['Uw rechten', `inzage, verbetering, wissing, bezwaar. Schrijf naar ${a.email}. U kunt de herinneringen op elk moment stoppen via de link onderaan elke e-mail, of op eenvoudig verzoek. U kunt ook klacht indienen bij ${a.authority}.`],
    ],
  }),
};
const AUTHORITY_NL = { BE: 'de Gegevensbeschermingsautoriteit (gegevensbeschermingsautoriteit.be)', FR: 'de CNIL (cnil.fr)' };

const norm = (l) => (LANGS.includes(String(l || '').toLowerCase()) ? String(l).toLowerCase() : null);
/** Langue de la page : ?lang=nl, sinon champ de formulaire, sinon langue du navigateur, sinon français. */
function pickLang(req, fallback) {
  const q = norm(req.query && req.query.lang) || norm(req.body && req.body.lang);
  if (q) return q;
  if (fallback) return norm(fallback) || 'fr';
  const al = String(req.headers['accept-language'] || '').toLowerCase();
  return /^nl\b/.test(al.trim()) ? 'nl' : 'fr';
}
function t(lang) {
  const d = T[norm(lang) || 'fr'];
  return (key, ...args) => { const v = d[key] ?? T.fr[key] ?? key; return typeof v === 'function' ? v(...args) : v; };
}
const workLabel = (w, lang) => (lang === 'nl' ? WORK_TYPES_NL[w] || w : w);
const option = (name, value, lang) => { const o = (OPTIONS[name] || []).find(([fr]) => fr === value); return o ? (lang === 'nl' ? o[1] : o[0]) : value; };
const locale = (lang) => (lang === 'nl' ? 'nl-BE' : 'fr-FR');

module.exports = { LANGS, T, OPTIONS, WORK_TYPES_NL, PRIVACY, AUTHORITY_NL, pickLang, t, workLabel, option, locale };
