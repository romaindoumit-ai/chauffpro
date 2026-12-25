// Devis faits dans l'appli : éditeur, envoi, versions, PDF, acompte, liste de prix, réglages, et page vue par le client (/c/…).
const express = require('express');
const U = require('../util');
const E = require('../engine');
const D = require('../delivery');
const { appLayout, publicLayout, fullName, icon, pageHead } = require('../views');
const I = require('../i18n');
const TR = require('../trades');
const Q = require('../quotes');
const QF = require('../quotefiles');
const QV = require('../quoteversions');
const QT = require('../quotetext');

const waDigits = (l) => (l.phone && U.isMobile(l.phone) ? String(l.phone).replace(/\D/g, '') : '');
const back = (res, url, ok) => res.redirect(`${url}${url.includes('?') ? '&' : '?'}ok=${encodeURIComponent(ok)}`);
const fail = (res, url, err) => res.redirect(`${url}${url.includes('?') ? '&' : '?'}err=${encodeURIComponent(err)}`);
const fr = (n) => (n == null || n === '' ? '' : String(n).replace('.', ','));
const field = (v, max) => String(v ?? '').trim().slice(0, max);
/** Données pour un script de la page : « < » neutralisé pour qu'aucun texte saisi ne ferme la balise. */
const data = (id, o) => `<script type="application/json" id="${id}">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

// ---------- IBAN ----------
function checkIban(raw) {
  const s = String(raw || '').replace(/[\s.-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) || (s.startsWith('BE') && s.length !== 16)) return null;
  const digits = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55);
  return BigInt(digits) % 97n === 1n ? s.replace(/(.{4})(?=.)/g, '$1 ') : null;
}

// ---------- Fiche du client : carte du devis ----------
const proofLine = (v) => (v.decided_by === 'client' ? `Accepté en ligne par ${U.esc(v.signer_name || 'le client')} le ${QT.dateTime(v.decided_at)}` : `Accord noté par vous le ${QT.day(v.decided_at || v.sent_at)}`);

function quoteCard(db, a, l) {
  const lines = Q.parse(l), v = QV.current(db, l), base = `/app/demandes/${l.id}/devis`;
  const external = v ? !v.content.core.lines.length : !lines.length && (l.source === 'devis_externe' && l.quote_amount || QF.info(db, l.id));
  if (!v && !external && !lines.length) return `<div class="card"><h3>${icon('file')}Devis</h3><p class="small muted">Préparez le devis ici : le client voit le détail et la TVA, puis l'accepte en ligne avec son nom. Les relances partent toutes seules.</p>
<p><a class="btn" href="${base}">Préparer le devis</a></p></div>`;
  const changes = v && QV.hasChanges(db, a, l), done = v && v.state === 'accepte', expired = v && v.state === 'envoye' && QV.isExpired(v);
  const before = v && v.state === 'envoye' && QV.accepted(db, l); // version acceptée, en attendant la réponse à la nouvelle
  const core = v ? v.content.core : Q.draft(a, l), amount = v ? v.amount : lines.length ? QV.amountOf(core) : l.quote_amount;
  const tot = core.lines.length ? Q.totals(core.lines, { ...core, chosen: v ? v.chosen : [] }) : null;
  const seen = l.quote_views ? `${icon('eye')} Ouvert ${l.quote_views} fois par le client, dernière fois le ${U.frDate(l.quote_viewed_at)}` : v ? 'Pas encore ouvert par le client' : 'Brouillon : pas encore envoyé';
  const post = (url, label, cls = 'sec', confirm = '') => `<form method="post" action="${url}"${confirm ? ` onsubmit="return confirm('${U.esc(confirm)}')"` : ''}><button class="btn sm ${cls}">${label}</button></form>`;
  const sum = !tot ? '' : `<div class="small muted">${core.regime === 'normal' ? `${Q.eur2(tot.ht)} HTVA · TVA ${tot.vats.map((x) => Q.pct(x.rate)).join(' et ')}` : Q.REGIMES[core.regime].split(' (')[0]}</div>`;
  const history = v ? QV.list(db, l.id) : [];
  const ext = external && (v ? v.file_mime && { mime: v.file_mime, filename: v.file_name } : QF.info(db, l.id));
  return `<div class="card"><h3>${icon('file')}Devis ${U.esc((v ? v.ref : l.quote_ref) || '')}${v && v.version > 1 ? ` <span class="small muted" style="font-weight:400">version ${v.version}</span>` : ''}${external ? ' <span class="small muted" style="font-weight:400">fait dans un autre logiciel</span>' : ''}</h3>
${amount != null ? `<div class="qbig">${Q.eur2(amount)}${external ? '' : ` <span class="small muted" style="font-weight:400;letter-spacing:0">${core.regime === 'normal' ? U.C(a).tax : 'à payer'}</span>`}</div>` : ''}${sum}
${ext ? `<p class="small">${ext.mime === 'application/pdf' ? 'PDF' : 'Photo'} joint : <a href="/app/demandes/${l.id}/fichier" target="_blank">${U.esc(ext.filename || 'devis')}</a></p>` : ''}
${done ? `<div class="flash" style="margin:10px 0">${icon('check')} ${v.decided_by === 'client' ? `<b>accepté en ligne</b> · ${proofLine(v)}` : proofLine(v)}${v.chosen.length ? `<br><span class="small">Options retenues : ${v.chosen.map((i) => U.esc(core.lines[i].desc)).join(', ')}</span>` : ''}${v.start_early ? '<br><span class="small">Le client demande de commencer sans attendre la fin des 14 jours de rétractation.</span>' : ''}<br><span class="small">Cette version est gardée telle quelle. Une modification devra être acceptée à son tour.</span></div>` : `<p class="seen-line">${seen}</p>`}
${v && v.state === 'retracte' ? `<div class="banner">Le client s'est rétracté le ${QT.dateTime(v.withdrawn_at)}. Ne commencez pas les travaux.</div>` : ''}
${before ? `<div class="banner info">La version ${v.version} attend l'accord du client. La version ${before.version}, acceptée pour ${Q.eur2(before.amount)}, reste valable d'ici là.</div>` : ''}
${expired ? `<div class="banner">Ce devis a expiré le ${QT.day(v.valid_until)} : le client ne peut plus l'accepter. Renvoyez-le pour lui donner un nouveau délai.</div>` : ''}
${changes && !external ? `<div class="banner">Vous avez des modifications pas encore envoyées${lines.length ? ` (nouveau total : ${Q.eur2(QV.amountOf(Q.draft(a, l)))})` : ''}. Le client voit toujours la version ${v.version}.</div>` : ''}
<div class="actions">${external ? '' : `<a class="btn sm sec" href="${base}">Modifier</a>`}<a class="btn sm sec" href="/c/${l.token}?apercu=1" target="_blank">Voir comme le client</a>${external && !done ? '' : `<a class="btn sm sec" href="${base}.pdf" target="_blank">${icon('file')}${done ? "PDF avec preuve d'accord" : 'PDF'}</a>`}
${external && !expired ? '' : !v || changes || expired ? post(`${base}/envoyer`, v ? (expired && !changes ? 'Renvoyer avec un nouveau délai' : `Envoyer la version ${history[0].version + 1}`) : 'Envoyer au client', '') : ''}
${changes && !external ? post(`${base}/annuler-modifs`, 'Annuler mes modifications', 'grey', 'Revenir au contenu déjà envoyé au client ?') : ''}${before ? post(`${base}/annuler-version`, `Garder la version ${before.version}`, 'grey', `Annuler la version ${v.version} et garder la version ${before.version} acceptée ?`) : ''}
${waDigits(l) ? `<form method="post" action="/app/demandes/${l.id}/whatsapp" target="_blank"><input type="hidden" name="type" value="devis"><button class="btn sm sec wa">${icon('msg')}${v ? 'Renvoyer' : 'Envoyer'} par WhatsApp</button></form>` : ''}</div>
${history.length > 1 ? `<details style="margin-top:10px"><summary class="small">Toutes les versions (${history.length})</summary><ul class="small" style="padding-left:18px;line-height:1.8">${history.map((x) => `<li><a href="${base}.pdf?v=${x.version}" target="_blank">Version ${x.version}</a> · ${x.amount != null ? `${Q.eur2(x.amount)} · ` : ''}envoyée le ${QT.day(x.sent_at)} · ${x.state === 'envoye' && QV.isExpired(x) ? 'Expirée' : QV.STATES[x.state]}</li>`).join('')}</ul></details>` : ''}
${done && v.decided_by === 'client' ? `<details style="margin-top:6px"><summary class="small">Détail de la preuve d'accord</summary><p class="small muted" style="overflow-wrap:anywhere">${v.signer_ip ? `Adresse IP : ${U.esc(v.signer_ip)}<br>` : ''}${v.signer_ua ? `Appareil : ${U.esc(v.signer_ua)}<br>` : ''}Empreinte du devis : ${v.hash}${v.signature ? '<br>Signature au doigt : dans le PDF' : ''}${v.late ? '<br>Ancien devis : la copie a été faite après l\'accord.' : ''}</p></details>` : ''}</div>${depositCard(a, l, v)}`;
}

/** Suivi de l'acompte, une fois le devis accepté. */
function depositCard(a, l, v) {
  if (!v || !['accepte', 'termine'].includes(l.status) || v.state !== 'accepte') return '';
  const core = v.content.core, due = core.lines.length && core.deposit ? Q.totals(core.lines, { ...core, chosen: v.chosen }).deposit : 0;
  if (!due && !l.deposit_received_at) return '';
  const url = `/app/demandes/${l.id}/acompte`, iban = Q.prefs(a).iban, today = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
  const btn = (act, label, cls = 'sec') => `<form method="post" action="${url}"><button class="btn sm ${cls}" name="action" value="${act}">${label}</button></form>`;
  if (l.deposit_received_at) return `<div class="card" style="margin-top:14px"><h3>${icon('euro')}Acompte</h3><p><b style="color:var(--ok)">${Q.eur2(l.deposit_received)} reçus</b> le ${U.frDate(l.deposit_received_at, false)}. Solde à facturer : <b>${Q.eur2(Q.Calc.round2((v.amount || 0) - l.deposit_received))}</b>.</p>${btn('annuler', 'Corriger', 'grey')}</div>`;
  return `<div class="card" style="margin-top:14px"><h3>${icon('euro')}Acompte</h3><p><b>${Q.eur2(due)}</b> ${l.deposit_asked_at ? `demandés le ${U.frDate(l.deposit_asked_at, false)}, pas encore reçus.` : 'prévus au devis, pas encore demandés.'}</p>
