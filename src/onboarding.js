// Démarrage guidé : 3 étapes à cocher sur l'accueil d'un nouveau compte. L'encart disparaît une fois les 3 faites, ou masqué.
const U = require('./util');
const { icon } = require('./views');

function steps(db, a) {
  const has = (sql) => !!db.prepare(sql).get(a.id);
  return [
    { key: 'infos', title: 'Complétez votre entreprise', text: 'Téléphone, adresse et numéro d\'entreprise : ils sont imprimés sur vos devis.', href: '/app/reglages', cta: 'Compléter', done: !!(a.phone && a.address && a.siret) },
    { key: 'devis', title: 'Relancez un premier devis', text: 'Prenez un devis déjà envoyé et resté sans réponse, même fait dans un autre logiciel. Deux minutes suffisent.', href: '/app/devis-externe', cta: 'Relancer un devis', done: has('SELECT 1 FROM leads WHERE account_id=? AND quote_sent_at IS NOT NULL LIMIT 1') },
    { key: 'appli', title: 'Installez l\'appli sur votre téléphone', text: 'Vous êtes prévenu dès qu\'un client écrit ou accepte un devis.', href: '/app/appli', cta: 'Installer', done: require('./push').count(db, a.id) > 0 },
  ];
}

/** Encart du tableau de bord, ou '' si tout est fait, si l'artisan l'a masqué, ou en démo. */
function card(db, a) {
  if (a.is_demo || a.is_admin || a.onboarding_hidden) return '';
  const list = steps(db, a), n = list.filter((s) => s.done).length;
  if (n === list.length) return '';
  const next = list.find((s) => !s.done);
  return `<section class="card start" aria-labelledby="start-t"><div class="start-h"><div><h2 id="start-t">Pour bien démarrer</h2><p class="small muted">${n ? `${n} étape${n > 1 ? 's' : ''} sur 3 faite${n > 1 ? 's' : ''}` : '3 étapes, une dizaine de minutes'}</p></div>
<form method="post" action="/app/demarrage/masquer"><button class="btn sm ghost">Masquer</button></form></div>
<ol>${list.map((s, i) => `<li class="${s.done ? 'done' : s === next ? 'next' : ''}"><span class="num">${s.done ? icon('check') : i + 1}</span><div><b>${s.title}</b>${s.done ? '<small>C\'est fait</small>' : `<small>${s.text}</small>`}</div>${s.done ? '' : `<a class="btn sm${s === next ? '' : ' sec'}" href="${s.href}">${s.cta}</a>`}</li>`).join('')}</ol>
<p class="small muted">Votre mini-site est en ligne : <a href="/s/${U.esc(a.slug)}" target="_blank" rel="noopener">${U.esc(require('./engine').siteUrl(a).replace(/^https?:\/\//, ''))}</a>. <a href="/app/mini-site-google">Mettez-le sur votre fiche Google</a>, et <a href="/app/importer">importez vos anciens clients</a>.</p></section>`;
}
module.exports = { steps, card };
