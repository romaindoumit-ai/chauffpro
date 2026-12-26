// Espace fondateur (vous, le prestataire) : vos clients artisans, leur suivi, leurs paiements, et ceux qui sont intéressés.
const express = require('express');
const U = require('../util');
const E = require('../engine');
const DL = require('../delivery');
const { appLayout, pageHead, icon, when } = require('../views');
const { createSession } = require('../auth');
const B = require('../billing');
const M = require('../accountmail');
const TR = require('../trades');
const F = require('../fondateur');
const DOM = require('../domaine');
const { fold } = require('../clients');

module.exports = (db) => {
  const r = express.Router();
  // ---------- Tableau de bord du propriétaire d'Ouvrago ----------
  const TZ = { timeZone: 'Europe/Brussels' };
  const todayYmd = () => new Date().toLocaleDateString('fr-CA', TZ);
  const ymdOf = (v) => (v ? (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Date(v).toLocaleDateString('fr-CA', TZ)) : '');
  const dateFr = (v) => (v ? new Date(`${ymdOf(v)}T12:00:00Z`).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const addMonthsYmd = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); const x = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(d, last)); return x.toISOString().slice(0, 10); };
  const eur = (cents) => U.euros(Math.round(cents || 0) / 100);
  const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const KINDS = { abonnement: 'Abonnement', mise_en_place: 'Mise en place', autre: 'Autre' };
  const METHODS = { virement: 'Virement', especes: 'Espèces', bancontact: 'Bancontact / Payconiq', stripe: 'Stripe (carte)', autre: 'Autre' };
  const clients = () => F.clients(db);
  const group = (a) => (a.active ? 'actifs' : F.isWaiting(a) ? 'attente' : 'suspendus');
  const statusBadge = (a) => (a.active ? '<span class="badge st-ok">Actif</span>' : a.billing_status === 'a_valider' ? '<span class="badge st-rappel">À valider</span>' : ['en_attente_paiement', 'en_attente'].includes(a.billing_status) ? '<span class="badge st-warn">Paiement en attente</span>' : a.billing_status === 'resilie' ? '<span class="badge st-mut">Résilié</span>' : '<span class="badge st-mut">Suspendu</span>')
    + (a.billing_status === 'impaye' ? ' <span class="badge st-err">Impayé</span>' : '');
  const special = (a) => { const p = B.PLANS[a.plan] || B.PLANS.complet; return Number(a.monthly_price) !== p.monthly || Number(a.setup_fee || 0) !== p.setup; };
  const STEP = { infos: 'Entreprise complétée', devis: 'Premier devis envoyé ou relancé', appli: 'Appli sur son téléphone' };
  const viaStripe = (a) => !!a.stripe_subscription_id;
  const paymentsOf = (id) => db.prepare('SELECT * FROM payments WHERE account_id=? ORDER BY paid_on DESC, id DESC').all(id);
  /** Clients payés à la main : jusqu'à quand l'abonnement est réglé (départ = activation, + 1 mois par mois payé). */
  function dueInfo(a, pays) {
    if (viaStripe(a) || !a.active) return null;
    const start = ymdOf(U.addDays(a.activated_at || a.created_at, B.trialDays(a))); // les jours offerts décalent le premier paiement
    const months = pays.filter((p) => p.kind === 'abonnement').reduce((s, p) => s + (p.months || 1), 0);
    const until = addMonthsYmd(start, months), today = todayYmd();
    return until <= today ? { late: true, until, days: daysBetween(until, today) } : { late: false, until };
  }
  const dueBadge = (d) => (!d ? '' : d.late ? `<span class="badge st-err">${d.days ? `En retard de ${d.days} j` : 'À payer aujourd\'hui'}</span>` : `<span class="badge st-ok">Payé jusqu'au ${dateFr(d.until)}</span>`);
  const seen = (iso) => { if (!iso) return '<span class="muted">Jamais connecté</span>'; const d = daysBetween(ymdOf(iso), todayYmd()); return d <= 0 ? "Aujourd'hui" : d === 1 ? 'Hier' : `Il y a ${d} j`; };
  const backTo = (req, fallback = '/admin') => { const b = String((req.body && req.body.back) || ''); return /^\/admin(\/clients|\/interesses|\/comptes\/\d+)?(\?[\w=&%-]*)?$/.test(b) ? b : fallback; };
  const withMsg = (url, k, msg) => `${url}${url.includes('?') ? '&' : '?'}${k}=${encodeURIComponent(msg)}`;

  // Mot de passe provisoire : jamais dans l'adresse de la page (historique, journaux), affiché une seule fois.
  const creds = new Map();
  const showCred = (res, email, pw) => {
    const id = U.token(12);
    creds.set(id, { email, pw, at: Date.now() });
    for (const [k, v] of creds) if (Date.now() - v.at > 600000) creds.delete(k);
    res.redirect(`/admin?identifiants=${id}`);
  };
  const takeCred = (id) => { const c = id && creds.get(String(id)); if (c) creds.delete(String(id)); return c && Date.now() - c.at < 600000 ? c : null; };

  // Boutons « Appeler » et « WhatsApp » vers un artisan.
  const waHref = (phone) => (phone && U.isMobile(phone) ? `https://wa.me/${phone.replace(/\D/g, '')}` : '');
  const contactBtns = (phone) => `${phone ? `<a class="btn sm sec" href="tel:${U.esc(phone)}">${icon('phone')}Appeler</a>` : ''}${waHref(phone) ? `<a class="btn sm sec" href="${waHref(phone)}" target="_blank" rel="noopener">${icon('msg')}WhatsApp</a>` : ''}`;
  const healthBadge = (h) => (h ? `<span class="badge ${h.cls}">${h.label}</span>` : '');
  /** Petite courbe d'activité : verte si les 4 dernières semaines font au moins aussi bien que les 4 d'avant, rouge sinon, grise sans activité. */
  function spark(w) {
    const sum = (l) => l.reduce((s, x) => s + x, 0), max = Math.max(...w, 1), recent = sum(w.slice(-4)), before = sum(w.slice(-8, -4));
    return `<svg class="spark${!sum(w) ? '' : recent >= before && recent ? ' up' : ' down'}" viewBox="0 0 110 30" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="${w.map((x, i) => `${i ? 'L' : 'M'}${i * 10} ${(28 - (x / max) * 26).toFixed(1)}`).join('')}"/></svg>`;
  }
  const HEALTH_ORDER = { appeler: 0, demarre: 1, bien: 2 };
  const CSS = `<style>.fd-list .who b,.fd-list .who small{white-space:normal}.fd-list li{flex-wrap:wrap}.fd-list .who{flex:1 1 220px}.fd-list .acts form{margin:0}.bars{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:6px;align-items:end;height:190px;margin-top:14px}.bar{display:flex;flex-direction:column;align-items:center;height:100%;min-width:0}.bs{flex:1;width:100%;max-width:34px;display:flex;flex-direction:column-reverse;justify-content:flex-start;background:var(--surface-2);border-radius:5px;overflow:hidden}.bs i{display:block;width:100%}.bv{font-size:10.5px;color:var(--mut);height:16px;white-space:nowrap;font-variant-numeric:tabular-nums}.bl{font-size:11px;color:var(--mut);margin-top:4px}i.lg{display:inline-block;width:9px;height:9px;border-radius:2px;margin:0 3px 0 8px}@media (max-width:640px){.fd-list li>.acts{width:100%}.bv{display:none}.bars{gap:3px;height:150px}table.clients tr:first-child{display:none}table.clients tr{display:block;padding:10px 0;border-bottom:1px solid var(--line-2)}table.clients td{display:block;border:0;padding:3px 14px}table.clients td>.acts{justify-content:flex-start!important;margin-top:6px}}</style>`;

  /** Une ligne « artisan intéressé » : son étape, comment le joindre, et la prochaine action. */
  function prospectRow(p, back, short) {
    const S = F.STAGES[p.stage], title = p.company || p.name;
    const create = new URLSearchParams({ entreprise: p.company, nom: p.name, tel: U.displayPhone(p.phone) || '', ville: p.city, metier: p.trade });
    const next = p.stage === 'rappeler' && p.callbackId ? `<form method="post" action="/admin/rappels/${p.callbackId}"><input type="hidden" name="back" value="${back}"><button class="btn sm">${icon('check')}Rappelé</button></form>`
      : p.accountId ? `<a class="btn sm${p.stage === 'inscrit' ? '' : ' sec'}" href="/admin/comptes/${p.accountId}">Voir sa fiche</a>` : `<a class="btn sm sec" href="/admin/clients?${U.esc(create.toString())}#ajouter">Créer son compte</a>`;
    const what = [p.company && p.name, F.tradeLabel(p.trade), p.city].filter(Boolean).join(' · ');
    const detail = [p.phone && U.displayPhone(p.phone), p.moment && `à appeler : ${p.moment.toLowerCase()}`, p.opens && `démo ouverte ${p.opens} fois`].filter(Boolean).join(' · ');
    return `<li><div class="who"><b>${U.esc(title)}</b><small>${U.esc(what)}</small>${short ? '' : `<small>${U.esc(detail)}</small>${p.note ? `<small>« ${U.esc(p.note)} »</small>` : ''}`}</div><span class="badge ${S.cls}">${S.label}</span><time>${when(p.at)}</time><div class="acts">${short && p.stage !== 'rappeler' ? '' : contactBtns(p.phone)}${next}</div></li>`;
  }

  // ---------- Accueil ----------
  r.get('/', (req, res) => {
    if (req.query.f) return res.redirect(`/admin/clients?f=${encodeURIComponent(req.query.f)}`); // ancienne adresse
    const today = todayYmd(), ym = today.slice(0, 7);
    const accounts = clients();
    const actifs = accounts.filter((a) => a.active);
    const mrr = actifs.reduce((s, a) => s + (a.monthly_price || 0), 0);
    const pay = db.prepare(`SELECT p.* FROM payments p JOIN accounts a ON a.id=p.account_id WHERE a.is_admin=0 AND COALESCE(a.is_demo,0)=0`).all();
    const payBy = new Map(); for (const p of pay) { if (!payBy.has(p.account_id)) payBy.set(p.account_id, []); payBy.get(p.account_id).push(p); }
    const total = pay.reduce((s, p) => s + p.amount_cents, 0);
    const thisMonth = pay.filter((p) => p.paid_on.startsWith(ym)).reduce((s, p) => s + p.amount_cents, 0);
    const signups = accounts.filter((a) => ymdOf(a.created_at).startsWith(ym)).length;
    const suspended = accounts.filter((a) => group(a) === 'suspendus').length;
    const late = actifs.map((a) => ({ a, d: dueInfo(a, payBy.get(a.id) || []) })).filter((x) => x.d && x.d.late);
    const states = actifs.map((a) => ({ a, h: F.health(db, a) })).sort((x, y) => HEALTH_ORDER[x.h.key] - HEALTH_ORDER[y.h.key]);
    const toCall = states.filter((x) => x.h.key === 'appeler').length;
    const prospects = F.prospects(db), waiting = prospects.filter((p) => F.STAGES[p.stage].rank < 2);
    // Revenus encaissés sur 12 mois
    const months = []; for (let i = 11; i >= 0; i--) { const d = new Date(`${ym}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - i); months.push(d.toISOString().slice(0, 7)); }
    const perMonth = months.map((m) => { const ps = pay.filter((p) => p.paid_on.startsWith(m)); return { m, sub: ps.filter((p) => p.kind !== 'mise_en_place').reduce((s, p) => s + p.amount_cents, 0), setup: ps.filter((p) => p.kind === 'mise_en_place').reduce((s, p) => s + p.amount_cents, 0) }; });
    const max = Math.max(1, ...perMonth.map((x) => x.sub + x.setup));
    const chart = `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap"><h2 style="margin:0">Argent encaissé, 12 derniers mois</h2><span class="small muted"><i class="lg" style="background:var(--up)"></i> Abonnements <i class="lg" style="background:var(--faint)"></i> Mises en place</span></div>
<div class="bars" role="img" aria-label="Encaissé par mois">${perMonth.map((x) => { const t = x.sub + x.setup; const [y, m] = x.m.split('-'); return `<div class="bar" title="${MONTHS[+m - 1]} ${y} : ${eur(t)}"><span class="bv">${t ? eur(t) : ''}</span><div class="bs"><i style="height:${(x.setup / max) * 100}%;background:var(--faint)"></i><i style="height:${(x.sub / max) * 100}%;background:var(--up)"></i></div><span class="bl">${MONTHS[+m - 1]}</span></div>`; }).join('')}</div></div>`;
    // Messages du mois et échecs
    const [mf, mt] = E.monthRange(E.currentMonth());
    const sent = db.prepare(`SELECT channel, COUNT(*) n FROM messages WHERE status IN ('envoye','simule') AND sent_at>=? AND sent_at<? AND kind<>'notif' AND account_id NOT IN (SELECT id FROM accounts WHERE is_demo<>0) GROUP BY channel`).all(U.iso(mf), U.iso(mt));
    const sms = sent.find((x) => x.channel === 'sms')?.n || 0, mails = sent.find((x) => x.channel === 'email')?.n || 0;
    const fails = db.prepare(`SELECT COUNT(*) n FROM messages WHERE status='echec' AND created_at>=?`).get(U.iso(U.addDays(new Date(), -7))).n;
    const todo = [
      ...accounts.filter((a) => a.cancel_requested_at && a.active).map((a) => `<li><b>${U.esc(a.company_name)}</b> a demandé à résilier : fin le ${dateFr(a.cancel_on)}. ${viaStripe(a) ? 'Stripe arrête l\'abonnement tout seul à cette date.' : 'Suspendez le compte après cette date.'} <a href="/admin/comptes/${a.id}">Voir</a></li>`),
      ...late.map(({ a, d }) => `<li><b>${U.esc(a.company_name)}</b> : abonnement à encaisser (${d.days ? `${d.days} j de retard` : "aujourd'hui"}, ${U.prix(a.monthly_price)} €). <a href="/admin/comptes/${a.id}#paiement">Enregistrer le paiement</a></li>`),
      ...actifs.filter((a) => a.domain_wish).map((a) => `<li><b>${U.esc(a.company_name)}</b> demande son mini-site sur ${U.esc(a.domain_wish)}. <a href="/admin/comptes/${a.id}#domaine">Voir</a></li>`),
      ...(fails ? [`<li>${fails} envoi(s) en échec ces 7 derniers jours : ouvrez les comptes concernés, onglet Messages › Échec.</li>`] : []),
    ];
    const cred = takeCred(req.query.identifiants);
    const pw = cred ? `<div class="flash">Identifiants à transmettre à l'artisan : <b>${U.esc(cred.email)}</b> / mot de passe <b>${U.esc(cred.pw)}</b> · connexion sur ${E.BASE()}/connexion<br><span class="small">Affiché une seule fois : notez-le maintenant. L'artisan pourra le changer dans Réglages.</span></div>` : '';
    const todayFr = new Date().toLocaleDateString('fr-BE', { ...TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const clientRows = states.slice(0, 8).map(({ a, h }) => `<li><a class="r" href="/admin/comptes/${a.id}"><span><b>${U.esc(a.company_name)}</b><small>${U.esc(h.why)}</small></span>${spark(F.weekly(db, a))}<span class="v"><b>${U.prix(a.monthly_price)} €</b><small class="${h.key}">${h.label}</small></span></a></li>`).join('');
    const curve = F.revenueSeries(db);
    const cell = (l, v) => `<div><small>${l}</small><b>${v}</b></div>`;
    const box = (title, href, lnk, body) => `<div class="card flush"><div class="ch"><h3>${title}</h3><a class="lnk" href="${href}">${lnk}</a></div>${body}</div>`;
    res.send(appLayout(req, 'Espace fondateur', `<div class="fd-hi"><div><h1>Bonjour patron</h1><p>${U.esc(todayFr.replace(/^./, (c) => c.toUpperCase()))}</p></div><div class="acts"><a class="btn sec" href="/admin/demos">${icon('eye')}Préparer une démo</a><a class="btn" href="/admin/clients#ajouter">${icon('plus')}Ajouter un artisan</a></div></div>${pw}
<div class="fd-desk"><section class="card fd-chart" aria-label="Revenu mensuel"><div class="hd"><div class="lab">Revenu mensuel</div><div class="now">${U.euros(mrr) || '0 €'}</div><div class="chg">${actifs.length ? '&nbsp;' : 'La courbe démarre avec votre premier client'}</div></div>
<div class="fd-plot" data-debut="${curve.start}" data-serie="${U.esc(JSON.stringify(curve.values))}"></div>
<div class="fd-rng" role="group" aria-label="Période">${[[30, '1 M'], [90, '3 M'], [365, '1 A'], [0, 'Tout']].map(([d, l]) => `<button type="button" data-j="${d}" aria-pressed="${d === 90}">${l}</button>`).join('')}</div></section>
<div class="card flush fd-pos"><div class="ch"><h3>Mes clients</h3><a class="lnk" href="/admin/clients">Tous mes clients</a></div>${clientRows ? `<ul class="rows">${clientRows}</ul><div class="cb small muted">La petite courbe montre l'activité des 12 dernières semaines : demandes, devis et réponses.</div>` : `<div class="cb muted">Aucun client actif pour l'instant. Dès qu'un artisan s'inscrit et que vous validez son compte, il apparaît ici avec son état : tout va bien, démarre, ou à appeler.</div>`}</div></div>
${todo.length ? `<div class="banner"><b>À faire</b><ul style="margin:6px 0 0;padding-left:18px">${todo.join('')}</ul></div>` : ''}
<div class="fd-cells">${cell('Clients actifs', actifs.length)}${cell('À appeler', toCall)}${cell('Encaissé ce mois-ci', eur(thisMonth) || '0 €')}${cell('Encaissé au total', eur(total) || '0 €')}${cell('Sur un an, au rythme actuel', U.euros(mrr * 12) || '0 €')}</div>
<div class="card flush"><div class="ch"><h3>Artisans intéressés</h3><a class="lnk" href="/admin/interesses">${waiting.length ? `${waiting.length} attend${waiting.length > 1 ? 'ent' : ''} votre réponse` : 'Voir tout'}</a></div>${prospects.length ? `<ul class="rows fd-list">${prospects.slice(0, 6).map((p) => prospectRow(p, '/admin', true)).join('')}</ul>` : `<div class="cb muted">Personne pour l'instant. Les demandes « Rappelez-moi », les inscriptions et vos démos arrivent ici.</div>`}</div>
<div style="margin-top:14px">${require('./visites').homeCard(db)}</div>
${total ? `<div style="margin-top:14px">${chart}</div>` : ''}
<div class="minis" style="margin-top:14px"><span><b>${signups}</b> inscription${signups > 1 ? 's' : ''} ce mois-ci</span><span><b>${suspended}</b> suspendu${suspended > 1 ? 's' : ''} ou résilié${suspended > 1 ? 's' : ''}</span><span><b>${mails}</b> e-mail${mails > 1 ? 's' : ''} et <b>${sms}</b> SMS envoyés pour vos clients ce mois-ci</span></div>${CSS}`, 'admin'));
  });

  // ---------- Mes clients ----------
  r.get('/clients', (req, res) => {
    const accounts = clients(), q = String(req.query.q || '').trim().slice(0, 80);
    const pre = (key) => U.esc(String(req.query[key] || '').slice(0, 80));
    const state = new Map(accounts.map((a) => [a.id, F.health(db, a)]));
    const inTab = (a, key) => key === 'tous' || (key === 'appeler' ? state.get(a.id)?.key === 'appeler' : group(a) === key);
    const f = ['appeler', 'actifs', 'attente', 'suspendus'].includes(req.query.f) ? req.query.f : 'tous';
    const digits = q.replace(/\D/g, '').replace(/^(32|0)/, '');
    const match = (a) => !q || fold([a.company_name, a.owner_name, a.email, a.city, TR.tradeLabel(a)].join(' ')).includes(fold(q)) || (digits.length >= 4 && String(a.phone || '').includes(digits));
    const rank = (a) => (group(a) === 'attente' ? -1 : state.get(a.id) ? HEALTH_ORDER[state.get(a.id).key] : 3);
    const shown = accounts.filter((a) => inTab(a, f) && match(a)).sort((x, y) => rank(x) - rank(y));
    const since = U.addDays(new Date(), -30);
    const rows = shown.map((a) => {
      const st = E.stats(db, a.id, since, new Date()), all = E.stats(db, a.id, new Date(a.created_at || 0), new Date());
      const ps = paymentsOf(a.id), paid = ps.reduce((s, p) => s + p.amount_cents, 0), h = state.get(a.id);
      return `<tr class="click" data-href="/admin/comptes/${a.id}"><td><a href="/admin/comptes/${a.id}"><b>${U.esc(a.company_name)}</b></a> <span class="small muted">${U.esc(TR.tradeLabel(a))}</span><div class="small muted">${U.esc(a.owner_name || '')}${a.owner_name ? ' · ' : ''}${U.esc(a.email)}${a.phone ? ` · ${U.esc(U.displayPhone(a.phone))}` : ''}</div><div class="small muted">Inscrit le ${dateFr(a.created_at)}</div></td>
<td>${h ? `${healthBadge(h)}<div class="small muted" style="margin-top:4px">${U.esc(h.why)}</div>` : statusBadge(a)}</td>
<td class="small">${spark(F.weekly(db, a))}${seen(F.lastSeen(db, a))}<div class="muted">30 j : ${st.demandes} demandes · ${st.devis} devis · ${st.signes} signés</div>${all.caOuvrago ? `<div>Signé grâce à Ouvrago : <b>${U.euros(all.caOuvrago)}</b></div>` : ''}</td>
<td class="small"><b>${U.prix(a.monthly_price)} €/mois</b>${special(a) ? ' <span class="pill st-info">Prix spécial</span>' : ''} <span class="pill">${viaStripe(a) ? 'Stripe' : 'Hors Stripe'}</span><div style="margin-top:4px">${eur(paid) || '0 €'} encaissé</div><div style="margin-top:4px">${dueBadge(dueInfo(a, ps))}</div></td>
<td><div class="acts" style="justify-content:flex-end">${h && h.key === 'appeler' ? contactBtns(a.phone) : ''}<form method="post" action="/admin/comptes/${a.id}/connexion"><button class="btn sm sec">Ouvrir son compte</button></form>${a.billing_status === 'a_valider' && !a.active ? `<form method="post" action="/admin/comptes/${a.id}/actif"><input type="hidden" name="back" value="/admin/clients"><button class="btn sm">Valider</button></form>` : ''}</div></td></tr>`;
    }).join('');
    const tabs = `<div class="tabs">${[['tous', 'Tous'], ['appeler', 'À appeler'], ['actifs', 'Actifs'], ['attente', 'En attente'], ['suspendus', 'Suspendus']].map(([key, l]) => `<a href="/admin/clients${key === 'tous' ? '' : `?f=${key}`}" class="${f === key ? 'on' : ''}">${l}<span class="c">${accounts.filter((a) => inTab(a, key)).length}</span></a>`).join('')}</div>`;
    const empty = q ? `Aucun client ne correspond à « ${U.esc(q)} ». <a href="/admin/clients">Voir tous mes clients</a>` : accounts.length ? 'Aucun client dans cette liste.' : 'Aucun client pour l\'instant. Ajoutez un artisan ci-dessous, ou attendez une inscription depuis ouvrago.be.';
    res.send(appLayout(req, 'Mes clients', `${CSS}${pageHead('Mes clients', `Les artisans qui utilisent Ouvrago. « À appeler » : plus connecté depuis ${F.SILENT_DAYS} jours, aucun devis après ${F.START_DAYS} jours, paiement refusé ou résiliation demandée.`, `<a class="btn" href="#ajouter">${icon('plus')}Ajouter un artisan</a>`)}
${tabs}${q && rows ? `<p class="small muted">Résultats pour « ${U.esc(q)} ». <a href="/admin/clients">Tout voir</a></p>` : ''}${rows ? `<div class="tbl-wrap" style="overflow-x:auto"><table class="clients"><tr><th>Artisan</th><th>État</th><th>Activité</th><th>Abonnement</th><th></th></tr>${rows}</table></div>` : `<div class="card muted">${empty}</div>`}
<h2 id="ajouter">Ajouter un artisan</h2><div class="card" style="max-width:720px"><form method="post" action="/admin/comptes">
<div class="row"><div><label>Entreprise *</label><input name="company_name" required value="${pre('entreprise')}"></div><div><label>Nom du gérant</label><input name="owner_name" value="${pre('nom')}"></div></div>
<div class="row"><div><label>E-mail *</label><input name="email" type="email" required></div><div><label>Mobile</label><input name="phone" value="${pre('tel')}"></div><div><label>Métier</label><select name="trade">${TR.tradeOptions(TR.TRADES[req.query.metier] ? req.query.metier : undefined)}</select></div></div>
<div class="row"><div><label>Ville</label><input name="city" value="${pre('ville')}"></div><div><label>Pays</label><select name="country">${Object.entries(U.COUNTRIES).map(([k, c]) => `<option value="${k}" ${U.DEFAULT_COUNTRY() === k ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div><div><label>Formule</label><select name="plan">${Object.entries(B.PLANS).map(([k, p]) => `<option value="${k}" ${k === 'complet' ? 'selected' : ''}>${p.name} (${p.monthly} €/mois)</option>`).join('')}</select></div></div>
<div class="row"><div><label>Prix spécial (€/mois, facultatif)</label><input name="monthly_price" type="number" min="0" step="0.01" placeholder="prix de la formule"></div><div><label>Mise en place (€, facultatif)</label><input name="setup_fee" type="number" min="0" placeholder="prix de la formule"></div></div>
<label>Lien avis Google</label><input name="google_review_url">
<p><button class="btn">Créer le compte</button></p></form></div>`, 'clients'));
  });

  // ---------- Artisans intéressés ----------
  r.get('/interesses', (req, res) => {
    const list = F.prospects(db), first = list.filter((p) => F.STAGES[p.stage].rank < 2), rest = list.filter((p) => F.STAGES[p.stage].rank >= 2);
    const box = (title, l) => (l.length ? `<h2>${title} <span class="muted">(${l.length})</span></h2><div class="card flush"><ul class="rows fd-list">${l.map((p) => prospectRow(p, '/admin/interesses')).join('')}</ul></div>` : '');
    res.send(appLayout(req, 'Artisans intéressés', `${CSS}${pageHead('Artisans intéressés', 'Ceux qui demandent à être rappelés, qui s\'inscrivent, ou pour qui vous avez préparé une démo. Un artisan sort de la liste quand son compte est ouvert.', `<a class="btn sec" href="/admin/rappels">Historique des rappels</a><a class="btn" href="/admin/demos">${icon('plus')}Préparer une démo</a>`)}
${list.length ? `${box('Attendent votre réponse', first)}${box('À suivre', rest)}` : '<div class="card muted">Personne pour l\'instant. Les demandes « Rappelez-moi » du site, les inscriptions et vos démos arrivent ici.</div>'}`, 'interesses'));
  });

  // ---------- Démos au nom d'un prospect ----------
  // Un lien à envoyer par mail ou WhatsApp : le prospect se voit déjà avec Ouvrago, et Romain est prévenu quand il l'ouvre.
  const D = require('../demo');
  r.get('/demos', (req, res) => {
    D.ensureDemoLinks(db);
    const links = db.prepare('SELECT * FROM demo_links ORDER BY created_at DESC LIMIT 200').all();
    const url = (l) => `${E.BASE()}/demo/p/${l.token}`;
    const fresh = req.query.lien && links.find((l) => l.token === req.query.lien);
    const phrase = (l) => `Je vous ai préparé une démo d'Ouvrago au nom de ${l.company_name} : ${url(l)} (clients fictifs, rien n'est envoyé, 2 minutes suffisent).`;
    const rows = links.map((l) => {
      const expired = new Date(l.created_at) < U.addDays(new Date(), -D.LINK_DAYS);
      return `<tr><td><b>${U.esc(l.company_name)}</b>${l.owner_name ? ` <span class="small muted">${U.esc(l.owner_name)}</span>` : ''}<div class="small muted">${U.esc(TR.tradeOf({ trade: l.trade }).label)}${l.city ? ` · ${U.esc(l.city)}` : ''}${l.note ? ` · ${U.esc(l.note)}` : ''}</div></td>
<td class="small">${l.opens ? `<span class="badge st-ok">Ouverte ${l.opens} fois</span><div class="muted" style="margin-top:4px">dernière fois ${dateFr(l.last_opened_at)}</div>` : '<span class="badge st-mut">Pas encore ouverte</span>'}</td>
<td class="small">${expired ? '<span class="muted">Expiré</span>' : `<input readonly value="${U.esc(url(l))}" onclick="this.select()" style="min-width:260px"><div class="muted" style="margin-top:4px">créé le ${dateFr(l.created_at)}</div>`}</td>
<td><form method="post" action="/admin/demos/${U.esc(l.token)}/supprimer" onsubmit="return confirm('Supprimer ce lien de démo ?')"><button class="btn sm sec">Supprimer</button></form></td></tr>`;
    }).join('');
    res.send(appLayout(req, 'Démos prospects', `${pageHead('Démos au nom des prospects', "Un lien vers une démo déjà au nom de l'artisan : son mini-site, son formulaire, ses devis relancés. Vous êtes prévenu quand il l'ouvre.", '<a class="btn sec" href="/admin">Tableau de bord</a>')}
${fresh ? `<div class="flash">Lien prêt pour <b>${U.esc(fresh.company_name)}</b> : <input readonly value="${U.esc(url(fresh))}" onclick="this.select()" style="width:100%;margin:6px 0"><span class="small">Phrase à coller dans un mail ou un WhatsApp :</span><textarea readonly onclick="this.select()" style="width:100%;margin-top:4px" rows="2">${U.esc(phrase(fresh))}</textarea></div>` : ''}
<div class="card" style="max-width:760px"><form method="post" action="/admin/demos">
<div class="row"><div><label>Entreprise *</label><input name="company_name" required placeholder="Ex. Dalicia"></div><div><label>Prénom et nom du patron</label><input name="owner_name" placeholder="Ex. Alain Dehaemers"></div></div>
<div class="row"><div><label>Métier</label><select name="trade">${TR.tradeOptions('renovation')}</select></div><div><label>Ville</label><input name="city" placeholder="Ex. Bruxelles"></div><div><label>Téléphone (affiché sur son mini-site)</label><input name="phone"></div></div>
<label>Note pour vous (facultatif)</label><input name="note" placeholder="Ex. utilise Trust Up Pro, a répondu le 5/12">
<p><button class="btn">Créer le lien de démo</button></p></form>
<p class="small muted">Le lien reste valable ${D.LINK_DAYS} jours. La démo derrière est effacée 24 h après chaque ouverture puis recréée : le prospect retrouve toujours une démo propre. Clients fictifs, aucun SMS ni e-mail envoyé.</p></div>
<h2>Liens créés</h2>${rows ? `<div class="tbl-wrap" style="overflow-x:auto"><table><tr><th>Prospect</th><th>Ouverture</th><th>Lien</th><th></th></tr>${rows}</table></div>` : '<div class="card muted">Aucun lien pour l\'instant.</div>'}`, 'demos'));
  });
  r.post('/demos', (req, res) => {
    const b = req.body || {};
    if (!String(b.company_name || '').trim()) return res.redirect('/admin/demos?err=' + encodeURIComponent("Indiquez le nom de l'entreprise."));
    res.redirect(`/admin/demos?lien=${D.createDemoLink(db, b)}`);
  });
  r.post('/demos/:token/supprimer', (req, res) => {
    D.ensureDemoLinks(db);
    const l = db.prepare('SELECT * FROM demo_links WHERE token=?').get(req.params.token);
    if (l && l.account_id) db.prepare('DELETE FROM accounts WHERE id=? AND is_demo=1').run(l.account_id);
    db.prepare('DELETE FROM demo_links WHERE token=?').run(req.params.token);
    res.redirect('/admin/demos?ok=' + encodeURIComponent('Lien supprimé.'));
  });

  // Fiche d'un client : formule, prix, paiements, activité, notes.
  r.get('/comptes/:id', (req, res) => {
    const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!a) return res.redirect('/admin');
    const ps = paymentsOf(a.id), back = `/admin/comptes/${a.id}`;
    const paid = ps.reduce((s, p) => s + p.amount_cents, 0);
    const d30 = E.stats(db, a.id, U.addDays(new Date(), -30), new Date()), all = E.stats(db, a.id, new Date(a.created_at || 0), new Date());
    const p = B.PLANS[a.plan] || B.PLANS.complet;
    const payRows = ps.map((x) => `<tr><td>${dateFr(x.paid_on)}</td><td>${KINDS[x.kind] || U.esc(x.kind)}${x.kind === 'abonnement' && x.method !== 'stripe' ? ` <span class="small muted">(${x.months || 1} mois)</span>` : ''}</td><td>${METHODS[x.method] || U.esc(x.method)}</td><td class="small muted">${U.esc(x.note || '')}</td><td style="text-align:right"><b>${eur(x.amount_cents)}</b></td><td>${x.method === 'stripe' ? '' : `<form method="post" action="/admin/comptes/${a.id}/paiements/${x.id}/supprimer" onsubmit="return confirm('Supprimer ce paiement ?')"><button class="btn sm sec">Supprimer</button></form>`}</td></tr>`).join('');
    const tarif = viaStripe(a) ? `<p class="small muted">Prix géré dans Stripe (abonnement en cours). <a href="https://dashboard.stripe.com/${B.testMode() ? 'test/' : ''}customers/${U.esc(a.stripe_customer_id)}" target="_blank" rel="noopener">Voir dans Stripe</a></p>`
      : `<form method="post" action="/admin/comptes/${a.id}/tarif"><input type="hidden" name="back" value="${back}"><div class="row"><div><label>Formule</label><select name="plan">${Object.entries(B.PLANS).map(([k, x]) => `<option value="${k}" ${k === a.plan ? 'selected' : ''}>${x.name} (${U.prix(x.monthly)} €/mois)</option>`).join('')}</select></div><div><label>Prix mensuel (€)</label><input name="monthly_price" type="number" min="1" step="0.01" value="${a.monthly_price}"></div><div><label>Mise en place (€)</label><input name="setup_fee" type="number" min="0" step="1" value="${a.setup_fee || 0}"></div><div><label>Jours offerts</label><input name="trial_days" type="number" min="0" max="365" step="1" value="${a.trial_days || 0}"></div></div><p><button class="btn sec">Enregistrer les prix</button></p></form>`;
    const domaine = DOM.included(a) || a.domain || a.domain_wish ? `<div class="card" style="margin-top:16px" id="domaine"><h2 style="margin-top:0">Nom de domaine ${DOM.live(a) ? '<span class="badge st-ok">En ligne</span>' : a.domain ? '<span class="badge st-warn">À vérifier</span>' : ''}</h2>
${DOM.included(a) ? '' : `<p>Sa formule ne comprend pas de domaine. Passez-le d'abord en « ${B.PLANS[DOM.PLAN].name} » (${U.prix(B.PLANS[DOM.PLAN].monthly)} €/mois), avec son accord.</p>`}${a.domain_wish ? `<p>Demandé par l'artisan : <b>${U.esc(a.domain_wish)}</b></p>` : ''}
<form method="post" action="/admin/comptes/${a.id}/domaine" class="row" style="align-items:flex-end"><div><label for="dom">Domaine (vide = aucun)</label><input id="dom" name="domain" value="${U.esc(a.domain || a.domain_wish || '')}" placeholder="plomberie-dupont.be" autocapitalize="none"></div><div style="flex:0 0 auto"><button class="btn sec">Enregistrer</button></div></form>
${a.domain ? `<ol class="small"><li>Render › ouvrago-app › Settings › Custom Domains : ajoutez <b>${U.esc(a.domain)}</b> (Render ajoute www tout seul).</li><li>Chez le vendeur du domaine : mettez les enregistrements que Render affiche, supprimez les enregistrements AAAA de <b>${U.esc(a.domain)}</b> et de www. Ne touchez pas aux lignes MX et TXT (e-mails).</li><li>Quand Render affiche « Verified », cliquez ici.</li></ol><form method="post" action="/admin/comptes/${a.id}/domaine/verifier"><button class="btn">Vérifier ${U.esc(a.domain)}</button></form>` : ''}</div>` : '';
    // Où il en est : son état, et les 3 étapes du démarrage qu'il voit sur son accueil.
    const h = F.health(db, a);
    const where = h ? `<div class="card" style="margin-top:16px"><h2 style="margin-top:0">Où il en est ${healthBadge(h)}</h2><p>${U.esc(h.why)}.</p><p style="display:flex;gap:6px 18px;flex-wrap:wrap;margin:0">${require('../onboarding').steps(db, a).map((s) => `<span class="${s.done ? '' : 'muted'}">${icon(s.done ? 'check' : 'clock')} ${STEP[s.key]} : ${s.done ? 'fait' : 'pas encore'}</span>`).join('')}</p></div>` : '';
    const kindOpts = Object.entries(KINDS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
    const methodOpts = Object.entries(METHODS).filter(([k]) => k !== 'stripe').map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
    res.send(appLayout(req, a.company_name, `<p class="small"><a href="/admin/clients">← Mes clients</a></p>
${pageHead(U.esc(a.company_name), `${U.esc(TR.tradeLabel(a))}${a.city ? ` · ${U.esc(a.city)}` : ''} · inscrit le ${dateFr(a.created_at)}`, `<form method="post" action="/admin/comptes/${a.id}/connexion" style="display:inline"><button class="btn sec">Ouvrir son compte</button></form>`)}
<div class="grid g4">${[[statusBadge(a), viaStripe(a) ? 'payé par Stripe' : 'payé hors Stripe'], [`${U.prix(a.monthly_price)} €/mois`, `${U.esc(p.name)}${special(a) ? ' · prix spécial' : ''}${a.setup_fee ? ` · ${a.setup_fee} € de mise en place` : ' · mise en place offerte'}`], [eur(paid), `encaissé au total · ${ps.length} paiement(s)`], [seen(F.lastSeen(db, a)), 'dernière connexion']].map(([v, l]) => `<div class="card kpi"><div class="v" style="font-size:20px">${v}</div><div class="l">${l}</div></div>`).join('')}</div>
${dueInfo(a, ps) ? `<p>${dueBadge(dueInfo(a, ps))} <span class="small muted">Abonnement payé hors Stripe : chaque paiement « Abonnement » prolonge du nombre de mois indiqué, à partir du ${dateFr(a.activated_at || a.created_at)}.</span></p>` : ''}
${where}<div class="grid g2" style="margin-top:16px"><div class="card"><h2 style="margin-top:0">Contact</h2><p>${U.esc(a.owner_name || '')}<br><a href="mailto:${U.esc(a.email)}">${U.esc(a.email)}</a>${a.phone ? `<br><a href="tel:${U.esc(a.phone)}">${U.esc(U.displayPhone(a.phone))}</a>` : ''}${a.siret ? `<br><span class="small muted">BCE ${U.esc(a.siret)}</span>` : ''}</p>
<div class="actions" style="display:flex;gap:6px;flex-wrap:wrap">${contactBtns(a.phone)}<form method="post" action="/admin/comptes/${a.id}/actif"><input type="hidden" name="back" value="${back}"><button class="btn sm ${a.billing_status === 'a_valider' && !a.active ? '' : 'sec'}">${a.active ? 'Suspendre le compte' : a.billing_status === 'a_valider' ? 'Valider le compte' : 'Réactiver le compte'}</button></form><form method="post" action="/admin/comptes/${a.id}/mot-de-passe"><button class="btn sm sec">Nouveau mot de passe</button></form></div></div>
<div class="card"><h2 style="margin-top:0">Formule et prix</h2>${tarif}
<form method="post" action="/admin/comptes/${a.id}/sms" class="row" style="align-items:flex-end"><div><label>Plafond de SMS par mois (vide = ${DL.smsCap({})})</label><input name="sms_cap" type="number" min="0" max="5000" value="${a.sms_cap ?? ''}"></div><div style="flex:0 0 auto"><button class="btn sec">Enregistrer</button></div></form><p class="small muted">Utilisés ce mois-ci : ${DL.smsUsed(db, a.id, ...E.monthRange(E.currentMonth()))}. Au-delà, seuls les e-mails partent.</p></div></div>
${domaine}<div class="card" style="margin-top:16px"><h2 style="margin-top:0">Activité</h2><table style="border:0"><tr><th></th><th>30 derniers jours</th><th>Depuis l'inscription</th></tr>${[['Demandes reçues', 'demandes'], ['Devis envoyés', 'devis'], ['Devis signés', 'signes'], ['Relances envoyées', 'relances'], ['Avis Google demandés', 'avisDemandes']].map(([l, k]) => `<tr><td>${l}</td><td>${d30[k]}</td><td>${all[k]}</td></tr>`).join('')}<tr><td>Chiffre d'affaires signé</td><td>${U.euros(d30.ca) || '0 €'}</td><td>${U.euros(all.ca) || '0 €'}</td></tr><tr><td>Dont signé grâce à Ouvrago <span class="small muted">(après une relance ou un appel manqué)</span></td><td>${U.euros(d30.caOuvrago) || '0 €'}</td><td>${U.euros(all.caOuvrago) || '0 €'}</td></tr></table></div>
<h2 id="paiement">Paiements reçus</h2>${payRows ? `<div class="tbl-wrap" style="overflow-x:auto"><table><tr><th>Date</th><th>Type</th><th>Moyen</th><th>Note</th><th style="text-align:right">Montant</th><th></th></tr>${payRows}</table></div>` : '<div class="card muted">Aucun paiement enregistré.</div>'}
<div class="card" style="margin-top:12px;max-width:760px"><h3 style="margin-top:0">Enregistrer un paiement reçu hors Stripe</h3><form method="post" action="/admin/comptes/${a.id}/paiements">
<div class="row"><div><label>Date</label><input name="paid_on" type="date" value="${todayYmd()}" required></div><div><label>Montant (€)</label><input name="amount" type="number" min="0.01" step="0.01" value="${a.monthly_price}" required></div><div><label>Type</label><select name="kind">${kindOpts}</select></div></div>
<div class="row"><div><label>Mois payés (abonnement)</label><input name="months" type="number" min="1" max="24" value="1"></div><div><label>Moyen</label><select name="method">${methodOpts}</select></div><div><label>Note</label><input name="note" placeholder="ex. virement du 2/12"></div></div>
<p><button class="btn">Ajouter le paiement</button></p></form></div>
<h2 id="notes">Notes</h2><div class="card" style="max-width:760px"><form method="post" action="/admin/comptes/${a.id}/notes"><textarea name="admin_notes" rows="4" placeholder="Visibles par vous seul : accord passé, date d'appel, remarques…">${U.esc(a.admin_notes || '')}</textarea><p><button class="btn sec">Enregistrer les notes</button></p></form></div>`, 'clients'));
  });
  r.post('/comptes/:id/paiements', (req, res) => {
    const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!a) return res.redirect('/admin');
    const b = req.body;
    const cents = Math.round(U.parseNumber(b.amount) * 100);
    if (!(cents > 0 && cents <= 10000000)) return res.redirect(withMsg(`/admin/comptes/${a.id}`, 'err', 'Montant invalide.'));
    const day = /^\d{4}-\d{2}-\d{2}$/.test(b.paid_on || '') ? b.paid_on : todayYmd();
    const kind = KINDS[b.kind] ? b.kind : 'abonnement';
    const months = kind === 'abonnement' ? Math.min(24, Math.max(1, Math.round(Number(b.months) || 1))) : 0;
    const method = METHODS[b.method] && b.method !== 'stripe' ? b.method : 'autre';
    db.prepare('INSERT INTO payments (account_id, paid_on, amount_cents, kind, months, method, note) VALUES (?,?,?,?,?,?,?)').run(a.id, day, cents, kind, months, method, String(b.note || '').slice(0, 200));
    res.redirect(withMsg(`/admin/comptes/${a.id}`, 'ok', `Paiement de ${eur(cents)} enregistré.`));
  });
  r.post('/comptes/:id/paiements/:pid/supprimer', (req, res) => {
    db.prepare(`DELETE FROM payments WHERE id=? AND account_id=? AND method<>'stripe'`).run(req.params.pid, req.params.id);
    res.redirect(withMsg(`/admin/comptes/${Number(req.params.id)}`, 'ok', 'Paiement supprimé.'));
  });
  r.post('/comptes/:id/sms', (req, res) => {
    const v = String(req.body.sms_cap ?? '').trim(), cap = v === '' ? null : Math.min(5000, Math.max(0, Math.round(Number(v)) || 0));
    db.prepare('UPDATE accounts SET sms_cap=?, sms_cap_alert=NULL WHERE id=? AND is_admin=0').run(cap, req.params.id);
    res.redirect(withMsg(`/admin/comptes/${Number(req.params.id)}`, 'ok', cap === null ? 'Plafond de SMS par défaut.' : `Plafond de ${cap} SMS par mois enregistré.`));
  });
  r.post('/comptes/:id/notes', (req, res) => {
    db.prepare('UPDATE accounts SET admin_notes=? WHERE id=? AND is_admin=0').run(String(req.body.admin_notes || '').slice(0, 5000), req.params.id);
    res.redirect(withMsg(`/admin/comptes/${Number(req.params.id)}`, 'ok', 'Notes enregistrées.'));
  });
  // ---------- Factures Ouvrago (celles que Stripe crée à chaque paiement) ----------
  const monthOf = (q) => (/^\d{4}-\d{2}$/.test(q || '') ? q : E.currentMonth());
  const shift = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
  const secs = (ym) => E.monthRange(ym).map((d) => Math.floor(d.getTime() / 1000));
  const fileName = (inv) => `${String(inv.number || inv.id).replace(/[^\w.-]+/g, '-')}_${U.slugify(inv.customer_name || 'client')}.pdf`;
  r.get('/factures', async (req, res, next) => {
    try {
      const ym = monthOf(req.query.mois);
      const nav = `<p><a class="btn sm sec" href="/admin/factures?mois=${shift(ym, -1)}">← Mois précédent</a> <b style="margin:0 10px">${U.esc(ym)}</b> <a class="btn sm sec" href="/admin/factures?mois=${shift(ym, 1)}">Mois suivant →</a></p>`;
      if (!B.enabled()) return res.send(appLayout(req, 'Factures', `<h1>Factures Ouvrago</h1><div class="card muted">Stripe n'est pas encore branché (STRIPE_SECRET_KEY vide). Dès qu'il l'est, chaque paiement d'un artisan crée sa facture et elle apparaît ici.</div>`, 'factures'));
      const [from, to] = secs(ym);
      const list = await B.paidInvoices(from, to);
      const total = list.reduce((s, x) => s + x.amount_paid, 0);
      const rows = list.map((x) => `<tr><td>${U.esc(x.number || x.id)}</td><td>${U.esc(new Date(((x.status_transitions && x.status_transitions.paid_at) || x.created) * 1000).toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels' }))}</td><td>${U.esc(x.customer_name || x.customer_email || '')}</td><td style="text-align:right">${B.euros(x.amount_paid)}</td><td>${x.invoice_pdf ? `<a href="${U.esc(x.invoice_pdf)}" target="_blank" rel="noopener">PDF</a>` : ''}</td></tr>`).join('');
      res.send(appLayout(req, 'Factures', `<h1>Factures Ouvrago</h1>
<p class="muted">Une facture est créée automatiquement par Stripe à chaque paiement (mise en place et abonnement), avec la mention de franchise TVA. ${B.testMode() ? '<b>Mode test : ce ne sont pas de vraies factures.</b>' : ''}</p>${nav}
<div class="grid g4"><div class="card kpi"><div class="v">${list.length}</div><div class="l">factures payées</div></div><div class="card kpi"><div class="v">${B.euros(total)}</div><div class="l">encaissé ce mois</div></div></div>
${list.length ? `<p><a class="btn" href="/admin/factures/zip?mois=${ym}">Télécharger les ${list.length} PDF (ZIP)</a> <a class="btn sec" href="/admin/factures/csv?mois=${ym}">Liste pour le comptable (CSV)</a></p>
<table><tr><th>N°</th><th>Payée le</th><th>Client</th><th style="text-align:right">Montant</th><th></th></tr>${rows}</table>` : '<div class="card muted">Aucune facture payée ce mois-ci.</div>'}`, 'factures'));
    } catch (e) { next(e); }
  });
  r.get('/factures/zip', async (req, res, next) => {
    try {
      if (!B.enabled()) return res.redirect('/admin/factures');
      const ym = monthOf(req.query.mois), [from, to] = secs(ym);
      const list = (await B.paidInvoices(from, to)).filter((x) => x.invoice_pdf);
      const files = [];
      for (const inv of list) files.push({ name: fileName(inv), data: await B.invoicePdf(inv) });
      res.set('content-type', 'application/zip').set('content-disposition', `attachment; filename="factures-ouvrago-${ym}.zip"`).send(require('../zip').zip(files));
    } catch (e) { next(e); }
  });
  r.get('/factures/csv', async (req, res, next) => {
    try {
      if (!B.enabled()) return res.redirect('/admin/factures');
      const ym = monthOf(req.query.mois), [from, to] = secs(ym);
      const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const lines = [['Numéro', 'Date de paiement', 'Client', 'E-mail', 'N° TVA client', 'Montant (€)', 'TVA', 'PDF'].map(q).join(';')];
      for (const x of await B.paidInvoices(from, to)) {
        const vat = (x.customer_tax_ids || []).map((t) => t.value).join(' ');
        lines.push([x.number || x.id, new Date(((x.status_transitions && x.status_transitions.paid_at) || x.created) * 1000).toISOString().slice(0, 10), x.customer_name || '', x.customer_email || '', vat, (x.amount_paid / 100).toFixed(2).replace('.', ','), 'Franchise (0 %)', x.invoice_pdf || ''].map(q).join(';'));
      }
      res.set('content-type', 'text/csv; charset=utf-8').set('content-disposition', `attachment; filename="factures-ouvrago-${ym}.csv"`).send('﻿' + lines.join('\r\n'));
    } catch (e) { next(e); }
  });
  // Sauvegarde complète de la base, à télécharger (en plus des copies automatiques du disque Render).
  // Contient les données de tous les artisans et de leurs clients : à ranger dans un endroit chiffré.
  r.get('/sauvegarde', (req, res, next) => {
    const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
    const file = path.join(os.tmpdir(), `ouvrago-${U.token(9)}.db`);
    try {
      db.prepare('VACUUM INTO ?').run(file);
      console.log(`[sécurité] sauvegarde téléchargée par ${(req.realAdmin || req.account).email}`);
      const name = `ouvrago-sauvegarde-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.db`;
      res.set('Cache-Control', 'no-store');
      res.download(file, name, () => fs.rm(file, { force: true }, () => {}));
    } catch (e) { fs.rm(file, { force: true }, () => {}); next(e); }
  });
  r.post('/comptes', (req, res) => {
    const b = req.body;
    const email = String(b.email || '').trim().toLowerCase();
    if (require('../auth').emailTaken(db, email)) return res.redirect('/admin?err=' + encodeURIComponent('Cet e-mail existe déjà.'));
    let slug = U.slugify(b.company_name), i = 1;
    while (db.prepare('SELECT 1 FROM accounts WHERE slug=?').get(slug)) slug = `${U.slugify(b.company_name)}-${++i}`;
    const pw = U.token(9);
    const country = U.COUNTRIES[b.country] ? b.country : U.DEFAULT_COUNTRY();
    const plan = B.PLANS[b.plan] || B.PLANS.complet;
    const setup = b.setup_fee !== undefined && b.setup_fee !== '' && Number(b.setup_fee) >= 0 ? Math.round(Number(b.setup_fee)) : plan.setup;
    const now = U.iso(new Date());
    const pioneer = !b.setup_fee && !b.monthly_price && B.pioneersLeft(db) > 0;
    db.prepare(`INSERT INTO accounts (slug, company_name, owner_name, email, password_hash, phone, city, google_review_url, monthly_price, webhook_token, created_at, country, plan, setup_fee, trade, activated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(slug, b.company_name, b.owner_name || '', email, U.hashPassword(pw), U.normalizePhone(b.phone, country), b.city || '', b.google_review_url || '', Math.round(+b.monthly_price * 100) / 100 || plan.monthly, U.token(), now, country, B.PLANS[b.plan] ? b.plan : 'complet', setup, TR.tradeKey(b.trade), now);
    // Aucun prix spécial saisi : l'offre Pionniers s'applique, comme à l'inscription en ligne.
    if (pioneer) B.makePioneer(db, db.prepare('SELECT id FROM accounts WHERE email=?').get(email).id);
    showCred(res, email, pw);
  });
  const adminId = (req) => (req.account.is_admin ? req.account.id : req.adminId);
  r.post('/comptes/:id/connexion', (req, res) => {
    const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!a) return res.redirect('/admin');
    db.prepare('DELETE FROM sessions WHERE id=?').run(req.sessionId);
    console.log(`[sécurité] l'administrateur ouvre le compte de ${a.email}`);
    createSession(db, res, a.id, adminId(req), { remember: false, mfa: req.mfa });
    res.redirect('/app');
  });
  r.post('/retour', (req, res) => {
    const id = adminId(req);
    db.prepare('DELETE FROM sessions WHERE id=?').run(req.sessionId);
    createSession(db, res, id, null, { mfa: req.mfa });
    res.redirect('/admin');
  });
  r.post('/comptes/:id/actif', (req, res) => {
    const before = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id);
    db.prepare('UPDATE accounts SET active=1-active WHERE id=? AND is_admin=0').run(req.params.id);
    db.prepare(`UPDATE accounts SET billing_status='manuel' WHERE id=? AND active=1 AND billing_status='a_valider'`).run(req.params.id);
    db.prepare('UPDATE accounts SET cancel_requested_at=NULL, cancel_on=NULL WHERE id=? AND active=1').run(req.params.id); // compte rouvert : l'ancienne résiliation ne compte plus
    db.prepare('UPDATE accounts SET activated_at=? WHERE id=? AND active=1 AND activated_at IS NULL').run(U.iso(new Date()), req.params.id);
    // Inscription validée : l'artisan reçoit « votre compte est ouvert » avec le lien de connexion (une seule fois).
    const opened = before && before.billing_status === 'a_valider' && !before.active;
    if (opened) { M.accountOpen(db, before); E.processDue(db).catch(() => {}); }
    res.redirect(withMsg(backTo(req), 'ok', opened ? `Compte ouvert : ${before.company_name} reçoit un e-mail avec le lien de connexion.` : 'Compte mis à jour.')); });
  // Prix d'un artisan avant son premier paiement (ex. mise en place offerte = 0 €). Ensuite, se gère dans Stripe.
  r.post('/comptes/:id/tarif', (req, res) => {
    const n = (v) => Math.min(100000, Math.max(0, Math.round(Number(v) || 0)));
    const cur = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!cur) return res.redirect('/admin');
    let monthly = Math.min(100000, Math.max(0, Math.round((Number(req.body.monthly_price) || 0) * 100) / 100));
    // Formule changée sans toucher au prix : le prix de la nouvelle formule s'applique.
    if (B.PLANS[req.body.plan] && req.body.plan !== cur.plan && monthly === Number(cur.monthly_price)) monthly = B.PLANS[req.body.plan].monthly;
    if (!monthly) return res.redirect(withMsg(backTo(req), 'err', 'Le prix mensuel doit être supérieur à 0 €.'));
    db.prepare(`UPDATE accounts SET monthly_price=?, setup_fee=?, trial_days=COALESCE(?, trial_days) WHERE id=? AND is_admin=0 AND COALESCE(stripe_subscription_id,'')=''`).run(monthly, n(req.body.setup_fee), req.body.trial_days === undefined ? null : Math.min(365, n(req.body.trial_days)), req.params.id);
    if (B.PLANS[req.body.plan]) db.prepare(`UPDATE accounts SET plan=? WHERE id=? AND is_admin=0 AND COALESCE(stripe_subscription_id,'')=''`).run(req.body.plan, req.params.id);
    res.redirect(withMsg(backTo(req), 'ok', `Prix enregistrés : ${U.prix(monthly)} € par mois.`));
  });
  // Nom de domaine de l'artisan : enregistré ici, puis vérifié une fois Render et les DNS réglés.
  r.post('/comptes/:id/domaine', (req, res) => {
    const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!a) return res.redirect('/admin');
    const go = (k, t) => res.redirect(withMsg(`/admin/comptes/${a.id}`, k, t));
    const raw = String(req.body.domain || '').trim(), d = raw ? DOM.normalize(raw) : null;
    if (raw && !d) return go('err', 'Nom de domaine incorrect. Exemple : plomberie-dupont.be');
    if (d && db.prepare('SELECT 1 FROM accounts WHERE domain=? AND id<>?').get(d, a.id)) return go('err', `${d} est déjà utilisé par un autre client.`);
    if (d !== a.domain) db.prepare('UPDATE accounts SET domain=?, domain_live_at=NULL, domain_wish=NULL WHERE id=?').run(d, a.id);
    go('ok', d ? `${d} enregistré. Réglez Render et les DNS, puis cliquez « Vérifier ».` : 'Domaine retiré : le mini-site reste sur app.ouvrago.be. Retirez-le aussi dans Render.');
  });
  r.post('/comptes/:id/domaine/verifier', async (req, res, next) => {
    try {
      const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!a || !a.domain) return res.redirect('/admin');
      const issue = await DOM.check(db, a);
      res.redirect(withMsg(`/admin/comptes/${a.id}`, issue ? 'err' : 'ok', issue || `${a.domain} marche : le mini-site est en ligne à cette adresse.`));
    } catch (e) { next(e); }
  });
  r.post('/comptes/:id/mot-de-passe', (req, res) => {
    const a = db.prepare('SELECT * FROM accounts WHERE id=? AND is_admin=0').get(req.params.id); if (!a) return res.redirect('/admin');
    const pw = U.token(9);
    db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(U.hashPassword(pw), a.id);
    db.prepare('DELETE FROM sessions WHERE account_id=? AND admin_id IS NULL').run(a.id);
    showCred(res, a.email, pw);
  });
  return r;
};
