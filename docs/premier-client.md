# Avant le premier vrai client

Vérifié le 2/12/2026 en local (parcours complet testé dans un navigateur, 31 tests automatiques verts).
app.ouvrago.be n'a pas pu être ouvert depuis l'environnement de test : les points « en ligne » restent à vérifier sur place.

## 1. Bloquant (sans ça, le client perd ses données ou ne reçoit rien)

1. **Render : passer `ouvrago-app` en plan Starter avec un disque.**
   Aujourd'hui la base est dans `/tmp` : elle est effacée à chaque redémarrage et à chaque mise à jour du code.
   En plan gratuit, l'appli s'endort après 15 min : les relances, rappels et SMS programmés ne partent pas pendant ce temps.
   Render › ouvrago-app › Settings : Instance type **Starter** ; Disks › Add disk : nom `donnees`, chemin `/var/data`, 1 Go ;
   Environment : `DATABASE_FILE` = `/var/data/ouvrago.db`. Render fait une copie (snapshot) du disque chaque jour, gardée 7 jours.
2. **Brevo (e-mails et SMS réels).** Sans clé, tout est « simulé » : ni le client final ni l'artisan ne reçoit quoi que ce soit
   (seule la notification de l'appli installée sur le téléphone fonctionne).
   - Créer un compte Brevo, Expéditeurs & domaines › ajouter `ouvrago.be` et copier chez OVH les enregistrements demandés
     (code Brevo en TXT + 2 enregistrements DKIM). SPF et DMARC existants : ne pas les supprimer.
   - Render › Environment : `BREVO_API_KEY`, `EMAIL_FROM` = `notifications@notif.ouvrago.be` (domaine notif.ouvrago.be authentifié) (le nom affiché est celui de l'artisan,
     les réponses vont à l'adresse de l'artisan).
   - Acheter des crédits SMS Brevo (Belgique). Le nom d'expéditeur SMS (11 caractères max.) se règle dans Réglages de l'artisan.
   - Test : créer une demande avec votre propre mobile et votre e-mail, vérifier la réception (et le dossier spam).
3. **Stripe en réel = numéro BCE d'Ouvrago.** Le compte Stripe réel demande l'entreprise, et chaque facture doit porter le BCE
   (`INVOICE_ISSUER_BCE`). Avant l'inscription (prévue au 1/1/2027), encaisser n'est pas possible proprement :
   activer le client « à la main » dans l'administration, puis il passe au paiement par carte depuis « Abonnement » le jour venu.

## 2. Brancher Stripe (mode test d'abord, puis réel)

1. Stripe › Développeurs › Clés API : `STRIPE_SECRET_KEY` dans Render (`sk_test_…` pour essayer).
2. Stripe › Développeurs › Webhooks : `https://app.ouvrago.be/webhooks/stripe`, événements `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`,
   `customer.subscription.deleted`. Clé de signature `whsec_…` dans `STRIPE_WEBHOOK_SECRET`.
   Sans cette clé, le paiement active le compte mais les impayés et résiliations ne sont pas vus.
3. Stripe › Paramètres › Billing › **Portail client** : l'activer et enregistrer (sinon le bouton « Gérer ma carte… » échoue).
4. Essai complet en mode test : inscription avec la carte 4242 4242 4242 4242 ; carte 4000 0000 0000 0341 pour un échec
   de paiement ; résiliation depuis « Abonnement » ; vérifier dans l'administration (Actif / Impayé / Suspendu) et dans
   /admin/factures.
5. Passage en réel : remplacer les deux clés par les clés réelles, recréer le webhook en mode réel. Les comptes créés
   pendant les essais sont recréés côté Stripe automatiquement au paiement suivant.

## 3. Premier client (offre « mise en place offerte »)

1. Administration › Ajouter un artisan (25 métiers, dont « Technicien électroménager » et « Déménageur »).
2. Sur sa ligne : prix mensuel et **mise en place à 0 €** › OK.
3. Transmettre les identifiants ; il change son mot de passe dans Réglages.
4. Dans Réglages : adresse du mini-site (vérifiée pendant la saisie : libre ou déjà prise), lien d'avis Google, nom d'expéditeur SMS, adresse et BCE (imprimés sur les devis), et s'il fait les deux
   métiers, la liste « Choix proposés au client dans le formulaire » (ex. Réparation lave-linge, Déménagement…).
5. Quand Stripe est branché : il clique « Activer le paiement mensuel par carte » dans Abonnement.

## 4. Coût et temps (ordres de grandeur, à confirmer sur les sites)

| Étape | Coût | Temps |
|---|---|---|
| Render Starter + disque 1 Go | ~7,25 $/mois | 10 min |
| Brevo : compte, domaine ouvrago.be chez OVH, clé | gratuit jusqu'à 300 e-mails/jour | 30 min + jusqu'à 24 h de propagation |
| Crédits SMS Brevo (Belgique) | quelques centimes par SMS, achat par pack | 5 min |
| Stripe : compte réel, clés, webhook, portail | pas d'abonnement, commission par paiement | 30 min, après le BCE |
| Billit (Peppol) | ~7,50 €/mois | 20 min, après le BCE |
| Twilio (SMS après appel manqué, facultatif) | numéro belge + appels, quelques €/mois | 1 h + justificatif d'adresse, quelques jours |

## 5. Pas encore là (à savoir avant de le promettre)

- SMS après un appel manqué : demande un numéro Twilio belge et un renvoi d'appel sur le mobile de l'artisan.
- Mot de passe oublié : pas de lien automatique, c'est vous qui en générez un nouveau dans l'administration.
- Peppol : via l'app Billit dans Stripe (aucun code), après le BCE.
