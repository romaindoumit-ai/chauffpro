# Factures automatiques Ouvrago

À chaque paiement d'un artisan (mise en place + premier mois, puis chaque mois), une facture est créée et envoyée sans rien faire.

## Comment ça marche

1. **Inscription** : l'artisan donne son numéro d'entreprise (BCE). Ouvrago vérifie qu'il est valide.
2. **Avant le paiement**, Ouvrago crée la fiche client dans Stripe avec :
   - le numéro de TVA de l'artisan (BE0…), indispensable pour l'envoi Peppol ;
   - en pied de facture : « Régime particulier de franchise des petites entreprises. TVA non applicable. » ;
   - le numéro d'entreprise d'Ouvrago (variable `INVOICE_ISSUER_BCE`).
3. **Paiement** (Stripe Checkout) : l'artisan saisit son adresse de facturation (obligatoire). Stripe crée la facture, sans TVA, et la numérote.
4. **Envoi Peppol** : l'app Billit installée dans Stripe envoie chaque facture au client par Peppol et l'archive.
5. **Copie** : Ouvrago envoie à l'administrateur un e-mail « Facture Ouvrago N° … : entreprise » avec le lien du PDF.
6. **Dossier** : page **Administration › Factures Ouvrago** (`/admin/factures`) : liste par mois, total encaissé, ZIP de tous les PDF, CSV pour le comptable.

## À faire une seule fois (après l'inscription à la BCE, ~20 min)

### Stripe
1. Créer le compte Stripe (indépendant, personne physique, nom commercial Ouvrago, compte bancaire séparé).
2. Paramètres › Informations publiques : nom « Ouvrago », adresse, e-mail. Elles s'impriment en haut de chaque facture.
3. Paramètres › Facturation › Factures : préfixe de numérotation (ex. `OUV-`), langue français. **Ne pas activer Stripe Tax** (franchise TVA).
4. Paramètres › Facturation › E-mails clients : activer « Envoyer les factures et reçus finalisés » (le client reçoit aussi son PDF).
5. Développeurs › Webhooks : `https://app.ouvrago.be/webhooks/stripe`, événements `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`.
6. Render › ouvrago-app › Environment : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `INVOICE_ISSUER_BCE`.

### Billit (Peppol)
1. Créer le compte Billit avec le numéro BCE (formule 7,50 €/mois, ou 1 an gratuit via l'offre « starters » BNP Paribas Fortis si éligible).
2. Billit enregistre Ouvrago sur le réseau Peppol (pour envoyer et recevoir).
3. Installer l'app **Billit e-invoicing** depuis le Stripe App Marketplace et choisir l'envoi automatique.
4. Donner l'accès gratuit au comptable dans Billit.

### Gmail
Filtre : Objet contient « Facture Ouvrago » → libellé « Factures Ouvrago ».

## Test (avant janvier)
Avec une clé `sk_test_…` : s'inscrire sur `/inscription` avec la carte 4242 4242 4242 4242, puis vérifier la facture dans Stripe (mode test) et sur `/admin/factures`.
