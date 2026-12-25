// Import des contacts : l'artisan ne part pas de zéro (anciens clients de Gmail, Outlook, du téléphone ou d'un tableur).
// 1. envoi du fichier  2. correspondance des colonnes  3. aperçu avec doublons  4. import (aucun message n'est envoyé).
const express = require('express');
const U = require('../util');
const E = require('../engine');
const I = require('../import');
const { appLayout, pageHead, icon } = require('../views');

const STYLE = `<style>
.imp-drop{border:2px dashed var(--line);border-radius:var(--r);padding:34px 18px;text-align:center;background:var(--canvas);cursor:pointer;transition:.15s}
.imp-drop.over,.imp-drop:hover{border-color:var(--accent);background:var(--accent-soft)}
.imp-drop .i{width:30px;height:30px;color:var(--accent)}
.imp-drop b{display:block;font-size:15px;margin:8px 0 2px}
.imp-src{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin-top:14px}
.imp-src details{border:1px solid var(--line);border-radius:var(--r);padding:10px 14px;background:var(--surface)}
.imp-src summary{cursor:pointer;font-weight:600}
.imp-src ol{margin:8px 0 0;padding-left:18px;font-size:13px;color:var(--ink-2)}
.imp-k{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 14px}
.imp-k div{border:1px solid var(--line);border-radius:var(--r);padding:8px 14px;background:var(--surface);min-width:120px}
.imp-k b{display:block;font-size:20px}
.imp-t{width:100%;border-collapse:collapse;font-size:13px}
.imp-t th,.imp-t td{text-align:left;padding:8px 10px;border-top:1px solid var(--line-2);vertical-align:top}
.imp-t th{background:var(--surface-2);font-weight:600;border-top:0;position:sticky;top:0}
.imp-t tr.off td{color:var(--faint)}
.imp-t select{min-width:180px}
.imp-scroll{max-height:62vh;overflow:auto}
.imp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;max-width:900px;margin-bottom:10px}.imp-bar input{flex:1 1 220px;width:auto}
.imp-ex{color:var(--mut);font-size:12.5px;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:640px){.imp-t .hide-s{display:none}.imp-t select{min-width:0;width:100%}}
</style>`;

