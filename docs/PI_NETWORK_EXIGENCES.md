# Pi Network — exigences, interdits et conformité du projet

Document de travail rédigé le 17 décembre 2026 à partir de la documentation officielle (voir « Sources »). Les règles de Pi évoluent : **à revérifier avant le passage en Mainnet**. Les points que la documentation ne précise pas sont signalés comme tels (section 8) : nous ne les inventons pas.

Cette version du projet est l'application **Mainnet**. Le réseau se choisit à l'inscription de l'application dans le Developer Portal et ne peut plus être changé ; une application ne se connecte qu'à un seul réseau.

---

## 1. Mainnet : ce qui s'applique

| | Mainnet |
|---|---|
| Argent | Pi réels |
| Portefeuille | Exige le **KYC** du Pioneer qui enregistre l'application ; places actuellement sur invitation |
| Paiements des utilisateurs | L'utilisateur doit avoir un portefeuille **migré** |
| Clé API | **Clé Mainnet** de cette application uniquement |
| URL | Doit être vérifiée **et différente** de toute URL déjà vérifiée par une autre application du portail |
| Portefeuille de l'application | Demande d'un **portefeuille entrant multisignature** (approbation par l'équipe Pi, délai possible) |
| Paiements application → utilisateur (A2U) | Réservés à certaines applications Mainnet, sur demande d'un **portefeuille sortant** |

## 2. Étapes pour l'application Mainnet (à faire par vous)

1. Compte Pi + **Pi Browser** ; e-mail vérifié dans l'application Pi ; **KYC** terminé.
2. Developer Portal (`develop.pi` dans le Pi Browser) → **créer l'application**, réseau **Pi Mainnet**. Nom : lettres, chiffres et espaces seulement. **Le nom ne doit pas contenir « Pi ».**
3. Hébergement tiers, URL de production en **HTTPS**, distincte de toute autre application.
4. **Vérifier la propriété du domaine** : la clé fournie par le portail est servie à `https://<votre-domaine>/validation-key.txt` depuis la variable `PI_VALIDATION_KEY`. Une adresse `*.pinet.com` appartient à Pi : il faut un domaine propre.
5. Connecter le portefeuille de l'application (étape « Connect App Wallet ») et demander le **portefeuille entrant multisignature** ; attendre l'approbation de l'équipe Pi. **Ne jamais communiquer de clé secrète (S…), de phrase secrète ni de seed** ; seule l'adresse publique (G…) peut être partagée.
6. Générer la **clé API** de cette application → variable `PI_API_KEY` du serveur (jamais dans le navigateur, jamais dans Git).
7. Si des remboursements en Pi sont voulus : demande séparée de **portefeuille sortant** (A2U ; pas garanti).
8. Tests réels de très faible montant, vérifiés dans l'explorateur (`blockexplorer.minepi.com`).
9. Respecter les conditions d'utilisation développeur de Pi.

## 4. Exigences techniques (authentification et paiements)

- Charger `https://sdk.minepi.com/pi-sdk.js` et appeler `Pi.init({ version: "2.0" })` avant toute autre méthode ; aucune option de bac à sable. Le SDK n'existe que dans le **Pi Browser**.
- **Connexion** : `Pi.authenticate(['username','payments'], onIncompletePaymentFound)`. On n'envoie au serveur que l'`accessToken` ; le serveur le vérifie avec `GET https://api.minepi.com/v2/me` (en-tête `Authorization: Bearer`). On identifie l'utilisateur **uniquement par l'`uid` renvoyé** par Pi, jamais par ce que le navigateur affirme.
- **Paiement utilisateur → application (U2A)**, trois phases :
  1. `createPayment` côté client ; le serveur **approuve** (`POST /payments/{id}/approve`) ;
  2. l'utilisateur signe et soumet la transaction (Pi s'en occupe) ;
  3. le serveur **finalise** (`POST /payments/{id}/complete` avec le `txid`). Si `/complete` ne répond pas 200 : **ne rien livrer**.
