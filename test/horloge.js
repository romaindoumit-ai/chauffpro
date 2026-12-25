// Horloge des tests. Le moteur dépend du calendrier (dimanches, jours fériés, heures d'envoi) : avec la vraie date,
// des tests justes échouaient certains jours (25 décembre, week-ends). Ici, chaque test démarre un mardi ordinaire à 10 h
// (heure de Bruxelles), puis le temps avance normalement.
// Chargé par `npm test` avant chaque fichier. Pour essayer un autre jour : HORLOGE=2027-05-01T08:00:00Z npm test
const Vraie = Date;
const debut = Vraie.parse(process.env.HORLOGE || '2026-12-15T09:00:00Z');
if (Number.isNaN(debut)) throw new Error(`HORLOGE illisible : ${process.env.HORLOGE}`);
const decalage = debut - Vraie.now();

class DateDeTest extends Vraie {
  constructor(...args) { if (args.length) super(...args); else super(Vraie.now() + decalage); }
  static now() { return Vraie.now() + decalage; }
}
globalThis.Date = DateDeTest;
