// Export complet : un fichier Excel lisible (clients, projets, lignes des devis, messages, historique, entretiens),
// chaque devis dans un fichier à part, et les fichiers joints. L'artisan reste propriétaire de ses données.
const express = require('express');
const U = require('../util');
const C = require('../clients');
const Q = require('../quotes');
const IM = require('../images');
const { zipTo } = require('../zip');
const { xlsx } = require('../xlsx');
const { limiter } = require('../security');
const { STATUSES, SOURCES, KINDS } = require('../defaults');
const { appLayout, pageHead, head } = require('../views');

const SENT = { en_attente: 'Programmé', envoye: 'Envoyé', simule: 'Simulé', echec: 'Échec', annule: 'Annulé' };
const name = (l) => [l.first_name, l.last_name].filter(Boolean).join(' ');
const safe = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60);

function workbook(db, a) {
  const leads = db.prepare('SELECT * FROM leads WHERE account_id=? ORDER BY id').all(a.id);
  const d = (v) => U.frDate(v, false), dt = (v) => U.frDate(v);
  const groups = new Map();
  for (const l of leads) { const k = C.idOf(l); groups.set(k, [...(groups.get(k) || []), l]); }
  const pick = (ls, k) => [...ls].reverse().map((l) => l[k]).find(Boolean) || '';
  const clients = [['N° client', 'Prénom', 'Nom', 'Téléphone', 'E-mail', 'Adresse', 'Code postal', 'Commune', 'Projets', 'Total signé (€)']];
  for (const [k, ls] of groups) clients.push([k, pick(ls, 'first_name'), pick(ls, 'last_name'), U.displayPhone(pick(ls, 'phone')), pick(ls, 'email'), pick(ls, 'address'), pick(ls, 'postal_code'), pick(ls, 'city'), ls.length,
    ls.filter((l) => ['accepte', 'termine'].includes(l.status)).reduce((s, l) => s + (l.quote_amount || 0), 0)]);
  const projets = [['N° projet', 'N° client', 'Client', 'Projet', 'Statut', 'Reçu le', 'Origine', 'Demande du client', 'Notes', 'Visite', 'N° de devis', 'Montant TVAC (€)', 'Devis envoyé le', 'Réponse le', 'Chantier', 'Terminé le', 'Avis demandé le', 'Désinscrit']];
  const lignes = [['N° projet', 'N° de devis', 'Client', 'Description', 'Quantité', 'Unité', 'Prix unitaire HTVA (€)', 'TVA (%)']];
  for (const l of leads) {
    projets.push([l.id, C.idOf(l), name(l), l.work_type, (STATUSES[l.status] || { label: l.status }).label, d(l.created_at), SOURCES[l.source] || l.source, l.message, l.notes, dt(l.visit_at), l.quote_ref, l.quote_amount, d(l.quote_sent_at), d(l.decided_at), dt(l.job_at), d(l.completed_at), d(l.review_requested_at),
      [l.opt_out_sms && 'SMS', l.opt_out_email && 'e-mail'].filter(Boolean).join(', ')]);
    for (const x of Q.parse(l)) if (x.kind !== 'titre') lignes.push([l.id, l.quote_ref, name(l), x.kind === 'option' ? `${x.desc} (option)` : x.desc, Number(x.qty) || 0, x.unit, Number(x.price) || 0, Number(x.vat ?? l.quote_vat ?? Q.defaultRate(a)) || 0]);
  }
  const who = new Map(leads.map((l) => [l.id, name(l) || U.displayPhone(l.phone) || l.email]));
  const messages = [['Date', 'Client', 'N° projet', 'Message', 'Par', 'Adresse ou numéro', 'État', 'Texte']];
  for (const m of db.prepare("SELECT * FROM messages WHERE account_id=? AND kind NOT IN ('notif','rapport','compte') ORDER BY COALESCE(sent_at, scheduled_at)").all(a.id)) messages.push([dt(m.sent_at || m.scheduled_at), who.get(m.lead_id), m.lead_id, KINDS[m.kind] || m.kind, m.channel === 'sms' ? 'SMS' : 'E-mail', m.to_addr, SENT[m.status] || m.status, m.body]);
  const hist = [['Date', 'Client', 'N° projet', 'Événement']];
  for (const e of db.prepare('SELECT * FROM events WHERE account_id=? ORDER BY id').all(a.id)) hist.push([dt(e.created_at), who.get(e.lead_id), e.lead_id, e.detail || e.type]);
  const sheets = [{ name: 'Clients', rows: clients }, { name: 'Projets et devis', rows: projets }, { name: 'Lignes des devis', rows: lignes }, { name: 'Messages', rows: messages }, { name: 'Historique', rows: hist }];
  const maint = db.prepare('SELECT m.*, e.kind, e.brand, e.model, e.serial FROM maintenances m LEFT JOIN equipments e ON e.id=m.equipment_id WHERE m.account_id=? ORDER BY m.done_on').all(a.id);
  if (maint.length) sheets.push({ name: 'Entretiens', rows: [['Date', 'Client', 'N° attestation', 'Appareil', 'N° de série', 'Travaux', 'CO (ppm)', 'CO2 (%)', 'O2 (%)', 'T° fumées', 'Rendement (%)', 'Tirage (Pa)', 'Résultat', 'Remarques', 'Prochain entretien'],
    ...maint.map((m) => [m.done_on, who.get(m.lead_id), m.ref, [m.kind, m.brand, m.model].filter(Boolean).join(' '), m.serial, m.works, m.co_ppm, m.co2_pct, m.o2_pct, m.flue_temp, m.efficiency, m.draught_pa, m.result, m.remarks, m.next_on])] });
  return { data: xlsx(sheets), leads };
}

