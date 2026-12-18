# Architecture

## Pile technique
- **Frontend** : React 19, Vite, TypeScript, Tailwind CSS 4, React Router. Dictionnaire de textes dans `client/src/i18n` (français ; ajouter `en.ts` pour l'anglais).
- **Backend** : Node.js, Express 4, TypeScript, validation Zod, API REST sous `/api`.
- **Base de données** : PostgreSQL via **Drizzle ORM** (équivalent de Prisma ; choisi car le serveur de binaires de Prisma n'était pas joignable dans l'environnement de développement, ce qui empêchait de le tester). Migrations SQL versionnées dans `server/db/migrations` (`npm --prefix server run db:generate` après modification de `src/db/schema.ts`).

## Sécurité (déjà en place)
- Mots de passe hachés (bcrypt, coût 12) ; verrouillage 15 min après 5 échecs ; réponse identique pour un e-mail inconnu (pas d'énumération de comptes).
- Session = cookie `httpOnly`, `SameSite=Lax`, `Secure` en production + enregistrement en base (révocable : déconnexion, désactivation du compte, changement de mot de passe).
- Contrôle d'origine sur toute requête modifiante (protection CSRF) ; `helmet` ; limitation de débit (connexion et API).
- Autorisations **toujours vérifiées côté serveur** : permission par route (`requirePerm`), puis appartenance à l'établissement (`assertSchool`) ou lien officiel parent-élève (`assertParentOfStudent`). Un dossier d'un autre parent ou établissement répond 404.
- Documents : types limités, contenu réel vérifié (signature du fichier), stockage hors dossier public sous un nom aléatoire, téléchargement uniquement après contrôle d'accès.
- Aucune donnée personnelle sur les routes publiques. Photos/vidéos de mineurs : publication conditionnée au consentement.
- Journal d'audit sur les opérations sensibles (connexions, inscriptions, changements de statut, documents, utilisateurs, permissions).

## Rôles
Super administrateur, Directeur, Administrateur, Comptable, Secrétaire, Enseignant, Parent, Élève. Chaque rôle a un jeu de permissions par défaut (`server/src/lib/permissions.ts`) ; une permission peut être accordée ou retirée individuellement (`PUT /api/users/:id/permissions`) — on ne peut accorder que ce que l'on possède.

## Multi-établissements
Tout est rattaché à `school_id`. Un utilisateur voit son établissement, plus ceux de `user_schools` (direction centrale) ; le Super administrateur voit tout.

## Plan des phases restantes
| Phase | Contenu | Remarques de conception |
|---|---|---|
| 2 | Enseignants, matières, notes, bulletins PDF, présences, calendrier | Tables `subjects`, `class_subjects`, `assessments`, `grades`, `report_cards`, `attendance` déjà créées. Règles de calcul configurables par niveau. Validation avant publication (`report_cards.status`). |
| 3 | Comptabilité, facturation, remises, moratoires, reçus PDF | Tables `student_accounts`, `invoices`, `invoice_items`, `payments`, `payment_transactions`, `discounts`, `payment_plans`, `moratoriums` déjà créées. `payment_transactions` est un journal **append-only** (corrections et remboursements = nouvelles écritures). Montants en FCFA entiers. |
| 4 | Pi Network (User-to-App) | Flux officiel en 7 étapes ; clé API uniquement côté serveur ; crédit du compte élève **après** finalisation confirmée ; unicité via `payment_transactions.external_id` ; reprise des paiements incomplets. |
| 5 | Messagerie, notifications push, galerie, rapports PDF/Excel | Tables `messages`, `announcements`, `notifications`, `media` déjà créées. |
| 6 | Optimisations, tests de sécurité, production | |

## Limites connues de la Phase 1
- Pas d'envoi d'e-mail/SMS (réinitialisation de mot de passe : lien généré mais non envoyé en production).
- La carte de localisation est un affichage OpenStreetMap intégré (une carte par établissement), pas une carte unique avec marqueurs multiples.
- Les photos de la galerie et des actualités sont référencées par URL ; le téléversement d'images publiques n'est pas encore proposé dans l'interface.
- Textes de l'interface : navigation, authentification et libellés communs passent par le dictionnaire `i18n` ; certains textes de pages sont encore écrits directement en français et devront y être migrés avant l'ajout de l'anglais.
- Politique de confidentialité : texte modèle à faire valider.

## Phase 2

Moteur de calcul : fonctions pures dans `server/src/lib/grading.ts` (testées). Les bulletins validés stockent un instantané JSON (`report_cards.snapshot`) : le PDF et la vue parent restent identiques même si les règles changent ensuite. Accès : `lib/access.ts` (enseignant limité à ses classes/matières), `routes/family.ts` (parent limité à ses enfants, bulletins publiés uniquement).

## Phase 3 — Modèle comptable

Montants en FCFA entiers. Source de vérité : `payment_transactions` (DEBIT, CREDIT, REMISE, REMBOURSEMENT, CORRECTION signée), liées à une facture, avec `externalId` unique (`invoice:<id>`, `payment:<id>`, `reversal:<id>`…) : rejouer une opération est impossible. Le statut d'une facture est recalculé depuis le journal (`refreshStatus`). Toute écriture se fait dans une transaction qui verrouille la facture (`SELECT … FOR UPDATE`). Numéros de facture et de reçu : compteurs atomiques (`counters`). Fonctions pures (lettres, retards, CSV) dans `lib/money.ts`. Phase 4 : le flux Pi écrira dans le même journal avec `externalId = payment:<id>` ; le crédit ne sera posté qu'après finalisation côté serveur.

## Phase 4 — Paiements Pi
- `lib/piApi.ts` : client de l'API Pi (clé `PI_API_KEY` serveur uniquement ; journaux : méthode, chemin masqué, statut, code Pi — jamais de secret).
- `routes/pi.ts` : `POST /pi/intents` (le serveur décide du montant) → `/approve` → `/complete` ; `/cancel`, `/incomplete`, réglages `/settings`.
- Table `pi_payment_intents` : une intention par tentative (taux, montant FCFA et Pi, txid unique, statut). Le crédit réel est un `payments` + une écriture `CREDIT` du grand livre (voir Phase 3), avec reçu.
- Réservation : un paiement Pi ouvert (30 min) réserve son montant ; la caisse, les remises et l'annulation de facture en tiennent compte.
- Cas limite (facture soldée entre-temps) : seul le dû est crédité, le surplus est tracé (`pi.surplus`) et la caisse est alertée pour un remboursement manuel (les remboursements Pi → utilisateur ne sont pas disponibles par défaut).
- Surfaces : `APP_SURFACE=pi|backoffice|full` (voir docs/PI_NETWORK_EXIGENCES.md §7).

## Phase 5 — Communication
- `routes/messages.ts` : contacts autorisés calculés côté serveur (classes de l'année en cours), un message par destinataire, fil via `threadId`. Les journaux d'audit ne contiennent jamais le texte des messages.
- `routes/gallery.ts` : fichiers hors dossier public, vérification du contenu (octets magiques), servis avec `nosniff` ; le public ne voit que `publicVisible` ET (sans enfant OU autorisation attestée).
- `routes/exports.ts` : ExcelJS et PDFKit ; aucune donnée n'est exportée hors du périmètre (établissement, classe) de l'utilisateur.
- Limite connue : la galerie ne relie pas chaque photo à des élèves précis ; l'attestation d'autorisation est globale pour le média (responsabilité de l'école).
