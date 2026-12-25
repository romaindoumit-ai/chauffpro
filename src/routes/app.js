// Espace artisan.
const express = require('express');
const U = require('../util');
const E = require('../engine');
const D = require('../delivery');
const { appLayout, badge, fullName, APP_NAME, icon, initials, pageHead, when } = require('../views');
const { STATUSES, SOURCES, KINDS, DEFAULT_SETTINGS, reviewTextIssue } = require('../defaults');
const TR = require('../trades');
const V = require('../visits');
const Q = require('../quotes');
const CH = require('./chauffage');
const QF = require('../quotefiles');

const MSG_STATUS = { en_attente: ['Programmé', 'info'], envoye: ['Envoyé', 'ok'], simule: ['Simulé', 'rdv'], echec: ['Non reçu', 'err'], annule: ['Annulé', 'mut'] };
// Explication sous un message : raison de l'échec en français, prochain essai ou motif d'annulation (détail technique au survol).
const msgNote = (m) => (m.status === 'echec' ? `<div class="small" style="color:#e03131" title="${U.esc(m.error || '')}">${U.esc(D.reason(m.error, m.channel).replace(/^./, (c) => c.toUpperCase()))}${m.handled_at ? ' (réglé)' : ''}</div>`
  : m.status === 'en_attente' && m.attempts ? `<div class="small" style="color:#e03131" title="${U.esc(m.error || '')}">Le service d'envoi ne répond pas : nouvel essai automatique (${m.attempts} raté${m.attempts > 1 ? 's' : ''}).</div>`
  : m.error ? `<div class="small muted">${U.esc(m.error)}</div>` : '');
const mbadge = (s) => { const [l, c] = MSG_STATUS[s] || [s, 'mut']; return `<span class="badge st-${c}">${l}</span>`; };
// Résultat réel d'un envoi : message vert s'il est parti, rouge sinon.
const told = (res, url, r) => res.redirect(`${url}${url.includes('?') ? '&' : '?'}${r.ok ? 'ok' : 'err'}=${encodeURIComponent(r.text)}`);
const back = (res, url, ok) => res.redirect(`${url}${url.includes('?') ? '&' : '?'}ok=${encodeURIComponent(ok)}`);