- Les en-têtes `Authorization: Key <PI_API_KEY>` servent uniquement serveur → Pi. **La clé ne doit jamais apparaître dans le code client.**
- **Ne jamais accorder le service** (ici : créditer le compte de l'élève) au clic sur le bouton ni à l'ouverture de la fenêtre : uniquement **après la finalisation confirmée côté serveur**.
- **Paiements incomplets** : à chaque connexion, le SDK signale tout paiement ayant une transaction mais pas encore finalisé ; il faut le finaliser avant d'en créer un nouveau. Un paiement ouvert avec transaction fait **rejeter** le nouveau paiement.
- Gérer `onCancel` et `onError` sans rien accorder. Le SDK réessaie les callbacks d'approbation/finalisation environ toutes les 10 secondes : **les routes doivent être idempotentes**.
- Le montant et le motif sont décidés **par le serveur** et revérifiés à l'approbation (le client peut être falsifié).
- Les chemins des routes appelées par le client doivent correspondre exactement à ceux du serveur (erreur courante : 404 silencieux).

## 5. Exigences de listing Mainnet (annuaire de l'écosystème)

1. Application **entièrement opérationnelle**, interface propre, tous les éléments interactifs fonctionnent.
2. **KYC du développeur** terminé (il ne certifie pas la légitimité de l'application).
3. Nom de domaine ne **commençant pas par « pi »** et n'utilisant pas la marque Pi.
4. **Aucun logo, couleur ou élément de design officiel de Pi.** Éviter « Pi » dans le nom de l'application.
5. **Connexion exclusivement par le SDK d'authentification Pi** : e-mail et comptes tiers **interdits**.
6. **Transactions uniquement en Pi** : monnaies fiat et autres jetons non pris en charge.
7. **Pas de redirection vers des sites, applications ou services externes** (jugé au cas par cas).
8. **Collecte minimale** : pas d'e-mail ni de téléphone sans nécessité fonctionnelle ; politique de données claire.
9. Respect des principes de l'écosystème : pas d'entonnoir vers des plateformes externes, apport réel au réseau.

Autres points relevés dans la presse spécialisée (moins officiels, à confirmer dans le portail) : exigences de transparence et d'authenticité pour les développeurs, avec exclusion possible de Pi Pay en cas de manquement.

## 6. Interdits à éviter (récapitulatif)

- Clé API dans le navigateur, dans le dépôt Git ou dans les journaux.
- Faire confiance à l'objet `user` renvoyé par le SDK sans vérification serveur.
- Créditer/livrer avant `/complete` réussi ; ignorer les paiements incomplets.
- Connexion par e-mail ou compte tiers **sur l'application exposée à Pi** (voir section 7).
- Paiement en monnaie fiat ou autre jeton **dans l'application listée**.
- « Pi », logo, couleurs ou design Pi dans le nom, le domaine ou l'interface.
- Redirections externes ; collecte de données superflues (e-mail, téléphone).
- Réutiliser la clé d'une autre application ; réutiliser une URL déjà vérifiée par une autre application.
- Demander ou conserver une clé secrète de portefeuille (S…), une phrase secrète ou un seed.

## 7. Conformité de notre projet : décisions prises

| Exigence Pi | Situation du projet | Décision / état |
|---|---|---|
| Connexion Pi uniquement | Les parents, enseignants et administrateurs se connectent par e-mail + mot de passe. **Incompatible** avec le listing d'une application exposée à Pi. | **Deux surfaces** du même code, via `APP_SURFACE` : **`pi`** (espace parent uniquement, connexion Pi, aucune connexion e-mail) et **`backoffice`** (personnel de l'école, e-mail, pas de paiement Pi). `full` (développement) active tout. Le back-office est déployé sur **une autre URL**, non enregistrée chez Pi. |
| Transactions en Pi uniquement | Les factures sont en FCFA ; la caisse accepte espèces, virement, Mobile Money. | Sur la surface `pi`, **seul le paiement Pi** est proposé ; aucune mention d'autres moyens. La caisse reste au back-office (hors application Pi). **Risque à connaître** : Pi décide seul si l'ensemble est conforme ; nous ne pouvons pas le garantir. |
| Conversion FCFA → Pi | La documentation ne fournit pas de taux. | Le **taux (FCFA pour 1 Pi) est fixé par l'école**, affiché au parent avant le paiement, enregistré avec chaque paiement (montant FCFA, montant Pi, taux, txid). Le montant en Pi est calculé **par le serveur**. À faire valider juridiquement/comptablement (volatilité, valeur du Pi). |
| Collecte minimale | `users.email` et `password_hash` obligatoires. | Rendus **optionnels** pour les comptes Pi. Un parent Pi n'a besoin que de son uid Pi, de son nom d'usage et de son nom/prénom d'état civil (nécessaires pour le dossier scolaire). Portées demandées : `username` et `payments` seulement (pas `wallet_address`). |
| Pas de redirection externe | Aucun lien externe dans l'espace parent. | À maintenir (aucun lien social/externe dans la surface `pi`). |
| Marque Pi | Nom « ENFANTS BÉNIS Schools », palette marine/or. | Nom conforme. Aucun logo Pi utilisé. **À vérifier par vous** : que l'or ne soit pas jugé trop proche de la charte Pi lors de la revue. |
| Clé API serveur | — | `PI_API_KEY` en variable d'environnement serveur ; jamais journalisée ; jamais envoyée au client ; absente du dépôt. |
| Montant décidé par le serveur | — | Intention de paiement créée côté serveur ; revérifiée à l'approbation et à la finalisation (montant exact, utilisateur, réseau, facture). |
| Idempotence | — | Approbation et finalisation rejouables ; `txid` unique (un même paiement Pi ne peut pas être crédité deux fois, y compris en concurrence). |
| Paiements incomplets | — | Traités à chaque connexion (route dédiée). |
| Crédit après finalisation | — | Le compte de l'élève n'est crédité (journal comptable) qu'après `/complete` réussi côté Pi. |
| Remboursement d'un paiement Pi | Les annulations comptables sont possibles (écriture corrective). | La **restitution réelle de Pi** exigerait A2U (réservé à certaines applications Mainnet). Décision : correction comptable dans l'application, **remboursement manuel par l'école depuis son portefeuille**. |
| Domaine | — | Ne doit pas commencer par « pi ». Servir `/validation-key.txt` (variable `PI_VALIDATION_KEY`). |
| Données des enfants | Exigence du cahier des charges. | Les enfants n'ont pas de compte Pi (le Pi est réservé aux adultes) ; aucune donnée d'enfant publique ; accès strictement limité aux parents liés. |
| Politique de données claire | — | Pages **Confidentialité** et **Conditions** publiques (brouillons à faire relire par un juriste avant Mainnet). |

## 8. Ce que la documentation ne précise pas (à confirmer dans le portail)

Montants minimum/maximum d'un paiement ; taille de la mémo et des métadonnées ; durées exactes avant expiration d'une approbation ou d'une finalisation ; limites de débit de l'API ; codes d'erreur autres que 401 ; comportement exact de l'annulation d'un paiement. Notre code **ne suppose aucune de ces valeurs** : il traite chaque réponse non 200 comme un échec sans crédit, journalise le code de statut, et reste rejouable.

## 9. Variables d'environnement

| Variable | Rôle |
|---|---|
| `APP_SURFACE` | `full` (développement), `pi` (application Pi) ou `backoffice` (personnel) |
| `PI_API_KEY` | Clé API serveur de **l'application du même réseau** |
| `PI_API_BASE` | Par défaut `https://api.minepi.com/v2` (modifiable pour les tests) |
| `PI_APP_WALLET` | Adresse publique (G…) du portefeuille de l'application ; si renseignée, vérifiée dans chaque paiement |
| `PI_VALIDATION_KEY` | Contenu de `/validation-key.txt` fourni par le portail |

## Sources (consultées le 17 décembre 2026)

- Exigences de listing Mainnet : https://pi-apps.github.io/pi-sdk-docs/getting-started/MainnetListing
- Lancement sur Mainnet : https://pi-apps.github.io/pi-sdk-docs/Launch
- Checklist développeur : https://pi-apps.github.io/community-developer-guide/docs/gettingStarted/gettingStartedChecklist
- Developer Portal : https://pi-apps.github.io/community-developer-guide/docs/gettingStarted/devPortal et https://pi-apps.github.io/pi-sdk-docs/platform/DeveloperPortal
- Paiements : https://pi-apps.github.io/pi-sdk-docs/platform/Payments
- API de la plateforme : https://pi-apps.github.io/pi-sdk-docs/platform/PlatformAPI
- SDK client : https://pi-apps.github.io/pi-sdk-docs/pi-sdk/sdk-reference
- Erreurs courantes : https://pi-apps.github.io/pi-sdk-docs/CommonMistakes
- Conditions d'utilisation développeur (version de janvier 2023, reprise sur un forum, à relire dans sa version officielle à jour) : https://reddit.birdcat.cafe/r/PiNetworkNews/comments/10h0s0e/pi_network_developer_terms_of_use


## Point à confirmer
Le moment où `transaction_verified` passe à vrai avant `/complete` n'est pas documenté : le serveur appelle `/complete` avec le txid donné par Pi (jamais celui du navigateur seul) et ne crédite que si Pi confirme `developer_completed`. À observer lors des premiers paiements réels de faible montant.