${iban ? '' : '<p class="small muted"><a href="/app/reglages/devis">Ajoutez votre numéro de compte (IBAN)</a> pour que la demande parte avec la confirmation de l\'accord.</p>'}
<div class="actions">${iban && (l.email || waDigits(l)) ? `${l.email ? btn('demander', l.deposit_asked_at ? 'Redemander par e-mail' : 'Demander par e-mail', l.deposit_asked_at ? 'sec' : '') : ''}${waDigits(l) ? `<form method="post" action="${url}" target="_blank"><button class="btn sm sec wa" name="action" value="whatsapp">${icon('msg')}Demander par WhatsApp</button></form>` : ''}` : ''}${l.deposit_asked_at ? '' : btn('note', 'Je l\'ai déjà demandé')}</div>
<form method="post" action="${url}" class="row" style="align-items:flex-end;margin-top:8px"><div><label>Montant reçu (€)</label><input name="amount" inputmode="decimal" value="${fr(due)}"></div><div><label>Reçu le</label><input type="date" name="on" value="${today}" max="${today}"></div><div style="flex:0 0 auto"><button class="btn sm ok" name="action" value="recu">Acompte reçu</button></div></form></div>`;
}

// ---------- Espace artisan ----------
function app(db) {
  const r = express.Router();
  const lead = (req) => db.prepare('SELECT * FROM leads WHERE id=? AND account_id=?').get(req.params.id, req.account.id);
  const withLead = (fn) => (req, res, next) => { const l = lead(req); if (!l) return res.redirect('/app/demandes'); return Promise.resolve(fn(req, res, l)).catch(next); };
  const priceItems = (a) => db.prepare('SELECT * FROM price_items WHERE account_id=? ORDER BY uses DESC, label COLLATE NOCASE').all(a.id);

  /** Valeurs de départ de l'éditeur : le brouillon, ou les habitudes de l'artisan pour un nouveau devis. */
  function initial(a, l) {
    const p = Q.prefs(a), fresh = !l.quote_lines;
    const c = Q.draft(a, l);
    if (fresh) Object.assign(c, { regime: p.regime, notes: c.notes || p.conditions, valid_days: c.valid_days || p.valid, deposit: c.deposit || (p.deposit ? { type: 'pct', value: p.deposit } : null) });
    return { ...c, ref: c.ref || Q.nextRef(db, a), vat_ok: !!l.quote_vat_ok };
  }

  function editor(req, res, l, c, { errors = [], status = 200, copied = '' } = {}) {
    const a = req.account, rates = Q.ratesFor(a), def = Q.defaultRate(a), v = QV.current(db, l);
    const vatSel = (val) => `<select name="vat_line" aria-label="TVA de la ligne">${rates.map(([x]) => `<option value="${x}" ${Number(val) === x ? 'selected' : ''}>${Q.pct(x)}</option>`).join('')}</select>`;
    const row = (x = {}) => {
      const raw = x.raw || {}, title = x.kind === 'titre';
      return `<tr class="ql ${title ? 'is-title' : x.kind === 'option' ? 'is-option' : ''}"><td class="d"><input type="hidden" name="kind" value="${x.kind || 'ligne'}"><span class="tagl"></span><input name="desc" maxlength="300" value="${U.esc(x.desc || '')}" placeholder="${title ? 'Ex. Salle de bain' : `Ex. ${U.esc(TR.workTypes(a)[0][0])}, fourniture et pose`}" aria-label="Description" autocomplete="off"></td>
<td class="q"><span class="ml">Quantité</span><input name="qty" inputmode="decimal" value="${U.esc(raw.qty ?? fr(x.qty))}" placeholder="1" aria-label="Quantité"></td><td class="u"><span class="ml">Unité</span><input name="unit" maxlength="12" value="${U.esc(x.unit || '')}" placeholder="pc, h, m²" aria-label="Unité"></td>
<td class="p"><span class="ml" data-pricelabel>Prix HTVA (€)</span><input name="price" inputmode="decimal" value="${U.esc(raw.price ?? fr(x.price))}" placeholder="0,00" aria-label="Prix unitaire"></td><td class="v"><span class="ml">TVA</span>${vatSel(x.vat ?? def)}</td><td class="n lt"></td>
<td class="tools"><button type="button" data-act="up" title="Monter" aria-label="Monter la ligne">↑</button><button type="button" data-act="down" title="Descendre" aria-label="Descendre la ligne">↓</button><button type="button" data-act="fav" title="Garder dans ma liste de prix" aria-label="Garder dans ma liste de prix">★</button><button type="button" data-act="del" title="Supprimer" aria-label="Supprimer la ligne">✕</button></td></tr>`;
    };
    const old = db.prepare(`SELECT id, first_name, last_name, phone, email, work_type, quote_ref, quote_amount FROM leads WHERE account_id=? AND id<>? AND quote_lines IS NOT NULL ORDER BY COALESCE(quote_sent_at, updated_at) DESC LIMIT 100`).all(a.id, l.id);
    const p = Q.prefs(a), missing = [!a.siret && `votre ${U.C(a).bizLabel.toLowerCase().replace('bce', 'BCE').replace('siret', 'SIRET')}`, !a.address && 'votre adresse'].filter(Boolean);
    const wd = QV.withdrawalOn(db) && U.countryOf(a) === 'BE';
    const lines = c.lines.length ? c.lines : [{}, {}, {}];
    res.status(status).send(appLayout(req, `Devis · ${fullName(l)}`, `<a class="back" href="/app/demandes/${l.id}">${icon('left')}${fullName(l)}</a>
