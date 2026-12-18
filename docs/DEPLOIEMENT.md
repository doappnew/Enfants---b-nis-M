# Mise en production

## Avant tout
1. Rendre le dépôt **privé** (il est public pour l'instant). Aucune clé n'y figure ; ne jamais committer `.env`.
2. Fusionner les branches `phase-1` … `phase-6` dans `main` (une pull request par phase, dans l'ordre).
3. Faire valider par un juriste les pages Confidentialité et Conditions, et par la comptabilité le barème et le taux Pi/FCFA.

## Deux déploiements du même code
| | Application Pi | Back-office |
|---|---|---|
| `APP_SURFACE` | `pi` | `backoffice` |
| Utilisateurs | parents (connexion Pi) | personnel (e-mail + mot de passe) |
| URL | celle enregistrée chez Pi (jamais commençant par « pi ») | URL distincte, non enregistrée chez Pi |
Les deux partagent la **même base PostgreSQL**. Ce dépôt est l'application **Mainnet** : clé API, URL et base de données propres, séparées de toute version d'essai.

## Variables d'environnement (voir `server/.env.example`)
`NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (≥ 32 caractères aléatoires, différent par déploiement), `CLIENT_ORIGINS` (URLs exactes, séparées par des virgules), `STORAGE_DIR` (disque persistant), `APP_SURFACE`, `ACCOUNTING_UNIT` (`PI` en test, `FCFA` ensuite), `PI_API_KEY`, `PI_APP_WALLET` (adresse publique G… seulement), `PI_VALIDATION_KEY`, `API_RATE_LIMIT` (défaut 300 req/min/IP).
Le serveur refuse de démarrer en production sans `PI_API_KEY` (sauf back-office).

## Démarrage
```
cd server && npm ci && npm run build
npx tsx src/db/migrate.ts        # ou: node dist/db/migrate.js
npm run db:seed                  # première fois seulement : super administrateur + structure (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD)
npm start
cd ../client && npm ci && npm run build   # servir dist/ derrière HTTPS
```
Contrôles de santé : `/api/health` (processus) et `/api/ready` (base de données jointe).

## HTTPS et proxy
Obligatoire (cookie de session sécurisé, SDK Pi). Derrière un proxy, `trust proxy` est déjà activé en production (1 saut). Le client est servi en statique ; `/api` et `/validation-key.txt` doivent atteindre le serveur.

## Sauvegardes
- Base : `pg_dump` quotidien chiffré, conservé hors de l'hébergeur, restauration **testée** chaque trimestre.
- Fichiers : sauvegarder `STORAGE_DIR` (pièces d'inscription, photos).
- Le grand livre est en ajout seul (déclencheur PostgreSQL) : une restauration ne doit jamais « corriger » une écriture.

## Après le déploiement
Changer le mot de passe du super administrateur, créer les comptes direction / secrétariat / comptabilité, vérifier le journal d'audit, lancer un paiement réel de très faible montant (voir `docs/GUIDE_ADMINISTRATION.md`).

## Audit des dépendances (`npm audit --omit=dev`)
8 alertes (2 élevées, 6 modérées), **toutes issues d'`exceljs`** (unzipper/archiver/uuid). L'application n'utilise `exceljs` qu'en **écriture** (exports) : elle ne décompresse jamais d'archive envoyée par un utilisateur, donc la faille « Zip Slip » d'`unzipper` n'est pas atteignable. À surveiller : mettre à jour `exceljs` dès qu'une version corrigée existe (l'étape CI d'audit est informative, non bloquante).
