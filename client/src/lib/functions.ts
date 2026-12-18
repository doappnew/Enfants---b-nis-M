/** Fonctions du personnel. Chaque fonction repose sur un rôle qui fixe ses droits de départ ; la direction peut ensuite ajuster les « missions » de chaque personne. */
export const FUNCTION_GROUPS: { group: string; role: string; items: string[] }[] = [
  { group: 'Direction', role: 'DIRECTEUR', items: ['Directeur'] },
  { group: 'Administration', role: 'ADMINISTRATEUR', items: ['Administrateur'] },
  { group: 'Censorat', role: 'CENSEUR', items: ['Censeur principal', 'Censeur adjoint', 'Censeur co-adjoint'] },
  { group: 'Surveillance', role: 'SURVEILLANT', items: ['Surveillant général', 'Surveillant général 1', 'Surveillant adjoint', 'Surveillant co-adjoint'] },
  { group: 'Secrétariat', role: 'SECRETAIRE', items: ['Secrétaire général', 'Secrétaire adjoint', 'Secrétaire'] },
  { group: 'Comptabilité', role: 'COMPTABLE', items: ['Comptable'] },
  { group: 'Enseignement', role: 'ENSEIGNANT', items: ['Enseignant'] },
  { group: 'Parents', role: 'DELEGUE_PARENTS', items: ["Délégué des parents d'élèves"] },
];
export const roleOfFunction = (label: string) => FUNCTION_GROUPS.find((g) => g.items.includes(label))?.role;
