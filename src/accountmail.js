// E-mails d'Ouvrago à l'artisan sur son propre compte : inscription reçue, compte ouvert, mot de passe, résiliation.
// Ils partent au nom d'Ouvrago (pas au nom de l'artisan) et les réponses arrivent chez l'administrateur.
const U = require('./util');

const APP = () => process.env.APP_NAME || 'Ouvrago';
const BASE = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
// Délai annoncé pour le premier appel : à régler dans Render (ex. SIGNUP_CALL_DELAY="d'ici 2 jours ouvrables").
const CALL_DELAY = () => process.env.SIGNUP_CALL_DELAY || 'dès que possible';

/** Expéditeur : Ouvrago, avec l'adresse de l'administrateur pour les réponses. */
function sender(db) {
  const admin = db.prepare('SELECT * FROM accounts WHERE is_admin=1 ORDER BY id LIMIT 1').get();
  return { company_name: APP(), email: admin ? admin.email : '', primary_color: '#2b54d4' };
}
const first = (a) => (a.owner_name || '').trim().split(/\s+/)[0] || '';
const hello = (a) => `Bonjour${first(a) ? ` ${first(a)}` : ''},`;

function compose(db, text, buttons = []) {
  return require('./engine').emailHtml(sender(db), text, { buttons: buttons.map((b, i) => ({ primary: !i, ...b })) });
}

/** Met l'e-mail dans la file d'envoi (nouveaux essais en cas de panne, visible dans Messages). */
function queue(db, account, subject, text, buttons = []) {
  if (!account.email || account.is_demo) return null;
  const t = U.iso(new Date());
  const links = buttons.map((b) => `\n\n${b.label} : ${b.href}`).join('');
  return Number(db.prepare(`INSERT INTO messages (account_id, kind, channel, to_addr, subject, body, html, respect_window, scheduled_at, created_at) VALUES (?,'compte','email',?,?,?,?,0,?,?)`)
    .run(account.id, account.email, subject, text + links, compose(db, text, buttons), t, t).lastInsertRowid);
}

const signupReceived = (db, a) => queue(db, a, 'Votre inscription est bien reçue',
  `${hello(a)}\n\nMerci, nous avons bien reçu l'inscription de ${a.company_name}.\n\nLa suite est simple :\n1. Nous vous appelons ${CALL_DELAY()} au ${U.displayPhone(a.phone) || 'numéro indiqué'} (environ 20 minutes).\n2. Nous réglons ensemble votre formulaire, votre mini-site et vos messages.\n3. Votre compte est ouvert et vous recevez un e-mail avec le lien de connexion.\n\nVous n'avez rien à préparer, et rien n'est débité maintenant. Une question ? Répondez simplement à cet e-mail.\n\nÀ bientôt,\nL'équipe ${APP()}`,
  [{ label: 'Voir la démo en attendant', href: `${BASE()}/demo` }]);

const accountOpen = (db, a) => queue(db, a, `Votre compte ${APP()} est ouvert`,
  `${hello(a)}\n\nVotre compte ${APP()} est ouvert. Connectez-vous avec votre e-mail (${a.email}) et le mot de passe choisi à l'inscription.\n\nTrois choses à faire en premier, l'appli vous guide :\n1. Compléter les infos de votre entreprise.\n2. Relancer un premier devis.\n3. Installer l'appli sur votre téléphone.\n\nMot de passe oublié ? Vous pouvez en choisir un nouveau ici : ${BASE()}/mot-de-passe-oublie\n\nBonne route,\nL'équipe ${APP()}`,
  [{ label: 'Me connecter', href: `${BASE()}/connexion` }]);

const passwordChanged = (db, a) => queue(db, a, 'Votre mot de passe a été changé',
  `${hello(a)}\n\nLe mot de passe de votre compte ${APP()} vient d'être changé, et vos autres appareils ont été déconnectés.\n\nCe n'était pas vous ? Choisissez tout de suite un nouveau mot de passe et prévenez-nous en répondant à cet e-mail.`,
  [{ label: 'Choisir un nouveau mot de passe', href: `${BASE()}/mot-de-passe-oublie` }]);

module.exports = { sender, compose, queue, signupReceived, accountOpen, passwordChanged, CALL_DELAY, hello, APP };
