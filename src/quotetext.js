// Textes de la page du devis et de la preuve d'accord, vus par le client, en français et en néerlandais.
const Q = require('./quotes');
const I = require('./i18n');

const T = {
  fr: {
    not_ready: "Ce devis n'est pas encore envoyé.", not_ready_txt: (c) => `${c} le prépare. Vous recevrez un message dès qu'il est prêt.`,
    version: 'Version', replaces: (v) => `Cette version remplace la version ${v} que vous aviez acceptée. Celle-ci reste valable tant que vous n'acceptez pas la nouvelle.`,
    expired: (d) => `Ce devis était valable jusqu'au ${d}. Il ne peut plus être accepté en ligne.`, expired_ask: 'Demander un devis à jour',
    closed: "Ce devis n'attend plus de réponse. Une question ? Contactez-nous.", refused: 'Vous avez indiqué ne pas donner suite à ce devis. Vous avez changé d\'avis ? Contactez-nous.',
    callback: "C'est noté : nous vous appelons. Vous pouvez aussi répondre ci-dessous.",
    done: (d, n) => `Devis accepté le ${d}${n ? ` par ${n}` : ''}.`, done_by_pro: (d) => `Accord enregistré le ${d}.`, late: '', withdrawn: (d) => `Vous vous êtes rétracté le ${d}.`,
    accept_h: 'Accepter ce devis', name: 'Votre prénom et votre nom', check: (ref) => `J'ai lu le devis${ref ? ` ${ref}` : ''} et je l'accepte.`, accept_btn: "J'accepte ce devis", for_total: 'pour un total de',
    proof: "Pour confirmer votre accord, nous enregistrons votre nom, la date, l'heure et l'adresse internet (IP) utilisée. Vous recevez une copie par e-mail si nous avons votre adresse.",
    sign: 'Signature au doigt (facultatif)', sign_clear: 'Effacer', options: 'Cochez les options que vous souhaitez : le total se met à jour.',
    err_name: 'Indiquez votre prénom et votre nom.', err_check: "Cochez la case pour confirmer que vous acceptez le devis.", err_changed: 'Le devis vient d\'être mis à jour. Relisez-le avant de répondre.', err_closed: "Ce devis n'attend plus de réponse.",
    pdf: 'Télécharger le devis (PDF)', other: 'Une autre réponse ?', c_change_no: 'Je refuse cette nouvelle version', m_change_no: "C'est noté. Votre accord précédent reste valable.",
    thanks_ok: 'Merci pour votre confiance ! Nous vous contactons très vite pour fixer la date.', copy_sent: (e) => `Une copie du devis accepté part à l'adresse ${e}.`, copy_get: 'Gardez une copie du devis accepté :',
    deposit_due: (x, iban, ref) => `Acompte à verser pour confirmer : ${x}${iban ? ` sur le compte ${iban}${ref ? `, communication « ${ref} »` : ''}` : ''}.`,
    e_copy: 'Voir le devis', unsub: 'Ne plus recevoir de relances',
    mail_quote: (v) => `le devis${v.ref ? ` n° ${v.ref}` : ''}${v.version > 1 ? ` (version ${v.version})` : ''}${v.amount != null ? ` d'un montant de ${Q.eur2(v.amount)}` : ''}`,
    mail_next: ({ due, iban, ref, withdraw }) => `${due && iban ? `\n\nAcompte à verser pour confirmer : ${Q.eur2(due)} sur le compte ${iban}${ref ? `, communication « ${ref} »` : ''}.` : ''}${withdraw ? '\n\nVous avez 14 jours pour vous rétracter, sans donner de raison, sur la page du devis (« Renoncer au contrat ici »). Les explications sont dans la copie jointe.' : ''}`,
    // Rétractation : texte en attente de relecture par un juriste, affiché seulement si l'administrateur l'a activé.
    wd_t: 'Votre droit de rétractation',
    wd_1: "Vous avez le droit de vous rétracter du contrat sans donner de motif dans un délai de 14 jours à compter du jour où vous acceptez ce devis.",
    wd_2: (c) => `Pour exercer ce droit, utilisez la fonction « Renoncer au contrat ici » sur la page en ligne de ce devis, ou informez-nous de votre décision par une déclaration claire (lettre ou e-mail) : ${c}. Il suffit d'envoyer votre déclaration avant la fin des 14 jours.`,
    wd_3: "En cas de rétractation, nous vous remboursons tous les paiements reçus, au plus tard 14 jours après avoir été informés de votre décision, par le même moyen de paiement et sans frais pour vous.",
    wd_4: "Si vous avez demandé que les travaux commencent pendant ces 14 jours, vous devez payer un montant proportionnel à ce qui a été fourni jusqu'à votre rétractation. Vous perdez ce droit une fois les travaux entièrement exécutés, si vous aviez demandé leur début et reconnu cette perte.",
    wd_form_t: 'Modèle de formulaire de rétractation', wd_form: (c) => `À l'attention de ${c} :\nJe vous notifie par la présente ma rétractation du contrat portant sur la prestation de services ci-dessous.\nDevis n° et objet :\nAccepté le :\nNom du consommateur :\nAdresse du consommateur :\nDate et signature (uniquement en cas de formulaire papier) :`,
    wd_early: "Je demande que les travaux puissent commencer avant la fin des 14 jours. Je sais que je paierai ce qui a déjà été exécuté si je me rétracte, et que je perds ce droit une fois les travaux terminés. (facultatif)",
    wd_btn: 'Renoncer au contrat ici', wd_page: 'Renoncer au contrat', wd_until: (d) => `Possible jusqu'au ${d}.`, wd_confirm: 'Confirmer la rétractation', wd_done: (d) => `Votre rétractation est enregistrée le ${d}.`, wd_ack: "Un accusé de réception part par e-mail si nous avons votre adresse. Gardez aussi une copie de cette page.", wd_closed: 'La rétractation en ligne n\'est pas possible pour ce devis. Contactez-nous.',
    // Preuve d'accord (PDF)
    p_title: "Accord du client", p_client: (n) => `Accepté en ligne par ${n}`, p_pro: "Accord noté par l'entreprise (donné hors ligne)", p_date: 'Date et heure', p_ip: 'Adresse IP', p_ua: 'Appareil', p_amount: 'Montant accepté', p_opts: 'Options retenues', p_none: 'aucune', p_early: 'Travaux avant la fin des 14 jours', p_yes: 'demandés par le client', p_hash: 'Empreinte du devis (SHA-256)', p_sign: 'Signature', p_late: "Copie reprise d'un ancien devis après l'accord : le contenu exact au moment de l'accord n'était pas encore figé.", p_check: 'Le client a coché : ', draft: 'BROUILLON', page: 'Page',
  },
  nl: {
    not_ready: 'Deze offerte is nog niet verstuurd.', not_ready_txt: (c) => `${c} werkt eraan. U krijgt een bericht zodra ze klaar is.`,
    version: 'Versie', replaces: (v) => `Deze versie vervangt versie ${v}, die u had aanvaard. Die blijft geldig zolang u de nieuwe niet aanvaardt.`,
    expired: (d) => `Deze offerte was geldig tot ${d}. Ze kan niet meer online worden aanvaard.`, expired_ask: 'Een bijgewerkte offerte vragen',
    closed: 'Deze offerte wacht niet meer op een antwoord. Een vraag? Neem contact met ons op.', refused: 'U hebt laten weten dat u niet op deze offerte ingaat. Van gedachten veranderd? Neem contact met ons op.',
    callback: 'Genoteerd: we bellen u. U kunt hieronder ook antwoorden.',
    done: (d, n) => `Offerte aanvaard op ${d}${n ? ` door ${n}` : ''}.`, done_by_pro: (d) => `Akkoord genoteerd op ${d}.`, withdrawn: (d) => `U hebt de overeenkomst herroepen op ${d}.`,
    accept_h: 'Deze offerte aanvaarden', name: 'Uw voornaam en naam', check: (ref) => `Ik heb offerte${ref ? ` ${ref}` : ''} gelezen en aanvaard ze.`, accept_btn: 'Ik aanvaard deze offerte', for_total: 'voor een totaal van',
    proof: 'Om uw akkoord te bevestigen, bewaren we uw naam, de datum, het uur en het gebruikte internetadres (IP). U krijgt een kopie per e-mail als we uw adres hebben.',
    sign: 'Handtekening met de vinger (optioneel)', sign_clear: 'Wissen', options: 'Vink de gewenste opties aan: het totaal wordt aangepast.',
    err_name: 'Vul uw voornaam en naam in.', err_check: 'Vink het vakje aan om te bevestigen dat u de offerte aanvaardt.', err_changed: 'De offerte werd net bijgewerkt. Lees ze opnieuw voor u antwoordt.', err_closed: 'Deze offerte wacht niet meer op een antwoord.',
    pdf: 'Offerte downloaden (pdf)', other: 'Een ander antwoord?', c_change_no: 'Ik weiger deze nieuwe versie', m_change_no: 'Genoteerd. Uw vorige akkoord blijft geldig.',
    thanks_ok: 'Bedankt voor uw vertrouwen! We nemen snel contact met u op om een datum af te spreken.', copy_sent: (e) => `Een kopie van de aanvaarde offerte wordt verstuurd naar ${e}.`, copy_get: 'Bewaar een kopie van de aanvaarde offerte:',
    deposit_due: (x, iban, ref) => `Te betalen voorschot ter bevestiging: ${x}${iban ? ` op rekening ${iban}${ref ? `, mededeling "${ref}"` : ''}` : ''}.`,
    e_copy: 'Offerte bekijken', unsub: 'Geen herinneringen meer ontvangen',
    mail_quote: (v) => `offerte${v.ref ? ` nr. ${v.ref}` : ''}${v.version > 1 ? ` (versie ${v.version})` : ''}${v.amount != null ? ` voor een bedrag van ${Q.eur2(v.amount)}` : ''}`,
    mail_next: ({ due, iban, ref, withdraw }) => `${due && iban ? `\n\nTe betalen voorschot ter bevestiging: ${Q.eur2(due)} op rekening ${iban}${ref ? `, mededeling "${ref}"` : ''}.` : ''}${withdraw ? '\n\nU kunt de overeenkomst binnen 14 dagen zonder opgave van redenen herroepen op de pagina van de offerte ("Hier de overeenkomst herroepen"). De uitleg staat in de bijgevoegde kopie.' : ''}`,
    wd_t: 'Uw herroepingsrecht',
    wd_1: 'U hebt het recht om de overeenkomst binnen een termijn van 14 dagen, vanaf de dag waarop u deze offerte aanvaardt, zonder opgave van redenen te herroepen.',
    wd_2: (c) => `Om dit recht uit te oefenen, gebruikt u de functie "Hier de overeenkomst herroepen" op de onlinepagina van deze offerte, of brengt u ons met een duidelijke verklaring (brief of e-mail) op de hoogte: ${c}. Het volstaat uw verklaring te versturen voor het einde van de 14 dagen.`,
    wd_3: 'Bij herroeping betalen wij alle ontvangen betalingen terug, uiterlijk 14 dagen nadat wij van uw beslissing op de hoogte zijn, met hetzelfde betaalmiddel en zonder kosten voor u.',
    wd_4: 'Hebt u gevraagd om de werken tijdens deze 14 dagen te starten, dan betaalt u een bedrag in verhouding tot wat al geleverd is op het ogenblik van uw herroeping. U verliest dit recht zodra de werken volledig zijn uitgevoerd, als u om de start ervan had gevraagd en dit verlies had erkend.',
    wd_form_t: 'Modelformulier voor herroeping', wd_form: (c) => `Aan ${c}:\nIk deel u hierbij mee dat ik onze overeenkomst betreffende de levering van de volgende dienst herroep.\nOfferte nr. en voorwerp:\nAanvaard op:\nNaam van de consument:\nAdres van de consument:\nDatum en handtekening (enkel bij een formulier op papier):`,
    wd_early: 'Ik vraag dat de werken voor het einde van de 14 dagen mogen starten. Ik weet dat ik betaal wat al is uitgevoerd als ik herroep, en dat ik dit recht verlies zodra de werken voltooid zijn. (optioneel)',
    wd_btn: 'Hier de overeenkomst herroepen', wd_page: 'De overeenkomst herroepen', wd_until: (d) => `Mogelijk tot ${d}.`, wd_confirm: 'Herroeping bevestigen', wd_done: (d) => `Uw herroeping is geregistreerd op ${d}.`, wd_ack: 'Een ontvangstbevestiging wordt per e-mail verstuurd als we uw adres hebben. Bewaar ook een kopie van deze pagina.', wd_closed: 'Online herroepen is niet mogelijk voor deze offerte. Neem contact met ons op.',
    p_title: 'Akkoord van de klant', p_client: (n) => `Online aanvaard door ${n}`, p_pro: 'Akkoord genoteerd door het bedrijf (offline gegeven)', p_date: 'Datum en uur', p_ip: 'IP-adres', p_ua: 'Toestel', p_amount: 'Aanvaard bedrag', p_opts: 'Gekozen opties', p_none: 'geen', p_early: 'Werken voor het einde van de 14 dagen', p_yes: 'gevraagd door de klant', p_hash: 'Vingerafdruk van de offerte (SHA-256)', p_sign: 'Handtekening', p_late: 'Kopie van een oudere offerte, gemaakt na het akkoord: de exacte inhoud op het ogenblik van het akkoord was nog niet vastgelegd.', p_check: 'De klant heeft aangevinkt: ', draft: 'ONTWERP', page: 'Pagina',
  },
};
const norm = (lang) => (lang === 'nl' ? 'nl' : 'fr');
const t = (lang) => (key, ...args) => { const v = T[norm(lang)][key] ?? T.fr[key] ?? key; return typeof v === 'function' ? v(...args) : v; };
const TZ = { timeZone: 'Europe/Brussels' };
const day = (iso, lang) => new Date(iso).toLocaleDateString(I.locale(lang), { ...TZ, day: 'numeric', month: 'long', year: 'numeric' });
const dateTime = (iso, lang) => `${day(iso, lang)} ${norm(lang) === 'nl' ? 'om' : 'à'} ${new Date(iso).toLocaleTimeString(I.locale(lang), { ...TZ, hour: '2-digit', minute: '2-digit' })}`;

module.exports = { T, t, day, dateTime };