module.exports = (db) => {
  const r = express.Router();
  // Numéro WhatsApp : mobile au format international, sans « + » (wa.me/32470123456).
  /** Boutons d'un message non reçu : WhatsApp (texte déjà écrit), appel, ou « Réglé ». */
  function lostActions(m) {
    const wa = waDigits(m) && waKey(m.kind);
    return `${wa ? `<form method="post" action="/app/messages/${m.id}/whatsapp" target="_blank"><button class="btn sm sec wa">${icon('msg')}Envoyer par WhatsApp</button></form>` : ''}${m.phone ? `<a class="btn sm sec" href="tel:${U.esc(m.phone)}">${icon('phone')}Appeler</a>` : `<a class="btn sm sec" href="/app/demandes/${m.lead_id}">Corriger la fiche</a>`}<form method="post" action="/app/messages/${m.id}/regle"><button class="btn sm sec">Réglé</button></form>`;
  }
  const waKey = (kind) => (DEFAULT_SETTINGS.templates[`${kind}_sms`] ? kind : null);
  const waDigits = (l) => (l.phone && U.isMobile(l.phone) ? String(l.phone).replace(/\D/g, '') : '');
  const lead = (req) => { const l = db.prepare('SELECT * FROM leads WHERE id=? AND account_id=?').get(req.params.id, req.account.id); return l; };

  // ---------- Tableau de bord ----------
  r.get('/', (req, res) => {
    const a = req.account;
    // Démo : on montre les 30 derniers jours, pour que les chiffres ne retombent pas à zéro le 1er du mois.
    const [f, t] = a.is_demo ? [U.addDays(new Date(), -30), U.addHours(new Date(), 1)] : E.monthRange(E.currentMonth());
    const period = a.is_demo ? 'sur 30 jours' : 'ce mois-ci';
    const st = E.stats(db, a.id, f, t);
    const todo = db.prepare(`SELECT * FROM leads WHERE account_id=? AND status='nouveau' ORDER BY created_at DESC LIMIT 8`).all(a.id);
    // Relance en deux temps : les messages sont partis, c'est le moment d'appeler (demande de rappel, devis ouvert plusieurs fois, silence).
    const calls = E.callList(db, a);
    const callTotal = calls.reduce((x, l) => x + (l.quote_amount || 0), 0);
    const lost = D.undelivered(db, a.id);
    const health = a.is_demo ? null : E.missedCallHealth(db, a);
    const pipeline = db.prepare(`SELECT status, COUNT(*) n, COALESCE(SUM(quote_amount),0) s FROM leads WHERE account_id=? GROUP BY status`).all(a.id);
    const pipe = Object.fromEntries(pipeline.map((p) => [p.status, p]));
    const next = db.prepare(`SELECT m.*, l.first_name, l.last_name, l.phone, l.email, l.quote_amount FROM messages m LEFT JOIN leads l ON l.id=m.lead_id WHERE m.account_id=? AND m.status='en_attente' AND m.kind<>'notif' AND (m.channel='sms' OR NOT EXISTS (SELECT 1 FROM messages m2 WHERE m2.lead_id=m.lead_id AND m2.kind=m.kind AND m2.channel='sms' AND m2.status='en_attente')) ORDER BY m.scheduled_at LIMIT 6`).all(a.id);
    const nowIso = U.iso(U.addHours(new Date(), -2));
    const visits = db.prepare(`SELECT * FROM leads WHERE account_id=? AND visit_at>=? AND status NOT IN ('refuse','perdu') ORDER BY visit_at LIMIT 6`).all(a.id, nowIso);
    const jobs = db.prepare(`SELECT * FROM leads WHERE account_id=? AND job_at>=? AND status NOT IN ('refuse','perdu') ORDER BY job_at LIMIT 6`).all(a.id, nowIso);
    const rdv = [...visits.map((l) => ({ l, at: l.visit_at, k: 'visit' })), ...jobs.map((l) => ({ l, at: l.job_at, k: 'job' }))].sort((x, y) => x.at.localeCompare(y.at)).slice(0, 5);
    const done = db.prepare(`SELECT COUNT(*) n FROM leads WHERE account_id=? AND status='termine' AND source<>'import' AND completed_at>=? AND completed_at<?`).get(a.id, U.iso(f), U.iso(t)).n;
    const enRelance = pipe.devis_envoye?.n || 0;
    const nNew = db.prepare(`SELECT COUNT(*) n FROM leads WHERE account_id=? AND status='nouveau'`).get(a.id).n;

    const setup = [];
    if (!a.is_demo && !require('../push').count(db, a.id)) setup.push(`${icon('bell')} <span><a href="/app/appli">Installez l'appli sur votre téléphone</a> pour être prévenu à chaque nouvelle demande.</span>`);
    if (!a.google_review_url) setup.push(`${icon('star')} <span><a href="/app/reglages">Ajoutez votre lien d'avis Google</a> pour activer les demandes d'avis.</span>`);
    if (!a.is_demo && (!a.address || !a.siret)) setup.push(`${icon('file')} <span><a href="/app/reglages">Ajoutez votre adresse et votre numéro d'entreprise</a> : ils sont imprimés sur vos devis et votre mini-site.</span>`);
    if (!a.is_demo && !db.prepare('SELECT 1 FROM leads WHERE account_id=? LIMIT 1').get(a.id)) setup.push(`${icon('globe')} <span>Votre mini-site est en ligne : <a href="/s/${U.esc(a.slug)}" target="_blank" rel="noopener">${U.esc(E.BASE().replace(/^https?:\/\//, ''))}/s/${U.esc(a.slug)}</a>. Faites une demande test pour voir ce que reçoit votre client.</span>`);
    if (!a.is_demo && db.prepare('SELECT COUNT(*) n FROM leads WHERE account_id=?').get(a.id).n < 10 && !db.prepare("SELECT 1 FROM leads WHERE account_id=? AND source='import' LIMIT 1").get(a.id)) setup.push(`${icon('inbox')} <span><a href="/app/importer">Importez vos anciens clients</a> (Gmail, Outlook, téléphone ou Excel) pour les retrouver ici et programmer leurs rappels d'entretien.</span>`);
    if (!a.is_demo && !db.prepare("SELECT 1 FROM leads WHERE account_id=? AND status='devis_envoye' LIMIT 1").get(a.id)) setup.push(`${icon('send')} <span>Vos devis sont faits dans un autre logiciel ? <a href="/app/devis-externe">Ajoutez ceux en attente de réponse</a> : Ouvrago relance les clients pour vous.</span>`);
    if (!a.phone) setup.push(`${icon('phone')} <span><a href="/app/reglages">Ajoutez votre numéro</a> pour qu'il apparaisse dans les messages.</span>`);

    const today = new Date().toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' });
    const sub = `${today.charAt(0).toUpperCase()}${today.slice(1)} · ${nNew ? `${nNew} nouvelle${nNew > 1 ? 's' : ''} demande${nNew > 1 ? 's' : ''}` : 'aucune nouvelle demande'}, ${enRelance} devis en relance automatique`;
    const k = (lab, val, foot) => `<div class="k"><div class="lab">${lab}</div><div class="val">${val}</div><div class="foot">${foot}</div></div>`;
    const fmax = Math.max(st.demandes, st.devis, st.signes, done, 1);
    const fstep = (l, n) => `<div class="fstep"><span>${l}</span><span class="tr"><i style="width:${Math.round((n / fmax) * 100)}%"></i></span><b>${n}</b></div>`;
    const where = (l) => [l.city, l.work_type].filter(Boolean).map(U.esc).join(' · ');

    const todoRow = (l) => {
      const rappel = l.client_response === 'rappel';
      const [ic, cls] = rappel ? ['phone', 'warn'] : l.source === 'appel' ? ['missed', 'err'] : ['inbox', 'info'];
      const what = l.source === 'appel' ? 'Appel manqué, SMS envoyé au client' : rappel ? `A demandé à être rappelé · devis ${U.euros(l.quote_amount)}` : l.work_type || (l.message || '').slice(0, 90);
      return `<li class="click" data-href="/app/demandes/${l.id}"><span class="sic ${cls}">${icon(ic)}</span><div class="who"><b>${fullName(l)}${l.city ? ` <span class="muted" style="font-weight:400">· ${U.esc(l.city)}</span>` : ''}</b><small>${U.esc(what)}</small></div>
${rappel ? '<span class="badge st-rappel hide-s">À rappeler</span>' : l.source === 'appel' ? '<span class="badge st-err hide-s">Appel manqué</span>' : '<span class="badge st-nouveau hide-s">Nouvelle</span>'}<time>${when(l.created_at)}</time><a class="btn sm sec hide-s" href="/app/demandes/${l.id}">Ouvrir</a></li>`;
    };
    const callRow = (l) => {
      const [ic, cls, why] = l.call_why === 'rappel' ? ['phone', 'warn', 'A demandé à être rappelé'] : l.call_why === 'ouvert' ? ['eye', 'warn', `A ouvert le devis ${l.quote_views} fois`] : ['clock', 'info', `Pas de réponse depuis le ${U.frDate(l.quote_sent_at, false)}`];
      return `<li><span class="sic ${cls}">${icon(ic)}</span><div class="who"><b><a href="/app/demandes/${l.id}">${fullName(l)}</a>${l.quote_amount ? ` · ${U.euros(l.quote_amount)}` : ''}</b><small>${U.esc(why)}${l.call_attempts ? ` · ${l.call_attempts} appel${l.call_attempts > 1 ? 's' : ''} sans réponse` : ''}</small></div>
<a class="btn sm" href="tel:${U.esc(l.phone)}">${icon('phone')}Appeler</a>${callForm(l, 'mini')}</li>`;
    };
    const lostRow = (m) => `<li><span class="sic err">${icon('msg')}</span><div class="who"><b><a href="/app/demandes/${m.lead_id}">${fullName(m)}</a></b><small style="white-space:normal">${U.esc(`${KINDS[m.kind] || m.kind} : ${D.reason(m.error, m.channel)}`)}</small></div>${lostActions(m)}</li>`;
    const rdvRow = ({ l, at, k: kind }) => {
      const p = U.parisParts(new Date(at));
      const mon = new Date(at).toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', month: 'short' }).replace('.', '');
      const hour = kind === 'visit' ? V.label(at, a).split(', ').pop() : `${p.h}h${p.min ? String(p.min).padStart(2, '0') : ''}`;
      return `<li class="click" data-href="/app/demandes/${l.id}"><span class="date-box"><small>${U.esc(mon)}</small><b>${p.d}</b></span><div class="who"><b>${fullName(l)}</b><small>${U.esc(new Date(at).toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'long' }))} ${U.esc(hour)} · ${where(l)}</small></div>${kind === 'visit' ? '<span class="badge st-rdv">Visite</span>' : `<span class="badge st-accepte">Chantier${l.job_days > 1 ? ` · ${l.job_days} j` : ''}</span>`}</li>`;
    };
    const sendRow = (m) => {
      const who = [m.first_name, m.last_name].filter(Boolean).join(' ') || m.to_addr;
      const ic = /avis/.test(m.kind) ? 'star' : /entretien/.test(m.kind) ? 'repeat' : /visite|chantier|rappel/.test(m.kind) ? 'cal' : 'send';
      return `<li${m.lead_id ? ` class="click" data-href="/app/demandes/${m.lead_id}"` : ''}><span class="sic">${icon(ic)}</span><div class="who"><b>${U.esc(KINDS[m.kind] || m.kind)}</b><small>${m.channel === 'sms' ? 'SMS' : 'E-mail'} à ${U.esc(who)}${/^relance/.test(m.kind) && m.quote_amount ? ` · devis ${U.euros(m.quote_amount)}` : ''}</small></div><time>${when(m.scheduled_at)}</time></li>`;
    };
    const card = (title, link, inner) => `<div class="card flush"><div class="ch"><h3>${title}</h3>${link || ''}</div>${inner}</div>`;

    const perso = a.is_demo ? require('../demo').linkOfAccount(db, a.id) : null;
    const steps = a.is_demo ? require('../demo').tour(db, a) : [];
    const welcome = steps.length ? `<section class="tour" aria-label="Visite guidée"><div class="tour-h"><b>${perso ? `Bienvenue${perso.owner_name ? ` ${U.esc(perso.owner_name.split(' ')[0])}` : ''} ! ` : ''}Le tour en 60 secondes</b><span>${perso ? `${U.esc(a.company_name)} avec ${U.esc(APP_NAME())}, après un mois. Clients fictifs. Voir aussi <a href="/s/${U.esc(a.slug)}" target="_blank" rel="noopener">votre mini-site</a>.` : `Trois choses à regarder, dans l'ordre.`}</span></div>
<ol>${steps.map(([t, d, href, tab], i) => `<li><a href="${U.esc(href)}"${tab ? ' target="_blank" rel="noopener"' : ''}><i>${i + 1}</i><span><b>${U.esc(t)}</b><small>${U.esc(d)}</small></span></a></li>`).join('')}</ol></section>` : '';
    res.send(appLayout(req, 'Tableau de bord', `${welcome}${pageHead(`Bonjour ${U.esc((a.owner_name || '').split(' ')[0])}`, U.esc(sub), `<a class="btn sec" target="_blank" href="/f/${U.esc(a.slug)}">${icon('eye')}Voir le formulaire client</a><a class="btn sec" href="/app/devis-externe">${icon('send')}Relancer un devis fait ailleurs</a><a class="btn" href="/app/demandes/nouvelle">${icon('plus')}Nouvelle demande</a>`)}
${a.is_demo ? '' : '<div id="pwa-nudge" class="nudge" hidden></div>'}${health && health.level === 'err' ? `<div class="banner err">${icon('missed')} <span><b>SMS après appel manqué :</b> ${U.esc(health.text)} <a href="/app/integration#appels">Voir l'état</a></span></div>` : ''}${setup.length ? `<div class="banner">${setup.join('<br>')}</div>` : ''}
${lost.length ? `<div style="margin-bottom:16px">${card('<span id="non-recus"></span>Messages non reçus par vos clients', `<span class="lnk">${lost.length} client${lost.length > 1 ? 's' : ''}</span>`, `<ul class="rows calls">${lost.slice(0, 8).map(lostRow).join('')}</ul>${lost.length > 8 ? `<div class="cb"><a href="/app/messages?statut=echec">Voir les ${lost.length - 8} autres</a></div>` : ''}`)}</div>` : ''}
<div class="strip">${k(`Demandes reçues`, `${st.demandes}<small>${period}</small>`, st.appels ? `dont ${st.appels} appel${st.appels > 1 ? 's' : ''} manqué${st.appels > 1 ? 's' : ''} rattrapé${st.appels > 1 ? 's' : ''}` : 'formulaire et mini-site')}
${k('Devis envoyés', `${st.devis}<small>${enRelance} en relance</small>`, `${st.relances} relances parties toutes seules`)}
${k('Chiffre signé', U.euros(st.ca) || '0 €', st.signesApresRelance ? `<b>${st.signesApresRelance}</b> devis signé${st.signesApresRelance > 1 ? 's' : ''} après relance (${U.euros(st.caApresRelance)})` : `${st.signes} devis signé${st.signes > 1 ? 's' : ''}`)}
${k('Avis Google', `${st.avisDemandes}<small>demandés</small>`, `${st.avisClics} client${st.avisClics > 1 ? 's' : ''} ${st.avisClics > 1 ? 'sont allés' : 'est allé'} sur Google`)}</div>
<div class="grid g-dash" style="align-items:start"><div class="grid">
${calls.length ? card(`<span id="appeler"></span>À appeler aujourd'hui`, `<span class="lnk">${calls.length} devis${callTotal ? ` · ${U.euros(callTotal)}` : ''}</span>`, `<ul class="rows calls">${calls.slice(0, 8).map(callRow).join('')}</ul>`) : ''}
${card('Nouvelles demandes', '<a class="lnk" href="/app/demandes">Toutes les demandes</a>', todo.length ? `<ul class="rows">${todo.map(todoRow).join('')}</ul>` : '<div class="cb muted">Rien à traiter pour l\'instant. Les nouvelles demandes arriveront ici.</div>')}
${card('Prochaines visites et chantiers', '<a class="lnk" href="/app/agenda">Agenda</a>', rdv.length ? `<ul class="rows">${rdv.map(rdvRow).join('')}</ul>` : '<div class="cb muted">Aucun rendez-vous prévu. Vos clients peuvent réserver une visite depuis le formulaire.</div>')}
</div><div class="grid">
${card('Parcours des demandes', `<span class="lnk">${period}</span>`, `<div class="cb"><div class="funnel">${fstep('Demandes', st.demandes)}${fstep('Devis envoyés', st.devis)}${fstep('Devis signés', st.signes)}${fstep('Chantiers finis', done)}</div>
<div class="fnote">${st.devis ? `${st.signes} devis signé${st.signes > 1 ? 's' : ''} sur ${st.devis} envoyé${st.devis > 1 ? 's' : ''} (${st.taux} %). ` : ''}En cours : <b>${pipe.devis_envoye?.n || 0}</b> devis en attente de réponse pour ${U.euros(pipe.devis_envoye?.s || 0)}, <b>${pipe.accepte?.n || 0}</b> chantier${(pipe.accepte?.n || 0) > 1 ? 's' : ''} signé${(pipe.accepte?.n || 0) > 1 ? 's' : ''} à réaliser pour ${U.euros(pipe.accepte?.s || 0)}.</div></div>`)}
${card('Prochains envois automatiques', '<a class="lnk" href="/app/messages">Voir tout</a>', next.length ? `<ul class="rows">${next.map(sendRow).join('')}</ul>` : '<div class="cb muted">Aucun envoi programmé.</div>')}
</div></div>`, 'home'));
  });

  // ---------- Liste des demandes ----------
  r.get('/demandes', (req, res) => {
    const a = req.account;
    const s = req.query.statut || '';
    const q = (req.query.q || '').trim();
    let sql = 'SELECT * FROM leads WHERE account_id=?'; const args = [a.id];
    if (s === 'rappel') sql += " AND client_response='rappel' AND status='devis_envoye'";
    else if (s) { sql += ' AND status=?'; args.push(s); }
    if (q) { sql += ' AND (first_name LIKE ? OR last_name LIKE ? OR phone LIKE ? OR email LIKE ? OR city LIKE ? OR quote_ref LIKE ?)'; const like = `%${q}%`; args.push(like, like, `%${q.replace(/^0/, '')}%`, like, like, like); }
    const rows = db.prepare(sql + ' ORDER BY updated_at DESC LIMIT 300').all(...args);
    const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM leads WHERE account_id=? GROUP BY status').all(a.id).map((x) => [x.status, x.n]));
    const tab = (v, l) => `<a class="${s === v ? 'on' : ''}" href="/app/demandes${v ? '?statut=' + v : ''}">${l}${v && counts[v] ? `<span class="c">${counts[v]}</span>` : ''}</a>`;
    const relBar = (l) => {
      if (l.status !== 'devis_envoye') return '';
      const n = db.prepare(`SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND channel='sms' AND status IN ('envoye','simule')`).get(l.id).n;
      return `<div class="small muted" style="margin-top:3px"><span class="relance">${[0, 1, 2].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span> ${n ? `${n} relance${n > 1 ? 's' : ''}` : 'relances prévues'}${l.quote_views ? ` · ouvert ${l.quote_views}×` : ''}</div>`;
    };
    const total = rows.reduce((x, l) => x + (Number(l.quote_amount) || 0), 0);
    res.send(appLayout(req, 'Demandes', `${pageHead('Demandes & devis', `${rows.length} ${s || q ? 'résultat' : 'client'}${rows.length > 1 ? 's' : ''}${total ? ` · ${U.euros(total)} de devis` : ''}`, `<a class="btn sec" href="/app/importer">Importer des contacts</a><a class="btn sec" href="/app/devis-externe">Relancer un devis fait ailleurs</a><a class="btn sec" href="/app/export.csv">Export CSV</a><a class="btn" href="/app/demandes/nouvelle">${icon('plus')}Nouvelle demande</a>`)}
<div class="tabs">${tab('', 'Toutes')}${Object.entries(STATUSES).map(([k, v]) => tab(k, v.label.replace(' (relances actives)', ''))).join('')}${tab('rappel', 'À rappeler')}</div>
<form class="row noprint" style="margin-bottom:14px;max-width:560px"><input name="q" value="${U.esc(q)}" placeholder="Rechercher un nom, téléphone, ville, n° de devis…">${s ? `<input type="hidden" name="statut" value="${U.esc(s)}">` : ''}<div style="flex:0"><button class="btn sec">Rechercher</button></div></form>
${rows.length ? `<div class="tbl-wrap"><table class="t-resp"><thead><tr><th>Client</th><th class="hide-s">Projet</th><th>Statut</th><th class="right">Montant</th><th class="hide-s">Reçue</th></tr></thead><tbody>${rows.map((l) => `<tr class="click" data-href="/app/demandes/${l.id}"><td><div class="cell-who"><span class="ava">${l.first_name || l.last_name ? U.esc(initials([l.first_name, l.last_name].filter(Boolean).join(' '))) : icon('phone')}</span><div><b>${fullName(l)}</b><div class="small muted">${U.esc([U.displayPhone(l.phone), l.city || l.postal_code].filter(Boolean).join(' · '))}</div></div></div></td>
<td class="hide-s">${U.esc(l.work_type || '')}<div class="small muted">${U.esc(SOURCES[l.source] || l.source)}</div></td><td>${badge(l.status, true)}${l.client_response === 'rappel' ? ' <span class="badge st-rappel">À rappeler</span>' : ''}${relBar(l)}</td><td class="right"><b>${U.euros(l.quote_amount)}</b></td><td class="small muted hide-s">${when(l.created_at)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">Aucune demande pour ce filtre.</div>'}`, 'demandes'));
  });

  // ---------- Nouvelle demande (saisie manuelle, ex. devis fait sur place) ----------
  r.get('/demandes/nouvelle', (req, res) => {
    res.send(appLayout(req, 'Nouvelle demande', `<h1>Ajouter un client / un devis</h1><p class="small muted">Plusieurs anciens clients à ajouter ? <a href="/app/importer">Importez-les d'un coup</a> depuis Gmail, Outlook, votre téléphone ou un fichier Excel.</p><div class="card" style="max-width:720px"><form method="post" action="/app/demandes">
<div class="row"><div><label>Prénom</label><input name="first_name"></div><div><label>Nom</label><input name="last_name"></div></div>
<div class="row"><div><label>Mobile</label><input name="phone" placeholder="${U.C(req.account).mobileExample}"></div><div><label>E-mail</label><input name="email" type="email"></div></div>
<div class="row"><div><label>Adresse</label><input name="address"></div><div><label>Code postal</label><input name="postal_code"></div><div><label>Ville</label><input name="city"></div></div>
<label>Projet</label><select name="work_type">${TR.workTypes(req.account).map(([w]) => `<option>${U.esc(w)}</option>`).join('')}</select>
<label>Notes</label><textarea name="message"></textarea>
<h2>Le devis est déjà envoyé ?</h2><p class="small muted">Si vous remplissez le montant, la demande passe en « Devis envoyé » et les relances automatiques démarrent. Devis fait dans Trust Up, Excel ou sur papier ? <a href="/app/devis-externe">Utilisez plutôt cette page</a> : vous pouvez joindre le PDF et indiquer la date d'envoi.</p>
<div class="row"><div><label>Montant ${U.C(req.account).tax} (€)</label><input name="quote_amount" inputmode="decimal"></div><div><label>N° de devis</label><input name="quote_ref"></div></div>
<h2>Ancien client à recontacter pour l'entretien ?</h2><p class="small muted">Indiquez la date de votre dernier passage : la fiche est classée « Chantier terminé » (sans demande d'avis) et le rappel d'entretien part ${E.settingsOf(req.account).entretien.months} mois après cette date.</p>
<div class="row"><div><label>Dernier passage le</label><input name="last_service" type="date" max="${new Date().toISOString().slice(0, 10)}"></div><div></div></div>
<label class="chk"><input type="checkbox" name="consent" value="1" checked> Le client a accepté d'être recontacté (SMS / e-mail) au sujet de ce devis.</label>
<p><button class="btn">Enregistrer</button></p></form></div>`, 'demandes'));
  });
  r.post('/demandes', (req, res) => {
    const a = req.account, b = req.body;
    if (!b.phone && !b.email && !b.last_name && !b.first_name) return res.redirect('/app/demandes/nouvelle?err=' + encodeURIComponent('Indiquez au moins un nom, un téléphone ou un e-mail.'));
    const l = E.createLead(db, a, { ...b, consent: b.consent ? 1 : 0 }, { source: 'manuel', notify: false, confirm: false });
    const amount = U.parseNumber(b.quote_amount);
    const last = /^\d{4}-\d{2}-\d{2}$/.test(b.last_service || '') ? new Date(`${b.last_service}T10:00:00Z`) : null;
    if (last && !(amount > 0)) {
      E.updateLead(db, l.id, { status: 'termine', completed_at: U.iso(last), decided_at: U.iso(last) });
      const n = E.scheduleMaintenance(db, a, E.getLead(db, l.id), last);
      E.logEvent(db, a.id, l.id, 'statut', `Ancien client ajouté (dernier passage le ${U.frDate(U.iso(last), false)})${n ? ' · rappel d\'entretien programmé' : ''}`);
      return back(res, `/app/demandes/${l.id}`, n ? "Client enregistré, le rappel d'entretien est programmé." : "Client enregistré (rappel d'entretien désactivé ou pas de coordonnées).");
    }
    if (amount > 0) E.setStatus(db, a, l.id, 'devis_envoye', { quote_amount: amount, quote_ref: b.quote_ref || null });
    back(res, `/app/demandes/${l.id}`, amount > 0 ? 'Devis enregistré, les relances automatiques sont programmées.' : 'Demande enregistrée.');
  });

  // ---------- Fiche demande ----------
  const relLeft = (rel) => (rel.pending ? `Encore ${rel.pending} relance${rel.pending > 1 ? 's' : ''} automatique${rel.pending > 1 ? 's' : ''} prévue${rel.pending > 1 ? 's' : ''}.` : "Il n'y a plus de relance automatique prévue.");
  r.get('/demandes/:id', (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    const msgs = db.prepare('SELECT * FROM messages WHERE lead_id=? ORDER BY scheduled_at DESC').all(l.id);
    const evs = db.prepare('SELECT * FROM events WHERE lead_id=? ORDER BY id DESC').all(l.id);
    const notReceived = D.undelivered(db, req.account.id, { leadId: l.id });
    const act = (status, label, cls = 'sec') => `<form method="post" action="/app/demandes/${l.id}/statut"><input type="hidden" name="status" value="${status}"><button class="btn sm ${cls}">${label}</button></form>`;
    const f = (k, label, type = 'text') => `<div><label>${label}</label><input name="${k}" type="${type}" value="${U.esc(k === 'phone' ? U.displayPhone(l[k]) : l[k] ?? '')}"></div>`;
    res.send(appLayout(req, fullName(l), `<a class="back" href="/app/demandes">${icon('left')}Toutes les demandes</a>
<div class="vhead"><div><h1 style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">${fullName(l)} ${notReceived.some((m) => m.kind === 'devis') ? '<span class="badge st-err">Devis non reçu</span>' : badge(l.status)}${l.lang === 'nl' ? ' <span class="badge st-mut" title="Ce client a écrit en néerlandais : ses messages automatiques partent en néerlandais">NL</span>' : ''}</h1><p>${U.esc([l.work_type, [l.address, l.postal_code, l.city].filter(Boolean).join(' '), SOURCES[l.source]].filter(Boolean).join(' · '))}</p></div>
<div class="acts">${l.phone ? `<a class="btn sec" href="tel:${U.esc(l.phone)}">${icon('phone')}Appeler</a>` : ''}${waDigits(l) ? `<a class="btn sec wa" href="https://wa.me/${waDigits(l)}" target="_blank" rel="noopener">${icon('msg')}WhatsApp</a>` : ''}${l.email ? `<a class="btn sec" href="mailto:${U.esc(l.email)}">${icon('mail')}Écrire</a>` : ''}</div></div>
${notReceived.map((m) => `<div class="banner err"><b>Non reçu par le client :</b> ${U.esc((KINDS[m.kind] || m.kind).toLowerCase())}. ${U.esc(D.reason(m.error, m.channel).replace(/^./, (c) => c.toUpperCase()))}.<div class="actions" style="margin-top:8px">${lostActions(m)}</div></div>`).join('')}
${l.email && l.email_bad === l.email ? `<div class="banner err"><b>Adresse e-mail refusée :</b> ${U.esc(l.email)}. Demandez la bonne adresse au client et corrigez-la dans « Modifier les coordonnées » : les prochains messages repartiront tout seuls.</div>` : ''}
${!notReceived.length && !l.email && waDigits(l) && D.smsDown(db) && !['refuse', 'perdu'].includes(l.status) ? '<div class="banner">Les SMS sont à l\'arrêt pour le moment et ce client n\'a pas d\'e-mail : écrivez-lui par WhatsApp, ou ajoutez son e-mail pour que les messages automatiques partent.</div>' : ''}
${l.client_response === 'rappel' && l.status === 'devis_envoye' ? '<div class="banner">Ce client a demandé à être rappelé. Les relances sont en pause.</div>' : ''}
${l.status === 'devis_envoye' && l.phone ? (() => { const due = E.callList(db, req.account).find((x) => x.id === l.id), rel = E.relanceState(db, l.id); return `<div class="card${due ? ' call-due' : ''}" style="margin-bottom:14px"><h3>${icon('phone')}${due ? "À appeler aujourd'hui" : 'Appel de relance'}</h3><p class="small">${due ? `${U.esc(E.CALL_WHY[due.call_why])}. ${rel.sent ? `${rel.sent} relance${rel.sent > 1 ? 's' : ''} déjà envoyée${rel.sent > 1 ? 's' : ''}` : "Aucune relance n'est encore arrivée à ce client"} : un appel fait souvent la différence.` : l.call_done_at ? `Dernier appel noté le ${U.frDate(l.call_done_at, false)}. ${relLeft(rel)}` : l.answered_at ? `Ce client vous a répondu le ${U.frDate(l.answered_at, false)}. Les relances sont arrêtées.` : `${rel.pending ? relLeft(rel) : "Aucune relance automatique n'est prévue pour ce devis."} Ce devis passera dans « À appeler aujourd'hui » ${E.settingsOf(req.account).relances.appel_jours || 4} jours après l'envoi s'il reste sans réponse.`}</p>
<div class="actions" style="margin-bottom:8px"><a class="btn sm" href="tel:${U.esc(l.phone)}">${icon('phone')}Appeler ${U.esc(U.displayPhone(l.phone))}</a></div>${callForm(l).replace('class="actions">', 'class="actions"><input type="hidden" name="from" value="fiche"><span class="small muted" style="align-self:center">Après l\'appel :</span>')}</div>`; })() : ''}
${l.opt_out_sms || l.opt_out_email ? `<div class="banner">Ce client s'est désinscrit (${[l.opt_out_sms && 'SMS', l.opt_out_email && 'e-mail'].filter(Boolean).join(', ')}). Plus de relance, de demande d'avis ni de rappel d'entretien sur ce canal. Les devis et les rendez-vous lui parviennent toujours.</div>` : ''}
<div class="grid g2"><div>
${quoteCard(req.account, l)}
<div class="card" style="margin-top:14px"><h3>${Q.parse(l).length ? 'Devis fait ailleurs ?' : "Que s'est-il passé ?"}</h3>
${externalForm(req.account, l)}
${l.status !== 'devis_envoye' ? '' : l.answered_at ? `<p class="small"><b>Le client vous a répondu</b> le ${U.frDate(l.answered_at, false)} : relances arrêtées.</p><form method="post" action="/app/demandes/${l.id}/reprendre-relances" style="margin:0 0 10px"><button class="btn sm sec">Reprendre les relances</button></form>`
    : E.relanceState(db, l.id).pending ? `<form method="post" action="/app/demandes/${l.id}/repondu" style="margin:8px 0 10px"><button class="btn sm sec">${icon('check')}Il m'a répondu, stop relances</button></form>` : ''}
${l.status === 'devis_envoye' && waDigits(l) ? `<form method="post" action="/app/demandes/${l.id}/whatsapp" target="_blank" style="margin:8px 0 10px"><input type="hidden" name="type" value="relance"><button class="btn sm sec wa">${icon('msg')}Relancer maintenant par WhatsApp</button></form>` : ''}
<div class="actions">${act('rdv', 'Visite prévue')}${act('accepte', 'Devis signé', 'ok')}${act('termine', 'Chantier terminé, demander un avis')}${act('refuse', 'Refusé')}${act('perdu', 'Sans suite')}${l.status !== 'nouveau' ? act('nouveau', 'Remettre en « nouvelle »') : ''}</div></div>
${reviewCard(req.account, l)}
${aiCard(req, l)}
${visitCard(req.account, l)}
${jobCard(req.account, l)}
${CH.card(db, req.account, l)}
<form method="post" action="/app/demandes/${l.id}/supprimer" onsubmit="return confirm('Supprimer définitivement ce client et tout son historique ? (droit à l\\'effacement RGPD)')" style="margin-top:12px"><button class="btn sm danger">Supprimer ce client (RGPD)</button></form>
</div><div>
<div class="card"><h3>${icon('pin')}Client</h3>
<table class="kv">${[['Mobile', l.phone ? `<a href="tel:${U.esc(l.phone)}">${U.esc(U.displayPhone(l.phone))}</a>` : ''], ['E-mail', l.email ? `<a href="mailto:${U.esc(l.email)}">${U.esc(l.email)}</a>` : ''], ['Adresse', U.esc([l.address, [l.postal_code, l.city].filter(Boolean).join(' ')].filter(Boolean).join(', '))], ['Projet', U.esc(l.work_type || '')], ['Disponibilités', U.esc(l.preferred_slot || '')]].filter(([, v]) => v).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
${l.message ? `<p class="small muted" style="margin:14px 0 4px">Demande du client</p><div class="ai-out">${U.esc(l.message)}</div>` : ''}
${l.notes ? `<p class="small muted" style="margin:14px 0 4px">Notes internes</p><div class="ai-out">${U.esc(l.notes)}</div>` : ''}
<p class="small muted" style="margin-top:12px">Source : ${U.esc(SOURCES[l.source] || l.source)} · reçue ${when(l.created_at)} · consentement : ${l.consent ? 'oui' : 'non renseigné'}</p>
<details class="edit"><summary>Modifier les coordonnées et les notes</summary><form method="post" action="/app/demandes/${l.id}/modifier">
<div class="row">${f('first_name', 'Prénom')}${f('last_name', 'Nom')}</div><div class="row">${f('phone', 'Mobile')}${f('email', 'E-mail', 'email')}</div>
<div class="row">${f('address', 'Adresse')}${f('postal_code', 'CP')}${f('city', 'Ville')}</div>
<div class="row"><div><label>Projet</label><input name="work_type" value="${U.esc(l.work_type || '')}" list="wt"><datalist id="wt">${TR.workTypes(req.account).map(([w]) => `<option>${U.esc(w)}</option>`).join('')}</datalist></div>${f('preferred_slot', 'Disponibilités')}</div>
<label>Demande du client</label><textarea name="message">${U.esc(l.message || '')}</textarea>
<label>Notes internes</label><textarea name="notes">${U.esc(l.notes || '')}</textarea>
<p class="row" style="margin-top:12px"><button class="btn sec" style="flex:0 0 auto">Enregistrer</button></p></form></details></div>
<div class="card" style="margin-top:14px"><h3>${icon('send')}Messages automatiques</h3>${msgs.length ? `<table style="border:0">${msgs.map((m) => `<tr><td><b>${U.esc(KINDS[m.kind] || m.kind)}</b> <span class="pill">${m.channel === 'sms' ? 'SMS' : 'e-mail'}</span><div class="small muted msgb">${U.esc(m.body.slice(0, 400))}</div>${msgNote(m)}</td>
<td class="small" style="white-space:nowrap">${mbadge(m.status)}<div class="muted" style="margin-top:3px">${when(m.sent_at || m.scheduled_at)}</div>${m.status === 'en_attente' ? `<form method="post" action="/app/messages/${m.id}/annuler"><button class="btn sm sec" style="margin-top:4px">Annuler</button></form>` : ''}</td></tr>`).join('')}</table>` : '<p class="muted">Aucun message.</p>'}</div>
<div class="card" style="margin-top:14px"><h3>${icon('clock')}Historique</h3><ul class="timeline">${evs.map((e) => `<li>${U.esc(e.detail || e.type)}<div class="small muted">${when(e.created_at)}</div></li>`).join('')}</ul></div>
</div></div>`, 'demandes'));
  });
  r.post('/demandes/:id/statut', (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    const status = req.body.status;
    if (!STATUSES[status]) return res.redirect(`/app/demandes/${l.id}`);
    const extra = {};
    if (status === 'devis_envoye') {
      const amount = U.parseNumber(req.body.quote_amount);
      if (amount > 0) extra.quote_amount = amount;
      if (req.body.quote_ref !== undefined) extra.quote_ref = req.body.quote_ref || null;
    }
    E.setStatus(db, req.account, l.id, status, extra);
    E.processDue(db).catch(() => {});
    const msg = { devis_envoye: 'Relances programmées. Elles s\'arrêtent dès que le client répond ou que vous changez le statut.', termine: reviewFlash(req.account, l.id), accepte: 'Bravo ! Les relances sont arrêtées.' }[status] || 'Statut mis à jour.';
    back(res, `/app/demandes/${l.id}`, msg);
  });

  r.post('/demandes/:id/repondu', (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    E.clientAnswered(db, req.account, l.id);
    back(res, `/app/demandes/${l.id}`, 'Relances arrêtées. Le devis reste en attente : notez « Devis signé » ou « Refusé » quand vous saurez.');
  });
  r.post('/demandes/:id/reprendre-relances', (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    const n = E.resumeRelances(db, req.account, l.id);
    told(res, `/app/demandes/${l.id}`, n ? { ok: true, text: `Relances reprises : ${E.relanceState(db, l.id).pending} encore prévue(s).` } : { ok: false, text: 'Aucune relance à reprendre : toutes les dates prévues sont passées. Relancez ce client par WhatsApp ou par téléphone.' });
  });

  // ---------- Relance en deux temps : résultat de l'appel ----------
  const CALL_OUTCOMES = [['joint', 'Joint, il réfléchit'], ['absent', 'Pas de réponse'], ['signe', 'Signé'], ['refuse', 'Ne donne pas suite']];
  function callForm(l, style = 'full') {
    if (style === 'mini') return `<form method="post" action="/app/demandes/${l.id}/appel-relance" class="call-out"><select name="outcome" aria-label="Résultat de l'appel">${CALL_OUTCOMES.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><button class="btn sm sec">Noter</button></form>`;
    return `<form method="post" action="/app/demandes/${l.id}/appel-relance" class="actions">${CALL_OUTCOMES.map(([k, v]) => `<button class="btn sm ${k === 'signe' ? 'ok' : 'sec'}" name="outcome" value="${k}">${v}</button>`).join('')}</form>`;
  }
  r.post('/demandes/:id/appel-relance', (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    const o = String(req.body.outcome || '');
    if (!CALL_OUTCOMES.some(([k]) => k === o)) return res.redirect(`/app/demandes/${l.id}`);
    E.callOutcome(db, req.account, l.id, o);
    const msg = { joint: `Appel noté. ${relLeft(E.relanceState(db, l.id))}`, absent: (E.getLead(db, l.id).call_done_at ? `Noté. Plus d'appel proposé pour ce devis. ${relLeft(E.relanceState(db, l.id))}` : 'Noté : ce devis reviendra dans « À appeler » dans 2 jours.'), signe: 'Bravo ! Devis signé, les relances sont arrêtées.', refuse: 'Noté. Les relances sont arrêtées.' }[o];
    back(res, req.body.from === 'fiche' ? `/app/demandes/${l.id}` : '/app#appeler', msg);
  });

  // ---------- Devis fait dans un autre logiciel (Trust Up, Excel, papier…) ----------
  // L'artisan garde son logiciel de devis : il note le montant et la date d'envoi, joint le PDF, et Ouvrago relance le client.
  const ymd = (d) => new Date(d).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
  /** Date d'envoi saisie (AAAA-MM-JJ), entre il y a 90 jours et aujourd'hui ; null = maintenant. */
  function sentDate(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || v >= ymd(new Date())) return null;
    const d = new Date(`${v}T09:00:00Z`);
    return d < U.addDays(new Date(), -90) ? U.addDays(new Date(), -90) : d;
  }
  const amountOf = (v) => { const n = U.parseNumber(v); return n > 0 ? Math.round(n * 100) / 100 : null; };
  function externalForm(a, l) {
    const f = QF.info(db, l.id);
    const date = l.quote_sent_at && l.status === 'devis_envoye' ? ymd(l.quote_sent_at) : ymd(new Date());
    return `<form method="post" action="/app/demandes/${l.id}/devis-externe" enctype="multipart/form-data">
<div class="row" style="align-items:flex-end"><div><label>Montant du devis ${U.C(a).tax} (€)</label><input name="quote_amount" inputmode="decimal" value="${l.quote_amount ?? ''}"></div><div><label>N° de devis</label><input name="quote_ref" value="${U.esc(l.quote_ref || '')}"></div>
<div><label>Envoyé le</label><input name="sent_on" type="date" value="${date}" max="${ymd(new Date())}"></div></div>
<label>PDF ou photo du devis ${f ? '(remplace le fichier joint)' : '(facultatif)'}</label><input type="file" name="file" accept="application/pdf,image/jpeg,image/png">
${f ? `<p class="small">Joint : <a href="/app/demandes/${l.id}/fichier" target="_blank">${U.esc(f.filename || 'devis')}</a> <span class="muted">(${Math.max(1, Math.round(f.size / 1024))} Ko, visible par le client)</span></p>` : ''}
<p><button class="btn">${l.status === 'devis_envoye' ? 'Mettre à jour et relancer' : "J'ai envoyé le devis, relancez le client"}</button></p></form>
<p class="small muted">Devis fait dans Trust Up, Excel ou sur papier ? Indiquez le montant et la date d'envoi, joignez le PDF : le client le retrouve dans chaque relance (J+${E.settingsOf(a).relances.days.join(', J+')}) et peut l'accepter en un clic.</p>`;
  }
  /** Enregistre le devis fait ailleurs sur la fiche : montant, n°, fichier, puis relances comptées depuis la date d'envoi. */
  function applyExternal(a, l, b, file) {
    const err = QF.save(db, a.id, l.id, file);
    if (err) return { err };
    const amount = amountOf(b.quote_amount);
    const sentAt = sentDate(b.sent_on);
    const extra = { quote_ref: String(b.quote_ref || '').trim().slice(0, 30) || null };
    if (amount) extra.quote_amount = amount;
    E.setStatus(db, a, l.id, 'devis_envoye', extra, { sentAt });
    const n = db.prepare(`SELECT COUNT(*) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status='en_attente'`).get(l.id).n;
    E.logEvent(db, a.id, l.id, 'devis', `Devis fait dans un autre logiciel${extra.quote_ref ? ` (${extra.quote_ref})` : ''}${amount ? `, ${U.euros(amount)}` : ''}, envoyé le ${U.frDate(U.iso(sentAt || new Date()), false)}${file ? ', fichier joint' : ''}`);
    return { n };
  }
  const relancesMsg = (n) => (n ? `Devis enregistré : ${n} relance${n > 1 ? 's' : ''} programmée${n > 1 ? 's' : ''}. Elles s'arrêtent dès que le client répond.` : "Devis enregistré. Aucune relance programmée : vérifiez que le client a un mobile ou un e-mail, et que les relances sont activées dans Réglages.");

  r.get('/devis-externe', (req, res) => {
    const a = req.account;
    res.send(appLayout(req, 'Relancer un devis fait ailleurs', `${pageHead('Relancer un devis fait ailleurs', 'Vous faites vos devis dans Trust Up, Excel, Word ou sur papier ? Gardez votre logiciel : Ouvrago relance le client pour vous.')}
${inboundBox(a)}<div class="card" style="max-width:760px"><form method="post" action="/app/devis-externe" enctype="multipart/form-data" id="ext-form">
<div class="readbox"><label style="margin-top:0">${icon('file')} Commencez par le PDF ou une photo du devis : les champs se remplissent tout seuls</label><input type="file" name="file" id="ext-file" accept="application/pdf,image/jpeg,image/png">
<p class="small muted" id="ext-read" style="margin:6px 0 0">Ouvrago lit le montant, le n° et les coordonnées du client. Vérifiez puis enregistrez.${require('../ai').enabled() ? '' : ' (Photos : la lecture automatique demande l\'assistant IA, sinon remplissez à la main.)'}</p></div>
<h3 style="margin-top:0">Le client</h3>
<div class="row"><div><label>Prénom</label><input name="first_name" autocomplete="off"></div><div><label>Nom</label><input name="last_name" autocomplete="off"></div></div>
<div class="row"><div><label>Mobile</label><input name="phone" type="tel" placeholder="${U.C(a).mobileExample}"></div><div><label>E-mail</label><input name="email" type="email"></div></div>
<div class="row"><div><label>Projet</label><input name="work_type" list="wt" placeholder="Ex. ${U.esc(TR.workTypes(a)[0][0])}"><datalist id="wt">${TR.workTypes(a).map(([w]) => `<option>${U.esc(w)}</option>`).join('')}</datalist></div><div><label>Ville</label><input name="city"></div></div>
<h3>Le devis</h3>
<div class="row"><div><label>Montant ${U.C(a).tax} (€) *</label><input name="quote_amount" inputmode="decimal" required placeholder="Ex. 4 850"></div><div><label>N° de devis</label><input name="quote_ref"></div><div><label>Envoyé le</label><input name="sent_on" type="date" value="${ymd(new Date())}" max="${ymd(new Date())}"></div></div>
<p class="small muted">Le fichier du devis (6 Mo max.) est montré au client dans chaque relance, avec les boutons « J'accepte », « Rappelez-moi » et « Non merci ».</p>
<label class="chk"><input type="checkbox" name="consent" value="1" checked> Le client a accepté d'être recontacté (SMS / e-mail) au sujet de ce devis.</label>
<div class="actions" style="margin-top:12px"><button class="btn" name="next" value="fiche">Enregistrer et relancer</button><button class="btn sec" name="next" value="autre">Enregistrer et en ajouter un autre</button></div>
</form></div>
<div class="card" style="max-width:760px;margin-top:14px"><h3 style="margin-top:0">Comment ça se passe ?</h3><ul class="small" style="margin:0;padding-left:18px;line-height:1.7">
<li>Les relances partent à J+${E.settingsOf(a).relances.days.join(', J+')} après la date d'envoi. Celles dont la date est déjà passée sont sautées : le client ne reçoit pas tout d'un coup.</li>
<li>Elles s'arrêtent dès que le client répond, ou quand vous changez le statut (signé, refusé…).</li>
<li>Vous êtes prévenu quand le client ouvre son devis ou demande à être rappelé.</li>
<li>Rien ne change dans votre logiciel de devis ou de facturation.</li></ul></div>
<script>(function(){var f=document.getElementById('ext-file'),out=document.getElementById('ext-read'),form=document.getElementById('ext-form');if(!f||!window.fetch)return;
f.addEventListener('change',function(){if(!f.files||!f.files[0])return;var fd=new FormData();fd.append('file',f.files[0]);out.textContent='Lecture du devis…';
fetch('/app/devis-externe/lire',{method:'POST',body:fd,credentials:'same-origin'}).then(function(r){return r.json()}).then(function(j){if(j.error){out.textContent=j.error;return}var n=0;
['first_name','last_name','phone','email','quote_amount','quote_ref','sent_on'].forEach(function(k){var el=form.elements[k];if(el&&j.fields[k]&&!el.value.trim()||(el&&j.fields[k]&&(k==='quote_amount'||k==='sent_on'))){el.value=j.fields[k];el.style.background='#fff8db';n++}});
out.textContent=n?n+' champ(s) rempli(s) depuis le devis (surlignés) : vérifiez-les avant d\\'enregistrer.':'Rien trouvé à lire dans ce fichier : remplissez les champs à la main.'}).catch(function(){out.textContent='Lecture impossible : remplissez les champs à la main.'})});})();</script>`, 'demandes'));
  });
  // Lecture d'un devis (PDF ou photo) pour pré-remplir le formulaire : rien n'est enregistré ici.
  r.post('/devis-externe/lire', QF.multipart, async (req, res) => {
    try {
      const { files } = await QF.parseForm(req);
      const file = files.file;
      if (!file || !QF.sniff(file.data)) return res.json({ error: 'Format non reconnu : joignez un PDF, ou une photo JPG ou PNG du devis.' });
      if (file.data.length > QF.MAX_BYTES) return res.json({ error: 'Fichier trop lourd (6 Mo au maximum).' });
      const out = await require('../quoteread').extract({ db, account: req.account, ai: require('../ai'), file });
      const fields = {};
      for (const k of ['first_name', 'last_name', 'email', 'quote_ref', 'sent_on']) if (out[k]) fields[k] = String(out[k]);
      if (out.phone) fields.phone = U.displayPhone(out.phone);
      if (out.quote_amount) fields.quote_amount = String(out.quote_amount).replace('.', ',');
      if (fields.sent_on && (fields.sent_on > ymd(new Date()) || fields.sent_on < ymd(U.addDays(new Date(), -90)))) delete fields.sent_on;
      res.json({ fields });
    } catch (e) { res.json({ error: 'Lecture impossible : remplissez les champs à la main.' }); }
  });
  /** Adresse de dépôt : l'artisan la met en copie cachée quand il envoie un devis, Ouvrago fait le reste. */
  function inboundBox(a) {
    const addr = require('../inbound').addressOf(db, a);
    if (!addr) return '';
    return `<div class="card" style="max-width:760px;margin-bottom:14px"><h3 style="margin-top:0">${icon('mail')}Le plus simple : aucune saisie</h3>
<p>Quand vous envoyez un devis par e-mail (depuis Trust Up, votre logiciel ou votre messagerie), mettez cette adresse en <b>copie cachée (Cci)</b>. Vous pouvez aussi lui <b>transférer</b> un devis déjà envoyé.</p>
<div class="row" style="align-items:center"><input readonly value="${U.esc(addr)}" id="in-addr" onclick="this.select()"><div style="flex:0 0 auto"><button type="button" class="btn sm sec" onclick="navigator.clipboard.writeText(document.getElementById('in-addr').value);this.textContent='Copiée ✓'">Copier</button></div></div>
<p class="small muted">Ouvrago lit le PDF joint (montant, n°, client) et programme les relances. Vous recevez une alerte pour vérifier. Astuce : enregistrez cette adresse dans vos contacts sous le nom « Ouvrago relances ». Seuls les e-mails envoyés depuis ${U.esc(a.email)} lancent les relances directement.</p></div>`;
  }
  r.post('/devis-externe', QF.multipart, async (req, res, next) => {
    try {
      const a = req.account;
      const { fields: b, files } = await QF.parseForm(req);
      const back2 = (err) => res.redirect('/app/devis-externe?err=' + encodeURIComponent(err));
      if (!amountOf(b.quote_amount)) return back2('Indiquez le montant du devis.');
      if (!U.normalizePhone(b.phone, a.country) && !String(b.email || '').includes('@')) return back2('Indiquez le mobile ou l\'e-mail du client : c\'est par là que partent les relances.');
      const l = E.createLead(db, a, { ...b, consent: b.consent ? 1 : 0 }, { source: 'devis_externe', notify: false, confirm: false });
      const out = applyExternal(a, l, b, files.file);
      if (out.err) { db.prepare('DELETE FROM leads WHERE id=?').run(l.id); return back2(out.err); }
      E.processDue(db).catch(() => {});
      if (b.next === 'autre') return back(res, '/app/devis-externe', `${[l.first_name, l.last_name].filter(Boolean).join(' ') || 'Client'} : ${relancesMsg(out.n)}`);
      back(res, `/app/demandes/${l.id}`, relancesMsg(out.n));
    } catch (e) { next(e); }
  });
  r.post('/demandes/:id/devis-externe', QF.multipart, async (req, res, next) => {
    try {
      const l = lead(req); if (!l) return res.redirect('/app/demandes');
      const { fields: b, files } = await QF.parseForm(req);
      const out = applyExternal(req.account, l, b, files.file);
      if (out.err) return res.redirect(`/app/demandes/${l.id}?err=${encodeURIComponent(out.err)}`);
      E.processDue(db).catch(() => {});
      back(res, `/app/demandes/${l.id}`, relancesMsg(out.n));
    } catch (e) { next(e); }
  });
  r.get('/demandes/:id/fichier', (req, res) => {
    const l = lead(req); const f = l && QF.get(db, l.id);
    if (!f) return res.redirect(l ? `/app/demandes/${l.id}` : '/app/demandes');
    QF.send(res, f);
  });

  // ---------- WhatsApp : l'artisan envoie depuis son propre téléphone, message déjà écrit ----------
  // Rien ne passe par Ouvrago (pas de crédit SMS) : on note l'envoi dans l'historique et on ouvre WhatsApp.
  function waText(a, l, key) {
    const s = E.settingsOf(a);
    const t = l.lang === 'nl' ? { ...s.templates, ...s.templates_nl } : s.templates;
    return E.fill(t[`${key}_sms`] || '', E.varsFor(a, l));
  }
  r.post('/demandes/:id/whatsapp', (req, res) => {
    const a = req.account; let l = lead(req); if (!l) return res.redirect('/app/demandes');
    const digits = waDigits(l);
    if (!digits) return back(res, `/app/demandes/${l.id}`, "Ce client n'a pas de numéro de mobile.");
    const type = req.body.type;
    let key;
    if (type === 'devis') {
      if (!Q.parse(l).length && !l.quote_amount) return res.redirect(`/app/demandes/${l.id}/devis`);
      if (!l.quote_sent_at || l.status !== 'devis_envoye') {
        db.prepare(`UPDATE messages SET status='annule', error='envoyé par WhatsApp' WHERE lead_id=? AND kind='devis' AND status='en_attente'`).run(l.id);
        l = E.setStatus(db, a, l.id, 'devis_envoye');
      }
      key = 'devis';
      E.logEvent(db, a.id, l.id, 'devis', `Devis ${l.quote_ref || ''} envoyé par WhatsApp`.replace('  ', ' '));
    } else if (type === 'relance') {
      const done = db.prepare(`SELECT COUNT(DISTINCT kind) n FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status IN ('envoye','simule')`).get(l.id).n
        + db.prepare(`SELECT COUNT(*) n FROM events WHERE lead_id=? AND type='relance_wa'`).get(l.id).n;
      key = `relance_${Math.min(3, done + 1)}`;
      // La prochaine relance automatique ferait doublon : elle est remplacée par celle-ci (les suivantes restent prévues).
      const next = db.prepare(`SELECT kind FROM messages WHERE lead_id=? AND kind LIKE 'relance%' AND status='en_attente' ORDER BY scheduled_at LIMIT 1`).get(l.id);
      if (next) db.prepare(`UPDATE messages SET status='annule', error='relancé par WhatsApp' WHERE lead_id=? AND kind=? AND status='en_attente'`).run(l.id, next.kind);
      E.logEvent(db, a.id, l.id, 'relance_wa', 'Relance envoyée par WhatsApp');
    } else if (type === 'avis') {
      if (!a.google_review_url) return back(res, `/app/demandes/${l.id}`, "Ajoutez d'abord votre lien d'avis Google dans Réglages.");
      key = 'avis';
      db.prepare(`UPDATE messages SET status='annule', error='demandé par WhatsApp' WHERE lead_id=? AND kind='avis' AND status='en_attente'`).run(l.id);
      E.updateLead(db, l.id, { review_requested_at: U.iso(new Date()) });
      E.logEvent(db, a.id, l.id, 'avis', "Demande d'avis Google envoyée par WhatsApp");
    } else return res.redirect(`/app/demandes/${l.id}`);
    D.markHandled(db, l.id);
    res.redirect(303, `https://wa.me/${digits}?text=${encodeURIComponent(waText(a, E.getLead(db, l.id), key))}`);
  });
  const lostMessage = (req) => db.prepare(`SELECT * FROM messages WHERE id=? AND account_id=? AND status='echec' AND lead_id IS NOT NULL`).get(req.params.mid, req.account.id);
  r.post('/messages/:mid/whatsapp', (req, res) => {
    const m = lostMessage(req), l = m && E.getLead(db, m.lead_id);
    if (!l || !waDigits(l) || !waKey(m.kind)) return res.redirect(l ? `/app/demandes/${l.id}` : '/app');
    D.markHandled(db, l.id);
    E.logEvent(db, req.account.id, l.id, m.kind.startsWith('relance') ? 'relance_wa' : 'message', `${KINDS[m.kind] || m.kind} : envoyé par WhatsApp`);
    const text = m.channel === 'sms' ? m.body : waText(req.account, l, m.kind);
    res.redirect(303, `https://wa.me/${waDigits(l)}?text=${encodeURIComponent(text)}`);
  });
  r.post('/messages/:mid/regle', (req, res) => {
    const m = lostMessage(req);
    if (m) { D.markHandled(db, m.lead_id); E.logEvent(db, req.account.id, m.lead_id, 'message', `${KINDS[m.kind] || m.kind} non reçu : noté comme réglé`); }
    back(res, req.get('referer')?.includes('/app/demandes/') && m ? `/app/demandes/${m.lead_id}` : '/app', 'Noté comme réglé.');
  });

  // ---------- Avis Google ----------
  /** Message affiché après « Chantier terminé » : ce qui part, et quand, ou pourquoi rien ne part. */
  function reviewFlash(a, leadId) {
    const s = E.settingsOf(a).avis;
    const first = db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind='avis' AND status='en_attente' ORDER BY scheduled_at`).all(leadId);
    if (first.length) return `Chantier terminé : la demande d'avis Google part ${first.map((m) => (m.channel === 'sms' ? 'par SMS' : 'par e-mail')).join(' et ')} ${when(first[0].scheduled_at)}.`;
    if (!s.enabled) return "Chantier terminé. Les demandes d'avis automatiques sont désactivées (Réglages) : vous pouvez en envoyer une depuis la fiche.";
    const why = db.prepare(`SELECT detail FROM events WHERE lead_id=? AND type='alerte' ORDER BY id DESC LIMIT 1`).get(leadId);
    return `Chantier terminé. ${why ? why.detail : "Aucune demande d'avis programmée."}`;
  }
  function reviewCard(a, l) {
    if (!['termine', 'accepte'].includes(l.status) && !l.review_requested_at) return '';
    const pending = db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind LIKE 'avis%' AND status='en_attente' ORDER BY scheduled_at LIMIT 1`).get(l.id);
    const sent = db.prepare(`SELECT * FROM messages WHERE lead_id=? AND kind LIKE 'avis%' AND status IN ('envoye','simule') ORDER BY sent_at DESC LIMIT 1`).get(l.id);
    let state;
    if (l.review_clicked_at) state = `<b style="color:#2f9e44">Le client a ouvert votre page d'avis Google</b> le ${U.frDate(l.review_clicked_at)}.`;
    else if (sent) state = `Demande envoyée le ${U.frDate(sent.sent_at)}. Le client n'a pas encore ouvert le lien.${pending ? ` Rappel prévu ${when(pending.scheduled_at)}.` : ''}`;
    else if (pending) state = `Demande programmée ${when(pending.scheduled_at)}.`;
    else state = l.status === 'termine' ? "Aucune demande d'avis envoyée pour l'instant." : "Le chantier n'est pas encore terminé.";
    const can = a.google_review_url && (l.email || U.isMobile(l.phone || ''));
    const wa = a.google_review_url && waDigits(l) ? `<form method="post" action="/app/demandes/${l.id}/whatsapp" target="_blank"><input type="hidden" name="type" value="avis"><button class="btn sm sec wa">${icon('msg')}Demander par WhatsApp</button></form>` : '';
    const btn = can ? `<div class="actions"><form method="post" action="/app/demandes/${l.id}/avis"><button class="btn sm ${sent || pending ? 'sec' : ''}">${sent || pending ? 'Renvoyer maintenant' : 'Demander un avis maintenant'}</button></form>${wa}</div>`
      : `<p class="small muted">${a.google_review_url ? "Ajoutez l'e-mail ou le mobile du client pour lui demander un avis." : '<a href="/app/reglages#avis">Ajoutez votre lien d\'avis Google</a> pour pouvoir demander des avis.'}</p>`;
    return `<div class="card" style="margin-top:14px"><h3>${icon('star')}Avis Google</h3><p class="small">${state}</p>${l.review_clicked_at ? '' : btn}</div>`;
  }
  r.post('/demandes/:id/avis', async (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    const n = E.scheduleReview(db, req.account, l, new Date(), { manual: true });
    if (n) {
      E.logEvent(db, req.account.id, l.id, 'avis', "Demande d'avis Google lancée à la main");
      return told(res, `/app/demandes/${l.id}`, D.summary(await E.deliver(db, l.id, ['avis']), { done: "Demande d'avis Google envoyée", what: "Demande d'avis" }));
    }
    const why = !n && db.prepare(`SELECT detail FROM events WHERE lead_id=? AND type='alerte' ORDER BY id DESC LIMIT 1`).get(l.id);
    told(res, `/app/demandes/${l.id}`, { ok: false, text: why ? why.detail : "Demande d'avis non envoyée." });
  });

  // ---------- Demande d'avis à tous les anciens clients (sans tri, envois étalés) ----------
  r.get('/avis-anciens-clients', (req, res) => {
    const a = req.account, list = E.reviewCandidates(db, a);
    const ok = a.google_review_url && E.settingsOf(a).avis.enabled;
    res.send(appLayout(req, 'Avis des anciens clients', `${pageHead("Demander un avis à vos anciens clients", "Vos clients satisfaits ne pensent pas à laisser un avis : demandez-le leur, à tous.")}
<div class="card" style="max-width:760px">${list.length ? `<p><b>${list.length} ancien${list.length > 1 ? 's' : ''} client${list.length > 1 ? 's' : ''}</b> (chantier terminé ou contacts importés) n'${list.length > 1 ? 'ont' : 'a'} pas reçu de demande d'avis depuis un an.</p>
<p class="small muted">Exemples : ${list.slice(0, 6).map((l) => fullName(l)).join(', ')}${list.length > 6 ? '…' : ''}</p>` : '<p>Aucun ancien client à solliciter pour l\'instant : chacun a déjà reçu une demande cette année, ou il manque son e-mail et son mobile. <a href="/app/importer">Importez vos anciens clients</a>.</p>'}
<p class="small"><b>Pourquoi à tous, sans choisir ?</b> Google interdit de ne demander un avis qu'aux clients contents (et d'offrir une contrepartie). Une fiche en infraction peut perdre ses avis ou être restreinte. Ouvrago envoie donc le même message à tous, ce qui protège votre fiche.</p>
${ok && list.length ? `<form method="post" action="/app/avis-anciens-clients"><div class="row"><div style="flex:0 0 220px"><label>Envois par jour</label><input name="per_day" type="number" min="1" max="50" value="10"></div><div></div></div>
<label class="chk"><input type="checkbox" name="confirm" value="1" required> Ces personnes sont mes clients (travaux réalisés) et je leur demande un avis, sans contrepartie.</label>
<p><button class="btn">Demander un avis à ces ${list.length} clients</button></p><p class="small muted">Étalé sur environ ${Math.ceil(list.length / 10)} jour${list.length > 10 ? 's' : ''} avec 10 par jour, aux heures d'envoi de vos réglages. Un rappel part quelques jours plus tard à ceux qui n'ont pas cliqué. Vous pouvez annuler chaque envoi dans « Messages ».</p></form>`
    : !ok ? `<p class="small">${a.google_review_url ? '<a href="/app/reglages#avis">Activez les demandes d\'avis</a> dans Réglages.' : '<a href="/app/reglages#avis">Ajoutez votre lien d\'avis Google</a> dans Réglages.'}</p>` : ''}</div>`, 'avis_anciens'));
  });
  r.post('/avis-anciens-clients', (req, res) => {
    if (!req.body.confirm) return res.redirect('/app/avis-anciens-clients?err=' + encodeURIComponent('Cochez la case de confirmation.'));
    const out = E.reviewCampaign(db, req.account, { perDay: req.body.per_day });
    if (out.error) return res.redirect('/app/avis-anciens-clients?err=' + encodeURIComponent(out.error));
    E.processDue(db).catch(() => {});
    back(res, '/app/messages', `${out.sent} demande${out.sent > 1 ? 's' : ''} d'avis programmée${out.sent > 1 ? 's' : ''}${out.days > 1 ? `, étalée${out.sent > 1 ? 's' : ''} sur ${out.days} jours` : ''}.`);
  });

  // ---------- Devis fait dans l'appli ----------
  function quoteCard(a, l) {
    const lines = Q.parse(l);
    const ext = !lines.length && QF.info(db, l.id);
    if (ext || (!lines.length && l.source === 'devis_externe' && l.quote_amount)) {
      // Devis fait dans un autre logiciel : on montre ce que le client voit, pas l'éditeur de devis.
      const seen = l.quote_views ? `${icon('eye')} Ouvert ${l.quote_views} fois par le client, dernière fois le ${U.frDate(l.quote_viewed_at)}` : l.quote_sent_at ? 'Pas encore ouvert par le client' : '';
      return `<div class="card"><h3>${icon('file')}Devis ${U.esc(l.quote_ref || '')} <span class="small muted" style="font-weight:400">fait dans un autre logiciel</span></h3>${l.quote_amount ? `<div class="qbig">${Q.eur2(l.quote_amount)}</div>` : ''}
${ext ? `<p class="small">${ext.mime === 'application/pdf' ? 'PDF' : 'Photo'} joint : <a href="/app/demandes/${l.id}/fichier" target="_blank">${U.esc(ext.filename || 'devis')}</a></p>` : ''}${seen ? `<p class="seen-line">${seen}${l.client_response === 'accepte' ? ' · <b style="color:#2f9e44">accepté en ligne</b>' : ''}</p>` : ''}
<div class="actions"><a class="btn sm sec" href="/c/${l.token}?apercu=1" target="_blank">Voir comme le client</a>${waDigits(l) ? `<form method="post" action="/app/demandes/${l.id}/whatsapp" target="_blank"><input type="hidden" name="type" value="devis"><button class="btn sm sec wa">${icon('msg')}Envoyer par WhatsApp</button></form>` : ''}</div></div>`;
    }
    if (!lines.length) return `<div class="card"><h3>${icon('file')}Devis</h3><p class="small muted">Préparez le devis ici : le client le reçoit par SMS et par e-mail, voit le détail et la TVA, et l'accepte en un clic. Les relances partent toutes seules.</p>
<p><a class="btn" href="/app/demandes/${l.id}/devis">Préparer le devis</a></p></div>`;
    const tot = Q.totals(lines, l.quote_vat);
    const seen = l.quote_views ? `${icon('eye')} Ouvert ${l.quote_views} fois par le client, dernière fois le ${U.frDate(l.quote_viewed_at)}` : l.quote_sent_at ? 'Pas encore ouvert par le client' : 'Brouillon : pas encore envoyé';
    return `<div class="card"><h3>${icon('file')}Devis ${U.esc(l.quote_ref || '')}</h3><div class="qbig">${Q.eur2(tot.ttc)} <span class="small muted" style="font-weight:400;letter-spacing:0">TVAC</span></div><div class="small muted">${Q.eur2(tot.ht)} HTVA · ${U.esc(Q.rateInfo(a, l.quote_vat)[1])}</div>
<p class="seen-line">${seen}${l.client_response === 'accepte' ? ' · <b style="color:#2f9e44">accepté en ligne</b>' : ''}</p>
<div class="actions"><a class="btn sm sec" href="/app/demandes/${l.id}/devis">Modifier</a><a class="btn sm sec" href="/c/${l.token}?apercu=1" target="_blank">Voir comme le client</a>${l.quote_sent_at ? '' : `<form method="post" action="/app/demandes/${l.id}/devis/envoyer"><button class="btn sm">Envoyer au client</button></form>`}${waDigits(l) ? `<form method="post" action="/app/demandes/${l.id}/whatsapp" target="_blank"><input type="hidden" name="type" value="devis"><button class="btn sm sec wa">${icon('msg')}${l.quote_sent_at ? 'Renvoyer' : 'Envoyer'} par WhatsApp</button></form>` : ''}</div></div>`;
  }
  r.get('/demandes/:id/devis', (req, res) => {
    const a = req.account, l = lead(req); if (!l) return res.redirect('/app/demandes');
    const lines = Q.parse(l);
    const rows = [...lines, ...Array.from({ length: lines.length ? 2 : 4 }, () => ({ desc: '', qty: '', unit: '', price: '' }))];
    const rate = l.quote_vat ?? Q.defaultRate(a);
    const row = (x) => `<tr><td><input name="desc" value="${U.esc(x.desc)}" placeholder="Ex. ${U.esc(TR.workTypes(a)[0][0])}, fourniture et pose"></td><td><input name="qty" inputmode="decimal" value="${U.esc(String(x.qty).replace('.', ','))}" placeholder="1"></td>
<td><input name="unit" value="${U.esc(x.unit)}" placeholder="pc, h, m²"></td><td><input name="price" inputmode="decimal" value="${x.price === '' ? '' : U.esc(String(x.price).replace('.', ','))}" placeholder="0,00"></td><td class="n lt"></td></tr>`;
    res.send(appLayout(req, `Devis · ${fullName(l)}`, `<a class="back" href="/app/demandes/${l.id}">${icon('left')}${fullName(l)}</a>
<h1>Devis pour ${fullName(l)}${l.work_type ? ` <span class="muted" style="font-weight:400">· ${U.esc(l.work_type)}</span>` : ''}</h1>
<form method="post" action="/app/demandes/${l.id}/devis" data-quote><div class="card">
<table class="qedit"><thead><tr><th>Description</th><th style="width:80px">Qté</th><th style="width:90px">Unité</th><th style="width:130px">Prix unit. HTVA (€)</th><th style="width:110px" class="n">Total</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table>
<p class="small muted"><button type="button" class="btn sm sec" data-addline>${icon('plus')}Ajouter une ligne</button> <span style="margin-left:6px">Les lignes vides sont ignorées.</span></p>
<div class="row"><div><label>TVA</label><select name="vat">${Q.ratesFor(a).map(([v, lab, note]) => `<option value="${v}" ${Number(rate) === v ? 'selected' : ''} data-rate="${v}">${lab}${note ? ' · ' + U.esc(note.split(' : ')[0]) : ''}</option>`).join('')}</select></div>
<div style="flex:0 0 160px"><label>Validité (jours)</label><input name="valid" type="number" min="1" max="365" value="${l.quote_valid_days || 30}"></div>
<div style="flex:0 0 160px"><label>N° de devis</label><input name="ref" value="${U.esc(l.quote_ref || Q.nextRef(db, a))}"></div></div>
<label>Conditions et remarques (visibles par le client)</label><textarea name="notes" placeholder="Ex. Acompte de 30 % à la commande. Délai d'intervention : 2 semaines.">${U.esc(l.quote_notes || '')}</textarea>
<p class="qtot" data-totals></p>
<div class="actions"><button class="btn" name="action" value="send">${l.quote_sent_at ? 'Enregistrer et renvoyer au client' : 'Enregistrer et envoyer au client'}</button><button class="btn sec" name="action" value="save">Enregistrer le brouillon</button></div>
<p class="small muted">Le client reçoit un SMS et un e-mail avec un lien vers le devis. Il l'accepte en un clic, et les relances à J+${E.settingsOf(a).relances.days.join(', J+')} partent s'il ne répond pas.</p></div></form>`, 'demandes'));
  });
  r.post('/demandes/:id/devis', (req, res) => {
    const a = req.account, l = lead(req); if (!l) return res.redirect('/app/demandes');
    const b = req.body || {};
    const lines = Q.linesFromForm(b);
    const rate = Q.ratesFor(a).some(([v]) => v === Number(b.vat)) ? Number(b.vat) : Q.defaultRate(a);
    if (!lines.length) return res.redirect(`/app/demandes/${l.id}/devis?err=` + encodeURIComponent('Ajoutez au moins une ligne au devis.'));
    const tot = Q.totals(lines, rate);
    E.updateLead(db, l.id, { quote_lines: JSON.stringify(lines), quote_vat: rate, quote_notes: String(b.notes || '').slice(0, 2000), quote_valid_days: Math.min(365, Math.max(1, parseInt(b.valid, 10) || 30)),
      quote_ref: String(b.ref || '').trim().slice(0, 30) || Q.nextRef(db, a), quote_amount: tot.ttc });
    if (b.action !== 'send') return back(res, `/app/demandes/${l.id}`, 'Devis enregistré (brouillon).');
    sendNow(req, res, l);
  });
  async function sendNow(req, res, l) {
    const { sent, lead: fresh } = E.sendQuote(db, req.account, l.id);
    const none = `Devis prêt, mais pas envoyé : ${E.noContact(fresh)}. Copiez-lui le lien « Voir comme le client ».`;
    const r = sent ? D.summary(await E.deliver(db, l.id, ['devis']), { done: 'Devis envoyé au client', what: 'Devis', none }) : { ok: false, text: none };
    const left = E.relanceState(db, l.id).pending;
    if (r.ok && left) r.text += ` ${left} relance${left > 1 ? 's' : ''} programmée${left > 1 ? 's' : ''}.`;
    told(res, `/app/demandes/${l.id}`, r);
  }
  r.post('/demandes/:id/devis/envoyer', (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    if (!Q.parse(l).length) return res.redirect(`/app/demandes/${l.id}/devis`);
    sendNow(req, res, l);
  });

  const gcal = (a, l) => {
    const c = V.config(a), start = new Date(l.visit_at), p = U.parisParts(start);
    const slot = c.slotList.find(([x]) => Math.abs(x - (p.h + p.min / 60)) < 0.01);
    const end = new Date(start.getTime() + (slot ? (slot[1] - slot[0]) : 2) * 3600000);
    const f = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const q = new URLSearchParams({ action: 'TEMPLATE', text: `Visite ${[l.first_name, l.last_name].filter(Boolean).join(' ')} (${l.work_type || 'devis'})`, dates: `${f(start)}/${f(end)}`,
      location: [l.address, l.postal_code, l.city].filter(Boolean).join(' '), details: `Tél : ${U.displayPhone(l.phone)}\n${E.BASE()}/app/demandes/${l.id}` });
    return `https://calendar.google.com/calendar/render?${q}`;
  };
  function visitCard(a, l) {
    const opts = V.available(db, a, { keep: l.visit_at });
    const sel = `<select name="visit"><option value="">Choisir un créneau…</option>${opts.map((d) => `<optgroup label="${U.esc(d.label)}">${d.slots.map((s) => `<option value="${s.iso}" ${s.iso === l.visit_at ? 'selected' : ''}>${U.esc(d.label)}, ${s.text}</option>`).join('')}</optgroup>`).join('')}</select>`;
    const past = l.visit_at && new Date(l.visit_at) < new Date();
    return `<div class="card" style="margin-top:14px"><h3>${icon('cal')}Visite</h3>${l.visit_at ? `<p><b>${U.esc(V.label(l.visit_at, a))}</b>${past ? ' <span class="small muted">(passée)</span>' : ''}</p><p class="small"><a href="${U.esc(gcal(a, l))}" target="_blank" rel="noopener">Ajouter à mon agenda Google</a></p>` : '<p class="muted small">Aucune visite prévue.</p>'}
${opts.length ? `<form method="post" action="/app/demandes/${l.id}/visite" class="row" style="align-items:flex-end"><div>${sel}</div><div style="flex:0 0 auto"><button class="btn sm">${l.visit_at ? 'Déplacer' : 'Fixer la visite'}</button></div></form>
<p class="small muted">Le client reçoit une confirmation avec la date, puis un rappel la veille, par SMS et par e-mail.</p>` : '<p class="small muted">Aucun créneau libre : vérifiez vos créneaux de visite dans Réglages.</p>'}
${l.visit_at && !past ? `<form method="post" action="/app/demandes/${l.id}/visite"><input type="hidden" name="visit" value=""><button class="btn sm sec">Annuler la visite</button></form>` : ''}</div>`;
  }
  // ---------- Date du chantier (agenda) ----------
  function jobCard(a, l) {
    if (!l.job_at && !['accepte', 'devis_envoye'].includes(l.status)) return '';
    const p = l.job_at ? U.parisParts(new Date(l.job_at)) : null;
    const d = p ? `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}` : '';
    const h = p ? p.h : 8;
    return `<div class="card" style="margin-top:14px"><h3>${icon('tool')}Chantier</h3>${l.job_at ? `<p><b>${U.esc(E.jobLabel(l, a))}</b></p>` : '<p class="small muted">Fixez la date d\'intervention : elle apparaît dans l\'agenda, le client reçoit une confirmation puis un rappel la veille.</p>'}
<form method="post" action="/app/demandes/${l.id}/chantier" class="row" style="align-items:flex-end"><div><label>Date</label><input type="date" name="date" value="${d}" required></div>
<div style="flex:0 0 100px"><label>Heure</label><select name="hour">${Array.from({ length: 13 }, (_, i) => i + 7).map((x) => `<option value="${x}" ${x === h ? 'selected' : ''}>${x}h</option>`).join('')}</select></div>
<div style="flex:0 0 100px"><label>Durée (jours)</label><input name="days" type="number" min="1" max="60" value="${l.job_days || 1}"></div><div style="flex:0 0 auto"><button class="btn sm">${l.job_at ? 'Déplacer' : 'Planifier'}</button></div></form>
${l.job_at ? `<form method="post" action="/app/demandes/${l.id}/chantier"><input type="hidden" name="date" value=""><button class="btn sm sec">Retirer la date</button></form>` : ''}</div>`;
  }
  r.post('/demandes/:id/chantier', async (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    const b = req.body;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(b.date || '');
    const iso = m ? U.iso(V.localToUtc(+m[1], +m[2], +m[3], Math.min(20, Math.max(6, parseInt(b.hour, 10) || 8)))) : null;
    E.setJob(db, req.account, l.id, iso, b.days);
    if (!iso) return back(res, `/app/demandes/${l.id}`, 'Date de chantier retirée. Le client n\'est pas prévenu automatiquement : appelez-le.');
    const r = D.summary(await E.deliver(db, l.id, ['intervention']), { done: 'Chantier planifié, client prévenu', what: 'Chantier planifié. Confirmation au client', none: `Chantier planifié, mais le client n'est pas prévenu : ${E.noContact(l)}.` });
    told(res, `/app/demandes/${l.id}`, r);
  });
  // ---------- Assistant IA (facultatif) ----------
  const AI = require('../ai');
  function aiCard(req, l) {
    if (!AI.enabled()) return '';
    const sms = l.phone ? `sms:${l.phone}?&body=` : '';
    return `<div class="card ai" style="margin-top:14px"><h3>Assistant IA</h3>
${l.ai_summary ? `<div class="ai-out">${U.esc(l.ai_summary)}</div>` : ''}<form method="post" action="/app/demandes/${l.id}/ia/resume" style="margin-top:6px"><button class="btn sm sec">${l.ai_summary ? 'Refaire le résumé' : 'Résumer cette demande'}</button></form>
<form method="post" action="/app/demandes/${l.id}/ia/reponse" style="margin-top:10px"><label>Rédiger un message au client</label>
<input name="instruction" placeholder="Facultatif : ce que vous voulez dire (ex. proposer jeudi matin, le devis est prêt…)">
<div class="row" style="margin-top:6px">${l.phone ? '<button class="btn sm" name="channel" value="sms" style="flex:0 0 auto">Brouillon de SMS</button>' : ''}${l.email ? '<button class="btn sm sec" name="channel" value="email" style="flex:0 0 auto">Brouillon d\'e-mail</button>' : ''}</div></form>
${l.ai_draft ? `<label>Brouillon (modifiable)</label><textarea id="draft" rows="6">${U.esc(l.ai_draft)}</textarea>
<div class="row">${sms ? `<a class="btn sm" style="flex:0 0 auto" href="#" onclick="location.href='${sms}'+encodeURIComponent(document.getElementById('draft').value);return false">Envoyer par SMS</a>` : ''}${l.email ? `<a class="btn sm sec" style="flex:0 0 auto" href="#" onclick="location.href='mailto:${U.esc(l.email)}?subject='+encodeURIComponent(${U.esc(JSON.stringify(req.account.company_name))})+'&body='+encodeURIComponent(document.getElementById('draft').value);return false">Envoyer par e-mail</a>` : ''}<button type="button" class="btn sm grey" style="flex:0 0 auto" onclick="navigator.clipboard.writeText(document.getElementById('draft').value);this.textContent='Copié ✓'">Copier</button></div>` : ''}
<p class="small muted">L'IA propose, vous relisez : rien n'est envoyé sans vous.</p></div>`;
  }
  const aiRun = (fn) => async (req, res, next) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    try { await fn(req, l); back(res, `/app/demandes/${l.id}`, 'Voici la proposition de l\'assistant.'); } catch (e) {
      if (!(e instanceof AI.AiError)) return next(e);
      res.redirect(`/app/demandes/${l.id}?err=${encodeURIComponent(e.message)}`);
    }
  };
  r.post('/demandes/:id/ia/resume', aiRun(async (req, l) => E.updateLead(db, l.id, { ai_summary: await AI.summarize(db, req.account, l) })));
  r.post('/demandes/:id/ia/reponse', aiRun(async (req, l) => E.updateLead(db, l.id, { ai_draft: await AI.draftReply(db, req.account, l, { channel: req.body.channel === 'email' ? 'email' : 'sms', instruction: req.body.instruction || '' }) })));

  const avisPage = (req, { values = {}, reply = '', error = '' } = {}) => appLayout(req, 'Répondre aux avis', `<h1>Répondre à un avis Google</h1>
<p class="muted">Répondre à chaque avis, même court, améliore votre place sur Google Maps. Collez l'avis, l'assistant vous propose une réponse.</p>
${error ? `<div class="flash err">${U.esc(error)}</div>` : ''}
<div class="grid g2"><div class="card"><form method="post" action="/app/avis-google">
<div class="row"><div><label>Note</label><select name="stars">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${String(values.stars || 5) === String(n) ? 'selected' : ''}>${'★'.repeat(n)}${'☆'.repeat(5 - n)}</option>`).join('')}</select></div><div><label>Prénom du client (facultatif)</label><input name="author" value="${U.esc(values.author || '')}"></div></div>
<label>Texte de l'avis</label><textarea name="review" rows="6" placeholder="Collez ici le texte de l'avis…">${U.esc(values.review || '')}</textarea>
<p><button class="btn">Proposer une réponse</button></p></form></div>
<div class="card"><h3>Réponse proposée</h3>${reply ? `<textarea id="draft" rows="8">${U.esc(reply)}</textarea><p class="row"><button type="button" class="btn sm" style="flex:0 0 auto" onclick="navigator.clipboard.writeText(document.getElementById('draft').value);this.textContent='Copié ✓'">Copier</button></p><p class="small muted">Collez-la ensuite dans Google Business Profile › Avis › Répondre.</p>` : '<p class="muted small">La réponse apparaîtra ici.</p>'}</div></div>`, 'avis');
  r.get('/avis-google', (req, res) => {
    if (!AI.enabled()) return res.redirect('/app');
    res.send(avisPage(req));
  });
  r.post('/avis-google', async (req, res, next) => {
    if (!AI.enabled()) return res.redirect('/app');
    try { res.send(avisPage(req, { values: req.body, reply: await AI.reviewReply(db, req.account, req.body) })); } catch (e) {
      if (!(e instanceof AI.AiError)) return next(e);
      res.send(avisPage(req, { values: req.body, error: e.message }));
    }
  });

  r.post('/demandes/:id/visite', async (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    const iso = String(req.body.visit || '');
    if (iso && !V.isAvailable(db, req.account, iso, { keep: l.visit_at })) return res.redirect(`/app/demandes/${l.id}?err=` + encodeURIComponent('Ce créneau n\'est plus libre.'));
    E.setVisit(db, req.account, l.id, iso || null);
    if (!iso) return back(res, `/app/demandes/${l.id}`, 'Visite annulée. Le client n\'est pas prévenu automatiquement : appelez-le.');
    if (!E.settingsOf(req.account).confirmation.enabled) return back(res, `/app/demandes/${l.id}`, 'Visite enregistrée. La confirmation au client est désactivée dans Réglages.');
    const r = D.summary(await E.deliver(db, l.id, ['visite']), { done: 'Visite enregistrée, client prévenu', what: 'Visite enregistrée. Confirmation au client', none: `Visite enregistrée, mais le client n'est pas prévenu : ${E.noContact(l)}.` });
    told(res, `/app/demandes/${l.id}`, r);
  });
  r.post('/demandes/:id/modifier', (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    const b = req.body; const fields = {};
    for (const k of ['first_name', 'last_name', 'address', 'postal_code', 'city', 'work_type', 'preferred_slot', 'message', 'notes']) if (b[k] !== undefined) fields[k] = String(b[k]).trim();
    // Numéro ou e-mail incorrect : le reste de la fiche est enregistré, l'ancienne valeur est gardée et on dit pourquoi.
    const issues = [U.phoneIssue(b.phone, req.account.country), U.emailIssue(b.email)];
    if (b.phone !== undefined && !issues[0]) fields.phone = U.normalizePhone(b.phone, req.account.country);
    if (b.email !== undefined && !issues[1]) fields.email = String(b.email).trim().toLowerCase();
    E.updateLead(db, l.id, fields);
    E.contactChanged(db, req.account, l);
    const bad = issues.filter(Boolean);
    told(res, `/app/demandes/${l.id}`, bad.length ? { ok: false, text: `${bad.join(' ')} L'ancienne valeur est gardée, le reste de la fiche est enregistré.` } : { ok: true, text: 'Fiche enregistrée.' });
  });
  r.post('/demandes/:id/supprimer', (req, res) => {
    const l = lead(req); if (!l) return res.redirect('/app/demandes');
    db.prepare('DELETE FROM leads WHERE id=?').run(l.id);
    back(res, '/app/demandes', 'Client supprimé avec tout son historique.');
  });

  // ---------- Messages ----------
  r.get('/messages', (req, res) => {
    const s = req.query.statut || 'en_attente';
    const rows = db.prepare(`SELECT m.*, l.first_name, l.last_name FROM messages m LEFT JOIN leads l ON l.id=m.lead_id WHERE m.account_id=? AND m.status=? ORDER BY ${s === 'en_attente' ? 'm.scheduled_at ASC' : 'COALESCE(m.sent_at,m.scheduled_at) DESC'} LIMIT 300`).all(req.account.id, s);
    res.send(appLayout(req, 'Messages', `<h1>Messages</h1><div class="tabs">${Object.entries(MSG_STATUS).map(([k, [l]]) => `<a class="${k === s ? 'on' : ''}" href="?statut=${k}">${l}</a>`).join('')}</div>
<p class="small muted">Les SMS et e-mails clients partent uniquement du lundi au samedi, de ${E.settingsOf(req.account).window.start}h à ${E.settingsOf(req.account).window.end}h, hors jours fériés. SMS ce mois-ci : ${D.smsUsed(db, req.account.id, ...E.monthRange(E.currentMonth()))} sur ${D.smsCap(req.account)}.</p>
${rows.length ? `<table><tr><th>Type</th><th>Destinataire</th><th>Contenu</th><th>Date</th></tr>${rows.map((m) => `<tr><td>${U.esc(KINDS[m.kind] || m.kind)} <span class="pill">${m.channel === 'sms' ? 'SMS' : 'e-mail'}</span></td><td>${m.lead_id ? `<a href="/app/demandes/${m.lead_id}">${U.esc([m.first_name, m.last_name].filter(Boolean).join(' ') || m.to_addr)}</a>` : U.esc(m.to_addr)}</td><td class="small" style="max-width:420px">${m.subject ? `<b>${U.esc(m.subject)}</b><br>` : ''}${U.esc(m.body.slice(0, 160))}${msgNote(m)}</td><td class="small">${mbadge(m.status)}<div class="muted" style="margin-top:3px">${when(m.sent_at || m.scheduled_at)}</div>${m.status === 'en_attente' ? `<form method="post" action="/app/messages/${m.id}/annuler"><button class="btn sm sec">Annuler</button></form>` : ''}</td></tr>`).join('')}</table>` : '<div class="card muted">Aucun message.</div>'}`, 'messages'));
  });
  r.post('/messages/:mid/annuler', (req, res) => {
    const m = db.prepare('SELECT * FROM messages WHERE id=? AND account_id=?').get(req.params.mid, req.account.id);
    if (m && m.status === 'en_attente') db.prepare(`UPDATE messages SET status='annule', error='annulé manuellement' WHERE id=?`).run(m.id);
    back(res, m && m.lead_id ? `/app/demandes/${m.lead_id}` : '/app/messages', 'Message annulé.');
  });

  // ---------- Bilan mensuel ----------
  /** « Ce qu'Ouvrago vous a rapporté » : en euros, comparé au prix de l'abonnement. */
  function gainBlock(a, st) {
    const x = E.paybackTimes(a, st);
    const li = (cond, html) => (cond ? `<li>${html}</li>` : '');
    return `<div class="gain"><div class="small muted">Ce qu'Ouvrago vous a rapporté</div><div class="big">${U.euros(st.caOuvrago) || '0 €'}</div>
<div class="small">${st.caOuvrago > 0 ? `${st.signesOuvrago} devis signé${st.signesOuvrago > 1 ? 's' : ''} après une relance ou venu${st.signesOuvrago > 1 ? 's' : ''} d'un appel manqué rattrapé${x >= 1 ? `, soit <b>${x} fois</b> le prix de votre abonnement` : ''}.` : 'Aucun devis signé grâce aux relances ou aux appels manqués sur cette période pour l\'instant.'}</div>
<ul>${li(true, `<b>${U.euros(st.caApresRelance) || '0 €'}</b> signés après une relance (${st.signesApresRelance} devis)`)}${li(true, `<b>${U.euros(st.caAppels) || '0 €'}</b> signés par des clients qui avaient appelé sans réponse (${st.signesAppels} devis)`)}
${li(true, `<b>${U.euros(st.montantRelance) || '0 €'}</b> de devis relancés pour vous (${st.devisRelances} devis, ${st.relances} messages)`)}${li(st.enJeuMontant > 0, `<b>${U.euros(st.enJeuMontant)}</b> de devis toujours en jeu (${st.enJeu} en attente de réponse)`)}</ul></div>`;
  }
  r.get('/rapport', (req, res) => {
    // Démo : en début de mois, on ouvre le bilan du mois précédent, déjà bien rempli.
    const demoDefault = req.account.is_demo && U.parisParts(new Date()).d < 15 ? E.prevMonth(E.currentMonth()) : E.currentMonth();
    const ym = /^\d{4}-\d{2}$/.test(req.query.mois || '') ? req.query.mois : demoDefault;
    const [f, t] = E.monthRange(ym);
    const st = E.stats(db, req.account.id, f, t);
    const signed = db.prepare(`SELECT * FROM leads WHERE account_id=? AND status IN ('accepte','termine') AND decided_at>=? AND decided_at<? ORDER BY decided_at`).all(req.account.id, U.iso(f), U.iso(t));
    const months = []; let m = E.currentMonth(); for (let i = 0; i < 12; i++) { months.push(m); m = E.prevMonth(m); }
    const line = (l, v) => `<tr><td>${l}</td><td class="right"><b>${v}</b></td></tr>`;
    res.send(appLayout(req, 'Bilan', `<div class="row"><h1 style="flex:3">Bilan de ${E.monthLabel(ym)}</h1><form class="noprint row" style="flex:2"><select name="mois" onchange="this.form.submit()">${months.map((x) => `<option value="${x}" ${x === ym ? 'selected' : ''}>${E.monthLabel(x)}</option>`).join('')}</select><button type="button" class="btn sec" onclick="print()" style="flex:0 0 auto">Imprimer / PDF</button></form></div>
<p class="muted">${U.esc(req.account.company_name)}</p>
${gainBlock(req.account, st)}
<div class="strip"><div class="k"><div class="lab">Devis signés</div><div class="val">${st.signes}</div></div><div class="k"><div class="lab">Chiffre d'affaires signé</div><div class="val">${U.euros(st.ca) || '0 €'}</div></div>
<div class="k"><div class="lab">Signé après une relance automatique</div><div class="val">${U.euros(st.caApresRelance) || '0 €'}</div></div><div class="k"><div class="lab">Taux de signature</div><div class="val">${st.taux} %</div></div></div>
<h2>Détail</h2><table style="max-width:640px">${line('Nouvelles demandes reçues', st.demandes)}${line('Appels manqués traités par SMS', st.appels)}${line('… dont devenus une vraie demande', st.appelsSuivis)}${line('Clients rappelés après une relance', st.appelsRelance)}${line('Montant des devis relancés', U.euros(st.montantRelance) || '0 €')}${line('Devis envoyés', st.devis)}${line('Devis relancés automatiquement', st.devisRelances)}${line('Messages de relance envoyés', st.relances)}${line('Devis signés', st.signes)}${line('… dont signés après une relance', st.signesApresRelance)}${line("Demandes d'avis Google envoyées", st.avisDemandes)}${line('Clients ayant ouvert le lien Google', st.avisClics)}</table>
${signed.length ? `<h2>Chantiers signés</h2><table><tr><th>Client</th><th>Projet</th><th class="right">Montant</th><th>Date</th></tr>${signed.map((l) => `<tr><td>${fullName(l)}</td><td>${U.esc(l.work_type || '')}</td><td class="right">${U.euros(l.quote_amount)}</td><td>${U.frDate(l.decided_at, false)}</td></tr>`).join('')}</table>` : ''}
<p class="small muted noprint">Ce bilan est envoyé automatiquement par e-mail le 1er de chaque mois.</p>`, 'rapport'));
  });

  // ---------- Intégration : formulaire, site, appels manqués ----------
  r.get('/integration', (req, res) => {
    const a = req.account, B = E.BASE();
    res.send(appLayout(req, 'Intégration', `<h1>Formulaire, site & appels manqués</h1>
<div class="grid g2">
<div class="card"><h3>1. Formulaire de devis</h3><p>Lien direct (à mettre sur Facebook, Google Business, cartes de visite…) :</p><pre class="code">${B}/f/${a.slug}</pre><p class="small">En néerlandais : <code>${B}/f/${a.slug}?lang=nl</code>. Le formulaire s'affiche aussi tout seul en néerlandais si le téléphone du client est réglé en néerlandais.</p><a class="btn sm sec" target="_blank" href="/f/${a.slug}">Voir le formulaire</a>
<p>Pour l'intégrer à un site existant (WordPress, Wix…), copiez ce code :</p><pre class="code">${U.esc(`<iframe src="${B}/f/${a.slug}?embed=1" style="width:100%;min-height:980px;border:0" title="Demande de devis"></iframe>`)}</pre></div>
<div class="card"><h3>2. Mini-site vitrine</h3><p>Site prêt à l'emploi avec le formulaire intégré :</p><pre class="code">${B}/s/${a.slug}</pre><a class="btn sm sec" target="_blank" href="/s/${a.slug}">Voir le site</a>
<p class="small muted">Textes, prestations, couleur et zone d'intervention se modifient dans Réglages. Pour un nom de domaine à lui (ex. dupont-chauffage.fr), faites une redirection vers ce lien.</p></div>
<div class="card" id="appels"><h3>3. SMS automatique après un appel manqué</h3>
${(() => { const h = E.missedCallHealth(db, a); const ls = h.lastSms; return `<p><span class="health ${h.level}">${{ ok: 'Opérationnel', warn: 'À vérifier', err: 'Problème', off: 'Désactivé' }[h.level]}</span> <span class="small">${U.esc(h.text)}</span></p>
<p class="small muted">Dernier appel manqué reçu : ${h.lastCall ? when(h.lastCall) : 'aucun'}${ls ? ` · dernier SMS : ${mbadge(ls.status)} ${when(ls.sent_at || ls.scheduled_at)}${ls.status === 'echec' && ls.error ? ` (${U.esc(ls.error.slice(0, 80))})` : ''}` : ''}. Si un SMS ne part pas, Ouvrago réessaie 2 fois puis vous prévient tout de suite pour que vous rappeliez le client.</p>`; })()}
<p><b>Option A (Twilio, la plus simple côté artisan) :</b> achetez un numéro Twilio, réglez son « A call comes in » sur ce webhook (POST), puis l'artisan active le renvoi d'appel « si non-réponse » vers ce numéro (code **61*numéro# sur son mobile).</p><pre class="code">${B}/webhooks/twilio/voix/${a.webhook_token}</pre>
<p><b>Option B (standard téléphonique, Make, Zapier, appli d'appels) :</b> appelez cette adresse avec le numéro de l'appelant :</p><pre class="code">${B}/webhooks/appel-manque/${a.webhook_token}?from=${U.C(a).mobileExample.replace(/ /g, '')}</pre>
<p>Page de prise de RDV envoyée par SMS : <a href="/rdv/${a.slug}" target="_blank">${B}/rdv/${a.slug}</a>${a.booking_url ? ' (redirige vers votre agenda en ligne)' : ''}</p>
<form method="post" action="/app/integration/test-appel" class="row"><input name="from" placeholder="Numéro mobile de test, ex. ${U.C(a).mobileExample}"><div style="flex:0 0 auto"><button class="btn sm">Simuler un appel manqué</button></div></form></div>
${require('../inbound').enabled() ? `<div class="card"><h3>5. Devis envoyés par e-mail</h3><p>Mettez cette adresse en copie cachée de vos devis, ou transférez-les-lui : Ouvrago les relance sans ressaisie.</p><pre class="code">${U.esc(require('../inbound').addressOf(db, a))}</pre></div>` : ''}
${a.is_admin ? `<div class="card"><h3>4. Réponse STOP aux SMS</h3><p>Dans Brevo (ou Twilio), configurez l'URL des SMS entrants sur :</p><pre class="code">${B}/webhooks/sms-entrant${process.env.INBOUND_KEY ? '?key=' + U.esc(process.env.INBOUND_KEY) : ''}</pre><p class="small muted">Un client qui répond STOP ne reçoit plus aucun SMS, chez aucun de vos artisans.</p></div>` : ''}
</div>`, 'integration'));
  });
  r.post('/integration/test-appel', async (req, res) => {
    const out = E.missedCall(db, req.account, req.body.from);
    await E.processDue(db).catch(() => {});
    if (!out.ok) return res.redirect('/app/integration?err=' + encodeURIComponent(`Test impossible : ${out.reason}`));
    back(res, out.leadId ? `/app/demandes/${out.leadId}` : '/app/integration', out.skipped ? `SMS non renvoyé : ${out.skipped}.` : 'Appel manqué simulé : voici la fiche créée et le SMS envoyé.');
  });

  // ---------- Appli installable & notifications ----------
  const push = require('../push');
  r.get('/appli', (req, res) => {
    const n = push.count(db, req.account.id);
    const share = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M7 11H5v10h14V11h-2"/></svg>';
    res.send(appLayout(req, 'Appli & notifications', `${pageHead('Appli & notifications', `${U.esc(APP_NAME())} s'installe sur le téléphone comme une vraie application, sans passer par l'App Store ni Google Play.`)}
<div class="grid g2"><div class="card" id="pwa"><h3>${icon('bell')}Être prévenu tout de suite</h3>
<p>Une notification sur ce téléphone à chaque nouvelle demande, appel manqué, rendez-vous réservé, devis ouvert ou accepté par le client.</p>
<p id="pwa-status" class="small muted">Vérification…</p>
<p class="row"><button class="btn" id="pwa-on" style="flex:0 0 auto">Activer les notifications</button><button class="btn sec" id="pwa-test" style="display:none;flex:0 0 auto">Envoyer un test</button><button class="btn sm grey" id="pwa-off" style="display:none;flex:0 0 auto">Désactiver sur cet appareil</button></p>
<p class="small muted">${n ? `${n} appareil${n > 1 ? 's reçoivent' : ' reçoit'} déjà vos notifications.` : 'Aucun appareil ne reçoit encore vos notifications.'} À faire sur chaque téléphone ou ordinateur où vous voulez être prévenu.</p></div>
<div class="card"><h3>${icon('phone')}Installer ${U.esc(APP_NAME())} sur l'écran d'accueil</h3>
<p id="pwa-installed" class="banner info" style="display:none">C'est fait : vous utilisez l'appli installée.</p>
<p><button class="btn" id="pwa-install" style="display:none">Installer l'appli</button></p>
<p><b>iPhone (Safari)</b></p>
<ol class="steps"><li>Ouvrez <b>${U.esc(E.BASE().replace(/^https?:\/\//, ''))}</b> dans Safari et connectez-vous.</li><li>Touchez ${share} <b>Partager</b>, puis <b>Sur l'écran d'accueil</b> et <b>Ajouter</b>.</li><li>Ouvrez ${U.esc(APP_NAME())} depuis l'icône, revenez sur cette page et touchez <b>Activer les notifications</b>.</li></ol>
<p id="pwa-ios" class="small muted" style="display:none">Sur iPhone, les notifications ne marchent que dans l'appli installée (iOS 16.4 ou plus récent). Il faudra vous connecter une fois dans l'appli.</p>
<p><b>Android (Chrome)</b></p>
<ol class="steps"><li>Touchez le menu ⋮ en haut à droite.</li><li>Choisissez <b>Installer l'application</b> (ou <b>Ajouter à l'écran d'accueil</b>).</li><li>Ouvrez ${U.esc(APP_NAME())} depuis l'icône et activez les notifications.</li></ol>
<p class="small muted">L'appli s'ouvre sur votre tableau de bord, en plein écran. Vous restez connecté tant que vous l'ouvrez au moins une fois par mois. Les mises à jour se font toutes seules.</p></div></div>`, 'appli'));
  });
  r.get('/push/cle', (req, res) => res.type('text/plain').send(push.publicKey(db)));
  r.post('/push/abonner', (req, res) => res.json({ ok: push.subscribe(db, req.account.id, req.body) }));
  r.post('/push/desabonner', (req, res) => { push.unsubscribe(db, req.account.id, req.body && req.body.endpoint); res.json({ ok: true }); });
  r.post('/push/test', async (req, res) => res.json({ ok: true, sent: await push.notify(db, req.account, { title: `${APP_NAME()} : notifications activées`, body: 'Tout fonctionne. Vous serez prévenu ici à chaque nouvelle demande.', tag: 'test', url: '/app' }) }));

  // ---------- Abonnement (Stripe) ----------
  r.get('/abonnement', (req, res) => {
    const a = req.account, B = require('../billing'), p = B.PLANS[a.plan] || B.PLANS.complet;
    const st = { actif: '✅ Actif', impaye: '⚠ Dernier paiement refusé : mettez à jour votre carte', resilie: 'Résilié', manuel: '✅ Actif' }[a.billing_status] || a.billing_status;
    const pr = B.prices(a);
    // Compte activé à la main (avant le branchement de Stripe) : l'artisan peut passer au paiement par carte.
    const canStart = B.enabled() && !a.stripe_subscription_id && !a.is_demo;
    res.send(appLayout(req, 'Abonnement', `<h1>Abonnement</h1><div class="card" style="max-width:560px"><p>Formule <b>${p.name}</b> · ${pr.monthly} €/mois</p><p>${U.esc(st)}</p>
${canStart ? `<form method="post" action="/app/abonnement/activer"><button class="btn">Activer le paiement mensuel</button></form><p class="small muted">${B.trialDays(a) ? `${B.trialDays(a)} jours offerts, puis ` : ''}${pr.monthly} €/mois${pr.setup ? ` + ${pr.setup} € de mise en place (une fois)` : ''}. Paiement sécurisé par Stripe, résiliable chaque mois.</p>`
    : a.stripe_customer_id && B.enabled() ? '<form method="post" action="/app/abonnement/portail"><button class="btn">Gérer ma carte, mes factures ou résilier</button></form>' : '<p class="muted small">Contactez-nous pour toute question sur votre abonnement.</p>'}</div>`, 'abonnement'));
  });
  r.post('/abonnement/activer', async (req, res, next) => {
    try {
      const B = require('../billing');
      if (!B.enabled() || req.account.stripe_subscription_id || req.account.is_demo || req.adminId) return res.redirect('/app/abonnement');
      res.redirect(303, await B.checkoutUrl(db, req.account));
    } catch (e) { next(e); }
  });
  r.post('/abonnement/portail', async (req, res, next) => {
    try {
      const B = require('../billing');
      if (!req.account.stripe_customer_id || !B.enabled()) return res.redirect('/app/abonnement');
      res.redirect(303, await B.portalUrl(req.account));
    } catch (e) { next(e); }
  });

  // ---------- Réglages ----------
  r.get('/reglages', (req, res) => {
    const a = req.account, s = E.settingsOf(a);
    const v = (k) => U.esc(a[k] || '');
    const chk = (name, on, label) => `<label class="chk"><input type="checkbox" name="${name}" value="1" ${on ? 'checked' : ''}> ${label}</label>`;
    const T = DEFAULT_SETTINGS.templates;
    const tpl = (k, label) => `<label>${label}</label>${k.endsWith('_subject') ? `<input name="tpl_${k}" value="${U.esc(s.templates[k])}">` : `<textarea name="tpl_${k}" rows="${k.endsWith('_sms') ? 3 : 6}">${U.esc(s.templates[k])}</textarea>`}`;
    res.send(appLayout(req, 'Réglages', `<h1>Réglages</h1><form method="post" action="/app/reglages">
<div class="grid g2"><div class="card"><h3>Entreprise</h3>
<div class="row"><div><label>Nom de l'entreprise</label><input name="company_name" value="${v('company_name')}" required></div><div><label>Votre nom (signature)</label><input name="owner_name" value="${v('owner_name')}"></div></div>
<div class="row"><div><label>Téléphone (mobile pour les alertes SMS)</label><input name="phone" value="${U.esc(U.displayPhone(a.phone))}"></div><div><label>E-mail (reçoit les alertes)</label><input name="email" type="email" value="${v('email')}" required></div></div>
<label>Métier principal</label><select name="trade">${TR.tradeOptions(a.trade)}</select>
<details ${TR.extraKeys(a).length ? 'open' : ''} style="margin:8px 0"><summary class="small">Vous faites aussi d'autres métiers ? (jusqu'à ${TR.MAX_EXTRA})</summary><input type="hidden" name="trades_extra_sent" value="1">
<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:4px;margin-top:6px">${Object.entries(TR.TRADES).sort((x, y) => x[1].label.localeCompare(y[1].label, 'fr')).map(([k, t]) => `<label class="chk small" style="margin:0"><input type="checkbox" name="trades_extra" value="${k}" ${TR.extraKeys(a).includes(k) ? 'checked' : ''}> ${U.esc(t.label)}</label>`).join('')}</div>
<p class="small muted">Leurs prestations s'ajoutent au formulaire et au mini-site.</p></details>
<p class="small muted">Le métier choisit les types de travaux du formulaire, les textes du mini-site et le délai du rappel d'entretien.</p>
<label>Choix proposés au client dans le formulaire (un par ligne, facultatif)</label><textarea name="work_types" rows="4" placeholder="${U.esc(TR.allTrades(a).flatMap((t) => t.work).map(([w]) => w).join('\n'))}">${U.esc(s.work_types || '')}</textarea>
<p class="small muted">Laissez vide pour garder ceux de vos métiers (liste en gris). Remplissez seulement pour utiliser vos propres mots.</p>
${CH.enabled(a) ? `<label>N° d'agrément technicien (imprimé sur les attestations d'entretien)</label><input name="agrement" value="${v('agrement')}">` : ''}
<div class="row"><div><label>Nom d'expéditeur SMS (11 caractères, sans espace)</label><input name="sms_sender" maxlength="11" value="${v('sms_sender')}"></div><div><label>Couleur</label><input name="primary_color" type="color" value="${v('primary_color') || '#2b54d4'}"></div></div>
<span id="avis"></span><label>Lien pour laisser un avis Google</label><input name="google_review_url" type="url" value="${v('google_review_url')}" placeholder="https://g.page/r/…/review">
<p class="small muted">Pour le trouver : cherchez le nom de votre entreprise sur Google (connecté à votre compte), cliquez sur « Demander des avis » puis copiez le lien. Il ressemble à https://g.page/r/…/review.${a.google_review_url ? ` <a href="${v('google_review_url')}" target="_blank" rel="noopener">Tester mon lien</a>` : ''}</p>
<label>Agenda en ligne (facultatif : Calendly, Google Agenda…)</label><input name="booking_url" value="${v('booking_url')}" placeholder="Laisser vide pour utiliser la page de RDV intégrée">
</div><div class="card"><h3>Mini-site</h3>
<label>Adresse de votre mini-site et de votre formulaire</label><div class="row" style="align-items:center;gap:6px"><span class="small muted" style="flex:0 0 auto">${U.esc(E.BASE().replace(/^https?:\/\//, ''))}/s/</span><div><input name="slug" value="${U.esc(a.slug)}" maxlength="40" pattern="[a-z0-9-]{3,40}" data-slugcheck autocomplete="off" ${a.is_demo ? 'disabled' : ''}></div></div>
<p class="small muted" id="slug-msg">Lettres minuscules, chiffres et tirets. <a href="/s/${U.esc(a.slug)}" target="_blank" rel="noopener">Voir mon mini-site</a>. Si vous la changez, l'ancienne adresse ne marchera plus.</p>
<div class="row"><div><label>Ville principale</label><input name="city" value="${v('city')}"></div><div><label>${U.C(a).bizLabel}</label><input name="siret" value="${v('siret')}"></div></div>
<label>Pays</label><select name="country">${Object.entries(U.COUNTRIES).map(([k, c]) => `<option value="${k}" ${U.countryOf(a) === k ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
<label>Adresse</label><input name="address" value="${v('address')}"><label>Zone d'intervention</label><input name="zone" value="${v('zone')}" placeholder="Bruxelles et les 19 communes">
<label>Présentation</label><textarea name="about">${v('about')}</textarea><label>Prestations (une par ligne)</label><textarea name="services">${v('services')}</textarea></div></div>
<div class="grid g2" style="margin-top:14px"><div class="card"><h3>Automatisations</h3>
${chk('rel_enabled', s.relances.enabled, '<b>Relances de devis</b>')}
<div class="row"><div><label>Relance 1 (jours)</label><input name="rel_d1" type="number" min="1" value="${s.relances.days[0] ?? 2}"></div><div><label>Relance 2</label><input name="rel_d2" type="number" min="1" value="${s.relances.days[1] ?? 7}"></div><div><label>Relance 3</label><input name="rel_d3" type="number" min="1" value="${s.relances.days[2] ?? 14}"></div></div>
<div class="row">${chk('rel_sms', s.relances.sms, 'par SMS')}${chk('rel_email', s.relances.email, 'par e-mail')}</div>
${chk('rel_appel', s.relances.appel !== false, "<b>Relance en deux temps</b> : me proposer d'appeler le client s'il n'a pas répondu")}
<div class="row"><div><label>Proposer l'appel après (jours sans réponse)</label><input name="rel_appel_j" type="number" min="1" max="30" value="${s.relances.appel_jours || 4}"></div><div></div></div>
<p class="small muted">Le devis apparaît alors dans « À appeler aujourd'hui » (tableau de bord et alerte du matin). Il y apparaît aussi tout de suite si le client demande à être rappelé ou ouvre le devis plusieurs fois.</p><hr>
${chk('avis_enabled', s.avis.enabled, "<b>Demandes d'avis Google</b> après « Chantier terminé »")}
<div class="row"><div><label>Envoyer après (heures)</label><input name="avis_delay" type="number" min="0" value="${s.avis.delay_hours}"></div><div><label>Rappel après (jours, 0 = aucun)</label><input name="avis_rem" type="number" min="0" value="${s.avis.reminder_days}"></div></div>
<div class="row">${chk('avis_email', s.avis.email, 'par e-mail')}${chk('avis_sms', s.avis.sms, 'par SMS aussi')}</div>
<p class="small muted"><b>Conforme aux règles de Google :</b> la même demande part à tous vos clients, sans filtre (« si vous êtes satisfait ») ni contrepartie, pour ne faire courir aucun risque à votre fiche. <a href="/app/avis-anciens-clients">Demander un avis à vos anciens clients</a>.</p>
<p class="small muted">Une seule demande par client et par an. Si un SMS ne peut pas partir, la demande part par e-mail. Le rappel part par e-mail quand le client en a un.${a.google_review_url && a.email ? ' <button class="btn sm sec" type="submit" form="avis-test" style="margin-left:4px">M\'envoyer un exemple</button>' : ''}</p><hr>
${chk('ent_enabled', s.entretien.enabled, "<b>Rappel d'entretien</b> après « Chantier terminé », puis chaque année")}
<div class="row"><div><label>Envoyer après (mois)</label><input name="ent_months" type="number" min="1" max="60" value="${s.entretien.months}"></div><div></div></div>
<div class="row">${chk('ent_sms', s.entretien.sms, 'par SMS')}${chk('ent_email', s.entretien.email, 'par e-mail')}</div><hr>
<span id="visites"></span>${chk('vis_enabled', s.visites.enabled, '<b>Réservation de visite</b> : le client choisit un créneau libre dans le formulaire')}
<label>Jours de visite</label><div class="row">${['lun', 'mar', 'mer', 'jeu', 'ven', 'sam'].map((d) => chk(`vis_day_${d}`, s.visites.days.includes(d), V.DAY_LABELS[d])).join('')}</div>
<div class="row"><div><label>Créneaux</label><input name="vis_slots" value="${U.esc(s.visites.slots)}" placeholder="8h-10h, 10h-12h, 13h-15h, 15h-17h"></div><div style="flex:0 0 140px"><label>Visites par créneau</label><input name="vis_per" type="number" min="1" max="5" value="${s.visites.per_slot}"></div></div>
<div class="row"><div><label>Délai minimum (heures)</label><input name="vis_min" type="number" min="0" max="168" value="${s.visites.min_hours}"></div><div><label>Réservable sur (jours)</label><input name="vis_horizon" type="number" min="1" max="60" value="${s.visites.horizon_days}"></div></div>
<div class="row"><div><label>Congés : fermé du</label><input name="vis_cf" type="date" value="${U.esc(s.visites.closed_from)}"></div><div><label>au</label><input name="vis_ct" type="date" value="${U.esc(s.visites.closed_to)}"></div></div><hr>
${chk('appel_enabled', s.appel.enabled, '<b>SMS automatique après un appel manqué</b>')}
${chk('conf_enabled', s.confirmation.enabled, '<b>Accusé de réception</b> au client après une demande')}<hr>
<h3>Alertes pour vous</h3><div class="row">${chk('notif_email', s.notif.email, 'par e-mail')}${chk('notif_sms', s.notif.sms, 'par SMS')}</div>${chk('rapport', s.rapport.enabled, 'Bilan mensuel par e-mail')}
<div class="row"><div><label>Envois clients à partir de (h)</label><input name="win_start" type="number" min="8" max="20" value="${s.window.start}"></div><div><label>jusqu'à (h)</label><input name="win_end" type="number" min="9" max="20" value="${s.window.end}"></div></div>
<label>Mention ajoutée aux SMS de relance et d'avis (laisser vide avec Brevo, qui ajoute « STOP au 3xxxx » automatiquement)</label><input name="sms_footer" value="${U.esc(s.sms_footer)}"></div>
<div class="card"><h3>Textes des messages</h3><p class="small muted">Variables : {prenom} {nom} {entreprise} {artisan} {tel} {travaux} {ref} {montant} {lien} (réponse au devis) {lien_avis} {lien_rdv}</p>
${Object.keys(T).filter((k) => k !== 'appel_vocal').map((k) => tpl(k, k.replace(/_/g, ' '))).join('')}${tpl('appel_vocal', 'message vocal (Twilio)')}
<details style="margin-top:12px"><summary><b>🇧🇪 Textes en néerlandais</b> (clients qui remplissent le formulaire en NL)</summary>
${Object.keys(DEFAULT_SETTINGS.templates_nl).map((k) => `<label>${k.replace(/_/g, ' ')} (NL)</label>${k.endsWith('_subject') ? `<input name="tplnl_${k}" value="${U.esc(s.templates_nl[k])}">` : `<textarea name="tplnl_${k}" rows="${k.endsWith('_sms') ? 3 : 6}">${U.esc(s.templates_nl[k])}</textarea>`}`).join('')}</details></div></div>
<p><button class="btn">Enregistrer les réglages</button></p></form>
<form id="avis-test" method="post" action="/app/reglages/avis-test"></form>
<div class="card" style="max-width:480px;margin-top:14px"><h3>Mot de passe</h3><form method="post" action="/app/mot-de-passe"><label>Mot de passe actuel</label><input type="password" name="current" required autocomplete="current-password"><label>Nouveau mot de passe (10 caractères minimum)</label><input type="password" name="password" minlength="10" required autocomplete="new-password"><p class="small muted">Vos autres appareils seront déconnectés.</p><p><button class="btn sec">Changer</button></p></form></div>`, 'reglages'));
  });
  r.post('/reglages', (req, res) => {
    const a = req.account, b = req.body, s = E.settingsOf(a);
    const n = (x, d) => (Number.isFinite(+x) && x !== '' ? +x : d);
    s.relances = { enabled: !!b.rel_enabled, days: [n(b.rel_d1, 2), n(b.rel_d2, 7), n(b.rel_d3, 14)].filter((d) => d > 0), sms: !!b.rel_sms, email: !!b.rel_email,
      appel: b.rel_appel_j === undefined ? s.relances.appel !== false : !!b.rel_appel, appel_jours: Math.min(30, Math.max(1, n(b.rel_appel_j, s.relances.appel_jours || 4))) };
    // Demande d'avis : Google interdit de ne viser que les clients satisfaits ou d'offrir une contrepartie.
    for (const [k, label] of [['tpl_avis_sms', 'SMS'], ['tpl_avis_email', 'e-mail'], ['tpl_avis_relance_sms', 'rappel SMS'], ['tplnl_avis_sms', 'SMS NL'], ['tplnl_avis_email', 'e-mail NL'], ['tplnl_avis_relance_sms', 'rappel SMS NL']]) {
      const why = b[k] !== undefined && reviewTextIssue(b[k]);
      if (why) return res.redirect('/app/reglages?err=' + encodeURIComponent(`Texte de demande d'avis (${label}) refusé : ${why}. Google l'interdit et peut supprimer vos avis ou restreindre votre fiche. Demandez un avis à tous vos clients, sans condition ni contrepartie.`) + '#avis');
    }
    s.avis = { enabled: !!b.avis_enabled, delay_hours: n(b.avis_delay, 3), reminder_days: n(b.avis_rem, 4), sms: !!b.avis_sms, email: !!b.avis_email };
    s.appel = { enabled: !!b.appel_enabled };
    const ymd = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(x || '') ? x : '');
    const slots = V.parseSlots(b.vis_slots);
    s.visites = { enabled: !!b.vis_enabled, days: ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam'].filter((d) => b[`vis_day_${d}`]), slots: slots.length ? V.slotsText(slots) : s.visites.slots,
      per_slot: Math.min(5, Math.max(1, n(b.vis_per, 1))), min_hours: Math.min(168, Math.max(0, n(b.vis_min, 18))), horizon_days: Math.min(60, Math.max(1, n(b.vis_horizon, 14))), closed_from: ymd(b.vis_cf), closed_to: ymd(b.vis_ct) };
    s.entretien = { enabled: !!b.ent_enabled, months: Math.min(60, Math.max(1, n(b.ent_months, 12))), sms: !!b.ent_sms, email: !!b.ent_email };
    s.confirmation = { ...s.confirmation, enabled: !!b.conf_enabled };
    s.notif = { email: !!b.notif_email, sms: !!b.notif_sms };
    s.rapport = { enabled: !!b.rapport };
    s.window = { start: Math.min(20, Math.max(8, n(b.win_start, 9))), end: Math.min(20, Math.max(9, n(b.win_end, 19))) };
    s.sms_footer = String(b.sms_footer ?? s.sms_footer);
    if (b.work_types !== undefined) s.work_types = String(b.work_types).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30).map((x) => x.slice(0, 80)).join('\n');
    for (const k of Object.keys(DEFAULT_SETTINGS.templates)) if (b[`tpl_${k}`] !== undefined) s.templates[k] = String(b[`tpl_${k}`]);
    for (const k of Object.keys(DEFAULT_SETTINGS.templates_nl)) if (b[`tplnl_${k}`] !== undefined) s.templates_nl[k] = String(b[`tplnl_${k}`]);
    const email = String(b.email || a.email).trim().toLowerCase();
    let slug = a.slug;
    if (b.slug !== undefined && !a.is_demo && String(b.slug).trim() !== a.slug) {
      const chk = slugCheck(b.slug, a.id);
      if (!chk.ok) return res.redirect('/app/reglages?err=' + encodeURIComponent(chk.msg));
      slug = chk.slug;
    }
    const reviewUrl = (b.google_review_url || '').trim();
    if (reviewUrl && !/^https:\/\/[^\s]+\.[^\s]+$/i.test(reviewUrl)) return res.redirect('/app/reglages?err=' + encodeURIComponent("Le lien d'avis Google doit commencer par https:// (copiez-le depuis « Demander des avis » sur Google)."));
    const bookingUrl = (b.booking_url || '').trim();
    if (bookingUrl && !/^https:\/\/[^\s<>"']+\.[^\s<>"']+$/i.test(bookingUrl)) return res.redirect('/app/reglages?err=' + encodeURIComponent("Le lien de votre agenda en ligne doit commencer par https://"));
    const country = U.COUNTRIES[b.country] ? b.country : U.countryOf(a);
    if (db.prepare('SELECT 1 FROM accounts WHERE email=? AND id<>?').get(email, a.id)) return res.redirect('/app/reglages?err=' + encodeURIComponent('Cet e-mail est déjà utilisé par un autre compte.'));
    db.prepare(`UPDATE accounts SET company_name=?, owner_name=?, phone=?, email=?, sms_sender=?, primary_color=?, google_review_url=?, booking_url=?, city=?, siret=?, address=?, zone=?, about=?, services=?, settings=?, country=?, trade=?, agrement=? WHERE id=?`)
      .run(b.company_name || a.company_name, b.owner_name || '', U.normalizePhone(b.phone, country), email, (b.sms_sender || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 11), /^#[0-9a-f]{6}$/i.test(b.primary_color) ? b.primary_color : a.primary_color,
        reviewUrl, bookingUrl, b.city || '', b.siret || '', b.address || '', b.zone || '', b.about || '', b.services || '', JSON.stringify(s), country, TR.tradeKey(b.trade || a.trade), b.agrement !== undefined ? String(b.agrement).trim().slice(0, 40) : a.agrement || null, a.id);
    if (b.trades_extra_sent) db.prepare('UPDATE accounts SET trades_extra=? WHERE id=?').run(TR.cleanExtra(b.trades_extra, TR.tradeKey(b.trade || a.trade)), a.id);
    if (slug !== a.slug) { db.prepare('UPDATE accounts SET slug=? WHERE id=?').run(slug, a.id); E.logEvent(db, a.id, null, 'reglages', `Adresse du mini-site : ${a.slug} → ${slug}`); }
    back(res, '/app/reglages', slug !== a.slug ? `Réglages enregistrés. Votre mini-site est maintenant à l'adresse ${E.BASE()}/s/${slug}` : 'Réglages enregistrés.');
  });
  // Adresse du mini-site : libre ou déjà prise ? (vérifiée pendant la saisie dans Réglages)
  const RESERVED = new Set(['admin', 'app', 'demo', 'api', 'www', 'ouvrago', 'inscription', 'connexion', 'aide', 'support', 'contact', 'test']);
  function slugCheck(raw, accountId) {
    const slug = U.slugify(raw);
    if (slug.length < 3 || slug === 'artisan') return { ok: false, slug, msg: 'Adresse trop courte : 3 caractères minimum.' };
    if (RESERVED.has(slug)) return { ok: false, slug, msg: `« ${slug} » est réservé, choisissez-en une autre.` };
    if (db.prepare('SELECT 1 FROM accounts WHERE slug=? AND id<>?').get(slug, accountId)) return { ok: false, slug, msg: `« ${slug} » est déjà prise. Essayez par exemple ${slug}-bruxelles.` };
    return { ok: true, slug, msg: `« ${slug} » est disponible.` };
  }
  r.get('/adresse-dispo', (req, res) => { const c = slugCheck(req.query.v, req.account.id); res.json(c.slug === req.account.slug ? { ok: true, slug: c.slug, msg: "C'est votre adresse actuelle." } : c); });
  // Exemple de demande d'avis envoyé à l'artisan lui-même (pour voir ce que reçoit le client).
  r.post('/reglages/avis-test', (req, res) => {
    const a = req.account;
    if (!a.google_review_url || !a.email) return res.redirect('/app/reglages?err=' + encodeURIComponent("Ajoutez d'abord votre lien d'avis Google et votre e-mail."));
    const sample = { first_name: (a.owner_name || '').split(' ')[0], email: a.email, work_type: '', token: null };
    const id = E.schedule(db, a, sample, 'avis', 'email', new Date(), { respectWindow: false });
    if (id) E.processDue(db).catch(() => {});
    back(res, '/app/reglages', id ? `Exemple envoyé à ${a.email} (le bouton mène à votre page d'avis Google).` : "Impossible d'envoyer l'exemple à cette adresse.");
  });
  r.post('/mot-de-passe', (req, res) => {
    if (req.account.is_demo) return res.redirect('/app/reglages?err=' + encodeURIComponent('Pas de mot de passe sur un compte de démonstration.'));
    if (!U.checkPassword(String(req.body.current || ''), req.account.password_hash)) return res.redirect('/app/reglages?err=' + encodeURIComponent('Mot de passe actuel incorrect.'));
    const pw = String(req.body.password || '');
    if (pw.length < 10) return res.redirect('/app/reglages?err=' + encodeURIComponent('Le nouveau mot de passe doit faire au moins 10 caractères.'));
    if (pw.length > 200) return res.redirect('/app/reglages?err=' + encodeURIComponent('Mot de passe trop long (200 caractères maximum).'));
    db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(U.hashPassword(pw), req.account.id);
    // Les autres appareils (et un éventuel intrus) sont déconnectés ; celui-ci reste connecté.
    require('../auth').dropOtherSessions(db, req.account.id, req.sessionId);
    back(res, '/app/reglages', 'Mot de passe modifié. Vos autres appareils ont été déconnectés.');
  });

  // ---------- Export CSV (portabilité RGPD) ----------
  r.get('/export.csv', (req, res) => {
    const rows = db.prepare('SELECT * FROM leads WHERE account_id=? ORDER BY created_at').all(req.account.id);
    const cols = ['created_at', 'first_name', 'last_name', 'phone', 'email', 'address', 'postal_code', 'city', 'work_type', 'source', 'status', 'quote_ref', 'quote_amount', 'quote_sent_at', 'decided_at', 'completed_at', 'review_clicked_at', 'message', 'notes'];
    const cell = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="clients.csv"');
    res.send('﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => cell(r[c])).join(';'))].join('\n'));
  });

  return r;
};
