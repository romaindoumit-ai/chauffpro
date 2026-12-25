// Agenda de l'artisan : visites de devis, chantiers planifiés et entretiens à prévoir, sur deux semaines.
const express = require('express');
const U = require('../util');
const E = require('../engine');
const V = require('../visits');
const { appLayout, fullName, icon, pageHead } = require('../views');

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
    // timed : visites positionnées sur la grille horaire ; allday : chantiers et entretiens (bandeau du haut)
    const timed = new Map(days.map((d) => [ymdOf(d), []])), allday = new Map(days.map((d) => [ymdOf(d), []]));
    const slots = V.config(a).slotList;
    const where = (l) => U.esc([l.work_type, l.city].filter(Boolean).join(' · '));

    for (const l of db.prepare(`SELECT * FROM leads WHERE account_id=? AND visit_at>=? AND visit_at<? AND status NOT IN ('refuse','perdu')`).all(a.id, U.iso(U.addDays(monday, -1)), U.iso(to))) {
      const ymd = ymdOf(new Date(l.visit_at)); if (!timed.has(ymd)) continue;
      const p = U.parisParts(new Date(l.visit_at)), start = p.h + p.min / 60;
      const slot = slots.find(([x]) => Math.abs(x - start) < 0.01);
      timed.get(ymd).push({ start, end: slot ? slot[1] : start + 1, id: l.id, title: fullName(l), sub: `Visite ${V.label(l.visit_at, a).split(', ').pop()} · ${where(l)}`, hour: V.label(l.visit_at, a).split(', ').pop() });
    }
    for (const l of db.prepare(`SELECT * FROM leads WHERE account_id=? AND job_at>=? AND job_at<? AND status NOT IN ('refuse','perdu')`).all(a.id, U.iso(from), U.iso(to))) {
      const ds = jobDays(l);
      ds.forEach((ymd, i) => allday.has(ymd) && allday.get(ymd).push({ k: 'job', sort: i ? '0' : l.job_at, id: l.id, title: fullName(l), lead: `${i ? `Jour ${i + 1}/${ds.length}` : hourOf(l.job_at)} · Chantier`, sub: `${where(l)}${l.quote_amount ? ' · ' + U.euros(l.quote_amount) : ''}` }));
    }
    for (const m of db.prepare(`SELECT m.*, l.first_name, l.last_name, l.phone, l.email, l.city, e.brand, e.model FROM maintenances m JOIN leads l ON l.id=m.lead_id LEFT JOIN equipments e ON e.id=m.equipment_id
      WHERE m.account_id=? AND m.next_on>=? AND m.next_on<? AND m.id=(SELECT MAX(id) FROM maintenances WHERE equipment_id=m.equipment_id)`).all(a.id, ymdOf(monday), ymdOf(to))) {
      if (allday.has(m.next_on)) allday.get(m.next_on).push({ k: 'maint', sort: 'z', id: m.lead_id, title: fullName(m), lead: 'Entretien à prévoir', sub: U.esc([[m.brand, m.model].filter(Boolean).join(' '), m.city].filter(Boolean).join(' · ')) });
    }

    const today = ymdOf(new Date());
    const nav = (n) => `/app/agenda?debut=${ymdOf(U.addDays(monday, n))}`;
    const H0 = 7, H1 = 19, PX = 46;
    const nowP = U.parisParts(new Date()), nowH = nowP.h + nowP.min / 60;
    const dayLbl = (d, o) => d.toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', ...o });
    const isSun = (d) => U.parisParts(d).wd.slice(0, 3) === 'dim';

    const grid = (i) => {
      const ds = days.slice(i, i + 7).filter((d) => !isSun(d) || timed.get(ymdOf(d)).length || allday.get(ymdOf(d)).length);
      const hd = ds.map((d) => { const y = ymdOf(d); return `<div class="hd${y === today ? ' today' : ''}${y < today ? ' past' : ''}">${U.esc(dayLbl(d, { weekday: 'short' }))}<b>${U.esc(dayLbl(d, { day: 'numeric', month: 'short' }).replace('.', ''))}</b></div>`; }).join('');
      const ad = ds.map((d) => `<div class="ad">${allday.get(ymdOf(d)).sort((x, y) => String(x.sort).localeCompare(String(y.sort))).map((e) => `<a class="chip-ev ${e.k}" href="/app/demandes/${e.id}" title="${U.esc(e.lead)} · ${e.title} · ${e.sub}"><b>${e.title}</b>${U.esc(e.lead)}</a>`).join('')}</div>`).join('');
      const hrs = Array.from({ length: H1 - H0 }, (_, h) => `<div class="hr">${H0 + h} h</div>`).join('');
      const cols = ds.map((d) => {
        const y = ymdOf(d);
        const evs = timed.get(y).map((e) => { const top = (Math.max(e.start, H0) - H0) * PX + 1, h = Math.max((Math.min(e.end, H1) - Math.max(e.start, H0)) * PX - 3, 26);
          return `<a class="ev" href="/app/demandes/${e.id}" style="top:${top}px;height:${h}px"><b>${e.title}</b><small>Visite pour devis · ${U.esc(e.hour)}</small></a>`; }).join('');
        const now = y === today && nowH > H0 && nowH < H1 ? `<div class="now" style="top:${Math.round((nowH - H0) * PX)}px"></div>` : '';
        return `<div class="day${y === today ? ' today' : ''}${y < today ? ' past' : ''}" style="height:${(H1 - H0) * PX}px">${evs}${now}</div>`;
      }).join('');
      return `<div class="calwrap"><div class="cal" style="--days:${ds.length}"><div class="hd"></div>${hd}<div class="ad-l">Journée</div>${ad}<div class="hrs">${hrs}</div>${cols}</div></div>`;
    };

    // Vue téléphone : liste jour par jour
    const list = days.filter((d) => ymdOf(d) >= today || timed.get(ymdOf(d)).length || allday.get(ymdOf(d)).length).map((d) => {
      const y = ymdOf(d), t = timed.get(y).sort((x, z) => x.start - z.start), ad = allday.get(y);
      if (!t.length && !ad.length && y !== today) return '';
      const items = [...t.map((e) => `<li class="click" data-href="/app/demandes/${e.id}"><span class="bar" style="background:var(--vio)"></span><div class="who"><b>${e.title}</b><small>${U.esc(e.hour)} · Visite pour devis</small></div></li>`),
        ...ad.map((e) => `<li class="click" data-href="/app/demandes/${e.id}"><span class="bar" style="background:var(--${e.k === 'job' ? 'ok' : 'warn'})"></span><div class="who"><b>${e.title}</b><small>${U.esc(e.lead)} · ${e.sub}</small></div></li>`)];
      return `<div class="dayh${y === today ? ' today' : ''}">${U.esc(dayLbl(d, { weekday: 'long', day: 'numeric', month: 'long' }))}${y === today ? " · aujourd'hui" : ''}</div>${items.length ? `<ul class="rows">${items.join('')}</ul>` : '<div class="free">Rien de prévu.</div>'}`;
    }).join('');

    const range = `${dayLbl(monday, { day: 'numeric', month: 'long' })} au ${dayLbl(U.addDays(monday, 13), { day: 'numeric', month: 'long' })}`;
    res.send(appLayout(req, 'Agenda', `${pageHead('Agenda', `Du ${U.esc(range)}. Vos clients réservent eux-mêmes leur visite dans vos créneaux libres ; les chantiers se placent depuis la fiche du client.`,
      `<a class="btn sec" href="${nav(-7)}" aria-label="Semaine précédente">${icon('left')}</a><a class="btn sec" href="/app/agenda">Aujourd'hui</a><a class="btn sec" href="${nav(7)}" aria-label="Semaine suivante">${icon('right')}</a><a class="btn" href="/app/reglages/site#visites">${icon('clock')}Mes créneaux</a>`)}
<div class="legend"><span><i class="lg-visit"></i>Visites pour devis</span><span><i class="lg-job"></i>Chantiers</span><span><i class="lg-maint"></i>Entretiens à prévoir</span></div>
<div class="ag-head"><h2>Semaine du ${U.esc(dayLbl(monday, { day: 'numeric', month: 'long' }))}</h2></div>${grid(0)}
<div class="ag-head calwrap-title"><h2>Semaine suivante</h2></div>${grid(7)}
<div class="aglist">${list}</div>`, 'agenda'));
  });
  return r;
};
module.exports.jobDays = jobDays;
