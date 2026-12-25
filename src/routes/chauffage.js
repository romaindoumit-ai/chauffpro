// Pack chauffagiste : appareils de chaque client, entretiens réalisés et attestations d'entretien.
// Visible pour les comptes dont le métier est « chauffagiste ».
const express = require('express');
const U = require('../util');
const E = require('../engine');
const D = require('../delivery');
const TR = require('../trades');
const { appLayout, publicLayout, fullName, icon } = require('../views');

const KINDS = ['Chaudière', 'Pompe à chaleur', 'Chauffe-eau / boiler', 'Poêle / insert', 'Climatisation'];
const FUELS = ['Gaz naturel', 'Mazout', 'Propane', 'Électricité', 'Pellets / bois'];
const RESULTS = { conforme: 'Conforme', remarques: 'Conforme avec remarques', non_conforme: 'Non conforme : à remettre en état' };
const enabled = (a) => TR.tradeKey(a.trade) === 'chauffagiste';
const num = (x) => { const n = parseFloat(String(x ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const ymd = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(x || '') ? x : null);
const dateFr = (s) => (s ? new Date(`${s}T12:00:00Z`).toLocaleDateString('fr-BE', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const eqName = (e) => [e.kind, [e.brand, e.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || 'Appareil';

/** Fiches du même client (même mobile ou même e-mail) : ses appareils suivent toutes ses demandes. */
function clientLeadIds(db, l) {
  return db.prepare(`SELECT id FROM leads WHERE account_id=? AND (id=? OR (phone<>'' AND phone=?) OR (email<>'' AND email=?))`).all(l.account_id, l.id, l.phone || '-', l.email || '-').map((r) => r.id);
}
function equipmentsOf(db, l) {
  const ids = clientLeadIds(db, l);
  return db.prepare(`SELECT * FROM equipments WHERE account_id=? AND lead_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(l.account_id, ...ids);
}
const lastMaint = (db, eqId) => db.prepare('SELECT * FROM maintenances WHERE equipment_id=? ORDER BY done_on DESC, id DESC LIMIT 1').get(eqId);

/** Carte « Chaudières et entretiens » sur la fiche client. */
function card(db, a, l) {
  if (!enabled(a)) return '';
  const eqs = equipmentsOf(db, l);
  const sel = (name, list, v = '') => `<select name="${name}"><option value="">–</option>${list.map((x) => `<option ${x === v ? 'selected' : ''}>${U.esc(x)}</option>`).join('')}</select>`;
  const rows = eqs.map((e) => {
    const m = lastMaint(db, e.id);
    const late = m && m.next_on && m.next_on < new Date().toISOString().slice(0, 10);
    return `<div class="eq"><b>${U.esc(eqName(e))}</b><div class="small muted">${U.esc([e.fuel, e.power_kw && `${String(e.power_kw).replace('.', ',')} kW`, e.installed_year && `installé en ${e.installed_year}`, e.serial && `n° ${e.serial}`].filter(Boolean).join(' · '))}</div>
<div class="small">${m ? `Dernier entretien le ${dateFr(m.done_on)} · ${U.esc(RESULTS[m.result] || '')} · <a href="/app/entretiens/${m.id}/attestation">attestation</a>${m.next_on ? ` · prochain : <b${late ? ' style="color:#e03131"' : ''}>${dateFr(m.next_on)}</b>` : ''}` : 'Aucun entretien enregistré'}</div>
<p class="actions"><a class="btn sm" href="/app/demandes/${l.id}/entretien?appareil=${e.id}">Enregistrer un entretien</a></p></div>`;
  }).join('');
  return `<div class="card" style="margin-top:14px"><h3>${icon('flame')}Appareils et entretiens</h3>${rows || '<p class="small muted">Notez la chaudière ou la pompe à chaleur du client : vous retrouverez la marque, le modèle et l\'historique à chaque passage, et vous ferez l\'attestation d\'entretien en 2 minutes.</p>'}
<details${eqs.length ? '' : ' open'}><summary class="small"><b>+ Ajouter un appareil</b></summary><form method="post" action="/app/demandes/${l.id}/appareils">
<div class="row"><div><label>Type</label>${sel('kind', KINDS, 'Chaudière')}</div><div><label>Énergie</label>${sel('fuel', FUELS)}</div></div>
<div class="row"><div><label>Marque</label><input name="brand" placeholder="Vaillant, Viessmann, Bulex…"></div><div><label>Modèle</label><input name="model"></div></div>
<div class="row"><div><label>Puissance (kW)</label><input name="power_kw" inputmode="decimal"></div><div><label>Année d'installation</label><input name="installed_year" inputmode="numeric"></div><div><label>N° de série</label><input name="serial"></div></div>
<label>Emplacement / remarques</label><input name="notes" placeholder="Cave, grenier, accès…"><p><button class="btn sm">Ajouter l'appareil</button></p></form></details></div>`;
}

/** Le contenu de l'attestation (page imprimable dans l'appli et page publique pour le client). */
function attestation(db, m) {
  const a = db.prepare('SELECT * FROM accounts WHERE id=?').get(m.account_id);
  const l = db.prepare('SELECT * FROM leads WHERE id=?').get(m.lead_id) || {};
  const e = db.prepare('SELECT * FROM equipments WHERE id=?').get(m.equipment_id) || {};
  const v = (x, unit) => (x == null || x === '' ? '–' : `${String(x).replace('.', ',')}${unit ? ' ' + unit : ''}`);
  const row = (k, x) => `<tr><th>${k}</th><td>${x}</td></tr>`;
  return `<div class="attest"><div class="qhead"><div><b>${U.esc(a.company_name)}</b>${a.address ? `<br>${U.esc(a.address)}` : ''}${a.siret ? `<br>${U.C(a).bizShort} ${U.esc(a.siret)}` : ''}${a.phone ? `<br>${U.esc(U.displayPhone(a.phone))}` : ''}
${a.agrement ? `<br>Agrément n° ${U.esc(a.agrement)}` : ''}</div><div><b>Client</b><br>${fullName(l)}${l.address ? `<br>${U.esc(l.address)}` : ''}${l.postal_code || l.city ? `<br>${U.esc([l.postal_code, l.city].filter(Boolean).join(' '))}` : ''}</div></div>
<h1 style="margin-top:18px">Attestation d'entretien</h1><p class="small muted">N° ${U.esc(m.ref || String(m.id))} · entretien réalisé le ${dateFr(m.done_on)}${m.technician ? ` par ${U.esc(m.technician)}` : ''}</p>
<h3>Appareil</h3><table class="kv">${row('Type', U.esc(e.kind || '–'))}${row('Marque et modèle', U.esc([e.brand, e.model].filter(Boolean).join(' ') || '–'))}${row('Énergie', U.esc(e.fuel || '–'))}${row('Puissance', v(e.power_kw, 'kW'))}${row('Année d\'installation', v(e.installed_year))}${row('N° de série', U.esc(e.serial || '–'))}</table>
<h3>Travaux réalisés</h3><p style="white-space:pre-wrap">${U.esc(m.works || '–')}</p>
<h3>Mesures de combustion</h3><table class="kv">${row('CO (ppm)', v(m.co_ppm))}${row('CO₂', v(m.co2_pct, '%'))}${row('O₂', v(m.o2_pct, '%'))}${row('Température des fumées', v(m.flue_temp, '°C'))}${row('Rendement de combustion', v(m.efficiency, '%'))}${row('Tirage', v(m.draught_pa, 'Pa'))}</table>
<h3>Conclusion</h3><p><b>${U.esc(RESULTS[m.result] || '–')}</b></p>${m.remarks ? `<p style="white-space:pre-wrap">${U.esc(m.remarks)}</p>` : ''}
${m.next_on ? `<p>Prochain entretien conseillé : <b>${dateFr(m.next_on)}</b></p>` : ''}
<div class="sign"><div>Signature du technicien</div><div>Signature du client</div></div>
<p class="small muted">Attestation établie avec Ouvrago. Pour le contrôle périodique réglementaire (PEB chauffage en Région bruxelloise, ou équivalent), utilisez en plus le formulaire officiel lorsqu'il est exigé.</p></div>`;
}

module.exports = (db) => {
  const r = express.Router();
  const lead = (req) => db.prepare('SELECT * FROM leads WHERE id=? AND account_id=?').get(req.params.id, req.account.id);
  const back = (res, url, ok) => res.redirect(`${url}${url.includes('?') ? '&' : '?'}ok=${encodeURIComponent(ok)}`);

  r.post('/demandes/:id/appareils', (req, res) => {
    const l = lead(req); if (!l || !enabled(req.account)) return res.redirect('/app/demandes');
    const b = req.body;
    db.prepare('INSERT INTO equipments (account_id, lead_id, kind, brand, model, fuel, power_kw, serial, installed_year, notes, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(req.account.id, l.id, String(b.kind || '').slice(0, 60), String(b.brand || '').trim().slice(0, 60), String(b.model || '').trim().slice(0, 80), String(b.fuel || '').slice(0, 40), num(b.power_kw), String(b.serial || '').trim().slice(0, 60),
        parseInt(b.installed_year, 10) || null, String(b.notes || '').trim().slice(0, 300), U.iso(new Date()));
    E.logEvent(db, req.account.id, l.id, 'appareil', `Appareil ajouté : ${eqName(b)}`);
    back(res, `/app/demandes/${l.id}`, 'Appareil enregistré.');
  });

  r.get('/demandes/:id/entretien', (req, res) => {
    const a = req.account, l = lead(req); if (!l || !enabled(a)) return res.redirect('/app/demandes');
    const e = equipmentsOf(db, l).find((x) => x.id === Number(req.query.appareil)); if (!e) return res.redirect(`/app/demandes/${l.id}`);
    const prev = lastMaint(db, e.id);
    const today = new Date().toISOString().slice(0, 10);
    const next = E.addMonths(new Date(), E.settingsOf(a).entretien.months || 12).toISOString().slice(0, 10);
    const n = (name, label, unit) => `<div><label>${label}${unit ? ` (${unit})` : ''}</label><input name="${name}" inputmode="decimal"></div>`;
    res.send(appLayout(req, 'Entretien', `<a class="back" href="/app/demandes/${l.id}">${icon('left')}${fullName(l)}</a><h1>Entretien · ${U.esc(eqName(e))}</h1>
${prev ? `<p class="small muted">Dernier entretien le ${dateFr(prev.done_on)} : ${U.esc(RESULTS[prev.result] || '')}${prev.co_ppm != null ? ` · CO ${prev.co_ppm} ppm` : ''}${prev.efficiency != null ? ` · rendement ${prev.efficiency} %` : ''}</p>` : ''}
<form method="post" action="/app/demandes/${l.id}/entretien?appareil=${e.id}"><div class="card">
<div class="row"><div><label>Date de l'entretien</label><input type="date" name="done_on" value="${today}" required></div><div><label>Technicien</label><input name="technician" value="${U.esc(a.owner_name || '')}"></div></div>
<label>Travaux réalisés</label><textarea name="works">${U.esc(prev ? prev.works : 'Nettoyage du corps de chauffe et du brûleur\nContrôle des sécurités et de l\'étanchéité\nRéglage de la combustion\nContrôle du vase d\'expansion et de la pression')}</textarea>
<h3>Mesures de combustion</h3><div class="row">${n('co_ppm', 'CO', 'ppm')}${n('co2_pct', 'CO₂', '%')}${n('o2_pct', 'O₂', '%')}</div><div class="row">${n('flue_temp', 'T° fumées', '°C')}${n('efficiency', 'Rendement', '%')}${n('draught_pa', 'Tirage', 'Pa')}</div>
<label>Conclusion</label><select name="result">${Object.entries(RESULTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
<label>Remarques pour le client</label><textarea name="remarks" placeholder="Ex. Prévoir le remplacement du vase d'expansion."></textarea>
<div class="row"><div><label>Prochain entretien conseillé</label><input type="date" name="next_on" value="${next}"></div><div></div></div>
<label class="chk"><input type="checkbox" name="send" value="1" ${l.email ? 'checked' : 'disabled'}> Envoyer l'attestation au client par e-mail${l.email ? '' : ' (pas d\'e-mail sur la fiche)'}</label>
<p class="small muted">Le rappel d'entretien automatique est reprogrammé à la date du prochain entretien.</p>
<p><button class="btn">Enregistrer l'entretien</button></p></div></form>`, 'demandes'));
  });

  r.post('/demandes/:id/entretien', async (req, res) => {
    const a = req.account, l = lead(req); if (!l || !enabled(a)) return res.redirect('/app/demandes');
    const e = equipmentsOf(db, l).find((x) => x.id === Number(req.query.appareil)); if (!e) return res.redirect(`/app/demandes/${l.id}`);
    const b = req.body;
    const done = ymd(b.done_on) || new Date().toISOString().slice(0, 10), next = ymd(b.next_on);
    const y = done.slice(0, 4);
    const count = db.prepare(`SELECT COUNT(*) n FROM maintenances WHERE account_id=? AND done_on LIKE ?`).get(a.id, `${y}-%`).n;
    const info = db.prepare(`INSERT INTO maintenances (account_id, lead_id, equipment_id, done_on, technician, works, co_ppm, co2_pct, o2_pct, flue_temp, efficiency, draught_pa, result, remarks, next_on, ref, token, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(a.id, l.id, e.id, done, String(b.technician || '').slice(0, 80), String(b.works || '').slice(0, 2000), num(b.co_ppm), num(b.co2_pct), num(b.o2_pct), num(b.flue_temp), num(b.efficiency), num(b.draught_pa),
      RESULTS[b.result] ? b.result : 'conforme', String(b.remarks || '').slice(0, 2000), next, `E${y}-${String(count + 1).padStart(3, '0')}`, U.token(), U.iso(new Date()));
    const m = db.prepare('SELECT * FROM maintenances WHERE id=?').get(Number(info.lastInsertRowid));
    let msg = `Entretien enregistré (attestation ${m.ref}).`;
    if (next) { const n = E.scheduleMaintenance(db, a, l, new Date(), new Date(`${next}T09:00:00Z`)); if (n) msg += ` Rappel programmé pour le ${dateFr(next)}.`; }
    if (b.send && l.email) {
      const url = `${E.BASE()}/attestation/${m.token}`;
      if (E.schedule(db, a, l, 'attestation', 'email', new Date(), { respectWindow: false, buttons: [{ label: require('../i18n').t(l.lang)('e_attest'), href: url, primary: true }] })) msg += ` ${D.summary(await E.deliver(db, l.id, ['attestation']), { done: 'Attestation envoyée au client', what: 'Attestation' }).text.replace(/ Envoyez-le par WhatsApp.*/, '')}`;
      else msg += ` Attestation non envoyée : ${E.noContact(l)}.`;
    }
    E.logEvent(db, a.id, l.id, 'entretien', `Entretien du ${dateFr(done)} enregistré : ${eqName(e)} · ${RESULTS[m.result]}`);
    back(res, `/app/demandes/${l.id}`, msg);
  });

  r.get('/entretiens/:mid/attestation', (req, res) => {
    const m = db.prepare('SELECT * FROM maintenances WHERE id=? AND account_id=?').get(req.params.mid, req.account.id); if (!m) return res.redirect('/app');
    res.send(appLayout(req, `Attestation ${m.ref}`, `<p class="small noprint"><a href="/app/demandes/${m.lead_id}">Fiche client</a> · <a href="#" onclick="print();return false">Imprimer ou enregistrer en PDF</a> · lien pour le client : <a href="/attestation/${m.token}" target="_blank">${E.BASE()}/attestation/${m.token}</a></p><div class="card">${attestation(db, m)}</div>`, 'entretiens'));
  });

  // Liste de tous les appareils suivis, avec la date du prochain entretien
  r.get('/entretiens', (req, res) => {
    const a = req.account; if (!enabled(a)) return res.redirect('/app');
    const rows = db.prepare(`SELECT e.*, l.first_name, l.last_name, l.phone, l.email, l.city, m.done_on, m.next_on, m.result, m.id mid FROM equipments e JOIN leads l ON l.id=e.lead_id
      LEFT JOIN maintenances m ON m.id=(SELECT id FROM maintenances WHERE equipment_id=e.id ORDER BY done_on DESC, id DESC LIMIT 1) WHERE e.account_id=? ORDER BY COALESCE(m.next_on,'9999'), e.id`).all(a.id);
    const today = new Date().toISOString().slice(0, 10), soon = U.addDays(new Date(), 60).toISOString().slice(0, 10);
    const tag = (r) => (!r.next_on ? '' : r.next_on < today ? '<span class="badge st-err">En retard</span>' : r.next_on <= soon ? '<span class="badge st-warn">Bientôt</span>' : '');
    res.send(appLayout(req, 'Entretiens', `<h1>Appareils et entretiens</h1><p class="muted">${rows.length} appareil(s) suivi(s). Ajoutez un appareil depuis la fiche d'un client.</p>
${rows.length ? `<table><tr><th>Client</th><th>Appareil</th><th>Dernier entretien</th><th>Prochain</th></tr>${rows.map((x) => `<tr><td><a href="/app/demandes/${x.lead_id}">${fullName(x)}</a><div class="small muted">${U.esc(x.city || '')}</div></td><td>${U.esc(eqName(x))}<div class="small muted">${U.esc(x.fuel || '')}</div></td>
<td>${x.done_on ? `${dateFr(x.done_on)} · <a href="/app/entretiens/${x.mid}/attestation">attestation</a>` : '<span class="muted">–</span>'}</td><td>${x.next_on ? dateFr(x.next_on) : '–'} ${tag(x)}</td></tr>`).join('')}</table>` : ''}`, 'entretiens'));
  });
  return r;
};

/** Page publique de l'attestation (lien envoyé au client). */
module.exports.publicRoutes = (db) => {
  const r = express.Router();
  r.get('/attestation/:token', (req, res) => {
    const m = db.prepare('SELECT * FROM maintenances WHERE token=?').get(req.params.token);
    if (!m) return res.status(404).send(publicLayout('Page introuvable', '<div class="card"><h1>Page introuvable</h1></div>'));
    const a = db.prepare('SELECT * FROM accounts WHERE id=?').get(m.account_id);
    res.send(publicLayout(`Attestation d'entretien · ${a.company_name}`, `<div class="card">${attestation(db, m)}<p class="noprint"><a href="#" onclick="print();return false">Imprimer ou enregistrer en PDF</a></p></div>`, { color: a.primary_color }));
  });
  return r;
};
module.exports.card = card;
module.exports.enabled = enabled;
