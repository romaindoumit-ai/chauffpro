// Restaurer une sauvegarde (voir EXPLOITATION.md).
//   npm run restaurer -- liste
//   npm run restaurer -- derniere /var/data/ouvrago-restaure.db
//   npm run restaurer -- ouvrago/ouvrago-….db.gz.enc /var/data/ouvrago-restaure.db
// La base en service n'est jamais touchée : le résultat est un nouveau fichier.
process.removeAllListeners('warning');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const B = require('../src/backup');

/**
 * Les messages dont l'heure est passée sont peut-être déjà partis depuis cette sauvegarde :
 * ils sont annulés pour qu'aucun client ne reçoive deux fois le même.
 */
function neutralize(file, at = new Date()) {
  const db = new DatabaseSync(file);
  try {
    return Number(db.prepare("UPDATE messages SET status='annule', error='restauration : peut-être déjà envoyé' WHERE status='en_attente' AND scheduled_at<=?").run(at.toISOString()).changes);
  } finally { db.close(); }
}

async function main([what, dest]) {
  if (!B.enabled()) throw new Error(`Réglages manquants : ${B.missing().join(', ')}`);
  const all = await B.list();
  if (!what || what === 'liste') {
    if (!all.length) return console.log('Aucune sauvegarde trouvée.');
    return all.forEach((x) => console.log(`${x.at.toLocaleString('fr-BE', { timeZone: 'Europe/Brussels' })}  ${(x.size / 1048576).toFixed(1)} Mo  ${x.key}`));
  }
  const pick = what === 'derniere' ? all[0] : all.find((x) => x.key === what);
  if (!pick) throw new Error('Sauvegarde introuvable. Voir : npm run restaurer -- liste');
  if (!dest) throw new Error('Indiquez le nouveau fichier, par exemple /var/data/ouvrago-restaure.db');
  if (fs.existsSync(dest)) throw new Error(`${dest} existe déjà : choisissez un autre nom (rien n'est écrasé).`);
  const tmp = `${dest}.telechargement`;
  try {
    await B.download(pick.key, tmp);
    await B.decryptFile(tmp, dest, process.env.BACKUP_PASSPHRASE.trim());
  } finally { fs.rmSync(tmp, { force: true }); }
  const n = B.checkDb(dest);
  const stopped = neutralize(dest);
  console.log(`Base restaurée dans ${dest}\n${n.comptes} comptes, ${n.fiches} fiches clients, ${n.messages} messages. Contrôle : ok.\n${stopped} message(s) en retard annulé(s) pour éviter les doublons.`);
}

if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
module.exports = { main, neutralize };
