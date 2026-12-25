// Tâches d'entretien d'Ouvrago : sauvegarde de nuit, effacement des vieilles données (si activé), alertes à l'administrateur.
const U = require('./util');
const Bk = require('./backup');
const H = require('./health');
const Ret = require('./retention');

const cfg = (db, k) => (db.prepare('SELECT value FROM app_config WHERE key=?').get(k) || {}).value;
const setCfg = (db, k, v) => db.prepare('INSERT INTO app_config (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);

/** Prévient l'administrateur, au plus une fois par période pour un même sujet. */
function alertOnce(db, topic, days, subject, text, at = new Date()) {
  const k = `alerte_${topic}`, prev = cfg(db, k);
  if (prev && at - new Date(prev) < days * 86400000) return false;
  setCfg(db, k, U.iso(at));
  require('./billing').notifyAdmin(db, subject, text);
  return true;
}

async function tick(db, at = new Date()) {
  if (Bk.due(db, at)) {
    try {
      const r = await Bk.run(db, at);
      console.log(`[sauvegarde] ok, ${(r.size / 1048576).toFixed(1)} Mo, ${r.comptes} comptes, ${r.fiches} fiches`);
    } catch (e) { console.error('[sauvegarde]', e.message); }
  }
  if (Bk.late(db, at)) alertOnce(db, 'sauvegarde', 1, '⚠️ Ouvrago : la sauvegarde ne passe plus', `Aucune sauvegarde réussie depuis plus de 48 h.\nDernière erreur : ${Bk.readState(db).error || 'inconnue'}.\nDétail : Administration › État du système.`, at);
  const d = H.disk();
  if (d && d.pct >= H.DISK_WARN) alertOnce(db, 'disque', 7, `⚠️ Ouvrago : disque rempli à ${d.pct} %`, "Le disque de l'appli se remplit. Dans Render › ouvrago-app › Disks, augmentez sa taille (elle ne peut pas être réduite ensuite).", at);
  // Effacement une fois par nuit, après la sauvegarde.
  const day = at.toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
  if (Ret.enabled(db) && U.parisParts(at).h >= 4 && cfg(db, 'effacement_jour') !== day) {
    setCfg(db, 'effacement_jour', day);
    try {
      const r = Ret.run(db, at);
      if (r && (r.fiches || r.comptes)) require('./billing').notifyAdmin(db, 'Ouvrago : anciennes données effacées', `${r.fiches} fiche(s) client et ${r.comptes} compte(s) résilié(s) ont été effacés, selon les durées affichées dans Administration › Conservation.`);
    } catch (e) { console.error('[effacement]', e.message); }
  }
}

function start(db, everyMs = 300000) {
  let busy = false;
  const go = () => { if (busy) return; busy = true; tick(db).catch((e) => console.error('[entretien]', e)).finally(() => { busy = false; }); };
  setTimeout(go, 60000).unref();
  return setInterval(go, everyMs);
}

module.exports = { tick, start, alertOnce };
