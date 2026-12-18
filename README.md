# ENFANTS BÉNIS Schools

Plateforme de gestion scolaire (Bénin) : vitrine publique, inscriptions, espace parent, administration multi-établissements.
Cette version livre la **Phase 1** du cahier des charges. Les phases 2 à 6 sont décrites dans `docs/ARCHITECTURE.md`.

## Ce qui fonctionne aujourd'hui (Phase 1)

| Domaine | État |
|---|---|
| Identité visuelle, logo, design responsive mobile | ✅ |
| Page d'accueil publique (présentation, enseignements, actualités, événements, galerie, contact, carte) | ✅ contenu éditable depuis l'administration |
| Comptes, connexion, déconnexion, mot de passe oublié, verrouillage après 5 échecs, sessions révocables | ✅ |
| Rôles et permissions vérifiés **côté serveur** + permissions individuelles configurables | ✅ |
| Multi-établissements avec isolation des données | ✅ |
| Années scolaires, niveaux (4 ordres), classes, effectifs, archivage | ✅ |
| Parents (plusieurs enfants par compte), confidentialité stricte entre familles | ✅ |
| Préinscription : brouillon → soumission → examen → documents demandés → accepté/refusé → finalisée | ✅ |
| Matricule unique, affectation à une classe, plafond d'effectif, compte financier créé à l'inscription | ✅ |
| Documents (PDF/JPG/PNG, contrôle du contenu réel, accès restreint) | ✅ |
| Notifications internes, journal d'audit | ✅ |
| Tableau de bord administrateur (chiffres réels uniquement) | ✅ |
| Enseignants, notes, bulletins, présences (Phase 2) · comptabilité (Phase 3) · Pi Network (Phase 4) · messagerie, rapports PDF/Excel (Phase 5) | ⏳ le schéma de base de données existe déjà |

## Installation

Prérequis : Node.js ≥ 20, PostgreSQL ≥ 14.

```bash
npm run install:all
cp server/.env.example server/.env      # puis renseigner DATABASE_URL et JWT_SECRET
createdb enfants_benis
npm run db:migrate                       # applique les migrations
SEED_ADMIN_PASSWORD='un-mot-de-passe-solide1' npm run db:seed   # catalogue de permissions + 1er établissement + Super administrateur
npm run dev:server                       # API sur http://localhost:4000
npm run dev:client                       # application sur http://localhost:5173
```

Se connecter avec `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`, **changer ce mot de passe**, puis :
1. *Établissements* : compléter nom, adresse, coordonnées GPS, textes de la vitrine, documents obligatoires.
2. *Années scolaires* : créer l'année en cours.
3. *Classes et niveaux* : créer les classes (les niveaux standards sont préconfigurés).
4. *Utilisateurs* : créer directeur, secrétaires, etc.

## Tests

```bash
createdb enfants_benis_test
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/enfants_benis_test npm test
```
24 tests automatisés (authentification, permissions, isolation entre établissements, confidentialité entre parents, circuit d'inscription, plafond d'effectif, documents).

## Déploiement

