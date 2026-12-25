// Équipe : un accès à part pour un ouvrier (planning et chantiers, sans aucun prix) ou un associé (tout, sauf l'abonnement et l'équipe).
const express = require('express');
const U = require('../util');
const S = require('../security');
const A = require('../auth');
const M = require('../accountmail');
const V = require('../visits');
const IM = require('../images');
const { appLayout, publicLayout, pageHead, head, icon, fullName } = require('../views');

const ROLES = { ouvrier: ['Ouvrier', 'Voit le planning et les chantiers : adresse, téléphone, photos, travaux. Aucun prix.'], associe: ['Associé', 'Voit et fait tout, sauf l\'abonnement, l\'e-mail de connexion, l\'IBAN et l\'équipe.'] };
const MAX = 10, INVITE_HOURS = 7 * 24, MIN = 10;
const BASE = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

/** Nouveau lien personnel (le précédent ne marche plus). Seule son empreinte est gardée. */
function invite(db, member, hours = INVITE_HOURS) {
  const token = U.token(32);
  db.prepare('UPDATE members SET invite_hash=?, invite_expires=? WHERE id=?').run(S.sha256(token), U.iso(U.addHours(new Date(), hours)), member.id);
  return `${BASE()}/rejoindre/${token}`;
}
const mail = (db, member, subject, text, label, href) => require('../providers').sendEmail(M.sender(db), { to: member.email, subject, html: M.compose(db, text, [{ label, href }]), text: `${text}\n\n${href}` })
  .catch((e) => console.error('[équipe] e-mail non parti :', e.message));

/** Pages que ni un ouvrier ni un associé ne peuvent ouvrir dans l'espace du patron. */
const OWNER_ONLY = /^\/(?:abonnement|equipe|mot-de-passe|export)(?:[/.]|$)/i;
function gate(req, res, next) {
  if (!req.member) return next();
  if (req.member.role !== 'associe') return req.method === 'GET' ? res.redirect('/equipe') : res.status(403).send('Accès réservé au patron');
  const path = req.path.replace(/\/+$/, '');
  if (OWNER_ONLY.test(path) || (/^\/reglages(?:\/devis)?$/i.test(path) && req.method !== 'GET')) return res.redirect('/app?err=' + encodeURIComponent('Cette partie est réservée au titulaire du compte.'));
  next();
}

