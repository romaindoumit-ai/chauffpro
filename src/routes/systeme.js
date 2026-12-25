// Administration › État du système : sauvegardes, surveillance, double connexion, branchements, conservation des données.
const express = require('express');
const U = require('../util');
const { appLayout, pageHead } = require('../views');
const Bk = require('../backup');
const H = require('../health');
const T = require('../totp');
const Ret = require('../retention');
const IN = require('../inbound');
const B = require('../billing');

module.exports = (db) => {
  const r = express.Router();
  const to = (path, k, msg) => `${path}?${k}=${encodeURIComponent(msg)}`;
  const ok = (l) => `<span class="badge st-ok">${l}</span>`, warn = (l) => `<span class="badge st-warn">${l}</span>`, err = (l) => `<span class="badge st-err">${l}</span>`;
  const mo = (n) => `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`;
  // L'administrateur lui-même, pas l'administrateur « dans le compte » d'un artisan : ces réglages touchent tout Ouvrago.
  r.use(['/systeme', '/securite', '/conservation'], (req, res, next) => (req.account.is_admin ? next() : res.redirect('/admin')));

  // ---------- Vue d'ensemble ----------
  r.get('/systeme', async (req, res, next) => {
    try {
      const h = H.status(db), s = Bk.readState(db), a = req.account;
      const mx = IN.enabled() ? await IN.mxReady() : false;
      const backup = !Bk.enabled() ? `${warn('Pas encore active')}<p>Réglages à ajouter dans Render : <code>${Bk.missing().join('</code>, <code>')}</code>.</p>`
        : `${!s.okAt ? warn('En attente de la première nuit') : Bk.late(db) ? err('En retard') : ok('Active')}
${s.okAt ? `<p>Dernière sauvegarde : <b>${U.frDate(s.okAt)}</b>, ${mo(s.size || 0)}, ${s.comptes} comptes, ${s.fiches} fiches clients.<br><span class="small muted">Relue et comparée à la base juste après l'envoi : elle est restaurable. Gardée ${Bk.KEEP_DAYS} jours.</span></p>` : ''}
${s.error ? `<p class="small">Dernier échec le ${U.frDate(s.errorAt)} : ${U.esc(s.error)}</p>` : ''}<form method="post" action="/admin/systeme/sauvegarder"><button class="btn sm sec">Sauvegarder maintenant</button></form>`;
      const seenIp = ['x-forwarded-for', 'cf-connecting-ip', 'true-client-ip', 'x-real-ip'].map((k) => `<tr><td>${k}</td><td><code>${U.esc(req.headers[k] || 'absent')}</code></td></tr>`).join('');
      const pay = B.blocked() ? `${err('Bloqué')}<p>Une clé Stripe réelle est en place, mais pas de numéro d'entreprise valide dans <code>INVOICE_ISSUER_BCE</code>. Aucun paiement n'est possible tant qu'il manque.</p>`
        : !B.enabled() ? `${warn('Pas encore branché')}<p>Les inscriptions arrivent « à valider ». Rien n'est encaissé.</p>`
        : `${B.testMode() ? warn('Mode test, aucun vrai paiement') : ok('Actif')}<p>Mois offert : ${B.trialDays(null) ? `<b>${B.trialDays(null)} jours</b> pour tous les nouveaux abonnés` : '<b>non</b>'} (réglable client par client sur sa fiche).</p>`;
      res.set('Cache-Control', 'no-store').send(appLayout(req, 'État du système', `${pageHead('État du système', 'Ce qui protège Ouvrago, et ce qui reste à brancher.', '<a class="btn sec" href="/admin">Tableau de bord</a>')}
<div class="grid g2">
<div class="card"><h2 style="margin-top:0">Fonctionnement</h2><p>Base de données : ${h.checks.base ? ok('ok') : err('problème')}</p><p>Moteur d'envoi : ${h.checks.moteur ? ok('ok') : err('arrêté')} <span class="small muted">${h.lastBeat ? `dernier passage ${U.frDate(U.iso(h.lastBeat))}` : ''}</span></p>
<p>Disque : ${h.disk ? `${h.disk.pct >= H.DISK_WARN ? warn(`${h.disk.pct} %`) : ok(`${h.disk.pct} %`)} <span class="small muted">sur ${mo(h.disk.total)}</span>` : '<span class="muted">non mesuré</span>'}</p><p class="small muted">Adresse à donner au service de surveillance : <code>${U.esc((process.env.BASE_URL || '').replace(/\/$/, ''))}/etat</code></p></div>
<div class="card"><h2 style="margin-top:0">Sauvegarde hors de Render</h2>${backup}<p class="small"><a href="/admin/sauvegarde">Télécharger une copie sur cet ordinateur</a> <span class="muted">(non chiffrée, à ranger en lieu sûr)</span></p></div>
<div class="card"><h2 style="margin-top:0">Double connexion</h2>${T.active(a) ? `${ok('Active')}<p>${T.recoveryLeft(a)} code(s) de secours restant(s).</p>` : `${warn('Pas encore active')}<p>Votre compte ouvre tous les comptes artisans : protégez-le avec un code sur votre téléphone (2 minutes).</p>`}<a class="btn sm sec" href="/admin/securite">${T.active(a) ? 'Gérer' : 'Activer'}</a></div>
<div class="card"><h2 style="margin-top:0">Anciennes données</h2>${Ret.enabled(db) ? ok('Effacement automatique actif') : warn('Effacement automatique éteint')}<p>Voyez ce qui serait effacé, et quand, avant de décider.</p><a class="btn sm sec" href="/admin/conservation">Voir</a></div>
<div class="card"><h2 style="margin-top:0">Devis reçus par e-mail</h2>${!IN.enabled() ? `${warn('Pas encore branché')}<p>Première étape : ajouter <code>INBOUND_EMAIL_DOMAIN</code> dans Render.</p>` : `<p>1. Réglage du domaine <b>${U.esc(IN.domain())}</b> chez OVH : ${mx ? ok('ok') : err('à faire')}${mx ? '' : `<br><span class="small muted">Deux lignes MX : ${IN.MX[0]} (priorité 10) et ${IN.MX[1]} (priorité 20).</span>`}</p>${mx ? '<p>2. Relier Brevo à Ouvrago :</p><form method="post" action="/admin/systeme/brancher-devis"><button class="btn sm">Brancher</button></form>' : '<p class="small muted">2. Le bouton pour relier Brevo apparaîtra ici ensuite.</p>'}`}</div>
<div class="card"><h2 style="margin-top:0">Paiement</h2>${pay}</div>
</div>
<div class="card" style="margin-top:16px"><h2 style="margin-top:0">Adresse internet des visiteurs</h2><p>L'appli limite les abus par visiteur. Elle vous voit avec l'adresse <b>${U.esc(req.ip)}</b>.</p>
<p class="small muted">Contrôle : ouvrez cette page en wifi, puis en 4G. Si l'adresse en gras ne change pas, tous les visiteurs partagent la même limite. Il faut alors ajouter dans Render <code>CLIENT_IP_HEADER</code> = <code>cf-connecting-ip</code>, à condition que cette ligne-ci, elle, change bien.</p><table style="border:0">${seenIp}</table></div>`, 'systeme'));
    } catch (e) { next(e); }
  });
  r.post('/systeme/sauvegarder', async (req, res) => {
    try { const x = await Bk.run(db); res.redirect(to('/admin/systeme', 'ok', `Sauvegarde faite et vérifiée (${mo(x.size)}).`)); } catch (e) { res.redirect(to('/admin/systeme', 'err', `Sauvegarde impossible : ${e.message}`)); }
  });
  r.post('/systeme/brancher-devis', async (req, res) => {
    try {
      if (!(await IN.mxReady())) throw new Error("le domaine n'est pas encore réglé chez OVH");
      res.redirect(to('/admin/systeme', 'ok', `Brevo est branché (${await IN.connect()}). Faites un essai : envoyez-vous un devis PDF avec votre adresse de dépôt en copie cachée.`));
    } catch (e) { res.redirect(to('/admin/systeme', 'err', `Branchement impossible : ${e.message}`)); }
  });

  // ---------- Double connexion ----------
  const setups = new Map(); // compte -> clé proposée, tant qu'elle n'est pas confirmée
  const page = (req, res, body) => res.set('Cache-Control', 'no-store').send(appLayout(req, 'Double connexion', `${pageHead('Double connexion', 'Un code à 6 chiffres sur votre téléphone, en plus du mot de passe.', '<a class="btn sec" href="/admin/systeme">État du système</a>')}${body}`, 'systeme'));
  r.get('/securite', (req, res) => {
    const a = req.account;
    if (T.active(a)) return page(req, res, `<div class="card" style="max-width:560px"><p>${ok('Active')} ${T.recoveryLeft(a)} code(s) de secours restant(s).</p><h3>Désactiver</h3><form method="post" action="/admin/securite/desactiver"><label>Mot de passe</label><input type="password" name="password" required autocomplete="current-password"><label>Code du téléphone (ou code de secours)</label><input name="code" required autocomplete="one-time-code" maxlength="20"><p><button class="btn sec">Désactiver</button></p></form><p class="small muted">Pour changer de téléphone ou refaire des codes de secours : désactivez, puis réactivez.</p></div>`);
    const secret = setups.get(a.id) || T.newSecret(); setups.set(a.id, secret);
    page(req, res, `<div class="card" style="max-width:560px"><ol><li>Installez une appli d'authentification sur votre téléphone : Google Authenticator, Microsoft Authenticator, ou « Mots de passe » sur iPhone.</li><li>Scannez ce code avec elle.<div style="width:220px;background:#fff;margin:10px 0">${T.qrSvg(T.uri(secret, a.email))}</div><span class="small muted">Vous êtes sur le téléphone ? <a href="${U.esc(T.uri(secret, a.email))}">Ouvrir dans l'appli</a>, ou tapez cette clé : <code>${secret.replace(/(.{4})(?=.)/g, '$1 ')}</code></span></li><li>Tapez le code à 6 chiffres qu'elle affiche.</li></ol>
<form method="post" action="/admin/securite/activer"><label>Mot de passe Ouvrago</label><input type="password" name="password" required autocomplete="current-password"><label>Code à 6 chiffres</label><input name="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="7"><p><button class="btn">Activer</button></p></form></div>`);
  });
  r.post('/securite/activer', (req, res) => {
    const a = req.account, secret = setups.get(a.id);
    if (T.active(a) || !secret) return res.redirect('/admin/securite');
    if (!U.checkPassword(String(req.body.password || '').slice(0, 200), a.password_hash)) return res.redirect(to('/admin/securite', 'err', 'Mot de passe incorrect.'));
    const step = T.match(secret, req.body.code);
    if (!step) return res.redirect(to('/admin/securite', 'err', "Code incorrect. Vérifiez que l'heure du téléphone est automatique, puis réessayez."));
    const codes = T.enable(db, a.id, secret, step);
    setups.delete(a.id);
    // Cet appareil reste connecté ; toutes les autres connexions d'administrateur sont fermées.
    db.prepare('UPDATE sessions SET mfa=1 WHERE id=?').run(req.sessionId);
    db.prepare('DELETE FROM sessions WHERE (account_id=? OR admin_id=?) AND id<>?').run(a.id, a.id, req.sessionId);
    console.log('[sécurité] double connexion activée');
    page(req, res, `<div class="flash">La double connexion est active.</div><div class="card" style="max-width:560px"><h2 style="margin-top:0">Vos codes de secours</h2><p><b>Notez-les maintenant</b> : ils ne seront plus affichés. Chacun marche une seule fois, si vous perdez votre téléphone.</p><pre class="code">${codes.join('\n')}</pre><p><a class="btn" href="/admin/systeme">C'est noté</a></p></div>`);
  });
  r.post('/securite/desactiver', (req, res) => {
    const a = req.account;
    if (!T.active(a)) return res.redirect('/admin/securite');
    if (!U.checkPassword(String(req.body.password || '').slice(0, 200), a.password_hash) || !T.verify(db, a.id, req.body.code)) return res.redirect(to('/admin/securite', 'err', 'Mot de passe ou code incorrect.'));
    T.disable(db, a.id);
    console.log('[sécurité] double connexion désactivée');
    res.redirect(to('/admin/securite', 'ok', 'Double connexion désactivée.'));
  });

  // ---------- Conservation des données ----------
  r.get('/conservation', (req, res) => {
    const now = Ret.plan(db), soon = Ret.plan(db, U.addDays(new Date(), 90)), on = Ret.enabled(db), last = Ret.last(db);
    const nowIds = new Set(now.leads.map((l) => l.id)), nowAcc = new Set(now.accounts.map((a) => a.id));
    const later = { leads: soon.leads.filter((l) => !nowIds.has(l.id)), accounts: soon.accounts.filter((a) => !nowAcc.has(a.id)) };
    const table = (p) => (p.leads.length + p.accounts.length ? `<div class="tbl-wrap"><table><tr><th>Quoi</th><th>Artisan</th><th>Dernière activité</th></tr>${p.accounts.map((a) => `<tr><td>Tout le compte : ${a.fiches} fiche(s)</td><td>${U.esc(a.company_name)}</td><td>résilié le ${U.frDate(a.closed_at, false)}</td></tr>`).join('')}${p.leads.slice(0, 200).map((l) => `<tr><td>${U.esc([l.first_name, l.last_name].filter(Boolean).join(' ') || 'Client sans nom')}</td><td>${U.esc(l.company_name)}</td><td>${U.frDate(l.last_at, false)}</td></tr>`).join('')}</table></div>${p.leads.length > 200 ? `<p class="small muted">et ${p.leads.length - 200} autres fiches.</p>` : ''}` : '<div class="card muted">Rien.</div>');
    res.send(appLayout(req, 'Anciennes données', `${pageHead('Anciennes données', "Ce qui est effacé tout seul, si vous l'activez.", '<a class="btn sec" href="/admin/systeme">État du système</a>')}
<div class="card" style="max-width:760px"><p>${on ? ok('Effacement automatique actif') : warn('Éteint : rien n\'est effacé')}</p><table style="border:0"><tr><td>Demande restée sans chantier</td><td><b>3 ans</b> après la dernière activité</td></tr><tr><td>Client avec chantier signé ou entretien</td><td><b>10 ans</b> après la dernière activité</td></tr><tr><td>Compte artisan résilié</td><td><b>30 jours</b> après la résiliation (les paiements reçus restent, pour la comptabilité)</td></tr></table>
<p class="small muted">L'effacement est définitif. Il passe une fois par nuit, après la sauvegarde ; une donnée effacée reste encore 30 jours dans les sauvegardes.</p>
${last ? `<p class="small">Dernier passage : ${U.frDate(last.at)}, ${last.fiches} fiche(s) et ${last.comptes} compte(s) effacés.</p>` : ''}
<form method="post" action="/admin/conservation" onsubmit="return ${on ? 'true' : `confirm('Activer ? Cette nuit : ${now.leads.length} fiche(s) et ${now.accounts.length} compte(s) seraient effacés définitivement.')`}"><input type="hidden" name="actif" value="${on ? 0 : 1}"><button class="btn ${on ? 'sec' : ''}">${on ? "Éteindre l'effacement" : "Activer l'effacement"}</button></form></div>
<h2>${on ? 'Effacé cette nuit' : "Serait effacé dès l'activation"}</h2>${table(now)}<h2>Dans les 3 prochains mois</h2>${table(later)}`, 'systeme'));
  });
  r.post('/conservation', (req, res) => {
    const on = req.body.actif === '1';
    Ret.setEnabled(db, on);
    console.log(`[sécurité] effacement automatique ${on ? 'activé' : 'éteint'}`);
    res.redirect(to('/admin/conservation', 'ok', on ? "L'effacement automatique est actif." : "L'effacement automatique est éteint."));
  });
  return r;
};