- **API** : `npm --prefix server run build`, puis `node server/dist/src/index.js` avec les variables de `.env.example`. Exécuter `npm run db:migrate` à chaque mise à jour. `NODE_ENV=production` active les cookies `Secure` et exige un `JWT_SECRET` de 32 caractères minimum.
- **Frontend** : `npm --prefix client run build` produit `client/dist` (fichiers statiques).
- Servir frontend et API **sous le même domaine en HTTPS** (reverse proxy : `/api` → API, le reste → `client/dist` avec repli sur `index.html`). Renseigner `CLIENT_ORIGINS` avec l'URL publique.
- Stockage des documents : `STORAGE_DIR` doit être un volume persistant, hors dossier public, **sauvegardé**.
- Sauvegardes : planifier `pg_dump` quotidien de la base + sauvegarde du dossier de stockage.
- E-mails : la réinitialisation de mot de passe est prête mais **aucun service d'envoi n'est branché** (en production, le lien n'est pas affiché ; voir `server/src/routes/auth.ts`, repère `TODO(production)`).

## Documentation

- `docs/ARCHITECTURE.md` : architecture, modèle de données, sécurité, plan des phases.
- `docs/GUIDE_ADMINISTRATION.md` : guide d'utilisation pour la direction et le secrétariat.

## Phase 2 — Pédagogie (livrée)

- **Enseignants** : espace dédié `/enseignant` (classes, notes, présences, observations, bulletins du professeur principal). Un enseignant ne voit et ne modifie que ses classes et ses matières (contrôle côté serveur).
- **Configuration** (admin) : matières (unicité par établissement), affectation matière/enseignant/coefficient par classe, professeur principal, périodes, règles de calcul (barème, moyenne de passage, poids par type d'évaluation, appréciations) par établissement, ordre ou niveau.
- **Notes** : évaluations (devoir, interrogation, composition, examen), saisie avec validation du barème, absence = note vide (exclue de la moyenne).
- **Bulletins** : BROUILLON → VALIDÉ (figé, notes verrouillées) → PUBLIÉ (parents notifiés). Réouverture motivée et journalisée. PDF d'une page. Rang avec ex æquo.
- **Présences** : appel par classe et par date ; les parents ne sont notifiés qu'à la première déclaration d'une absence ou d'un retard.
- **Calendrier scolaire** par établissement. **Parents** : bulletins publiés, absences, observations visibles de leurs seuls enfants.
- Choix assumé : pas de notification « nouvelle note » — les notes restent invisibles aux parents jusqu'à la publication du bulletin.
- Tests : `npm test` dans `server/` (45 tests).

## Phase 3 — Comptabilité (livrée)

- **Barème des frais** par établissement, année et niveau ; frais facultatifs jamais ajoutés d'office.
- **Factures** : génération en brouillon pour une classe (idempotente), vérification, **émission** (numéro `FA-<ÉCOLE>-<ANNÉE>-00001`, total figé, parents notifiés). Une facture émise ne se modifie plus : on l'annule (écriture corrective) et on en crée une nouvelle.
- **Journal comptable en ajout seul** : le solde de chaque facture et de chaque élève est *calculé* depuis `payment_transactions`. Un déclencheur PostgreSQL interdit tout UPDATE/DELETE, même en SQL direct. Annulations, remboursements et révocations de remises passent par des écritures correctives.
- **Paiements en caisse** (espèces, virement, Mobile Money, autre) : pas de trop-perçu, verrou de facture contre les paiements simultanés, référence de virement/Mobile Money unique, **reçu PDF** numéroté (`RC-…`) avec montant en lettres, filigrane « ANNULÉ » si le paiement est annulé.
- **Remises** (% ou montant, motif obligatoire, plafonnées au reste à payer, révocables), **échéanciers**, **moratoires** par facture ou par échéance (justifiés, 1 an maximum, annulables), calcul des retards.
- **Permissions** : `finance.read/write` (comptable), `discounts.grant`, `moratoriums.grant`, `finance.adjust` (annuler facture/paiement) réservées à la direction par défaut. Toutes les opérations sont dans le journal d'audit.
- **Tableau de bord** (facturé/encaissé/reste/retard, par classe, par mode, plus gros impayés), **rappels de retard** (une fois par semaine et par facture), **exports CSV** protégés contre l'injection de formules.
- **Espace parent** : solde, factures de ses enfants uniquement, remises, échéances, reçus PDF.
- Le mode `PI_NETWORK` est volontairement refusé en saisie manuelle : il sera créé uniquement par le flux serveur de la phase 4.
- Tests : 71 (dont invariants du journal, concurrence, isolation entre écoles et familles).

## Phase 4 — Pi Network (livrée, Mainnet)

- Connexion des parents avec Pi (jeton vérifié côté serveur auprès de Pi, rien n'est cru du navigateur) et paiement des factures en Pi (flux officiel en 3 étapes : approbation → signature → finalisation).
- Les factures restent en FCFA ; le taux FCFA/Pi est fixé par chaque école. Le montant en Pi est calculé par le serveur.
- Le compte de l'élève n'est crédité qu'après la finalisation confirmée par Pi ; toutes les routes sont rejouables (aucun doublon possible), les paiements incomplets sont repris à la connexion.
- Trois « surfaces » selon `APP_SURFACE` : `pi` (application enregistrée chez Pi : parents, connexion Pi uniquement), `backoffice` (personnel, hors Pi), `full` (développement).
- Exigences, interdits et étapes Mainnet : **docs/PI_NETWORK_EXIGENCES.md** (à lire avant d'enregistrer l'application).
- Tests : un faux serveur Pi (`server/tests/piMock.ts`) simule l'API officielle ; aucune clé ni argent réel n'est nécessaire.

## Phase 5 — Communication et exports (livrée)

- **Messagerie** parents ↔ école : un parent écrit uniquement à la direction/secrétariat/comptabilité de l'école de son enfant et aux enseignants de sa classe ; le personnel écrit aux parents des élèves dont il a la charge (un enseignant : ses classes) ; jamais de parent à parent ; une conversation n'est lisible que par ses deux participants.
- **Annonces aux familles** (notifications) à tout l'établissement ou à une classe.
- **Galerie** photos/vidéos : un média montrant des enfants reste interne tant que l'école n'a pas attesté détenir l'autorisation écrite des parents ; retirer l'attestation dépile aussitôt la publication.
- **Exports** Excel et PDF : liste des élèves/classe, état des factures et paiements, présences. Droits vérifiés côté serveur, chaque export est tracé dans le journal d'audit, protection contre l'injection de formules Excel.

## Structure réelle et tarifs de test en Pi
Les 5 sites, les niveaux, les filières et un barème de tarifs de **test en Pi** sont chargés par `npm run db:seed`. Tout est modifiable depuis l'espace administrateur. Détails : **docs/STRUCTURE_ET_TARIFS.md**.

## Phase 6 — Sécurité, réseau d'écoles, production (livrée)
- **Audit automatique** (`tests/security.test.ts`) : toutes les routes montées sont énumérées ; sans session → 401, un parent n'accède à aucune route du personnel, aucune route ne répond 500 sur entrées invalides, en-têtes de sécurité, cookie HttpOnly, CSRF, taille maximale.
- Défauts corrigés grâce à cet audit : le jeton de session n'est plus renvoyé dans le corps de la réponse de connexion (cookie HttpOnly seul) ; une requête trop volumineuse répond 413 (et non 500).
- **Vue réseau** (`/admin/reseau`) : tableau par établissement accessible (élèves, classes, enseignants, dossiers, facturé/encaissé/reste/retards si permission finance), et chiffres financiers réels sur le tableau de bord.
- **Performances** : 27 index (migration `0006`), listes plafonnées.
- **Production** : `/api/ready`, CI GitHub (types, tests, build, audit des dépendances), guide **docs/DEPLOIEMENT.md**.

## Boutique d'accompagnement
Cours et guides PDF par niveau (CI, CP…), ajoutés à tout moment par l'administration (`/admin/boutique`, permission `content.manage`). Catalogue public `/boutique` ; achat dans l'espace parent (`/parent/boutique`) : un achat crée une facture ordinaire (source `BOUTIQUE`) payable en Pi par le flux existant ; le PDF n'est téléchargeable que lorsque la facture est PAYEE (contrôle serveur, parent rattaché à l'enfant). Un produit déjà vendu est masqué, jamais supprimé. Stockage des fichiers : voir « Stockage Supabase » ci-dessous.

## Stockage Supabase (documents, galerie, bibliothèque)
En production, tous les fichiers vont dans le seau Supabase Storage **privé** `eb-files` (jamais servi directement : toujours via l'API, après contrôle d'accès). Variables Render : `SUPABASE_URL` (adresse du projet) et `SUPABASE_SERVICE_KEY` (clé de service, serveur uniquement, jamais dans Git ni côté client). Sans ces variables (développement/tests), le disque local `STORAGE_DIR` est utilisé.
