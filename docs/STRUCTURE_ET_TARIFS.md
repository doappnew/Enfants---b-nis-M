# Structure de l'école et tarifs de test

## Sites
| Code | Site | État |
|---|---|---|
| ZAK | ENFANTS BÉNIS de Za-kpota | actif |
| AGO | ENFANTS BÉNIS de Agondokpoé | actif |
| ZKE | ENFANTS BÉNIS de Za-Kékéré | à venir (inactif, invisible du public) |
| DJO | ENFANTS BÉNIS de Djoyitin | à venir |
| KOG | ENFANTS BÉNIS de Koguédé | à venir |

Pour ouvrir un site : Administration → Établissements → cocher « actif ». Il est alors visible sur le site public.

## Ordres d'enseignement chargés
- **Maternel** : Maternelle 1, Maternelle 2.
- **Primaire** : CI, CP, CE1, CE2, CM1, CM2.
- **Secondaire général** : 6ème, 5ème, 4ème, 3ème, Seconde, Première, Terminale (séries A, B, C, D pour Seconde, Première et Terminale).
- **Technique** : 1ère, 2ème, 3ème année (Comptabilité, Secrétariat) ; Seconde et Première (Comptabilité, Secrétariat, Métiers de la mode et vêtements, Génie civil) ; Terminale.
- **Formation professionnelle** (programme de 3 ans) : Maçonnerie, Couture homme et femme, Broderie, Coiffure homme et dame, Construction métallique, Tissage et tricotage, Joaillerie.

Chaque niveau reçoit une classe (ou une classe par série/filière) pour l'année 2026-2027 (mi-septembre → fin juin). Tout se modifie dans « Classes et niveaux ».

## Horaires (affichés sur le site, modifiables dans « Établissements »)
Primaire et secondaire : 7h00-12h00 et 14h30-17h00. Maternelle : 8h30-11h30 et 15h00-17h00. Jours ouvrables, hors jours fériés.

## Tarifs de TEST en Pi
Ce sont des **estimations de test**, sans valeur contractuelle : montant d'origine en FCFA ÷ 2 000, arrondi à l'entier supérieur (60 000 FCFA → 30 Pi). Exemples : écolage Maternelle 30 Pi, CI 15, CM2 30, 6ème 30, Terminale 45, Technique Terminale 55, Formation professionnelle 30 Pi/an. Inscription 1 à 2 Pi, uniforme 3 Pi (8 Pi en formation pro), fournitures facultatives 8 à 13 Pi.

À vérifier avec la direction : la source indique « 10 000 FCFA » pour l'écolage de la Terminale générale (probable coquille) ; 90 000 FCFA ont été retenus pour le test.

### Où l'administrateur met les vrais montants
- **Barème des frais** : cliquer sur « modifier » à côté d'un montant, ajouter ou supprimer un frais, activer/désactiver. Les factures déjà émises ne changent jamais (seules les nouvelles utilisent le nouveau barème).
- **Réglage de l'unité** : `ACCOUNTING_UNIT=PI` (test, montants en Pi) ou `FCFA` (montants réels avec taux FCFA/Pi par école). Ne changez pas d'unité après avoir émis de vraies factures : repartez d'une base de test vide.

## Chargement
`npm run db:seed` (premier lancement : crée le super administrateur et la structure) ou `npm run db:seed-structure` (structure seule). Les lancements répétés n'écrasent jamais une modification de l'administrateur.