<h1>Devis pour ${fullName(l)}${l.work_type ? ` <span class="muted" style="font-weight:400">· ${U.esc(l.work_type)}</span>` : ''}</h1>
${errors.length ? `<div class="flash err" role="alert"><b>Le devis n'est pas encore envoyé.</b> Votre saisie est gardée ici, corrigez puis réessayez :<ul style="margin:6px 0 0;padding-left:18px">${errors.map((e) => `<li>${U.esc(e)}</li>`).join('')}</ul></div>` : ''}
${copied ? `<div class="flash">Lignes copiées du devis ${U.esc(copied)}. Vérifiez les prix puis enregistrez.</div>` : ''}
${v ? `<div class="banner info">${v.state === 'accepte' ? `Le client a accepté la version ${v.version}. Elle reste gardée telle quelle : vos changements créeront une version ${v.version + 1}, qu'il devra accepter à son tour.` : `La version ${v.version} est chez le client. Vos changements ne lui sont visibles qu'après l'envoi.`}</div>` : ''}
${missing.length ? `<div class="banner">Il manque ${missing.join(' et ')} sur vos devis : ce sont des informations que le client doit trouver. <a href="/app/reglages">Les ajouter</a></div>` : ''}
<form method="post" action="/app/demandes/${l.id}/devis" data-devis><div class="card">
<div class="qhelp"><details><summary class="btn sm sec">${icon('msg')}Dicter</summary><div class="pop"><p class="small muted">Exemple : « Main-d'œuvre 8 heures à 55 euros, déplacement 35 euros, 2 mitigeurs à 189 euros ». Prix hors TVA.</p>
<textarea id="dict" rows="3" placeholder="Parlez ou tapez ici…" aria-label="Texte dicté"></textarea><div class="actions"><button type="button" class="btn sm sec" id="dict-mic" hidden>Parler</button><button type="button" class="btn sm" id="dict-go">Créer les lignes</button></div><p class="small muted" id="dict-msg">Sur téléphone, vous pouvez aussi utiliser le micro du clavier.</p></div></details>
<details><summary class="btn sm sec">${icon('euro')}Ma liste de prix</summary><div class="pop"><input id="px-q" placeholder="Chercher…" aria-label="Chercher dans ma liste de prix"><div id="px-list" class="pxlist"></div><p class="small muted"><a href="/app/prix" target="_blank">Gérer ma liste</a> · l'étoile ★ d'une ligne l'ajoute ici.</p></div></details>
${old.length ? `<details><summary class="btn sm sec">${icon('file')}Copier un ancien devis</summary><div class="pop"><select id="copy-sel" aria-label="Devis à copier">${old.map((o) => `<option value="${o.id}">${U.esc([o.quote_ref, [o.first_name, o.last_name].filter(Boolean).join(' ') || U.displayPhone(o.phone) || o.email, o.work_type, o.quote_amount && Q.eur2(o.quote_amount)].filter(Boolean).join(' · '))}</option>`).join('')}</select><div class="actions"><button type="button" class="btn sm" id="copy-go" data-url="/app/demandes/${l.id}/devis?copier=">Copier ses lignes</button></div><p class="small muted">Remplace les lignes de ce devis.</p></div></details>` : ''}</div>
<table class="qedit"><thead><tr><th>Description</th><th style="width:72px">Qté</th><th style="width:84px">Unité</th><th style="width:112px" data-pricelabel>Prix HTVA (€)</th><th style="width:84px" class="v">TVA</th><th style="width:104px" class="n">Total</th><th style="width:112px"></th></tr></thead><tbody>${lines.map(row).join('')}</tbody></table>
<template id="ql-tpl">${row()}</template>
<div class="actions"><button type="button" class="btn sm sec" data-add="ligne">${icon('plus')}Ligne</button><button type="button" class="btn sm sec" data-add="titre">${icon('plus')}Titre</button><button type="button" class="btn sm sec" data-add="option">${icon('plus')}Option au choix du client</button></div>
<div class="banner" id="fossil" hidden><b>Chaudière gaz ou mazout ?</b> Depuis le 29 juillet 2025, sa fourniture et sa pose sont à 21 %, comme le brûleur, la régulation, le circulateur et l'évacuation des fumées. Radiateurs, tuyaux, entretien et réparations restent à 6 % si le logement a plus de 10 ans. Mettez chaque élément sur sa propre ligne.
<div class="actions"><button type="button" class="btn sm" id="fossil-fix">Mettre ces lignes à 21 %</button></div><label class="chk"><input type="checkbox" name="vat_ok" value="1" ${c.vat_ok ? 'checked' : ''}> J'ai vérifié : le taux de 6 % est correct pour ces lignes.</label></div>
<div class="row"><div><label>Régime de TVA</label><select name="regime">${Object.entries(Q.REGIMES).map(([k, t]) => `<option value="${k}" ${c.regime === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
<div data-client-vat><label>N° de TVA du client <span class="muted">(s'il est assujetti)</span></label><input name="client_vat" maxlength="20" value="${U.esc(c.client_vat || '')}" placeholder="BE 0123.456.789"></div></div>
<div class="row"><div><label>Remise</label><div class="duo"><input name="discount" inputmode="decimal" value="${fr(c.discount && c.discount.value)}" placeholder="0"><select name="discount_type" aria-label="Type de remise"><option value="pct">%</option><option value="eur" ${c.discount && c.discount.type === 'eur' ? 'selected' : ''}>€</option></select></div></div>
<div><label>Acompte à la commande</label><div class="duo"><input name="deposit" inputmode="decimal" value="${fr(c.deposit && c.deposit.value)}" placeholder="0"><select name="deposit_type" aria-label="Type d'acompte"><option value="pct">%</option><option value="eur" ${c.deposit && c.deposit.type === 'eur' ? 'selected' : ''}>€</option></select></div></div>
<div><label>Validité (jours)</label><input name="valid" type="number" min="1" max="365" value="${c.valid_days || p.valid}"></div>
<div><label>N° de devis</label><input name="ref" maxlength="30" value="${U.esc(c.ref)}"></div></div>
<label>Conditions et remarques (visibles par le client)</label><textarea name="notes" maxlength="2000" placeholder="Ex. Délai d'intervention : 2 semaines. Évacuation des déchets comprise.">${U.esc(c.notes || '')}</textarea>
${wd ? `<label>Droit de rétractation du client (14 jours)</label><select name="withdraw"><option value="oui">Oui, le client est informé (cas normal pour un particulier)</option><option value="non" ${c.withdraw === 'non' ? 'selected' : ''}>Non : exception (ex. réparation urgente demandée par le client)</option></select>` : ''}
<div class="qtot" data-totals></div>
<div class="actions"><button class="btn" name="action" value="send">${v ? 'Enregistrer et envoyer cette version' : 'Enregistrer et envoyer au client'}</button><button class="btn sec" name="action" value="save">Enregistrer le brouillon</button></div>
<p class="small muted">Le client reçoit le lien et le PDF. Il accepte en ligne en écrivant son nom ; les relances à J+${E.settingsOf(a).relances.days.join(', J+')} partent s'il ne répond pas.</p></div></form>
${data('devis-data', { prices: priceItems(a).map((x) => ({ label: x.label, unit: x.unit || '', price: x.price, vat: x.vat })), be: U.countryOf(a) === 'BE', labels: Q.L.fr, def })}
<script src="/devis-calc.js?v=1" defer></script><script src="/devis.js?v=1" defer></script>`, 'demandes'));
  }

  r.get('/demandes/:id/devis', withLead((req, res, l) => {
    const c = initial(req.account, l);
    const from = req.query.copier && db.prepare('SELECT * FROM leads WHERE id=? AND account_id=? AND quote_lines IS NOT NULL').get(req.query.copier, req.account.id);
    if (!from) return editor(req, res, l, c);
    const o = Q.draft(req.account, from);
    return editor(req, res, l, { ...c, lines: o.lines, notes: o.notes, discount: o.discount, deposit: o.deposit, valid_days: o.valid_days || c.valid_days, regime: o.regime === 'autoliq' ? c.regime : o.regime, vat_ok: false }, { copied: `${from.quote_ref || ''} (${[from.first_name, from.last_name].filter(Boolean).join(' ')})` });
  }));

  r.post('/demandes/:id/devis', withLead((req, res, l) => {
    const a = req.account, b = req.body || {}, errors = [];
    const read = Q.readLines(b, a, Q.ratesFor(a).some(([x]) => x === Number(b.vat)) ? Number(b.vat) : Q.defaultRate(a));
    const money = (k, label) => {
      const s = field(b[k], 20); if (!s) return null;
      const value = U.parseNumber(s), type = b[`${k}_type`] === 'eur' ? 'eur' : 'pct';
      if (!Number.isFinite(value) || value < 0 || (type === 'pct' && value > 100)) { errors.push(`${label} illisible : ${s}`); return { type, value: s }; }
      return value ? { type, value } : null;
    };
    const c = { lines: read.lines, regime: Q.REGIMES[b.regime] ? b.regime : Q.prefs(a).regime, discount: money('discount', 'Remise'), deposit: money('deposit', 'Acompte'), notes: String(b.notes || '').slice(0, 2000),
      valid_days: Math.min(365, Math.max(1, parseInt(b.valid, 10) || 30)), ref: field(b.ref, 30) || Q.nextRef(db, a), client_vat: field(b.client_vat, 20), withdraw: b.withdraw === 'non' ? 'non' : 'oui', vat_ok: b.vat_ok === '1' };
    errors.unshift(...read.errors);
    if (!c.lines.length) errors.push('Ajoutez au moins une ligne au devis.');
    const owner = Q.refOwner(db, a, c.ref, l.id);
    if (owner) errors.push(`Le n° ${c.ref} est déjà utilisé pour ${[owner.first_name, owner.last_name].filter(Boolean).join(' ') || 'un autre client'}. Prochain numéro libre : ${Q.nextRef(db, a)}.`);
    if (errors.length) return editor(req, res, l, c, { errors, status: 400 });
    const lines = c.lines.map(({ raw, ...x }) => x);
    const first = lines.find((x) => x.kind !== 'titre');
    E.updateLead(db, l.id, { quote_lines: JSON.stringify(lines), quote_vat: first ? first.vat : null, quote_regime: c.regime, quote_discount: c.discount && JSON.stringify(c.discount), quote_deposit: c.deposit && JSON.stringify(c.deposit),
      quote_notes: c.notes, quote_valid_days: c.valid_days, quote_ref: c.ref, client_vat: c.client_vat || null, quote_withdraw: c.withdraw, quote_vat_ok: c.vat_ok ? 1 : 0,
      // Tant que rien n'est envoyé, le montant suit le brouillon. Ensuite, il reste celui de la version envoyée ou acceptée.
      ...(QV.latest(db, l) ? {} : { quote_amount: Q.totals(lines, c).ttc }) });
    const labels = db.prepare('SELECT label FROM price_items WHERE account_id=?').all(a.id).map((x) => x.label);
    for (const x of lines) if (labels.includes(x.desc)) db.prepare('UPDATE price_items SET uses=uses+1 WHERE account_id=? AND label=?').run(a.id, x.desc);
    const fresh = E.getLead(db, l.id);
    if (b.action !== 'send') return back(res, `/app/demandes/${l.id}`, QV.latest(db, fresh) ? "Brouillon enregistré. Le client voit toujours la version déjà envoyée." : 'Devis enregistré (brouillon).');
    const bad = Q.problems(db, a, fresh);
    if (bad.length) return editor(req, res, fresh, c, { errors: bad, status: 400 });
    return sendNow(req, res, fresh);
  }));

  async function sendNow(req, res, l) {
    const a = req.account, v = QV.current(db, l), url = `/app/demandes/${l.id}`;
    if (v && v.state === 'accepte' && !QV.hasChanges(db, a, l)) return back(res, url, 'Ce devis est déjà accepté tel quel : rien à renvoyer.');
    const { sent, lead: fresh } = E.sendQuote(db, a, l.id);
    const none = `Devis prêt, mais pas envoyé : ${E.noContact(fresh)}. Copiez-lui le lien « Voir comme le client ».`;
    const r = sent ? D.summary(await E.deliver(db, l.id, ['devis']), { done: 'Devis envoyé au client', what: 'Devis', none }) : { ok: false, text: none };
    const left = E.relanceState(db, l.id).pending;
    if (r.ok && left) r.text += ` ${left} relance${left > 1 ? 's' : ''} programmée${left > 1 ? 's' : ''}.`;
    return (r.ok ? back : fail)(res, url, r.text);
  }
  r.post('/demandes/:id/devis/envoyer', withLead((req, res, l) => {
    const [problem] = Q.problems(db, req.account, l);
    if (problem) return fail(res, `/app/demandes/${l.id}/devis`, problem);
    return sendNow(req, res, l);
  }));
  r.post('/demandes/:id/devis/annuler-modifs', withLead((req, res, l) => {
    const v = QV.current(db, l);
    if (v) QV.restore(db, l, v);
    back(res, `/app/demandes/${l.id}`, 'Modifications annulées.');
  }));
  r.post('/demandes/:id/devis/annuler-version', withLead((req, res, l) => {
    const prev = l.status === 'devis_envoye' && E.backToAccepted(db, req.account, l.id);
    if (!prev) return fail(res, `/app/demandes/${l.id}`, "Aucune version acceptée à reprendre.");
    return back(res, `/app/demandes/${l.id}`, `La version ${prev.version}, acceptée, est à nouveau la version en cours.`);
  }));
  r.get('/demandes/:id/devis.pdf', withLead(async (req, res, l) => {
    const PDF = require('../quotepdf');
    const v = req.query.v ? QV.list(db, l.id).find((x) => x.version === Number(req.query.v)) : null;
    const cur = v || (QV.hasChanges(db, req.account, l) && Q.parse(l).length && QV.current(db, l).state !== 'accepte' ? null : QV.current(db, l));
    const pdf = cur ? await PDF.versionPdf(db, cur.id) : Q.parse(l).length ? await PDF.draftPdf(db, req.account, l) : null;
    if (!pdf) return fail(res, `/app/demandes/${l.id}`, "Ce client n'a pas encore de devis.");
    return PDF.send(res, pdf, cur ? PDF.fileName(cur) : 'devis-brouillon.pdf');
  }));
  r.post('/demandes/:id/devis/dictee', withLead(async (req, res) => {
    const text = field(req.body && req.body.text, 4000);
    res.json(text ? await require('../dictee').read(db, req.account, text) : { lines: [] });
  }));

  // ---------- Acompte ----------
  r.post('/demandes/:id/acompte', withLead(async (req, res, l) => {
    const a = req.account, b = req.body || {}, url = `/app/demandes/${l.id}`, v = QV.accepted(db, l), now = U.iso(new Date());
    if (!v) return fail(res, url, "Le devis n'est pas encore accepté.");
    if (b.action === 'recu') {
      const n = U.parseNumber(b.amount);
      if (!(n > 0) || n > (v.amount || Infinity)) return fail(res, url, `Montant reçu illisible ou supérieur au devis : ${b.amount || 'vide'}`);
      const at = /^\d{4}-\d{2}-\d{2}$/.test(b.on || '') && new Date(`${b.on}T10:00:00Z`) < U.addDays(new Date(), 1) ? `${b.on}T10:00:00.000Z` : now;
      E.updateLead(db, l.id, { deposit_received_at: at, deposit_received: Q.Calc.round2(n) });
      E.logEvent(db, a.id, l.id, 'acompte', `Acompte reçu : ${Q.eur2(n)}`);
      return back(res, url, 'Acompte noté comme reçu.');
    }
    if (b.action === 'annuler') { E.updateLead(db, l.id, { deposit_received_at: null, deposit_received: null }); E.logEvent(db, a.id, l.id, 'acompte', 'Acompte reçu : annulé'); return back(res, url, 'Corrigez puis enregistrez à nouveau.'); }
    const core = v.content.core, due = core.deposit ? Q.totals(core.lines, { ...core, chosen: v.chosen }).deposit : 0, iban = Q.prefs(a).iban;
    if (!due) return fail(res, url, 'Aucun acompte prévu dans ce devis.');
    const extra = { acompte: Q.eur2(due), iban, communication: v.ref || [l.last_name, l.first_name].filter(Boolean).join(' ') };
    if (b.action === 'note') { E.updateLead(db, l.id, { deposit_asked_at: now }); E.logEvent(db, a.id, l.id, 'acompte', `Acompte de ${Q.eur2(due)} demandé par vous`); return back(res, url, 'Noté : acompte demandé.'); }
    if (!iban) return fail(res, '/app/reglages/devis', 'Ajoutez votre IBAN pour demander un acompte.');
    if (b.action === 'whatsapp' && waDigits(l)) {
      E.updateLead(db, l.id, { deposit_asked_at: now }); E.logEvent(db, a.id, l.id, 'acompte', `Acompte de ${Q.eur2(due)} demandé par WhatsApp`);
      const s = E.settingsOf(a), t = l.lang === 'nl' ? { ...s.templates, ...s.templates_nl } : s.templates;
      return res.redirect(303, `https://wa.me/${waDigits(l)}?text=${encodeURIComponent(E.fill(t.acompte_whatsapp, { ...E.varsFor(a, l), ...extra }))}`);
    }
    if (!E.schedule(db, a, l, 'acompte', 'email', new Date(), { respectWindow: false, extra })) return fail(res, url, "La demande n'a pas pu partir : vérifiez l'e-mail du client.");
    E.updateLead(db, l.id, { deposit_asked_at: now }); E.logEvent(db, a.id, l.id, 'acompte', `Acompte de ${Q.eur2(due)} demandé par e-mail`);
    const sent = D.summary(await E.deliver(db, l.id, ['acompte']), { done: `Demande d'acompte de ${Q.eur2(due)} envoyée`, what: "Demande d'acompte" });
    return (sent.ok ? back : fail)(res, url, sent.text);
  }));

  // ---------- Liste de prix ----------
  const tabs = (on) => `<div class="tabs"><a class="${on === 'prix' ? 'on' : ''}" href="/app/prix">Ma liste de prix</a><a class="${on === 'reg' ? 'on' : ''}" href="/app/reglages/devis">Réglages de mes devis</a></div>`;
  r.get('/prix', (req, res) => {
    const a = req.account, items = priceItems(a), rates = Q.ratesFor(a);
    const sel = (val) => `<select name="vat" aria-label="TVA"><option value="">TVA habituelle</option>${rates.map(([x]) => `<option value="${x}" ${val === x ? 'selected' : ''}>${Q.pct(x)}</option>`).join('')}</select>`;
    const row = (x) => `<form method="post" action="/app/prix" class="pxrow">${x.id ? `<input type="hidden" name="id" value="${x.id}">` : ''}<input name="label" required maxlength="300" value="${U.esc(x.label || '')}" placeholder="Ex. Main-d'œuvre" aria-label="Description"><input name="unit" maxlength="12" value="${U.esc(x.unit || '')}" placeholder="h" aria-label="Unité"><input name="price" required inputmode="decimal" value="${fr(x.price)}" placeholder="Prix HTVA" aria-label="Prix HTVA">${sel(x.vat)}<button class="btn sm ${x.id ? 'sec' : ''}">${x.id ? 'Enregistrer' : 'Ajouter'}</button>${x.id ? '<button class="btn sm grey" name="action" value="supprimer" formnovalidate aria-label="Supprimer">✕</button>' : '<span></span>'}</form>`;
    res.send(appLayout(req, 'Ma liste de prix', `${pageHead('Ma liste de prix', 'Vos prestations et vos prix habituels, à insérer d\'un clic dans un devis. Prix hors TVA.')}${tabs('prix')}
<div class="card"><h3>Ajouter une ligne</h3>${row({})}</div>
<div class="card" style="margin-top:14px"><h3>${items.length} ligne${items.length > 1 ? 's' : ''}</h3>${items.length ? items.map(row).join('') : `<p class="muted small">Liste vide. Astuce : dans un devis, l'étoile ★ garde une ligne ici.</p>`}</div>`, 'prix'));
  });
  function saveItem(a, b) {
    const label = field(b.label, 300), price = U.parseNumber(b.price), vat = Q.ratesFor(a).some(([x]) => String(x) === String(b.vat)) ? Number(b.vat) : null;
    if (!label) return 'Indiquez une description.';
    if (!Number.isFinite(price)) return `Prix illisible : ${b.price || 'vide'}`;
    const same = db.prepare('SELECT id FROM price_items WHERE account_id=? AND label=?').get(a.id, label);
    if (b.id && same && same.id !== Number(b.id)) return `« ${label} » est déjà dans votre liste.`;
    if (b.id) db.prepare('UPDATE price_items SET label=?, unit=?, price=?, vat=? WHERE id=? AND account_id=?').run(label, field(b.unit, 12), Q.Calc.round2(price), vat, b.id, a.id);
    else if (!same && db.prepare('SELECT COUNT(*) n FROM price_items WHERE account_id=?').get(a.id).n >= 1000) return 'Votre liste est pleine (1000 lignes).';
    else db.prepare(`INSERT INTO price_items (account_id, label, unit, price, vat, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(account_id, label) DO UPDATE SET unit=excluded.unit, price=excluded.price, vat=excluded.vat`)
      .run(a.id, label, field(b.unit, 12), Q.Calc.round2(price), vat, U.iso(new Date()));
    return null;
  }
  r.post('/prix', (req, res) => {
    const a = req.account, b = req.body || {}, js = req.is('json');
    if (b.action === 'supprimer') { db.prepare('DELETE FROM price_items WHERE id=? AND account_id=?').run(Number(b.id) || 0, a.id); return back(res, '/app/prix', 'Ligne supprimée de votre liste.'); }
    const err = saveItem(a, b);
    if (js) return res.json({ ok: !err, error: err });
    return err ? fail(res, '/app/prix', err) : back(res, '/app/prix', 'Liste de prix enregistrée.');
  });

  // ---------- Réglages des devis ----------
  const settingsPage = (req, res, p, { err = '', status = 200 } = {}) => res.status(status).send(appLayout(req, 'Réglages de mes devis', `${pageHead('Réglages de mes devis', 'Repris dans chaque nouveau devis. Vous pouvez toujours les changer devis par devis.')}${tabs('reg')}
${err ? `<div class="flash err" role="alert">${U.esc(err)}</div>` : ''}<div class="card" style="max-width:720px"><form method="post" action="/app/reglages/devis">
<label>Votre régime de TVA</label><select name="regime"><option value="normal">Je facture la TVA (cas général)</option><option value="franchise" ${p.regime === 'franchise' ? 'selected' : ''}>Franchise de TVA : je ne facture pas de TVA</option></select>
<p class="small muted">La franchise concerne les petites entreprises qui l'ont demandée (chiffre d'affaires de 25 000 € par an au maximum en Belgique). En cas de doute, demandez à votre comptable.</p>
<label>Numéro de compte (IBAN), pour les acomptes</label><input name="iban" maxlength="42" value="${U.esc(p.iban)}" placeholder="BE00 0000 0000 0000" autocomplete="off">
<div class="row"><div><label>Acompte habituel (%)</label><input name="deposit" type="number" min="0" max="100" value="${U.esc(p.deposit || '')}" placeholder="0"></div><div><label>Validité habituelle (jours)</label><input name="valid" type="number" min="1" max="365" value="${U.esc(p.valid)}"></div></div>
<label>Vos conditions habituelles (visibles par le client)</label><textarea name="conditions" rows="6" maxlength="2000" placeholder="Ex. Solde à la fin du chantier. Évacuation des déchets comprise.">${U.esc(p.conditions)}</textarea>
<p><button class="btn">Enregistrer</button></p></form></div>`, 'prix'));
  r.get('/reglages/devis', (req, res) => settingsPage(req, res, Q.prefs(req.account)));
  r.post('/reglages/devis', (req, res) => {
    const b = req.body || {}, raw = field(b.iban, 42), iban = raw ? checkIban(raw) : '';
    const p = { regime: b.regime === 'franchise' ? 'franchise' : 'normal', iban: iban || raw, conditions: String(b.conditions || '').slice(0, 2000), valid: Math.min(365, Math.max(1, parseInt(b.valid, 10) || 30)), deposit: Math.min(100, Math.max(0, parseInt(b.deposit, 10) || 0)) };
    if (iban === null) return settingsPage(req, res, p, { err: "Cet IBAN semble incorrect : vérifiez les chiffres. Rien n'est encore enregistré.", status: 400 });
    db.prepare('UPDATE accounts SET quote_prefs=? WHERE id=?').run(JSON.stringify(p), req.account.id);
    return back(res, '/app/reglages/devis', 'Réglages de devis enregistrés.');
  });
  return r;
}

// ---------- Administration : textes qui attendent une relecture ----------
function admin(db) {
  const r = express.Router();
  r.get('/textes-devis', (req, res) => {
    const on = QV.withdrawalOn(db), t = QT.t('fr'), box = (s) => `<div class="ai-out" style="white-space:pre-wrap">${U.esc(s)}</div>`;
    const be = { country: 'BE' };
    res.send(appLayout(req, 'Textes à faire relire', `${pageHead('Textes à faire relire', 'Ce que lisent les clients sur les devis. À montrer à un comptable (TVA) et à un juriste (accord et rétractation).')}
<div class="card"><h3>Pour le juriste : droit de rétractation <span class="badge st-${on ? 'ok' : 'mut'}">${on ? 'Affiché aux clients' : 'Pas affiché'}</span></h3>
<p class="small">Tant que ce texte n'est pas relu, laissez-le éteint. Une fois activé, il s'ajoute à chaque nouveau devis envoyé à un particulier belge, avec le bouton « ${U.esc(t('wd_btn'))} » pendant 14 jours après l'accord.</p>
${[t('wd_1'), t('wd_2', '[artisan, adresse, e-mail]'), t('wd_3'), t('wd_4'), `Case facultative : ${t('wd_early')}`, t('wd_form', '[artisan, adresse, e-mail]')].map(box).join('')}
<form method="post" action="/admin/textes-devis" style="margin-top:10px" ${on ? '' : `onsubmit="return confirm('Un juriste a-t-il relu ce texte ?')"`}><input type="hidden" name="retractation" value="${on ? '0' : '1'}"><button class="btn ${on ? 'sec' : ''}">${on ? 'Ne plus afficher ce texte' : 'Un juriste l\'a relu : activer'}</button></form></div>
<div class="card" style="margin-top:14px"><h3>Pour le juriste : accord en ligne <span class="badge st-ok">Actif</span></h3>${[t('check', '2026-001'), t('proof')].map(box).join('')}<p class="small muted">Gardés avec l'accord : nom écrit par le client, date, heure, adresse IP, appareil, empreinte SHA-256 du devis, signature au doigt si elle est faite.</p></div>
<div class="card" style="margin-top:14px"><h3>Pour le comptable : mentions de TVA <span class="badge st-ok">Actives</span></h3>${[Q.rateInfo(be, 6)[2], ...Q.vatNotes(be, { regime: 'autoliq' }, null), ...Q.vatNotes(be, { regime: 'franchise' }, null)].map(box).join('')}<p class="small muted">Alerte affichée à l'artisan si une chaudière gaz ou mazout est mise à 6 %.</p></div>`, 'textes'));
  });
  r.post('/textes-devis', (req, res) => {
    const on = req.body.retractation === '1' ? '1' : '0';
    db.prepare("INSERT INTO app_config (key, value) VALUES ('retractation', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(on);
    back(res, '/admin/textes-devis', on === '1' ? 'Texte activé pour les prochains devis.' : 'Texte retiré des prochains devis.');
  });
  return r;
}

// ---------- Page du devis vue par le client ----------
const MAX_SIGNATURE = 120000;
/** Signature au doigt : image PNG de taille raisonnable, sinon ignorée. */
function readSignature(raw) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(raw || ''));
  if (!m || m[1].length > MAX_SIGNATURE) return null;
  const b = Buffer.from(m[1], 'base64');
  if (QF.sniff(b) !== 'image/png' || b.length < 24 || b.readUInt32BE(16) > 1600 || b.readUInt32BE(20) > 800) return null;
  return m[1];
}

