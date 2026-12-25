// État de l'appli : base, moteur d'envoi, disque. Lu par la surveillance extérieure (/etat) et par /admin/systeme.
const fs = require('node:fs');
const path = require('node:path');

const ENGINE_MAX_MIN = 10; // le moteur passe chaque minute : 10 minutes sans passage complet = problème
const DISK_WARN = 70, DISK_FULL = 90;

let startedAt = null, lastBeat = null;
/** Appelé au démarrage du planificateur, puis à chaque passage complet du moteur. */
const started = () => { startedAt = Date.now(); };
const beat = () => { lastBeat = Date.now(); };

/** Place occupée sur le disque de la base (null pour une base en mémoire ou si le système ne le dit pas). */
function disk() {
  const file = process.env.DATABASE_FILE;
  if (!file || file === ':memory:') return null;
  try {
    const s = fs.statfsSync(path.dirname(file));
    const total = s.blocks * s.bsize, used = total - s.bfree * s.bsize;
    return total ? { total, used, pct: Math.round((used / total) * 100) } : null;
  } catch { return null; }
}

function baseOk(db) {
  try { return db.prepare('SELECT COUNT(*) n FROM accounts').get().n >= 0; } catch { return false; }
}

function status(db, at = Date.now()) {
  const ref = lastBeat || startedAt;
  const d = disk();
  const checks = {
    base: baseOk(db),
    moteur: startedAt === null || at - ref < ENGINE_MAX_MIN * 60000, // pas de planificateur (tests, scripts) : rien à surveiller
    disque: !d || d.pct < DISK_FULL,
  };
  return { ok: Object.values(checks).every(Boolean), checks, lastBeat, disk: d };
}

const _reset = () => { startedAt = null; lastBeat = null; }; // tests
module.exports = { started, beat, baseOk, status, disk, DISK_WARN, DISK_FULL, _reset };
