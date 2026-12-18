# Guide d'utilisation — administration

## Première configuration (direction)
1. **Établissements** → *Modifier* : adresse, téléphone, coordonnées GPS (pour la carte), historique, vision, valeurs, infrastructures. Ces textes s'affichent sur la page d'accueil publique.
   *Documents obligatoires* : codes séparés par des virgules (ex. `acte_naissance, photo_identite`). Un parent ne pourra pas envoyer son dossier sans eux.
2. **Années scolaires** → créer l'année et cocher « En cours ». Les inscriptions ne s'ouvrent que pour une année non archivée.
3. **Classes et niveaux** → créer chaque classe avec son effectif maximum. Pour une filière technique, ajouter d'abord le niveau (ordre « Technique et professionnel »).
4. **Utilisateurs** → créer les comptes du personnel avec un mot de passe provisoire à changer à la première connexion.

## Traiter une inscription
*Inscriptions* → bouton **Traiter** sur le dossier :
- **Commencer l'examen** (En attente → En cours d'examen)
- **Demander des documents** : un message est obligatoire ; le parent peut compléter puis renvoyer.
- **Accepter**, puis **Finaliser l'inscription** en choisissant la classe : l'élève reçoit son matricule (`EB-<code école>-<année>-<numéro>`), est affecté à la classe et son compte financier est créé.
- **Refuser** : un motif est obligatoire, il est communiqué au parent.
Chaque décision envoie une notification au parent et est inscrite dans le journal d'audit. Une classe pleine bloque la finalisation.

## Publier des actualités
*Actualités* → choisir le type (actualité, événement, résultat, témoignage), saisir le texte, cocher « Publier ». Rien n'est visible publiquement tant que ce n'est pas publié.
Ne publiez jamais de nom ou de photo d'élève sans l'autorisation écrite de ses parents.

## Sécurité au quotidien
- Désactiver immédiatement le compte d'un membre du personnel qui quitte l'établissement (*Utilisateurs* → Désactiver) : ses sessions sont coupées.
- Consulter le *Journal d'audit* en cas de doute.
- Les parents ne voient que leurs propres enfants ; le personnel ne voit que son établissement.

## Phase 2 — Mise en route pédagogique

1. **Utilisateurs** : créez les enseignants (rôle Enseignant) et rattachez-les à l'établissement.
2. **Périodes et calcul** : créez les périodes (T1, T2, T3…) puis, si besoin, une règle de calcul.
3. **Matières et enseignants** : créez les matières, affectez-les à chaque classe avec enseignant et coefficient, désignez le professeur principal.
4. Les enseignants saisissent notes et présences ; le professeur principal calcule les moyennes et saisit la décision du conseil.
5. **Bulletins** : la direction valide (verrouillage), puis publie. Pour corriger après validation : « Rouvrir » avec un motif obligatoire.

## Phase 3 — Faire fonctionner la comptabilité

1. **Utilisateurs** : créez un compte *Comptable* (encaissements, factures) ; la *Direction* accorde remises et moratoires et peut annuler.
2. **Barème des frais** : saisissez les frais de l'année par niveau (ou « tous les niveaux »).
3. **Factures** : choisissez une classe → *Générer en brouillon* (avec une date limite si besoin) → contrôlez → *Émettre*. Les parents reçoivent une notification.
4. **Encaisser** : ouvrez la facture de l'élève → *Encaisser un paiement*. Pour un virement ou Mobile Money, la référence est obligatoire. Le reçu PDF est disponible immédiatement, pour la caisse et pour le parent.
5. **Erreur de saisie ?** On ne supprime rien : *Annuler* le paiement (motif obligatoire) puis ressaisir. L'historique reste visible dans le journal de la facture.
6. **Difficultés de paiement** : créez un échéancier ; la direction peut accorder un moratoire sur une échéance. Le bouton *Envoyer les rappels* du tableau de bord prévient les parents en retard (une fois par semaine au plus).

## Phase 4 — Activer le paiement en Pi (direction)
1. Barème des frais → carte « Paiement en Pi Network » : saisir « 1 Pi vaut … FCFA », cocher « Activer », enregistrer. Chaque changement est tracé dans le journal d'audit. Faire valider le taux par la comptabilité.
2. Le parent se connecte avec Pi (Pi Browser), choisit le montant, voit le montant exact en Pi, signe. Le reçu apparaît dès que Pi a confirmé.
3. Un paiement Pi qui dépasse le dû (facture réglée entre-temps) génère une alerte « Paiement Pi en surplus » : rembourser manuellement depuis le portefeuille de l'école, puis passer l'écriture de correction.
4. Les paiements sont **réels** (Pi Mainnet) : vérifier le barème en Pi et le taux avant d'activer le paiement.

## Mise en route Mainnet (par le propriétaire de l'application)
1. Developer Portal → créer l'application en réseau **Pi Mainnet** (le nom ne doit pas contenir « Pi »), URL de production = celle du déploiement `APP_SURFACE=pi`, distincte de toute autre application.
2. Copier le contenu de `validation-key.txt` dans `PI_VALIDATION_KEY`, redéployer, cliquer « Verify domain » (dans le Pi Browser).
3. Connecter le portefeuille de l'application (la clé secrète S… reste chez vous, ne la communiquez jamais) ; renseigner l'adresse publique G… dans `PI_APP_WALLET`.
4. Générer la clé API Mainnet de **cette** application → variable `PI_API_KEY` du serveur (jamais dans Git ni dans le navigateur).
5. Ouvrir l'application dans le Pi Browser, se connecter, payer un très petit montant ; vérifier le paiement sur https://blockexplorer.minepi.com/ et le reçu dans l'application.
6. Point à confirmer : le moment exact où `transaction_verified` devient vrai par rapport à `/complete` (non documenté).

## Phase 5 — Messages, galerie, exports
1. **Messages** : menu « Messages ». Choisir la classe, puis un élève (ses parents) ou toute la classe.
2. **Annonce aux familles** : page « Actualités », carte « Annonce aux familles ».
3. **Galerie** : menu « Galerie ». Cochez « Des enfants sont visibles » ; pour publier, confirmez l'autorisation écrite des parents. Sans cette confirmation, le média reste interne.
4. **Exports** : boutons Excel/PDF sur les pages « Élèves » et « Finances ». Ces fichiers contiennent des données personnelles : ne pas les partager hors de l'école.