/** Devis en PDF si le générateur est là, sinon en page imprimable. */
async function quoteFile(db, a, l) {
  let pdf = null;
  try { pdf = require('../quotepdf').quotePdf; } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  const base = `devis/${safe(l.quote_ref) || `projet-${l.id}`}_${safe(name(l)) || 'client'}_${l.id}`;
  if (pdf) return { name: `${base}.pdf`, data: await pdf(db, a, l) };
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', 'public', 'style.css'), 'utf8');
  return { name: `${base}.html`, data: Buffer.from(`${head(`Devis ${l.quote_ref || ''}`)}<body><style>${css}</style><div class="pub"><div class="card"><h1>${U.esc(a.company_name)}</h1><p>Devis ${U.esc(l.quote_ref || '')} · ${U.esc(name(l))} · ${U.frDate(l.quote_sent_at || l.updated_at, false)}</p>${Q.table(a, l, 'fr')}</div></div></body></html>`) };
}

/** Fichiers du ZIP, un par un (jamais tous en mémoire). */
async function* files(db, a) {
  const { data, leads } = workbook(db, a);
  yield { name: 'ouvrago-mes-donnees.xlsx', data };
  for (const l of leads) {
    if (Q.parse(l).length) yield await quoteFile(db, a, l);
    const f = require('../quotefiles').get(db, l.id);
    if (f) yield { name: `fichiers-joints/${l.id}_${safe(name(l)) || 'client'}_${safe((f.filename || 'devis').replace(/\.[a-z0-9]{2,4}$/i, ''))}.${{ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[f.mime] || 'bin'}`, data: Buffer.from(f.data) };
    for (const p of IM.ofLead(db, l.id)) yield { name: `photos-clients/${l.id}_${safe(name(l)) || 'client'}_${p.id}.${IM.EXT[p.mime]}`, data: Buffer.from(IM.leadPhoto(db, a.id, l.id, p.id).data) };
  }
  for (const x of IM.ofSite(db, a.id)) yield { name: `mini-site/${x.kind}-${x.id}.${IM.EXT[x.mime]}`, data: Buffer.from(IM.siteImage(db, a.id, x.id).data) };
}

module.exports = (db) => {
  const r = express.Router();
  const hits = limiter({ windowMs: 3600000, max: 10 });
  r.get('/export', (req, res) => {
    const c = (sql) => db.prepare(sql).get(req.account.id).n;
    const projets = c('SELECT COUNT(*) n FROM leads WHERE account_id=?'), clients = c('SELECT COUNT(DISTINCT COALESCE(client_id,id)) n FROM leads WHERE account_id=?'), devis = c('SELECT COUNT(*) n FROM leads WHERE account_id=? AND quote_amount>0');
    res.send(appLayout(req, 'Mes données', `${pageHead('Télécharger mes données')}<div class="card" style="max-width:560px"><p>Tout ce que vous avez dans Ouvrago : <b>${clients}</b> client${clients > 1 ? 's' : ''}, <b>${projets}</b> projet${projets > 1 ? 's' : ''}, <b>${devis}</b> devis.</p>
<ul><li>un fichier Excel avec vos clients, projets, devis, messages et l'historique ;</li><li>chaque devis dans un fichier à part ;</li><li>les fichiers joints et les photos.</li></ul>
<p><a class="btn" href="/app/export.zip" download>Tout télécharger</a></p><p class="small muted">Ce fichier contient les coordonnées de vos clients : gardez-le en lieu sûr.</p></div>`, 'reglages'));
  });
  r.get('/export.zip', async (req, res) => {
    if (hits.hit(String(req.account.id))) return res.redirect('/app/export?err=' + encodeURIComponent('Trop de téléchargements. Réessayez dans une heure.'));
    res.set({ 'Content-Type': 'application/zip', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="ouvrago-${req.account.slug}-${new Date().toISOString().slice(0, 10)}.zip"` });
    // Une erreur en cours de route coupe le téléchargement : jamais un fichier incomplet qui a l'air bon.
    try { await zipTo(res, files(db, req.account)); } catch (e) { console.error('[export]', e.message); res.destroy(e); }
  });
  r.get('/export.csv', (req, res) => res.redirect('/app/export')); // ancienne adresse
  return r;
};
