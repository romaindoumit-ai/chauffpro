// Agenda relié : une adresse secrète que Google Agenda, l'iPhone ou Outlook relisent régulièrement (format iCalendar, RFC 5545).
const express = require('express');
const U = require('./util');
const V = require('./visits');

const BASE = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1').replace(/[\u0000-\u001f]/g, '');
/** Lignes de 75 octets au plus, sans couper une lettre accentuée. */
function fold(line) {
  const out = []; let cur = '', size = 0;
  for (const ch of line) { const n = Buffer.byteLength(ch); if (size + n > 74) { out.push(cur); cur = ' '; size = 1; } cur += ch; size += n; }
  out.push(cur);
  return out.join('\r\n');
}
const stamp = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
const day = (ymd) => ymd.replace(/-/g, '');
const nextDay = (ymd) => new Date(Date.parse(`${ymd}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** Visites, chantiers et entretiens, de 30 jours en arrière à 1 an en avant. */
function calendar(db, a, now = new Date()) {
  const from = U.iso(U.addDays(now, -30)), to = U.iso(U.addDays(now, 366)), slots = V.config(a).slotList;
  const who = (l) => [l.first_name, l.last_name].filter(Boolean).join(' ') || U.displayPhone(l.phone) || 'Client';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ouvrago//Agenda//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(`Ouvrago · ${a.company_name}`)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  const event = (uid, l, when, title) => lines.push('BEGIN:VEVENT', `UID:${uid}@ouvrago`, `DTSTAMP:${stamp(l.updated_at || now)}`, ...when, `SUMMARY:${esc(title)}`,
    ...([l.address, l.postal_code, l.city].some(Boolean) ? [`LOCATION:${esc([l.address, [l.postal_code, l.city].filter(Boolean).join(' ')].filter(Boolean).join(', '))}`] : []),
    `DESCRIPTION:${esc([l.work_type, l.phone && `Tél : ${U.displayPhone(l.phone)}`, `${BASE()}/app/demandes/${l.lead_id || l.id}`].filter(Boolean).join('\n'))}`, 'END:VEVENT');
  for (const l of db.prepare("SELECT * FROM leads WHERE account_id=? AND visit_at>=? AND visit_at<? AND status NOT IN ('refuse','perdu') ORDER BY visit_at LIMIT 1000").all(a.id, from, to)) {
    const start = new Date(l.visit_at), p = U.parisParts(start), slot = slots.find(([x]) => Math.abs(x - (p.h + p.min / 60)) < 0.01);
    event(`visite-${l.id}`, l, [`DTSTART:${stamp(start)}`, `DTEND:${stamp(+start + (slot ? slot[1] - slot[0] : 1) * 3600000)}`, `STATUS:${l.visit_pending ? 'TENTATIVE' : 'CONFIRMED'}`], `${l.visit_pending ? 'À confirmer : visite' : 'Visite'} ${who(l)}`);
  }
  for (const l of db.prepare("SELECT * FROM leads WHERE account_id=? AND job_at>=? AND job_at<? AND status NOT IN ('refuse','perdu') ORDER BY job_at LIMIT 1000").all(a.id, U.iso(U.addDays(now, -90)), to)) {
    // Un événement par suite de jours : le dimanche n'est pas un jour de chantier.
    const days = V.jobDays(l); let i = 0;
    while (i < days.length) {
      let j = i; while (days[j + 1] === nextDay(days[j])) j++;
      event(`chantier-${l.id}-${i}`, l, [`DTSTART;VALUE=DATE:${day(days[i])}`, `DTEND;VALUE=DATE:${day(nextDay(days[j]))}`], `Chantier ${who(l)}`);
      i = j + 1;
    }
  }
  for (const m of db.prepare(`SELECT m.id mid, m.next_on, m.lead_id, l.* FROM maintenances m JOIN leads l ON l.id=m.lead_id WHERE m.account_id=? AND m.next_on>=? AND m.next_on<? AND m.id=(SELECT MAX(id) FROM maintenances WHERE equipment_id=m.equipment_id) LIMIT 1000`).all(a.id, from.slice(0, 10), to.slice(0, 10)))
    event(`entretien-${m.mid}`, m, [`DTSTART;VALUE=DATE:${day(m.next_on)}`, `DTEND;VALUE=DATE:${day(nextDay(m.next_on))}`], `Entretien à prévoir ${who(m)}`);
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

/** Adresse publique mais secrète. Même réponse pour une adresse fausse ou coupée. */
function publicRoute(db) {
  const r = express.Router();
  r.get('/agenda/:file', (req, res) => {
    const m = /^([\w-]{20,64})\.ics$/.exec(req.params.file), a = m && db.prepare('SELECT * FROM accounts WHERE ical_token=? AND active=1').get(m[1]);
    if (!a) return res.status(404).type('text').send('Agenda introuvable');
    res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' }).send(calendar(db, a));
  });
  return r;
}

/** Page « Relier mon agenda ». */
function appRoutes(db) {
  const { appLayout, pageHead } = require('./views');
  const r = express.Router();
  r.get('/agenda/relier', (req, res) => {
    const a = req.account, url = a.ical_token ? `${BASE()}/agenda/${a.ical_token}.ics` : '', web = url.replace(/^https?:/, 'webcal:');
    res.send(appLayout(req, 'Relier mon agenda', `${pageHead('Relier mon agenda', 'Vos visites, chantiers et entretiens Ouvrago dans l\'agenda de votre téléphone.')}
<div class="card" style="max-width:620px">${a.is_demo ? '<p>Pas disponible dans la démo : ici, les clients sont fictifs.</p>' : !url ? `<p>Ouvrago crée une adresse secrète, à donner à votre agenda une seule fois. Ensuite tout suit tout seul.</p><form method="post" action="/app/agenda/relier"><button class="btn">Créer mon adresse</button></form>`
    : `<h3>iPhone ou iPad</h3><p><a class="btn" href="${U.esc(web)}">Ajouter à mon iPhone</a></p><p class="small muted">Touchez, puis « S'abonner ».</p>
<h3 style="margin-top:20px">Google Agenda (Android)</h3><p><a class="btn sec" target="_blank" rel="noopener" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(web)}">Ajouter à Google Agenda</a></p><p class="small muted">À faire une fois, de préférence sur un ordinateur. L'agenda apparaît ensuite sur le téléphone.</p>
<h3 style="margin-top:20px">Outlook ou un autre agenda</h3><p class="small">Cherchez « S'abonner à un agenda » ou « Ajouter par URL », et collez :</p><div class="copy"><input id="ics" readonly value="${U.esc(url)}" aria-label="Adresse de l'agenda"><button type="button" class="btn sm sec" data-copy="ics">Copier</button></div>
<p class="small muted">Google relit l'adresse plusieurs fois par jour, pas à la minute : pour un changement de dernière minute, fiez-vous à Ouvrago. Les rendez-vous notés dans votre agenda personnel ne bloquent pas vos créneaux Ouvrago.</p>
<details><summary class="small">Quelqu'un d'autre a cette adresse ?</summary><p class="small">Elle montre le nom, l'adresse et le téléphone de vos clients. Changez-la : l'ancienne s'arrête tout de suite et vous reliez votre agenda à nouveau.</p><div class="actions"><form method="post" action="/app/agenda/relier"><button class="btn sm sec">Changer l'adresse</button></form><form method="post" action="/app/agenda/delier"><button class="btn sm sec">Ne plus relier</button></form></div></details>`}</div>`, 'agenda'));
  });
  const set = (req, v) => { if (!req.account.is_demo) db.prepare('UPDATE accounts SET ical_token=? WHERE id=?').run(v, req.account.id); };
  r.post('/agenda/relier', (req, res) => { set(req, U.token(32)); res.redirect('/app/agenda/relier'); });
  r.post('/agenda/delier', (req, res) => { set(req, null); res.redirect('/app/agenda?ok=' + encodeURIComponent('Votre agenda n\'est plus relié.')); });
  return r;
}
module.exports = { calendar, publicRoute, appRoutes };
