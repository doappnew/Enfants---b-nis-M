export type Role = 'SUPER_ADMIN' | 'DIRECTEUR' | 'ADMINISTRATEUR' | 'COMPTABLE' | 'SECRETAIRE' | 'ENSEIGNANT' | 'PARENT' | 'ELEVE' | 'CENSEUR' | 'SURVEILLANT' | 'DELEGUE_PARENTS';

export const PERMISSIONS: Record<string, string> = {
  'schools.manage': 'Créer et configurer les établissements',
  'users.manage': 'Gérer les comptes du personnel',
  'structure.manage': 'Gérer années scolaires, niveaux, classes',
  'students.read': 'Consulter les élèves et parents',
  'students.write': 'Modifier les élèves et affectations',
  'applications.review': 'Traiter les inscriptions',
  'finance.read': 'Consulter la comptabilité',
  'finance.write': 'Enregistrer des opérations financières',
  'finance.adjust': 'Annuler une facture ou un paiement (écritures correctives)',
  'discounts.grant': 'Accorder des remises',
  'moratoriums.grant': 'Accorder des moratoires',
  'grades.write': 'Saisir les notes',
  'grades.validate': 'Valider et publier les résultats',
  'attendance.write': 'Saisir les présences',
  'content.manage': 'Gérer actualités, galerie, vitrine',
  'audit.read': "Consulter le journal d'audit",
  'reports.read': 'Consulter et exporter les rapports',
  'messages.send': 'Envoyer des messages',
  'permissions.manage': 'Attribuer des permissions particulières',
  'calendar.manage': 'Gérer le calendrier scolaire',
  'teachers.manage': 'Ajouter et classer les enseignants et les matières',
  'parents.read': "Gérer l'espace des parents",
  'observations.write': 'Rédiger des observations sur les élèves',
};

const ALL = Object.keys(PERMISSIONS);

export const ROLE_DEFAULTS: Record<Role, string[]> = {
  SUPER_ADMIN: ALL,
  DIRECTEUR: ALL.filter((p) => p !== 'schools.manage'),
  ADMINISTRATEUR: ['structure.manage', 'students.read', 'students.write', 'applications.review', 'content.manage', 'reports.read', 'messages.send',
    'grades.validate', 'calendar.manage', 'finance.read', 'discounts.grant', 'moratoriums.grant', 'teachers.manage', 'parents.read'],
  COMPTABLE: ['students.read', 'finance.read', 'finance.write', 'reports.read', 'messages.send', 'discounts.grant', 'moratoriums.grant'],
  SECRETAIRE: ['students.read', 'students.write', 'applications.review', 'content.manage', 'messages.send', 'calendar.manage', 'parents.read'],
  // Censeur : classes, matières, enseignants (ajout et classement), résultats. Rien d'autre.
  CENSEUR: ['students.read', 'structure.manage', 'teachers.manage', 'grades.validate', 'calendar.manage', 'reports.read', 'messages.send', 'observations.write'],
  // Surveillant : discipline, présences, observations.
  SURVEILLANT: ['students.read', 'attendance.write', 'observations.write', 'messages.send'],
  // Délégué des parents d'élèves : espace de gestion des parents uniquement.
  DELEGUE_PARENTS: ['parents.read', 'messages.send'],
  ENSEIGNANT: ['grades.write', 'attendance.write', 'observations.write', 'messages.send'],
  PARENT: [],
  ELEVE: [],
};

export const STAFF_ROLES: Role[] = ['DIRECTEUR', 'ADMINISTRATEUR', 'COMPTABLE', 'SECRETAIRE', 'CENSEUR', 'SURVEILLANT', 'DELEGUE_PARENTS', 'ENSEIGNANT'];
export const isStaff = (r: Role) => r === 'SUPER_ADMIN' || STAFF_ROLES.includes(r);
