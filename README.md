# Ouvrago : le logiciel « plus de devis signés » pour les artisans du bâtiment

Ouvrago reprend et remplace ChauffPro. Chaque artisan choisit son métier (chauffagiste, plombier, électricien, couvreur, menuisier, peintre, rénovation) : le formulaire, le mini-site, la démo et le rappel d'entretien s'adaptent. Les comptes créés avant Ouvrago restent en « chauffagiste ».

**Nouveautés Ouvrago**
- **Devis dans l'appli** : sur chaque demande, « Préparer le devis » (lignes, titres, options, remise, acompte, TVA ligne par ligne, autoliquidation ou franchise, numéro automatique, liste de prix, copie d'un ancien devis, dictée). Le client le reçoit par SMS et e-mail avec le PDF, et l'accepte en ligne avec son nom. Chaque devis envoyé est figé ; une modification crée une nouvelle version à accepter. Les deux parties reçoivent la preuve de l'accord. Textes à faire relire (TVA, rétractation) : `/admin/textes-devis`. Vous voyez combien de fois il l'a ouvert.
- **Agenda** : visites, chantiers planifiés (le client reçoit une confirmation puis un rappel la veille) et entretiens à prévoir, sur deux semaines.
- **Pack chauffagiste** : appareils de chaque client (marque, modèle, puissance…), entretiens avec mesures de combustion, attestation d'entretien imprimable et envoyée au client, rappel automatique à la date du prochain entretien. Le n° d'agrément se règle dans Réglages.

Une seule application web, avec un compte par artisan. Elle regroupe tout ce que vous vendez :

| Fonction | Ce que voit l'artisan | Ce que reçoit son client |
|---|---|---|
| **Formulaire de devis** | Chaque demande arrive dans son tableau de bord, avec une alerte par e-mail (et par SMS en option) | Un accusé de réception immédiat par SMS et par e-mail |
| **Réservation de visite** | Les visites réservées arrivent dans « Prochaines visites », avec un lien « Ajouter à mon agenda Google ». Il peut déplacer ou annuler une visite. Jours, créneaux et congés se règlent dans Réglages. | Il choisit lui-même un créneau libre dans le formulaire (ou dans le lien envoyé après un appel manqué), reçoit une confirmation, puis un SMS de rappel la veille. |
| **Relance automatique des devis** | Il clique sur « J'ai envoyé le devis » et indique le montant. C'est tout. | Des relances à J+2, J+7 et J+14 par SMS et par e-mail, avec des boutons « J'accepte », « Rappelez-moi » et « Je ne donne pas suite ». Les relances s'arrêtent dès qu'il répond. |
| **Avis Google** | Il clique sur « Chantier terminé » | Une demande d'avis 3 h plus tard, puis un rappel 4 jours après s'il n'a pas cliqué |
| **Rappel d'entretien** | Rien à faire : il part tout seul 12 mois après « Chantier terminé » (délai réglable), puis chaque année. Pour un ancien client, « Ajouter » avec la date du dernier passage. | Un SMS et un e-mail avec un lien pour choisir un jour et un créneau. Sa demande arrive comme une nouvelle fiche. |
| **Appels manqués** | Une alerte « appel manqué » et une fiche créée automatiquement | Un SMS immédiat avec un lien pour demander un rendez-vous ou être rappelé |
| **Appli sur le téléphone** | Ouvrago s'installe sur l'écran d'accueil (Android et iPhone) et envoie une **notification** à chaque nouvelle demande, appel manqué, devis accepté ou client à rappeler. Page « Appli & notifications ». Aucune clé à créer. | – |
| **Assistant IA** *(option)* | Sur chaque fiche : « Résumer cette demande » et « Brouillon de SMS / d'e-mail » à relire avant d'envoyer. Page « Répondre aux avis » : on colle un avis Google, l'IA propose une réponse. | – |
| **Mini-site vitrine** | Un site prêt à l'emploi (`/s/nom-artisan`) avec le formulaire intégré | Un site propre, mobile, avec un bouton d'appel |
| **Bilan mensuel** | Envoyé automatiquement le 1er du mois : demandes, devis relancés, devis signés, chiffre d'affaires signé après relance, avis | – |

**Votre espace fondateur** (`/admin`, réservé à votre compte, avec son propre style dans `public/fondateur.css`) s'ouvre dès la connexion : « Bonjour patron », la courbe du revenu mensuel, vos clients avec leur activité, les artisans intéressés. **Mes clients** donne l'état de chacun (tout va bien, démarre, à appeler) ; **Artisans intéressés** réunit les demandes de rappel, les inscriptions en attente et les démos préparées. Les règles sont dans `src/fondateur.js`.

Côté **administration**, c'est vous : vous créez les comptes artisans, vous pouvez ouvrir n'importe quel compte pour le configurer à leur place, et vous voyez votre revenu mensuel récurrent.

