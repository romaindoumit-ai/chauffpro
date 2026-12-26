// Visites d'ouvrago.be : réception du compteur (site/visites.js), page « Visites du site » et encart de l'accueil fondateur.
const express = require('express');
const U = require('../util');
const V = require('../visites');
const { knownAccount } = require('../auth');
const { limiter } = require('../security');
const { appLayout, pageHead } = require('../views');

const ORIGINS = ['https://ouvrago.be', 'https://www.ouvrago.be'];
const PERIODS = { 7: '7 jours', 30: '30 jours', 91: '3 mois', 365: '1 an' };
const nb = (n) => n.toLocaleString('fr-BE');
const visits = (n) => `${nb(n)} visite${n > 1 ? 's' : ''}`;
const fr = (day, o = { day: 'numeric', month: 'short' }) => new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-BE', { timeZone: 'UTC', ...o });

function publicRoute(db) {
  const r = express.Router();
  // L'adresse IP sert seulement à cette limite, en mémoire vive : elle n'est jamais enregistrée avec la visite.
  const hits = limiter({ windowMs: 3600000, max: 120 });
  r.post('/visite', (req, res) => {
    res.status(204).end();
    if (!ORIGINS.includes(req.headers.origin) || V.isBot(req.headers['user-agent']) || hits.hit(req.ip)) return;
    // Romain et les artisans clients, connectés à l'appli, ne sont pas des visiteurs à compter (une démo, si).
    const a = knownAccount(db, req);
    if (a && !a.is_demo) return;
    try { V.record(db, req.body || {}); } catch (e) { console.error('[visites]', e); }
  });
  return r;
}

/** Barres : une par jour, par semaine sur 3 mois, par mois sur 1 an. */
function buckets(series) {
  if (series.length <= 31) return series.map((x) => ({ n: x.visits, short: fr(x.day), long: fr(x.day, { weekday: 'long', day: 'numeric', month: 'long' }) }));
  const out = new Map();
  series.forEach((x, i) => {
    const key = series.length > 100 ? x.day.slice(0, 7) : Math.floor(i / 7);
    const b = out.get(key) || { n: 0, short: series.length > 100 ? fr(x.day, { month: 'short', year: 'numeric' }) : fr(x.day), long: series.length > 100 ? fr(x.day, { month: 'long', year: 'numeric' }) : `Semaine du ${fr(x.day, { day: 'numeric', month: 'long' })}` };
    b.n += x.visits; out.set(key, b);
  });
  return [...out.values()];
}
function chart(list) {
  const max = Math.max(...list.map((b) => b.n)), peak = list.findIndex((b) => b.n === max), mid = list[Math.floor((list.length - 1) / 2)];
  const hint = max ? `Le plus haut : ${visits(max)}, ${list[peak].long.toLowerCase()}` : 'Aucune visite sur cette période';
  return `<div class="fd-vis"><p class="read" data-defaut="${U.esc(hint)}">${U.esc(hint)}</p>
<div class="plot" role="img" aria-label="${U.esc(hint)}">${list.map((b) => `<span data-t="${U.esc(`${b.long.replace(/^./, (c) => c.toUpperCase())} : ${visits(b.n)}`)}"><i style="height:${max ? (b.n / max) * 100 : 0}%"></i></span>`).join('')}</div>
<div class="axis" aria-hidden="true"><span>${U.esc(list[0].short)}</span><span>${U.esc(mid.short)}</span><span>${U.esc(list[list.length - 1].short)}</span></div></div>`;
}

/** Encart de l'accueil fondateur. */
function homeCard(db) {
  const s = V.stats(db, 30), last = (n) => s.series.slice(-n).reduce((t, x) => t + x.visits, 0);
  return `<div class="card flush"><div class="ch"><h3>Visites d'ouvrago.be</h3><a class="lnk" href="/admin/visites">Voir le détail</a></div>${s.since ? `<div class="cb"><div class="fd-nums"><div><small>Aujourd'hui</small><b>${nb(last(1))}</b></div><div><small>7 jours</small><b>${nb(last(7))}</b></div><div><small>30 jours</small><b>${nb(s.visits)}</b></div></div>${chart(buckets(s.series))}</div>` : `<div class="cb muted">Le compteur est prêt. La première visite du site s'affichera ici.</div>`}</div>`;
}

