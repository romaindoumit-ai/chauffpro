// Clients : une ligne par personne, avec tous ses projets. Voir clients.js pour le rapprochement des fiches.
const express = require('express');
const U = require('../util');
const C = require('../clients');
const E = require('../engine');
const { appLayout, badge, fullName, icon, initials, pageHead, when } = require('../views');

/** Onglets « Projets | Clients » en haut des deux listes. */
const switcher = (on) => `<nav class="tabs" aria-label="Affichage"><a href="/app/demandes"${on === 'projets' ? ' class="on" aria-current="page"' : ''}>Par projet</a><a href="/app/clients"${on === 'clients' ? ' class="on" aria-current="page"' : ''}>Par client</a></nav>`;

/** Carte de la fiche : les autres projets du même client. */
function card(db, l) {
  const list = C.others(db, l);
  const add = `<a class="btn sm sec" href="/app/demandes/nouvelle?client=${l.id}">${icon('plus')}Nouveau projet pour ce client</a>`;
  if (!list.length) return `<p style="margin:14px 0 0">${add}</p>`;
  return `<div class="card flush" style="margin-top:14px"><div class="ch"><h3>Ses autres projets</h3><span class="lnk">${list.length}</span></div>
<ul class="rows">${list.slice(0, 10).map((o) => `<li class="click" data-href="/app/demandes/${o.id}"><div class="who"><b><a href="/app/demandes/${o.id}">${U.esc(o.work_type || 'Projet sans titre')}</a></b><small>${when(o.created_at)}${o.quote_amount ? ` · ${U.euros(o.quote_amount)}` : ''}</small></div>${badge(o.status, true)}</li>`).join('')}</ul>
<div class="cb"><div class="actions">${add}<form method="post" action="/app/demandes/${l.id}/separer" onsubmit="return confirm('Ce projet sera rangé comme un autre client. Continuer ?')"><button class="btn sm ghost">Ce n'est pas la même personne</button></form></div></div></div>`;
}

module.exports = (db) => {
  const r = express.Router();
  r.get('/clients', (req, res) => {
    const a = req.account, q = String(req.query.q || '').trim().slice(0, 100), s = C.searchSql(q);
    // Un client apparaît dès qu'un de ses projets correspond à la recherche ; on montre ses coordonnées les plus récentes.
    const rows = db.prepare(`SELECT l.*, g.n, g.total, g.last FROM (
        SELECT COALESCE(client_id,id) cid, COUNT(*) n, MAX(id) top, MAX(updated_at) last, SUM(CASE WHEN status IN ('accepte','termine') THEN COALESCE(quote_amount,0) ELSE 0 END) total
        FROM leads WHERE account_id=? GROUP BY cid) g JOIN leads l ON l.id=g.top
      WHERE g.cid IN (SELECT COALESCE(client_id,id) FROM leads WHERE account_id=?${s.sql}) ORDER BY g.last DESC LIMIT 300`).all(a.id, a.id, ...s.args);
    // Coordonnée absente de la dernière demande (un appel manqué n'a que le numéro) : on la prend dans les précédentes.
    for (const l of rows) {
      if (l.n < 2) continue;
      const rest = C.others(db, l);
      const named = l.last_name ? l : rest.find((o) => o.last_name) || (l.first_name ? l : rest.find((o) => o.first_name)) || l;
      Object.assign(l, { first_name: named.first_name, last_name: named.last_name });
      for (const k of ['phone', 'email', 'city', 'postal_code']) l[k] ||= (rest.find((o) => o[k]) || {})[k] || '';
    }
    const nb = `${rows.length}${rows.length === 300 ? '+' : ''}`;
    res.send(appLayout(req, 'Clients', `${pageHead('Demandes & devis', `${nb} client${rows.length > 1 ? 's' : ''}${q ? ` pour « ${U.esc(q)} »` : ''}`, `<a class="btn sec" href="/app/importer">Importer des contacts</a><a class="btn" href="/app/demandes/nouvelle">${icon('plus')}Nouvelle demande</a>`)}
${switcher('clients')}
<form class="row noprint" style="margin-bottom:14px;max-width:560px"><input name="q" value="${U.esc(q)}" placeholder="Nom, téléphone, commune…" aria-label="Rechercher un client"><div style="flex:0"><button class="btn sec">Rechercher</button></div></form>
${rows.length ? `<div class="card flush"><ul class="rows">${rows.map((l) => `<li class="click" data-href="/app/demandes/${l.id}"><span class="ava">${l.first_name || l.last_name ? U.esc(initials([l.first_name, l.last_name].filter(Boolean).join(' '))) : icon('phone')}</span>
<div class="who"><b><a href="/app/demandes/${l.id}">${fullName(l)}</a></b><small>${U.esc([U.displayPhone(l.phone), l.email, l.city || l.postal_code].filter(Boolean).join(' · '))}</small></div><div class="right small"><b>${l.n} projet${l.n > 1 ? 's' : ''}</b>${l.total ? `<div class="muted">${U.euros(l.total)} signés</div>` : ''}</div></li>`).join('')}</ul></div>` : '<div class="card empty">Aucun client trouvé.</div>'}`, 'demandes'));
  });
  r.post('/demandes/:id/separer', (req, res) => {
    const l = db.prepare('SELECT * FROM leads WHERE id=? AND account_id=?').get(req.params.id, req.account.id); if (!l) return res.redirect('/app/demandes');
    C.split(db, l);
    E.logEvent(db, l.account_id, l.id, 'client', 'Fiche séparée : ce n\'est pas la même personne que les autres projets');
    res.redirect(`/app/demandes/${l.id}?ok=${encodeURIComponent('Projet séparé : ce client a maintenant sa propre fiche.')}`);
  });
  return r;
};
module.exports.card = card;
module.exports.switcher = switcher;