module.exports = (db) => {
  db.exec(`CREATE TABLE IF NOT EXISTS import_batches (
    token TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    filename TEXT, kind TEXT, columns TEXT, rows TEXT, mapping TEXT, created_at TEXT DEFAULT (datetime('now')))`);
  const r = express.Router();
  const load = (req) => {
    const b = db.prepare('SELECT * FROM import_batches WHERE token=? AND account_id=?').get(req.params.token, req.account.id);
    return b && { ...b, columns: JSON.parse(b.columns), rows: JSON.parse(b.rows), mapping: JSON.parse(b.mapping) };
  };
  const gone = (res) => res.redirect('/app/importer?err=' + encodeURIComponent('Cet import a expiré. Renvoyez le fichier.'));

  // ---------- 1. Choisir le fichier ----------
  r.get('/importer', (req, res) => {
    const a = req.account;
    const n = db.prepare("SELECT COUNT(*) n FROM leads WHERE account_id=? AND source='import'").get(a.id).n;
    res.send(appLayout(req, 'Importer des contacts', `${STYLE}${pageHead('Importer vos contacts', 'Retrouvez vos anciens clients dans Ouvrago au lieu de partir de zéro.', `<a class="btn sec" href="/app/demandes">Retour</a>`)}
<div class="card" style="max-width:820px">
<label class="imp-drop" id="drop">${icon('plus')}<b>Choisir un fichier ou le glisser ici</b><span class="small muted">Excel (.xlsx), CSV ou vCard (.vcf) · jusqu'à ${I.MAX_ROWS} contacts</span>
<input type="file" id="file" accept=".csv,.txt,.xlsx,.vcf,.vcard,text/csv,text/vcard,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>
<p id="st" class="small muted" style="margin:10px 0 0"></p>
<p class="small muted" style="margin:12px 0 0">Rien n'est envoyé à vos contacts : vous verrez d'abord un aperçu, avec les doublons repérés, et vous choisirez qui importer.${n ? ` Déjà ${n} contact${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}.` : ''}</p>
</div>
<h2>Où trouver ce fichier ?</h2>
<div class="imp-src" style="max-width:820px">
<details><summary>Gmail / Google Contacts</summary><ol><li>Ouvrez <b>contacts.google.com</b> sur un ordinateur.</li><li>Cliquez sur <b>Exporter</b> (icône en haut ou menu à gauche).</li><li>Choisissez <b>CSV Google</b>, puis Exporter.</li><li>Envoyez ici le fichier <i>contacts.csv</i>.</li></ol></details>
<details><summary>Outlook</summary><ol><li>Outlook.com : <b>Contacts</b> › <b>Gérer</b> › <b>Exporter les contacts</b>.</li><li>Outlook sur PC : Fichier › Ouvrir et exporter › Importer/Exporter › <b>Exporter vers un fichier</b> › Valeurs séparées par une virgule.</li><li>Envoyez ici le fichier .csv.</li></ol></details>
<details><summary>iPhone</summary><ol><li>App <b>Contacts</b> › <b>Listes</b> (en haut à gauche).</li><li>Appui long sur <b>Tous les contacts</b> › <b>Exporter</b>.</li><li>Enregistrez le fichier .vcf dans Fichiers, puis choisissez-le ici.</li></ol><p class="small muted" style="margin:6px 0 0">Sur un Mac : app Contacts › Fichier › Exporter › Exporter une vCard.</p></details>
<details><summary>Android</summary><ol><li>App <b>Contacts</b> › menu ☰ ou ⋮ › <b>Gérer les contacts</b>.</li><li><b>Exporter</b> › vers un fichier .vcf.</li><li>Choisissez ce fichier ici (dossier Téléchargements).</li></ol></details>
<details><summary>Excel, tableur ou ancien logiciel</summary><ol><li>Une ligne par client, une colonne par information (nom, téléphone, e-mail, adresse…).</li><li>Une colonne « Dernier entretien » ou « Dernier passage » permet de programmer les rappels d'entretien.</li><li>Envoyez le fichier .xlsx ou .csv tel quel : vous indiquerez à l'étape suivante ce que contient chaque colonne.</li></ol></details>
</div>
<script>
(function(){
  var drop=document.getElementById('drop'),input=document.getElementById('file'),st=document.getElementById('st');
  function send(f){
    if(!f)return; if(f.size>15*1024*1024){st.textContent='Fichier trop lourd (15 Mo maximum).';return;}
    st.textContent='Lecture de « '+f.name+' »…';
    fetch('/app/importer/fichier',{method:'POST',headers:{'content-type':'application/octet-stream','x-filename':encodeURIComponent(f.name)},body:f})
      .then(function(r){return r.json();}).then(function(j){ if(j.ok) location.href=j.url; else { st.textContent=j.error; st.style.color='var(--err)'; } })
      .catch(function(){ st.textContent='Envoi impossible. Vérifiez la connexion et réessayez.'; });
  }
  input.addEventListener('change',function(){send(input.files[0]);});
  ['dragenter','dragover'].forEach(function(e){drop.addEventListener(e,function(ev){ev.preventDefault();drop.classList.add('over');});});
  ['dragleave','drop'].forEach(function(e){drop.addEventListener(e,function(ev){ev.preventDefault();drop.classList.remove('over');});});
  drop.addEventListener('drop',function(ev){send(ev.dataTransfer.files[0]);});
})();
</script>`, 'demandes'));
  });

  r.post('/importer/fichier', require('../quotefiles').guard, express.raw({ type: 'application/octet-stream', limit: '15mb' }), (req, res) => {
    let name = 'fichier';
    try { name = decodeURIComponent(req.headers['x-filename'] || 'fichier').replace(/[\\/]/g, '').slice(0, 120); } catch {}
    let parsed;
    try { parsed = I.parseFile(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), name); } catch (e) { return res.json({ ok: false, error: e.message }); }
    db.prepare("DELETE FROM import_batches WHERE created_at < datetime('now','-1 day') OR account_id=?").run(req.account.id);
    const token = U.token();
    db.prepare('INSERT INTO import_batches (token, account_id, filename, kind, columns, rows, mapping) VALUES (?,?,?,?,?,?,?)')
      .run(token, req.account.id, name, parsed.kind, JSON.stringify(parsed.columns), JSON.stringify(parsed.rows), JSON.stringify(parsed.mapping));
    // vCard : les champs sont connus, on passe directement à l'aperçu.
    res.json({ ok: true, url: parsed.kind === 'vcard' ? `/app/importer/${token}` : `/app/importer/${token}/colonnes` });
  });

  // ---------- 2. Correspondance des colonnes ----------
  r.get('/importer/:token/colonnes', (req, res) => {
    const b = load(req); if (!b) return gone(res);
    const sample = (i) => b.rows.map((row) => row[i]).filter(Boolean).slice(0, 3);
    res.send(appLayout(req, 'Importer des contacts', `${STYLE}${pageHead('Que contient chaque colonne ?', `${U.esc(b.filename)} · ${b.rows.length} ligne${b.rows.length > 1 ? 's' : ''}. Nous avons deviné ce que nous pouvions : vérifiez et corrigez si besoin.`, `<a class="btn sec" href="/app/importer">Changer de fichier</a>`)}
<form method="post" action="/app/importer/${b.token}/colonnes" style="max-width:900px">
<div class="tbl-wrap imp-scroll"><table class="imp-t"><thead><tr><th>Colonne du fichier</th><th class="hide-s">Exemples</th><th>Dans Ouvrago</th></tr></thead><tbody>
${b.columns.map((c, i) => `<tr class="${b.mapping[i] ? '' : 'off'}"><td><b>${U.esc(c)}</b></td><td class="hide-s"><div class="imp-ex">${sample(i).map(U.esc).join(' · ') || '<i>vide</i>'}</div></td>
<td><select name="m${i}" onchange="this.closest('tr').className=this.value?'':'off'">${Object.entries(I.FIELDS).map(([k, l]) => `<option value="${k}"${b.mapping[i] === k ? ' selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
</tbody></table></div>
<p class="small muted">Plusieurs colonnes peuvent aller vers « Téléphone » : un numéro de GSM est choisi en priorité (pour les SMS), les autres sont gardés dans les notes.</p>
<p><button class="btn">Voir l'aperçu</button></p></form>`, 'demandes'));
  });
  r.post('/importer/:token/colonnes', (req, res) => {
    const b = load(req); if (!b) return gone(res);
    const mapping = b.columns.map((c, i) => (Object.prototype.hasOwnProperty.call(I.FIELDS, req.body[`m${i}`]) ? req.body[`m${i}`] : ''));
    if (!mapping.some((m) => ['first_name', 'last_name', 'full_name', 'company', 'phone', 'email'].includes(m))) return res.redirect(`/app/importer/${b.token}/colonnes?err=` + encodeURIComponent('Indiquez au moins une colonne de nom, de téléphone ou d\'e-mail.'));
    db.prepare('UPDATE import_batches SET mapping=? WHERE token=?').run(JSON.stringify(mapping), b.token);
    res.redirect(`/app/importer/${b.token}`);
  });

  // ---------- 3. Aperçu ----------
  r.get('/importer/:token', (req, res) => {
    const a = req.account;
    const b = load(req); if (!b) return gone(res);
    const items = I.preview(db, a, b);
    const cnt = (s) => items.filter((p) => p.status === s).length;
    const withDate = items.filter((p) => p.contact && p.contact.last_service).length;
    const ent = E.settingsOf(a).entretien;
    const nm = (c) => U.esc([c.first_name, c.last_name].filter(Boolean).join(' ')) || '<i class="muted">sans nom</i>';
    const tag = (p) => ({
      nouveau: '<span class="badge st-ok">Nouveau</span>',
      doublon: `<span class="badge st-warn">Déjà dans Ouvrago</span><div class="small"><a href="/app/demandes/${p.dup && p.dup.id}" target="_blank">${U.esc([p.dup && p.dup.first_name, p.dup && p.dup.last_name].filter(Boolean).join(' ') || 'voir la fiche')}</a></div>`,
      doublon_fichier: '<span class="badge st-mut">En double dans le fichier</span>',
    })[p.status];
    const rows = items.filter((p) => p.contact);
    res.send(appLayout(req, 'Importer des contacts', `${STYLE}${pageHead('Aperçu avant import', `${U.esc(b.filename)}${b.kind === 'vcard' ? '' : ` · <a href="/app/importer/${b.token}/colonnes">modifier la correspondance des colonnes</a>`}`, `<a class="btn sec" href="/app/importer">Changer de fichier</a>`)}
<div class="imp-k"><div><b>${cnt('nouveau')}</b><span class="small muted">nouveaux contacts</span></div><div><b>${cnt('doublon')}</b><span class="small muted">déjà dans Ouvrago</span></div><div><b>${cnt('doublon_fichier')}</b><span class="small muted">en double dans le fichier</span></div>${cnt('vide') ? `<div><b>${cnt('vide')}</b><span class="small muted">lignes vides ignorées</span></div>` : ''}</div>
<form method="post" action="/app/importer/${b.token}/importer" id="impf">
<input type="hidden" name="sel" id="sel">
<div class="card" style="margin-bottom:14px;max-width:900px">
<p style="margin:0 0 8px"><b>Ce qui va se passer</b></p>
<ul class="small" style="margin:0;padding-left:18px"><li>Les contacts cochés et nouveaux sont ajoutés comme <b>anciens clients</b> (statut « Chantier terminé », source « Import de contacts »). <b>Aucun SMS ni e-mail n'est envoyé</b>, pas de demande d'avis.</li>
<li>Un contact « Déjà dans Ouvrago » coché <b>complète seulement les champs vides</b> de la fiche existante ; rien n'est écrasé.</li>
<li>Décochez les contacts qui ne sont pas des clients (famille, fournisseurs…).</li></ul>
${withDate ? (ent.enabled ? `<label class="chk" style="margin-top:12px"><input type="checkbox" name="reminders" value="1"> <span>Programmer le <b>rappel d'entretien</b> pour les ${withDate} contact${withDate > 1 ? 's' : ''} dont la date du dernier passage est connue (${ent.months} mois après ce passage). Ce sont mes clients et ils peuvent être recontactés. Les entretiens déjà en retard sont rappelés progressivement sur les 30 prochains jours.</span></label>` : `<p class="small muted" style="margin:12px 0 0">${withDate} contact${withDate > 1 ? 's ont' : ' a'} une date de dernier passage. Activez le rappel d'entretien dans <a href="/app/reglages">Réglages</a> pour pouvoir le programmer à l'import.</p>`) : ''}
</div>
${rows.length ? `<div class="imp-bar noprint"><input id="flt" placeholder="Filtrer : nom, ville, numéro…"><div style="white-space:nowrap"><button type="button" class="btn sm sec" id="all">Tout cocher</button> <button type="button" class="btn sm sec" id="none">Tout décocher</button></div></div>
<div class="tbl-wrap imp-scroll" style="max-width:1100px"><table class="imp-t"><thead><tr><th style="width:32px"></th><th>Contact</th><th>Téléphone</th><th class="hide-s">E-mail</th><th class="hide-s">Adresse</th>${withDate ? '<th class="hide-s">Dernier passage</th>' : ''}<th>Statut</th></tr></thead><tbody>
${rows.map((p) => { const c = p.contact; return `<tr data-i="${p.i}" class="${p.status === 'nouveau' ? '' : 'off'}"><td><input type="checkbox" class="pick" value="${p.i}"${p.status === 'nouveau' ? ' checked' : ''}${p.status === 'doublon_fichier' ? ' disabled' : ''}></td>
<td><b>${nm(c)}</b>${c.notes ? `<div class="small muted imp-ex" title="${U.esc(c.notes)}">${U.esc(c.notes.split('\n')[0])}</div>` : ''}</td>
<td style="white-space:nowrap">${U.esc(U.displayPhone(c.phone) || c.phone || '')}${c.phone && !U.isMobile(c.phone) && c.phone.startsWith('+') ? '<div class="small muted">fixe (pas de SMS)</div>' : ''}${c.warnings.length ? `<div class="small" style="color:var(--warn)">${U.esc(c.warnings.join(', '))}</div>` : ''}</td>
<td class="hide-s">${U.esc(c.email)}</td><td class="hide-s">${U.esc([c.address, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', '))}</td>
${withDate ? `<td class="hide-s" style="white-space:nowrap">${c.last_service ? U.frDate(`${c.last_service}T10:00:00Z`, false) : ''}</td>` : ''}<td>${tag(p)}</td></tr>`; }).join('')}
</tbody></table></div>` : '<div class="card empty">Aucun contact exploitable dans ce fichier (ni nom, ni téléphone, ni e-mail). Vérifiez la correspondance des colonnes.</div>'}
<p style="margin-top:14px"><button class="btn" id="go"${rows.length ? '' : ' disabled'}>Importer</button> <span class="small muted" id="nsel"></span></p>
</form>
<script>
(function(){
  var boxes=[].slice.call(document.querySelectorAll('.pick')),nsel=document.getElementById('nsel'),go=document.getElementById('go');
  function upd(){var n=boxes.filter(function(b){return b.checked;}).length;nsel.textContent=n+' contact'+(n>1?'s':'')+' sélectionné'+(n>1?'s':'');go.textContent=n?'Importer '+n+' contact'+(n>1?'s':''):'Importer';go.disabled=!n;boxes.forEach(function(b){b.closest('tr').className=b.checked?'':'off';});}
  boxes.forEach(function(b){b.addEventListener('change',upd);});
  var vis=function(b){return b.closest('tr').style.display!=='none'&&!b.disabled;};
  var all=document.getElementById('all'),none=document.getElementById('none'),flt=document.getElementById('flt');
  if(all)all.onclick=function(){boxes.filter(vis).forEach(function(b){b.checked=true;});upd();};
  if(none)none.onclick=function(){boxes.filter(vis).forEach(function(b){b.checked=false;});upd();};
  if(flt)flt.oninput=function(){var q=flt.value.toLowerCase().replace(/\\s/g,'');boxes.forEach(function(b){var tr=b.closest('tr');tr.style.display=!q||tr.textContent.toLowerCase().replace(/\\s/g,'').indexOf(q)>=0?'':'none';});};
  document.getElementById('impf').addEventListener('submit',function(){document.getElementById('sel').value=boxes.filter(function(b){return b.checked;}).map(function(b){return b.value;}).join(',');go.disabled=true;go.textContent='Import en cours…';});
  upd();
})();
</script>`, 'demandes'));
  });

  // ---------- 4. Import ----------
  r.post('/importer/:token/importer', (req, res) => {
    const a = req.account;
    const b = load(req); if (!b) return gone(res);
    const selected = new Set(String(req.body.sel || '').split(',').filter((x) => /^\d+$/.test(x)).map(Number));
    if (!selected.size) return res.redirect(`/app/importer/${b.token}?err=` + encodeURIComponent('Cochez au moins un contact.'));
    const r2 = I.runImport(db, a, b, selected, { reminders: req.body.reminders === '1' });
    db.prepare('DELETE FROM import_batches WHERE token=?').run(b.token);
    E.logEvent(db, a.id, null, 'import', `Import « ${b.filename} » : ${r2.created} ajouté(s), ${r2.merged} complété(s)`);
    const parts = [`${r2.created} contact${r2.created > 1 ? 's' : ''} importé${r2.created > 1 ? 's' : ''}`];
    if (r2.merged) parts.push(`${r2.merged} fiche${r2.merged > 1 ? 's' : ''} complétée${r2.merged > 1 ? 's' : ''}`);
    if (r2.reminders) parts.push(`${r2.reminders} rappel${r2.reminders > 1 ? 's' : ''} d'entretien programmé${r2.reminders > 1 ? 's' : ''}${r2.late ? ` (dont ${r2.late} en retard, étalés sur 30 jours)` : ''}`);
    res.redirect('/app/demandes?statut=termine&ok=' + encodeURIComponent(`${parts.join(', ')}. Aucun message n'a été envoyé.`));
  });

  return r;
};