function adminRoutes(db) {
  const r = express.Router();
  r.get('/visites', (req, res) => {
    const days = Object.hasOwn(PERIODS, String(req.query.p)) ? +req.query.p : 30;
    const s = V.stats(db, days), list = buckets(s.series), d = s.before === null ? 0 : s.visits - s.before;
    const compare = s.before === null ? '' : d ? `${d > 0 ? '+' : '−'}${nb(Math.abs(d))} par rapport aux ${days} jours d'avant` : `Autant que les ${days} jours d'avant`;
    const tabs = `<div class="tabs">${Object.entries(PERIODS).map(([k, l]) => `<a href="/admin/visites?p=${k}" class="${+k === days ? 'on' : ''}"${+k === days ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</div>`;
    const ranking = (title, rows, note) => { const top = Math.max(1, ...rows.map((x) => x.n)); return `<div class="card flush"><div class="ch"><h3>${title}</h3></div>${rows.length ? `<ul class="rows fd-rank">${rows.slice(0, 12).map((x) => `<li><span>${U.esc(x.name)}</span><b>${nb(x.n)}</b><i style="--v:${(x.n / top).toFixed(3)}"></i></li>`).join('')}</ul>` : '<div class="cb muted">Rien sur cette période.</div>'}<div class="cb small muted">${note}</div></div>`; };
    res.send(appLayout(req, 'Visites du site', `${pageHead('Visites du site', `Les visites d'ouvrago.be, sans cookie.${s.since ? ` Compteur en marche depuis le ${fr(s.since, { day: 'numeric', month: 'long', year: 'numeric' })}.` : ''}`)}
${tabs}
<div class="fd-stack">${s.since ? `<div class="card"><div class="fd-nums"><div><small>Visites</small><b>${nb(s.visits)}</b>${compare ? `<small>${compare}</small>` : ''}</div><div><small>Pages vues</small><b>${nb(s.views)}</b></div></div>${chart(list)}
<details class="small"><summary>Voir les chiffres en tableau</summary><table><tr><th>Période</th><th class="right">Visites</th></tr>${list.map((b) => `<tr><td>${U.esc(b.long.replace(/^./, (c) => c.toUpperCase()))}</td><td class="right">${nb(b.n)}</td></tr>`).reverse().join('')}</table></details></div>
<div class="fd-two">${ranking("D'où ils viennent", s.sources, "« Accès direct » : adresse tapée, favori, ou lien ouvert depuis une appli qui ne dit pas d'où elle vient.")}${ranking('Pages vues', s.pages, 'Chaque page ouverte compte, même pendant la même visite.')}</div>`
    : '<div class="card muted">Aucune visite comptée pour l\'instant. Ouvrez ouvrago.be en navigation privée : la visite doit apparaître ici.</div>'}
<div class="card"><h3>Savoir quel lien marche</h3><p class="small">Ajoutez <b>?de=</b> et un mot à la fin de vos liens. Par exemple, dans votre profil TikTok : <b class="nb">ouvrago.be/?de=tiktok</b>. Sur un flyer ou dans un mail : <b class="nb">ouvrago.be/?de=flyer</b>, <b class="nb">ouvrago.be/?de=mail</b>. Le mot apparaît dans « D'où ils viennent ».</p>
<h3>Ce que le compteur compte</h3><p class="small muted">Une visite est une arrivée sur le site. Sans cookie, il ne reconnaît personne : quelqu'un qui revient le lendemain compte deux fois. Vos propres visites ne comptent pas sur un navigateur où vous êtes connecté à votre espace. Les robots connus sont écartés, et un bloqueur de publicité peut cacher quelques visites. Les démos et l'appli ne sont pas comptées ici.</p></div></div>`, 'visites'));
  });
  return r;
}

module.exports = { publicRoute, adminRoutes, homeCard };