Les délais (J+2, J+7, J+14…), les canaux (SMS et/ou e-mail) et **tous les textes** se modifient dans « Réglages », artisan par artisan.

---

## 1. Ce qu'il vous faut (environ 10 € par mois, plus les SMS)

1. **Un compte GitHub** pour stocker le code. C'est gratuit et vous l'avez déjà.
2. **Un hébergement sur [Render](https://render.com)**. L'offre « Starter » coûte environ 7 $ par mois, avec un disque de 1 Go à environ 0,25 $ par mois. Les serveurs sont à Francfort, donc dans l'UE.
3. **Un compte [Brevo](https://www.brevo.com)**, une entreprise française, pour envoyer les SMS et les e-mails.
   - E-mails : gratuit jusqu'à 300 par jour.
   - SMS : prépayés, environ 4 à 5 centimes l'unité en France. Comptez environ 150 SMS par mois pour un artisan actif, soit 6 à 8 € : c'est largement couvert par vos 99 €.
4. **Un nom de domaine**, environ 10 € par an chez OVH ou Gandi, par exemple `ouvrago.be`. Il sert à l'adresse de l'application (`app.ouvrago.be`) et à l'adresse d'envoi des e-mails.
5. *(Optionnel)* **Un compte [Twilio](https://www.twilio.com)** si vous voulez la version « message vocal + SMS » des appels manqués. Il faut alors un numéro Twilio par artisan, à environ 1 à 3 € par mois.

## Option : l'assistant IA

L'assistant est **désactivé** tant que la variable `ANTHROPIC_API_KEY` est vide : aucun bouton IA n'apparaît.

1. Créez un compte sur [console.anthropic.com](https://console.anthropic.com), ajoutez quelques euros de crédit et créez une clé API.
2. Dans Render, mettez cette clé dans `ANTHROPIC_API_KEY`. Ne la mettez **jamais** dans le code ni sur GitHub.
3. Coût : environ 1 centime par utilisation. Chaque artisan est limité à 40 utilisations par jour (`AI_DAILY_LIMIT`), chaque démo à 6.

L'IA ne fait que proposer des textes : rien n'est envoyé au client sans que l'artisan ait relu et cliqué.

## 2. Mise en ligne (une seule fois, environ 30 minutes)

1. **Brevo**
   - Créez le compte.
   - Dans *Expéditeurs, domaines et IP dédiées*, ajoutez et validez votre domaine. Brevo vous donne 3 lignes à copier chez votre registrar.
   - Dans *SMS*, achetez un premier pack de crédits.
   - Dans *Paramètres › Clés API*, créez une clé et gardez-la.
2. **Render**
   - Cliquez sur *New + › Blueprint* et choisissez le dépôt GitHub de ce logiciel. Render lit le fichier `render.yaml` et prépare tout.
   - Remplissez les variables demandées :
     - `BASE_URL` : l'adresse finale, par exemple `https://app.ouvrago.be`. Au début, vous pouvez mettre l'adresse `https://chauffpro-xxxx.onrender.com` que Render vous donne.
     - `ADMIN_EMAIL` et `ADMIN_PASSWORD` : vos identifiants d'administrateur.
     - `BREVO_API_KEY` : la clé Brevo.
     - `EMAIL_FROM` : par exemple `notifications@ouvrago.be`. Ce doit être une adresse de votre domaine validé.
3. **Nom de domaine**
   - Dans Render, ouvrez *Settings › Custom Domains* et ajoutez `app.ouvrago.be`.
   - Copiez la ligne CNAME que Render vous donne chez votre registrar.
   - Mettez à jour `BASE_URL`.
4. Ouvrez `https://app.ouvrago.be/connexion` et connectez-vous avec vos identifiants d'administrateur.

> Tant que `BREVO_API_KEY` est vide, l'application tourne en **mode simulation**. Tout fonctionne et tout s'affiche, mais rien n'est réellement envoyé. C'est parfait pour faire une démo.

## Inscription en ligne et paiement (Stripe)

Un artisan peut s'inscrire seul sur **`/inscription`** : il choisit son métier, puis sa formule, **Complet** (49 €/mois) ou **Complet + votre domaine** (74,99 €/mois, mini-site sur son propre nom de domaine), avec 45 € de mise en place, offerte aux 5 premiers clients « Pionniers », crée son compte, puis paie.

- **Sans Stripe** (variable `STRIPE_SECRET_KEY` vide) : rien n'est encaissé. Le compte arrive « À valider » dans votre administration et vous recevez un e-mail. Vous l'appelez, puis vous cliquez sur « Valider ».
- **Stripe en mode test** (en attendant votre numéro d'entreprise) : créez un compte sur [stripe.com](https://stripe.com), restez en « mode test », copiez la clé `sk_test_…` dans `STRIPE_SECRET_KEY` sur Render. Le parcours de paiement est complet, avec la fausse carte `4242 4242 4242 4242`.
- **Webhook** (pour savoir quand un prélèvement échoue ou qu'un client résilie) : dans Stripe › Développeurs › Webhooks, ajoutez l'adresse `https://app.ouvrago.be/webhooks/stripe` avec les événements `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` et `customer.subscription.deleted`. Copiez la « clé secrète de signature » (`whsec_…`) dans `STRIPE_WEBHOOK_SECRET`.
- **Passage en réel** : une fois l'entreprise enregistrée, activez le compte Stripe et remplacez les deux clés de test par les clés réelles. Activez aussi l'espace client Stripe (Paramètres › Billing › Portail client) : l'artisan y gère sa carte, ses factures et sa résiliation depuis « Abonnement ».
- Les prix sont indiqués hors TVA. Pensez à configurer la TVA dans Stripe (Stripe Tax ou taux fixe) avant de passer en réel, Les conditions générales, la politique de confidentialité et les mentions légales sont dans `src/legal.js` (servies sur `/conditions-generales`, `/confidentialite`, `/mentions-legales` et copiées dans `site/` par `npm run pages-legales`).

## 3. Mettre en place un nouvel artisan (15 à 20 minutes)

1. Dans **Mes clients › Ajouter un artisan**, renseignez l'entreprise, l'e-mail, le mobile et le prix de l'abonnement. Notez les identifiants affichés.
2. Cliquez sur **Ouvrir** pour entrer dans son compte, puis allez dans **Réglages**. Renseignez :
   - son **lien d'avis Google**. Dans son profil Google Business, c'est le bouton « Demander des avis » ; copiez le lien.
   - le **nom d'expéditeur SMS** : 11 caractères maximum, sans espace, par exemple `DupontPlomb`.
   - sa ville, sa zone d'intervention, ses prestations et sa présentation, pour le mini-site.
3. Dans **Formulaire, site & appels**, récupérez :
   - le **lien du formulaire**, à mettre sur sa fiche Google, son Facebook et ses cartes de visite ;
   - ou le **code d'intégration**, si l'artisan a déjà un site (WordPress, Wix…) ;
   - ou le **mini-site**, s'il n'a pas de site : c'est votre offre « site web sur abonnement ».
4. **Appels manqués**, au choix :
   - **Avec Twilio** : achetez un numéro français. Dans *Phone Numbers › votre numéro › A call comes in*, choisissez *Webhook* et collez l'adresse affichée dans l'application. Ensuite, sur le mobile de l'artisan, composez `**61*NUMÉRO_TWILIO#` puis appel. Cela active le renvoi « si pas de réponse ». Pour le désactiver : `##61#`.
   - **Sans Twilio** : si l'artisan utilise un standard en ligne (Ringover, Aircall, OnOff…) ou Make/Zapier, branchez l'adresse « Option B » qui reçoit le numéro de l'appelant.
   - Le bouton **« Simuler un appel manqué »** permet de tester avec votre propre mobile.
5. Montrez-lui son quotidien : **« J'ai envoyé le devis »** (avec le montant) et **« Chantier terminé »**. Le logiciel s'occupe du reste.

## 4. Montrer l'outil à un prospect

Envoyez-lui simplement le lien **`https://app.ouvrago.be/demo`** (ou cliquez sur « Voir la démo » sous l'écran de connexion).

- Chaque visiteur reçoit **son propre compte fictif** : un artisan bruxellois du métier choisi (chauffagiste, plombier, électricien…) avec 8 clients à tous les stades, des relances déjà parties, un appel manqué et un client à rappeler.
- Il peut tout essayer. **Aucun SMS ni e-mail n'est envoyé**, même quand la clé Brevo est configurée.
- Le compte s'efface tout seul après 24 heures. Les démos n'apparaissent pas dans votre administration.
- Dans la démo, le bouton « Je veux Ouvrago » ouvre `/rappelez-moi` : la demande arrive dans `/admin/rappels` et l'administrateur est prévenu.

**Sans serveur, gratuitement :** l'aperçu cliquable `docs/index.html` contient les vraies pages de l'appli (espace du chauffagiste, formulaire en français et en néerlandais, mini-site, formules), figées. Il est publié gratuitement par GitHub Pages à l'adresse **`https://romaindoumit-ai.github.io/chauffpro/`** (à activer une seule fois : *Settings › Pages › Deploy from a branch › main › /docs*). Pour le mettre à jour après un changement dans l'appli : `npm run apercu`, puis enregistrez le fichier `docs/index.html` dans le dépôt.

Pour un compte de démonstration permanent (par exemple pour un rendez-vous), lancez `npm run demo` : il crée `demo@ouvrago.be` / `demo1234`, qui n'envoie rien non plus.

## 5. Belgique et France

### Formulaire et messages en néerlandais

- Le formulaire, le mini-site, la page de rendez-vous et les pages de réponse s'affichent **en néerlandais** si le téléphone du client est réglé en néerlandais, ou avec le lien `…/f/nom-artisan?lang=nl`. Un bouton FR · NL permet de changer.
- Les SMS et e-mails à ce client partent ensuite **en néerlandais** (textes modifiables dans Réglages › Textes en néerlandais).
- L'artisan, lui, voit tout en français (projet, détails), avec une petite étiquette « NL » sur la fiche.


Le logiciel est réglé pour la **Belgique** par défaut. Chaque artisan peut passer en France dans Réglages › Mini-site › Pays.

- **Numéros** : `0470 12 34 56`, `+32 470…` ou `02 123 45 67` sont reconnus. Les SMS ne partent que vers les mobiles (04xx en Belgique, 06/07 en France). Un mobile français tapé dans un formulaire belge est aussi reconnu.
- **Jours fériés** : ceux du pays de l'artisan (en Belgique : 21 juillet, lundi de Pâques, Ascension, lundi de Pentecôte, etc.). Aucun message client ne part ces jours-là.
- **Mentions** : numéro d'entreprise (BCE), montants TVAC et Autorité de protection des données pour la Belgique ; SIRET, TTC et CNIL pour la France.

### Règles d'envoi déjà prises en compte

- **Horaires d'envoi** : les SMS et e-mails aux clients ne partent que du lundi au samedi, de 9 h à 19 h, hors jours fériés (Pâques et Pentecôte comprises). Un message prévu en dehors est décalé automatiquement. Les horaires se règlent par artisan, entre 8 h et 20 h.
- **Désinscription** : lien en bas de chaque e-mail. Elle ne vaut que pour l'artisan concerné et arrête relances, demandes d'avis et rappels d'entretien (e-mail et SMS) ; les devis et rendez-vous demandés partent toujours. Un STOP reçu par SMS (adresse « SMS entrants » à brancher) vaut pour le dernier artisan qui a écrit à ce numéro.
- **Échecs d'envoi** : nouveaux essais pendant environ 24 h si le service est en panne (40 minutes pour un appel manqué). Un message qui n'arrive par aucun canal est affiché « Non reçu », l'artisan est prévenu et peut l'envoyer par WhatsApp. Les adresses refusées sont lues chez Brevo tous les quarts d'heure avec la clé d'envoi, sans réglage.
- **Coût des SMS** : textes standard en un seul SMS, sans caractère spécial. Plafond de 100 SMS par mois et par artisan (`SMS_MONTHLY_CAP`, ou par compte dans l'administration).
- **Consentement** : une case est obligatoire sur les formulaires, avec un lien vers une page « Données personnelles » générée pour chaque artisan.
- **Droits RGPD** : chaque fiche client a un bouton « Supprimer ce client » (droit à l'effacement), et l'export CSV couvre la portabilité.
- **Appels manqués** : un seul SMS par numéro et par 24 h, aucun SMS vers un numéro fixe. Ces SMS partent de 8 h à 21 h, tous les jours, car ils répondent à un appel du client.
- **À faire de votre côté** :
  - un contrat de sous-traitance RGPD simple avec chaque artisan : vous traitez les données de ses clients pour son compte ;
  - des mentions légales et des CGV pour votre propre activité.

## 6. Pour les curieux : comment c'est fait

- **Node.js 22**, avec une seule dépendance (Express). La base de données est **SQLite**, intégrée à Node : un seul fichier, aucun serveur de base à gérer.
- Un planificateur interne vérifie chaque minute les messages à envoyer.
- `npm test` lance les tests automatiques : relances, avis, appels manqués, STOP, horaires et bilan. L'horloge des tests est figée sur un mardi ordinaire (`test/horloge.js`) : le résultat ne dépend plus du jour. GitHub les relance à chaque pull request et à chaque fusion ; Render ne met en ligne que s'ils sont verts.
- Sauvegarde : le fichier de base de données se trouve dans `/var/data` sur Render. Render fait des instantanés quotidiens du disque. Sauvegarde chiffrée hors de Render, restauration, surveillance, double connexion : `EXPLOITATION.md`.

| Commande | Rôle |
|---|---|
| `npm install` | installer |
| `npm start` | lancer sur http://localhost:3000 |
| `npm run demo` | créer le compte de démonstration |
| `npm run site` | refaire les pages du site vitrine (fonctions, métiers, tarifs, à propos, conseils) et `sitemap.xml` ; textes dans `scripts/site-pages.js` et `scripts/conseils-articles.js` |
| `npm test` | tests automatiques |