// ---------- Côté patron : /app/equipe ----------
function owner(db) {
  const r = express.Router();
  const hits = S.limiter({ windowMs: 3600000, max: 15 });
  const list = (a) => db.prepare('SELECT * FROM members WHERE account_id=? ORDER BY name').all(a.id);
  const one = (req) => db.prepare('SELECT * FROM members WHERE id=? AND account_id=?').get(req.params.id, req.account.id);
  function page(req, { error = '', b = {}, link = '', who = null } = {}) {
    const a = req.account, ms = list(a);
    const wa = link && `https://wa.me/?text=${encodeURIComponent(`${who.name}, voici ton accès au planning de ${a.company_name} : ${link}`)}`;
    return appLayout(req, 'Équipe', `${pageHead('Équipe', 'Donnez un accès à un ouvrier ou un associé, avec son propre mot de passe.')}
${error ? `<div class="flash err" role="alert">${U.esc(error)}</div>` : ''}
${link ? `<div class="card" style="max-width:620px;margin-bottom:14px"><h3>Lien pour ${U.esc(who.name)}</h3><p class="small">Il vient de partir vers ${U.esc(who.email)}. Vous pouvez aussi l'envoyer vous-même : il marche une seule fois, pendant 7 jours.</p><div class="copy"><input id="inv" readonly value="${U.esc(link)}" aria-label="Lien d'accès"><button type="button" class="btn sm sec" data-copy="inv">Copier</button></div><p><a class="btn sm sec wa" href="${U.esc(wa)}" target="_blank" rel="noopener">Envoyer par WhatsApp</a></p></div>` : ''}
${ms.length ? `<div class="card flush" style="max-width:620px;margin-bottom:14px"><ul class="rows">${ms.map((m) => `<li><div class="who"><b>${U.esc(m.name)}</b><small>${ROLES[m.role][0]} · ${U.esc(m.email)}${m.password_hash ? m.last_seen_at ? ` · vu le ${U.frDate(m.last_seen_at, false)}` : '' : ' · pas encore venu'}</small></div>
<div class="actions"><form method="post" action="/app/equipe/${m.id}/lien"><button class="btn sm sec">Nouveau lien</button></form><form method="post" action="/app/equipe/${m.id}/retirer" onsubmit="return confirm('Retirer cet accès ? La personne est déconnectée tout de suite.')"><button class="btn sm danger">Retirer</button></form></div></li>`).join('')}</ul></div>` : ''}
${a.is_demo ? '<div class="card" style="max-width:620px"><p>Pas disponible dans la démo.</p></div>' : ms.length >= MAX ? `<p class="muted">${MAX} accès au maximum.</p>` : `<div class="card" style="max-width:620px"><h3>Ajouter une personne</h3><form method="post" action="/app/equipe">
<label for="m-name">Prénom et nom</label><input id="m-name" name="name" required maxlength="80" value="${U.esc(b.name || '')}"><label for="m-email">E-mail</label><input id="m-email" name="email" type="email" required maxlength="150" value="${U.esc(b.email || '')}">
<fieldset style="border:0;padding:0;margin:12px 0"><legend class="small" style="font-weight:600">Que peut voir cette personne ?</legend>${Object.entries(ROLES).map(([k, [l, t]]) => `<label class="chk" style="margin:8px 0"><input type="radio" name="role" value="${k}" ${(b.role || 'ouvrier') === k ? 'checked' : ''}> <span><b>${l}</b><br>${t}</span></label>`).join('')}</fieldset>
<p><button class="btn">Créer l'accès</button></p></form></div>`}`, 'equipe');
  }
  const send = (req, m) => {
    const link = invite(db, m), a = req.account;
    mail(db, m, `Votre accès au planning de ${a.company_name}`, `Bonjour ${m.name},\n\n${a.company_name} vous donne un accès à ${M.APP()} : ${m.role === 'associe' ? 'demandes, devis et agenda' : 'planning et chantiers'}.\n\nChoisissez votre mot de passe avec le lien ci-dessous. Il marche une seule fois, pendant 7 jours.`, 'Choisir mon mot de passe', link);
    return link;
  };
  r.get('/equipe', (req, res) => res.send(page(req)));
  r.post('/equipe', (req, res) => {
    const a = req.account, b = req.body || {}, name = String(b.name || '').trim().slice(0, 80), email = String(b.email || '').trim().toLowerCase().slice(0, 150), role = ROLES[b.role] ? b.role : 'ouvrier';
    const fail = (e) => res.status(400).send(page(req, { error: e, b }));
    if (a.is_demo || a.is_admin) return res.redirect('/app');
    if (!name) return fail('Indiquez le nom de la personne.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("L'adresse e-mail semble incorrecte.");
    if (hits.hit(String(a.id))) return fail('Trop d\'invitations. Réessayez dans une heure.');
    if (A.emailTaken(db, email)) return fail('Cet e-mail a déjà un accès à Ouvrago. Utilisez-en un autre.');
    if (list(a).length >= MAX) return fail(`${MAX} accès au maximum.`);
    const id = db.prepare('INSERT INTO members (account_id, name, email, role, created_at) VALUES (?,?,?,?,?)').run(a.id, name, email, role, U.iso(new Date())).lastInsertRowid;
    const m = db.prepare('SELECT * FROM members WHERE id=?').get(id);
    res.set('Cache-Control', 'no-store').send(page(req, { link: send(req, m), who: m }));
  });
  r.post('/equipe/:id/lien', (req, res) => {
    const m = one(req); if (!m) return res.redirect('/app/equipe');
    if (hits.hit(String(req.account.id))) return res.redirect('/app/equipe?err=' + encodeURIComponent('Trop de liens. Réessayez dans une heure.'));
    res.set('Cache-Control', 'no-store').send(page(req, { link: send(req, m), who: m }));
  });
  r.post('/equipe/:id/retirer', (req, res) => {
    const m = one(req); if (m) { db.prepare('DELETE FROM sessions WHERE member_id=?').run(m.id); db.prepare('DELETE FROM members WHERE id=?').run(m.id); }
    res.redirect('/app/equipe?ok=' + encodeURIComponent('Accès retiré.'));
  });
  return r;
}

// ---------- Lien d'invitation : la personne choisit son mot de passe ----------
function join(db) {
  const r = express.Router(), tries = S.limiter({ windowMs: 3600000, max: 20 });
  const box = (t, x) => publicLayout(t, `<div class="card" style="max-width:440px;margin:40px auto"><h1>${t}</h1>${x}</div>`, { legal: true });
  const who = (token) => (/^[\w-]{20,100}$/.test(token) ? db.prepare('SELECT m.*, a.company_name FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.invite_hash=? AND m.invite_expires>? AND a.active=1').get(S.sha256(token), U.iso(new Date())) : null);
  const form = (token, m, e = '') => box('Choisir mon mot de passe', `${e ? `<div class="flash err" role="alert">${U.esc(e)}</div>` : ''}<p class="muted small">${U.esc(m.name)} · ${U.esc(m.company_name)} · ${U.esc(m.email)}</p>
<form method="post" action="/rejoindre/${U.esc(token)}"><input type="email" name="email" value="${U.esc(m.email)}" autocomplete="username" hidden><label for="pw">Mot de passe (${MIN} caractères minimum)</label><input id="pw" name="password" type="password" minlength="${MIN}" maxlength="200" required autocomplete="new-password"><p><button class="btn" style="width:100%">Continuer</button></p></form>`);
  const gone = (res) => res.status(410).send(box('Ce lien ne marche plus', '<p>Il a déjà servi ou il est trop vieux. Demandez un nouveau lien à votre patron, ou utilisez « Mot de passe oublié ».</p><p><a class="btn" href="/connexion">Me connecter</a></p>'));
  r.get('/rejoindre/:token', (req, res) => { const m = who(req.params.token); if (!m) return gone(res); res.set('Cache-Control', 'no-store').send(form(req.params.token, m)); });
  r.post('/rejoindre/:token', A.sameOrigin, (req, res) => {
    if (tries.hit(req.ip)) return res.status(429).send(box('Trop d\'essais', '<p>Réessayez dans une heure.</p>'));
    const m = who(req.params.token); if (!m) return gone(res);
    const pw = String(req.body.password || '');
    if (pw.length < MIN || pw.length > 200) return res.status(400).send(form(req.params.token, m, `Le mot de passe doit faire au moins ${MIN} caractères.`));
    db.prepare('UPDATE members SET password_hash=?, invite_hash=NULL, invite_expires=NULL WHERE id=?').run(U.hashPassword(pw), m.id);
    db.prepare('DELETE FROM sessions WHERE member_id=?').run(m.id);
    A.createSession(db, res, m.account_id, null, { member: m.id });
    res.redirect(m.role === 'associe' ? '/app' : '/equipe');
  });
  return r;
}

// ---------- Côté ouvrier : /equipe, planning et fiches de chantier sans prix ----------
function worker(db) {
  const r = express.Router();
  const layout = (req, title, body) => `${head(`${title} · ${req.account.company_name}`, null, { app: true })}<body><div class="pub"><div class="wk-top"><b>${U.esc(req.account.company_name)}</b><form method="post" action="/deconnexion"><button class="btn sm sec">Se déconnecter</button></form></div>${req.query.ok ? `<div class="flash">${U.esc(req.query.ok)}</div>` : ''}${body}</div></body></html>`;
  // Un ouvrier ne voit que les clients au planning : de 14 jours en arrière à 60 jours en avant.
  const span = () => [U.iso(U.addDays(new Date(), -14)), U.iso(U.addDays(new Date(), 60))];
  const WHERE = "account_id=? AND status NOT IN ('refuse','perdu') AND ((visit_at>=? AND visit_at<? AND COALESCE(visit_pending,0)=0) OR (job_at>=? AND job_at<?))";
  const rows = (a) => { const [f, t] = span(), g = U.iso(U.addDays(new Date(), -90)); return db.prepare(`SELECT * FROM leads WHERE ${WHERE}`).all(a.id, f, t, g, t).filter((l) => l.visit_at >= f || V.jobDays(l).some((d) => d >= f.slice(0, 10))); };
  const place = (l) => [l.address, [l.postal_code, l.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const ymd = (d) => new Date(d).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
  r.get('/', (req, res) => {
    const today = ymd(new Date()), days = new Map(), put = (d, x) => { if (d >= today) days.set(d, [...(days.get(d) || []), x]); };
    for (const l of rows(req.account)) {
      if (l.visit_at && !l.visit_pending) put(ymd(l.visit_at), { l, at: l.visit_at, what: `Visite, ${V.label(l.visit_at, req.account).split(', ').pop()}` });
      if (l.job_at) { const ds = V.jobDays(l); ds.forEach((d, i) => put(d, { l, at: i ? '' : l.job_at, what: ds.length > 1 ? `Chantier, jour ${i + 1} sur ${ds.length}` : 'Chantier' })); }
    }
    const label = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
    res.send(layout(req, 'Planning', `<h1>Planning</h1>${[...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, xs]) => `<h2 class="wk-day">${U.esc(label(d))}${d === today ? ' · aujourd\'hui' : ''}</h2>${xs.sort((a, b) => a.at.localeCompare(b.at)).map(({ l, what }) => `<a class="card wk" href="/equipe/${l.id}"><b>${fullName(l)}</b><span>${U.esc(what)}${l.work_type ? ` · ${U.esc(l.work_type)}` : ''}</span><span class="muted small">${U.esc(place(l))}</span></a>`).join('')}`).join('') || '<div class="card"><p>Rien de prévu pour le moment.</p></div>'}`));
  });
  const one = (req) => rows(req.account).find((l) => String(l.id) === req.params.id);
  r.get('/:id', (req, res) => {
    const l = one(req); if (!l) return res.redirect('/equipe');
    const F = require('../facturation'), lines = F.agreedLines(F.agreed(db, req.account, l)), photos = IM.ofLead(db, l.id), addr = place(l);
    res.send(layout(req, 'Chantier', `<p><a href="/equipe">‹ Planning</a></p><h1>${fullName(l)}</h1><p>${U.esc(l.work_type || '')}</p>
<div class="actions" style="margin-bottom:14px">${l.phone ? `<a class="btn" href="tel:${U.esc(l.phone)}">${icon('phone')}Appeler</a>` : ''}${addr ? `<a class="btn sec" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(addr)}">Itinéraire</a>` : ''}</div>
<div class="card">${addr ? `<p><b>Adresse</b><br>${U.esc(addr)}</p>` : ''}${l.job_at ? `<p><b>Chantier</b><br>${U.esc(require('../engine').jobLabel(l, req.account))}</p>` : ''}${l.visit_at && !l.visit_pending ? `<p><b>Visite</b><br>${U.esc(V.label(l.visit_at, req.account))}</p>` : ''}
${lines.length ? `<p><b>Travaux prévus</b></p><ul>${lines.map((x) => `<li>${U.esc(x.desc)}${Number(x.qty) !== 1 || x.unit ? ` (${String(x.qty).replace('.', ',')} ${U.esc(x.unit || '')})` : ''}</li>`).join('')}</ul>` : ''}${l.message ? `<p style="white-space:pre-line"><b>Demande du client</b><br>${U.esc(l.message)}</p>` : ''}${l.crew_notes ? `<p style="white-space:pre-line"><b>Notes de l'équipe</b><br>${U.esc(l.crew_notes)}</p>` : ''}
${photos.length ? `<div class="works sm">${photos.map((p, i) => `<a href="/equipe/${l.id}/photos/${p.id}" target="_blank"><img loading="lazy" src="/equipe/${l.id}/photos/${p.id}" alt="Photo ${i + 1}"></a>`).join('')}</div>` : ''}</div>
<div class="card" style="margin-top:14px"><form method="post" action="/equipe/${l.id}/note"><label for="note">Ajouter une note pour le patron</label><textarea id="note" name="note" required maxlength="1000" placeholder="Ex. Il manque un joint, je repasse jeudi."></textarea><p><button class="btn">Enregistrer</button></p></form></div>`));
  });
  r.get('/:id/photos/:photo', (req, res) => { const l = one(req), p = l && IM.leadPhoto(db, req.account.id, l.id, req.params.photo); if (!p) return res.redirect('/equipe'); IM.send(res, p); });
  r.post('/:id/note', (req, res) => {
    const l = one(req), note = String((req.body && req.body.note) || '').trim().slice(0, 1000); if (!l) return res.redirect('/equipe');
    if (note) {
      const by = req.member ? req.member.name : req.account.owner_name || 'Patron', E = require('../engine');
      db.prepare('UPDATE leads SET crew_notes=? WHERE id=?').run(`${l.crew_notes ? `${l.crew_notes}\n` : ''}${U.frDate(U.iso(new Date()))} ${by} : ${note}`.slice(-6000), l.id);
      E.logEvent(db, l.account_id, l.id, 'equipe', `Note de ${by} : ${note}`);
      require('../push').notify(db, req.account, { title: `Note de ${by}`, body: note.slice(0, 120), url: `/app/demandes/${l.id}` }).catch(() => {});
    }
    res.redirect(`/equipe/${l.id}?ok=${encodeURIComponent('Note enregistrée.')}`);
  });
  return r;
}
module.exports = { gate, owner, join, worker, invite, mail };
