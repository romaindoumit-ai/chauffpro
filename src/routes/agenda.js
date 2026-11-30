// Agenda de l'artisan : visites de devis, chantiers planifiés et entretiens à prévoir, sur deux semaines.
const express = require('express');
const U = require('../util');
const E = require('../engine');
const V = require('../visits');
const { appLayout, fullName } = require('../views');

const ymdOf = (d) => { const p = U.parisParts(d); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
const hourOf = (iso) => { const p = U.parisParts(new Date(iso)); return `${p.h}h${p.min ? String(p.min).padStart(2, '0') : ''}`; };

/** Jours couverts par un chantier : N jours ouvrables (le dimanche est sauté). */
function jobDays(lead) {
  const out = [];
  let d = new Date(lead.job_at);
  while (out.length < (lead.job_days || 1) && out.length < 60) {
    if (U.parisParts(d).wd.slice(0, 3) !== 'dim') out.push(ymdOf(d));
    d = U.addDays(d, 1);
  }
  return out;
}

module.exports = (db) => {
  const r = express.Router();
  r.get('/agenda', (req, res) => {
    const a = req.account;
    // Début : le lundi de la semaine demandée (ou de cette semaine)
    const base = /^\d{4}-\d{2}-\d{2}$/.test(req.query.debut || '') ? new Date(`${req.query.debut}T12:00:00Z`) : new Date();
    const wd = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'].indexOf(U.parisParts(base).wd.slice(0, 3));
    const monday = U.addDays(base, -((wd + 6) % 7));
    const days = Array.from({ length: 14 }, (_, i) => U.addDays(monday, i));
    const from = U.addDays(monday, -60), to = U.addDays(monday, 15);
    const items = new Map(days.map((d) => [ymdOf(d), []]));
    const push = (ymd, sort, html) => { if (items.has(ymd)) items.get(ymd).push([sort, html]); };

    for (const l of db.prepare(`SELECT * FROM leads WHERE account_id=? AND visit_at>=? AND visit_at<? AND status NOT IN ('refuse','perdu')`).all(a.id, U.iso(U.addDays(monday, -1)), U.iso(to))) {
      push(ymdOf(new Date(l.visit_at)), l.visit_at, `<a class="ag visit" href="/app/demandes/${l.id}"><b>${V.label(l.visit_at, a).split(', ').pop()}</b> · Visite · ${fullName(l)}<small>${U.esc([l.work_type, l.city].filter(Boolean).join(' · '))}</small></a>`);
    }
    for (const l of db.prepare(`SELECT * FROM leads WHERE account_id=? AND job_at>=? AND job_at<? AND status NOT IN ('refuse','perdu')`).all(a.id, U.iso(from), U.iso(to))) {
      const ds = jobDays(l);
      ds.forEach((ymd, i) => push(ymd, i ? '0' : l.job_at, `<a class="ag job" href="/app/demandes/${l.id}"><b>${i ? `Jour ${i + 1}/${ds.length}` : hourOf(l.job_at)}</b> · Chantier · ${fullName(l)}<small>${U.esc([l.work_type, l.city].filter(Boolean).join(' · '))}${l.quote_amount ? ' · ' + U.euros(l.quote_amount) : ''}</small></a>`));
    }
    for (const m of db.prepare(`SELECT m.*, l.first_name, l.last_name, l.phone, l.email, l.city, e.brand, e.model FROM maintenances m JOIN leads l ON l.id=m.lead_id LEFT JOIN equipments e ON e.id=m.equipment_id
      WHERE m.account_id=? AND m.next_on>=? AND m.next_on<? AND m.id=(SELECT MAX(id) FROM maintenances WHERE equipment_id=m.equipment_id)`).all(a.id, ymdOf(monday), ymdOf(to))) {
      push(m.next_on, 'z', `<a class="ag maint" href="/app/demandes/${m.lead_id}"><b>À prévoir</b> · Entretien · ${fullName(m)}<small>${U.esc([[m.brand, m.model].filter(Boolean).join(' '), m.city].filter(Boolean).join(' · '))}</small></a>`);
    }

    const today = ymdOf(new Date());
    const nav = (n) => `/app/agenda?debut=${ymdOf(U.addDays(monday, n))}`;
    const dayHtml = (d) => {
      const ymd = ymdOf(d), list = items.get(ymd).sort((x, y) => String(x[0]).localeCompare(String(y[0])));
      const label = d.toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' });
      return `<div class="agday${ymd === today ? ' today' : ''}${ymd < today ? ' past' : ''}"><div class="agl">${U.esc(label)}</div>${list.length ? list.map((x) => x[1]).join('') : '<div class="small muted">Libre</div>'}</div>`;
    };
    const week = (i) => `<div class="agweek">${days.slice(i, i + 7).filter((d) => U.parisParts(d).wd.slice(0, 3) !== 'dim' || items.get(ymdOf(d)).length).map(dayHtml).join('')}</div>`;
    res.send(appLayout(req, 'Agenda', `<div class="row" style="align-items:center"><h1 style="flex:3;margin:0">Agenda</h1>
<div class="actions" style="flex:0 0 auto"><a class="btn sm sec" href="${nav(-7)}">← Semaine précédente</a><a class="btn sm sec" href="/app/agenda">Aujourd'hui</a><a class="btn sm sec" href="${nav(7)}">Semaine suivante →</a></div></div>
<p class="small muted"><span class="ag-k visit"></span> Visites pour devis (réservées par le client ou fixées par vous) · <span class="ag-k job"></span> Chantiers (date fixée sur la fiche) · <span class="ag-k maint"></span> Entretiens à prévoir</p>
<h2>Semaine du ${U.esc(monday.toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'long' }))}</h2>${week(0)}
<h2>Semaine suivante</h2>${week(7)}`, 'agenda'));
  });
  return r;
};
module.exports.jobDays = jobDays;