function publicPages(db) {
  const r = express.Router();
  const noindex = '<meta name="robots" content="noindex">';
  const byToken = (tk) => db.prepare('SELECT * FROM leads WHERE token=?').get(tk);
  const accountOf = (l) => db.prepare('SELECT * FROM accounts WHERE id=?').get(l.account_id);
  const notFound = (res, lang) => { const t = I.t(lang); return res.status(404).send(publicLayout(t('not_found'), `<div class="card"><h1>${t('not_found')}</h1><p class="muted">${t('not_found_txt')}</p></div>`, { lang })); };
  const withLead = (fn) => (req, res, next) => { const l = byToken(req.params.token); if (!l) return notFound(res, I.pickLang(req)); return Promise.resolve(fn(req, res, l)).catch(next); };
  const own = (req, l) => !!(req.account && req.account.id === l.account_id);

  /** En-tête : artisan, client, numéro, version et dates. */
  function head(a, v, lang) {
    const c = v.content, l = Q.labels(lang), t = QT.t(lang), x = c.artisan, k = c.client;
    return `<div class="qhead"><div><b>${U.esc(x.name)}</b>${[x.address, x.bce && `${U.C(a).bizShort} ${x.bce}`, U.displayPhone(x.phone), x.email].filter(Boolean).map((s) => `<br>${U.esc(s)}`).join('')}</div>
<div><b>${l.client}</b>${[k.name, k.address, [k.postal_code, k.city].filter(Boolean).join(' '), c.core.client_vat && `${l.clientVat} ${c.core.client_vat}`].filter(Boolean).map((s) => `<br>${U.esc(s)}`).join('')}</div></div>
<p class="small muted">${[`${l.quote} ${U.esc(v.ref || '')}`.trim(), v.version > 1 && `${t('version')} ${v.version}`, `${l.date}${lang === 'nl' ? ':' : ' :'} ${QT.day(v.sent_at, lang)}`].filter(Boolean).join(' · ')}</p>`;
  }

  function page(req, res, lead, { error = '', values = {}, status = 200 } = {}) {
    const a = accountOf(lead), lang = I.pickLang(req, req.query.lang || (req.body && req.body.lang) ? null : lead.lang);
    const t = I.t(lang), q = QT.t(lang), mine = own(req, lead), preview = mine && req.query.apercu;
    const send = (body, extra = '') => res.status(status).send(publicLayout(`${t('quote')} · ${a.company_name}`, `<div class="card"><div class="muted small">${U.esc(a.company_name)}</div>${body}
${a.phone ? `<p class="small muted">${t('or_call')} <a href="tel:${U.esc(a.phone)}">${U.esc(U.displayPhone(a.phone))}</a></p>` : ''}</div>${extra}`, { color: a.primary_color, lang, meta: noindex }));
    let v = QV.current(db, lead), draft = false;
    // Aperçu de l'artisan : son brouillon, s'il diffère de ce que le client a reçu.
    if (preview && Q.parse(lead).length && (!v || QV.hasChanges(db, a, lead))) {
      const now = new Date(), core = Q.draft(a, lead);
      draft = true;
      v = { state: 'brouillon', version: v ? v.version + 1 : 1, ref: core.ref, sent_at: U.iso(now), valid_until: QV.validUntil(now, core.valid_days), chosen: [], amount: QV.amountOf(core),
        content: { core: { ...core, withdraw: QV.withdrawalOn(db) && core.regime !== 'autoliq' && !core.client_vat && core.withdraw !== 'non' }, artisan: { name: a.company_name, address: a.address, bce: a.siret, phone: a.phone, email: a.email, iban: Q.prefs(a).iban }, client: { name: [lead.first_name, lead.last_name].filter(Boolean).join(' '), address: lead.address, postal_code: lead.postal_code, city: lead.city } } };
    }
    if (!v) return send(`<h1>${q('not_ready')}</h1><p>${U.esc(q('not_ready_txt', a.company_name))}</p>`);
    const core = v.content.core, detailed = core.lines.length > 0, open = !draft && QV.isOpen(lead, v), accepted = v.state === 'accepte';
    if (!draft && !mine) E.quoteViewed(db, lead);
    const waiting = open || (lead.status === 'devis_envoye' && v.state === 'envoye'); // y compris expiré : le client peut encore demander un appel
    const prev = v.state === 'envoye' && QV.accepted(db, lead);
    const choix = req.query.choix, chosen = accepted ? v.chosen : (Array.isArray(values.opt) ? values.opt : values.opt ? [values.opt] : []).map(Number);
    const box = draft ? '<div class="banner">Aperçu de votre brouillon : le client ne le voit pas encore.</div>'
      : v.state === 'retracte' ? `<div class="flash">${q('withdrawn', QT.dateTime(v.withdrawn_at, lang))}</div>`
      : accepted ? `<div class="flash">${icon('check')} ${v.decided_by === 'client' ? U.esc(q('done', QT.dateTime(v.decided_at, lang), v.signer_name)) : q('done_by_pro', QT.day(v.decided_at || v.sent_at, lang))}</div>`
      : v.state === 'refuse' || lead.client_response === 'refuse' ? `<div class="flash">${q('refused')}</div>`
      : !waiting ? `<div class="flash">${q('closed')}</div>`
      : !open ? `<div class="banner">${q('expired', QT.day(v.valid_until, lang))}</div>`
      : lead.client_response === 'rappel' ? `<div class="flash">${q('callback')}</div>` : '';
    const tot = detailed ? Q.totals(core.lines, { ...core, chosen }) : null;
    const thanks = accepted && req.query.r === 'ok' ? `<p><b>${q('thanks_ok')}</b>${lead.email ? ` ${U.esc(q('copy_sent', lead.email))}` : ''}</p>${tot && tot.deposit && v.content.artisan.iban && !lead.deposit_received_at ? `<p>${U.esc(q('deposit_due', Q.eur2(tot.deposit), v.content.artisan.iban, v.ref))}</p>` : ''}` : req.query.r === 'garde' ? `<p><b>${q('m_change_no')}</b></p>` : '';
    const contact = [v.content.artisan.name, v.content.artisan.address, v.content.artisan.email].filter(Boolean).join(', ');
    const withdrawInfo = core.withdraw ? `<details class="small wd"><summary>${q('wd_t')}</summary>${[q('wd_1'), q('wd_2', contact), q('wd_3'), q('wd_4')].map((s) => `<p>${U.esc(s)}</p>`).join('')}<p><b>${q('wd_form_t')}</b></p><p style="white-space:pre-wrap">${U.esc(q('wd_form', contact))}</p></details>` : '';
    const btn = (c, label, cls) => `<form method="post" style="margin:6px 0"><input type="hidden" name="choix" value="${c}"><input type="hidden" name="lang" value="${lang}"><input type="hidden" name="v" value="${v.id || ''}"><button class="btn ${cls}" style="width:100%;${choix === c ? 'outline:3px solid #000' : ''}">${label}</button></form>`;
    const total = v.amount != null || tot ? ` ${q('for_total')} <span data-total style="white-space:nowrap">${Q.eur2(tot ? tot.ttc : v.amount)}</span>` : '';
    const form = open ? `<form method="post" id="accept" class="accept${choix === 'ok' ? ' hot' : ''}"><h2 style="margin-top:0">${q('accept_h')}</h2>${error ? `<div class="flash err" role="alert">${U.esc(error)}</div>` : ''}
<input type="hidden" name="choix" value="ok"><input type="hidden" name="lang" value="${lang}"><input type="hidden" name="v" value="${v.id}">
<label for="nom">${q('name')}</label><input id="nom" name="nom" required minlength="3" maxlength="80" autocomplete="name" value="${U.esc(values.nom || '')}">
<details class="sigbox"><summary>${q('sign')}</summary><canvas id="sig" width="600" height="180" aria-label="${q('sign')}"></canvas><button type="button" class="btn sm grey" id="sig-clear">${q('sign_clear')}</button><input type="hidden" name="signature"></details>
<label class="chk"><input type="checkbox" name="accord" value="1" required ${values.accord ? 'checked' : ''}> ${U.esc(q('check', v.ref))}</label>
${core.withdraw ? `<label class="chk small"><input type="checkbox" name="early" value="1" ${values.early ? 'checked' : ''}> ${q('wd_early')}</label>` : ''}
<button class="btn ok" style="width:100%"><span>${q('accept_btn')}${total}</span></button><p style="margin-top:10px" class="small muted">${q('proof')}</p></form>` : '';
    const file = !draft && v.file_mime ? `<p><a class="btn sec" style="width:100%" href="/c/${U.esc(lead.token)}/devis" target="_blank" rel="noopener">${t(v.file_mime === 'application/pdf' ? 'see_pdf' : 'see_photo')}</a></p>` : '';
    const pdf = !draft && (detailed || accepted) ? `<p class="small"><a href="/c/${U.esc(lead.token)}/devis.pdf" target="_blank" rel="noopener">${icon('file')} ${q('pdf')}</a></p>` : '';
    return send(`<h1>${t('quote')}${lead.work_type ? (lang === 'nl' ? ': ' : ' : ') + U.esc(I.workLabel(lead.work_type, lang)) : ''}</h1>${box}${thanks}
${prev ? `<div class="banner info">${q('replaces', prev.version)}</div>` : ''}
${detailed ? head(a, v, lang) + (open && core.lines.some((x) => x.kind === 'option') ? `<p class="small">${q('options')}</p>` : '') + Q.table(a, core, lang, { chosen, tick: open }) : v.amount != null ? `<p>${t('amount')} : <b>${Q.eur2(v.amount)}</b>${v.ref ? ` · ${t('ref')} ${U.esc(v.ref)}` : ''}</p>` : ''}
${detailed && v.valid_until && !accepted ? `<p class="small muted">${Q.labels(lang).until(QT.day(v.valid_until, lang))}</p>` : ''}${file}${pdf}${withdrawInfo}
<div class="noprint">${form}${open ? `<h2>${q('other')}</h2>${btn('rappel', t('c_rappel'), 'sec')}${btn('non', prev ? q('c_change_no') : t('c_non'), 'grey')}` : waiting ? btn('rappel', q('expired_ask'), 'sec') : ''}
${!draft && QV.canWithdraw(v) ? `<p><a class="btn sm grey" href="/c/${U.esc(lead.token)}/retractation${lang === 'nl' ? '?lang=nl' : ''}">${q('wd_btn')}</a> <span class="small muted">${q('wd_until', QT.day(QV.withdrawUntil(v), lang))}</span></p>` : ''}
${waiting ? `<p class="small"><a class="muted" href="/desinscription/${U.esc(lead.token)}${lang === 'nl' ? '?lang=nl' : ''}">${q('unsub')}</a></p>` : ''}</div>`,
    open ? `${data('client-data', { core: { lines: core.lines, regime: core.regime, discount: core.discount, deposit: core.deposit }, labels: { ...Q.labels(lang), valid: 0, until: 0 } })}<script src="/devis-calc.js?v=1" defer></script><script src="/devis-client.js?v=1" defer></script>` : '');
  }

  r.get('/c/:token', withLead((req, res, l) => page(req, res, l)));
  r.post('/c/:token', withLead((req, res, l) => {
    const b = req.body || {}, lang = I.pickLang(req, l.lang), q = QT.t(lang), nl = lang === 'nl' ? '&lang=nl' : '';
    const v = QV.current(db, l), here = `/c/${l.token}`, bad = (error, status = 400) => page(req, res, E.getLead(db, l.id), { error, values: b, status });
    if (b.choix === 'rappel') { E.clientChoice(db, l, 'rappel'); E.processDue(db).catch(() => {}); return res.redirect(303, `${here}?r=rappel${nl}`); }
    if (!['ok', 'non'].includes(b.choix)) return res.redirect(303, here);
    if (!QV.isOpen(l, v)) return res.redirect(303, `${here}?r=clos${nl}`);
    // L'artisan a envoyé une nouvelle version pendant que le client lisait l'ancienne.
    if (Number(b.v) !== v.id) return bad(q('err_changed'), 409);
    if (b.choix === 'non') { const out = E.clientChoice(db, l, 'non', { ip: req.ip, ua: req.headers['user-agent'] }); E.processDue(db).catch(() => {}); return res.redirect(303, `${here}?r=${out.kept ? 'garde' : 'non'}${nl}`); }
    const nom = field(b.nom, 80).replace(/\s+/g, ' ');
    if ((nom.match(/\p{L}/gu) || []).length < 3) return bad(q('err_name'));
    if (b.accord !== '1') return bad(q('err_check'));
    E.clientChoice(db, l, 'ok', { name: nom, ip: req.ip, ua: req.headers['user-agent'], chosen: Array.isArray(b.opt) ? b.opt : b.opt ? [b.opt] : [], startEarly: v.content.core.withdraw && b.early === '1', signature: readSignature(b.signature) });
    E.processDue(db).catch(() => {});
    return res.redirect(303, `${here}?r=ok${nl}`);
  }));
  // Fichier du devis fait ailleurs, tel qu'il a été envoyé.
  r.get('/c/:token/devis', withLead((req, res, l) => {
    const f = QV.file(db, QV.current(db, l)) || (own(req, l) && QF.get(db, l.id));
    return f ? QF.send(res, f) : notFound(res, I.pickLang(req));
  }));
  r.get('/c/:token/devis.pdf', withLead(async (req, res, l) => {
    const PDF = require('../quotepdf'), v = QV.current(db, l);
    if (!v || (!v.content.core.lines.length && v.state === 'envoye')) return notFound(res, I.pickLang(req));
    return PDF.send(res, await PDF.versionPdf(db, v.id), PDF.fileName(v));
  }));

  // ---- Rétractation en ligne : déclaration, puis confirmation, puis accusé de réception ----
  r.get('/c/:token/retractation', withLead((req, res, l) => withdrawPage(req, res, l)));
  function withdrawPage(req, res, l, error = '') {
    const a = accountOf(l), lang = I.pickLang(req, req.query.lang || (req.body && req.body.lang) ? null : l.lang), q = QT.t(lang), v = QV.accepted(db, l), wrap = (h) => res.status(error ? 400 : 200).send(publicLayout(q('wd_page'), `<div class="card"><div class="muted small">${U.esc(a.company_name)}</div><h1>${q('wd_page')}</h1>${h}</div>`, { color: a.primary_color, lang, meta: noindex }));
    if (!QV.canWithdraw(v)) return wrap(`<p>${q('wd_closed')}</p><p><a href="/c/${U.esc(l.token)}">${q('e_copy')}</a></p>`);
    return wrap(`${error ? `<div class="flash err" role="alert">${U.esc(error)}</div>` : ''}<p>${U.esc(q('mail_quote', v))}. ${U.esc(q('done', QT.dateTime(v.decided_at, lang), v.signer_name))}</p><form method="post"><input type="hidden" name="lang" value="${lang}"><label for="nom">${q('name')}</label><input id="nom" name="nom" required minlength="3" maxlength="80" value="${U.esc(v.signer_name || '')}">
${l.email ? `<p class="small muted">E-mail : ${U.esc(l.email)}</p>` : '<label for="mail">E-mail</label><input id="mail" name="email" type="email" required>'}<p><button class="btn danger" style="width:100%">${q('wd_confirm')}</button></p></form>`);
  }
  r.post('/c/:token/retractation', withLead((req, res, l) => {
    const lang = I.pickLang(req, l.lang), q = QT.t(lang), nom = field(req.body.nom, 80), email = field(req.body.email, 160).toLowerCase();
    if ((nom.match(/\p{L}/gu) || []).length < 3) return withdrawPage(req, res, l, q('err_name'));
    // Adresse donnée pour l'accusé de réception : gardée si la fiche n'en avait pas.
    if (!l.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) E.updateLead(db, l.id, { email });
    const out = E.withdraw(db, E.getLead(db, l.id), { name: nom });
    if (!out.ok) return withdrawPage(req, res, l);
    E.processDue(db).catch(() => {});
    return res.send(publicLayout(q('wd_page'), `<div class="card"><h1>${q('wd_done', QT.dateTime(out.at, lang))}</h1><p>${q('wd_ack')}</p><p><a href="/c/${U.esc(l.token)}/devis.pdf">${q('pdf')}</a></p></div>`, { lang, meta: noindex }));
  }));
  return r;
}

module.exports = { app, admin, publicPages, quoteCard, checkIban, readSignature };
