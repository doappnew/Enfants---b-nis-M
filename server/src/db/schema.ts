import {
  pgTable, pgEnum, uuid, text, varchar, integer, boolean, timestamp, date, numeric,
  jsonb, uniqueIndex, index, primaryKey, doublePrecision,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/* ───────────── Enums ───────────── */
export const roleEnum = pgEnum('role', [
  'SUPER_ADMIN', 'DIRECTEUR', 'ADMINISTRATEUR', 'COMPTABLE', 'SECRETAIRE', 'ENSEIGNANT', 'PARENT', 'ELEVE', 'CENSEUR', 'SURVEILLANT', 'DELEGUE_PARENTS',
]);
export const educationOrderEnum = pgEnum('education_order', [
  'MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL',
]);
export const studentStatusEnum = pgEnum('student_status', ['PROSPECT', 'ACTIF', 'TRANSFERE', 'ARCHIVE']);
export const applicationStatusEnum = pgEnum('application_status', [
  'BROUILLON', 'EN_ATTENTE', 'EN_COURS_EXAMEN', 'DOCUMENTS_REQUIS', 'ACCEPTE', 'REFUSE', 'FINALISEE',
]);
export const enrollmentStatusEnum = pgEnum('enrollment_status', ['ACTIVE', 'TRANSFEREE', 'REDOUBLEMENT', 'ARCHIVEE']);
export const attendanceStatusEnum = pgEnum('attendance_status', ['PRESENT', 'ABSENT', 'RETARD', 'ABSENCE_JUSTIFIEE']);
export const invoiceStatusEnum = pgEnum('invoice_status', ['BROUILLON', 'EMISE', 'PARTIELLE', 'PAYEE', 'ANNULEE']);
export const paymentMethodEnum = pgEnum('payment_method', ['PI_NETWORK', 'ESPECES', 'VIREMENT', 'MOBILE_MONEY', 'AUTRE']);
export const paymentStatusEnum = pgEnum('payment_status', ['EN_ATTENTE', 'APPROUVE', 'CONFIRME', 'ECHOUE', 'ANNULE', 'REMBOURSE']);
export const discountTypeEnum = pgEnum('discount_type', ['POURCENTAGE', 'MONTANT']);
export const moratoriumStatusEnum = pgEnum('moratorium_status', ['ACTIF', 'RESPECTE', 'ECHU', 'ANNULE']);
export const reportStatusEnum = pgEnum('report_status', ['BROUILLON', 'VALIDE', 'PUBLIE']);

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/* ───────────── Établissements ───────────── */
export const schools = pgTable('schools', {
  id: id(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  name: text('name').notNull(),
  address: text('address'),
  city: text('city'),
  phone: text('phone'),
  email: text('email'),
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
  logoUrl: text('logo_url'),
  settings: jsonb('settings').notNull().default({}),
  piEnabled: boolean('pi_enabled').notNull().default(false), // paiement en Pi activé par la direction
  piRateFcfa: integer('pi_rate_fcfa'), // taux fixé par l'école : FCFA pour 1 Pi
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const schoolYears = pgTable('school_years', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  label: varchar('label', { length: 20 }).notNull(), // ex. 2026-2027
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),
  current: boolean('current').notNull().default(false),
  archived: boolean('archived').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('school_years_school_label').on(t.schoolId, t.label),
  uniqueIndex('school_years_one_current').on(t.schoolId).where(sql`${t.current} = true`),
]);

/* ───────────── Utilisateurs, rôles, permissions ───────────── */
export const users = pgTable('users', {
  id: id(),
  email: varchar('email', { length: 255 }), // facultatif : un parent connecté par Pi n'a ni e-mail ni mot de passe (collecte minimale)
  passwordHash: text('password_hash'),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  phone: text('phone'),
  role: roleEnum('role').notNull(),
  schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'set null' }),
  active: boolean('active').notNull().default(true),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  piUid: text('pi_uid'),
  title: varchar('title', { length: 80 }), // fonction exacte (ex. « Censeur adjoint ») ; les droits viennent du rôle et des missions
  piUsername: text('pi_username'),
  locale: varchar('locale', { length: 5 }).notNull().default('fr'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('users_email_lower').on(sql`lower(${t.email})`),
  uniqueIndex('users_pi_uid').on(t.piUid).where(sql`${t.piUid} is not null`),
  index('users_school_role').on(t.schoolId, t.role),
]);

/** Supervision multi-établissements (direction centrale). */
export const userSchools = pgTable('user_schools', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.userId, t.schoolId] })]);

export const permissions = pgTable('permissions', {
  code: varchar('code', { length: 60 }).primaryKey(),
  label: text('label').notNull(),
});

/** Permissions supplémentaires (ou retirées) pour des responsabilités particulières. */
export const userPermissions = pgTable('user_permissions', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  permissionCode: varchar('permission_code', { length: 60 }).notNull().references(() => permissions.code, { onDelete: 'cascade' }),
  granted: boolean('granted').notNull().default(true),
}, (t) => [primaryKey({ columns: [t.userId, t.permissionCode] })]);

export const sessions = pgTable('sessions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  userAgent: text('user_agent'),
  ip: text('ip'),
  createdAt: createdAt(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (t) => [index('sessions_user').on(t.userId)]);

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/* ───────────── Personnes ───────────── */
export const parents = pgTable('parents', {
  id: id(),
  userId: uuid('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  address: text('address'),
  profession: text('profession'),
  createdAt: createdAt(),
});

export const departments = pgTable('departments', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
});

export const teachers = pgTable('teachers', {
  id: id(),
  userId: uuid('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
  speciality: text('speciality'),
});

export const students = pgTable('students', {
  id: id(),
  /** Identifiant unique de l'élève, attribué à l'inscription finalisée (ex. EB-ABO-2026-00012). */
  matricule: varchar('matricule', { length: 40 }).unique(),
  schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  birthDate: date('birth_date').notNull(),
  birthPlace: text('birth_place'),
  gender: varchar('gender', { length: 1 }),
  photoUrl: text('photo_url'),
  photoConsent: boolean('photo_consent').notNull().default(false),
  mediaConsent: boolean('media_consent').notNull().default(false),
  status: studentStatusEnum('status').notNull().default('PROSPECT'),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('students_school_status').on(t.schoolId, t.status)]);

export const parentStudents = pgTable('parent_student_relationships', {
  parentId: uuid('parent_id').notNull().references(() => parents.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'cascade' }),
  relationship: varchar('relationship', { length: 30 }).notNull().default('PARENT'),
  isPrimary: boolean('is_primary').notNull().default(true),
  canPay: boolean('can_pay').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.parentId, t.studentId] }), index('psr_student').on(t.studentId)]);

/* ───────────── Organisation pédagogique ───────────── */
export const levels = pgTable('levels', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  order: educationOrderEnum('order').notNull(),
  code: varchar('code', { length: 20 }).notNull(),
  name: text('name').notNull(),
  position: integer('position').notNull().default(0),
  active: boolean('active').notNull().default(true),
}, (t) => [uniqueIndex('levels_school_code').on(t.schoolId, t.code)]);

export const classes = pgTable('classes', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  schoolYearId: uuid('school_year_id').notNull().references(() => schoolYears.id, { onDelete: 'restrict' }),
  levelId: uuid('level_id').notNull().references(() => levels.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  series: text('series'), // série / filière / spécialité
  capacity: integer('capacity').notNull().default(40),
  mainTeacherId: uuid('main_teacher_id').references(() => teachers.id, { onDelete: 'set null' }),
  archived: boolean('archived').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('classes_unique_name').on(t.schoolId, t.schoolYearId, t.name)]);

export const subjects = pgTable('subjects', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  code: varchar('code', { length: 20 }),
}, (t) => [uniqueIndex('subjects_school_name_unique').on(t.schoolId, sql`lower(${t.name})`)]);

export const classSubjects = pgTable('class_subjects', {
  id: id(),
  classId: uuid('class_id').notNull().references(() => classes.id, { onDelete: 'cascade' }),
  subjectId: uuid('subject_id').notNull().references(() => subjects.id, { onDelete: 'cascade' }),
  teacherId: uuid('teacher_id').references(() => teachers.id, { onDelete: 'set null' }),
  coefficient: numeric('coefficient', { precision: 5, scale: 2 }).notNull().default('1'),
}, (t) => [uniqueIndex('class_subjects_unique').on(t.classId, t.subjectId)]);

export const enrollments = pgTable('enrollments', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'cascade' }),
  schoolYearId: uuid('school_year_id').notNull().references(() => schoolYears.id, { onDelete: 'restrict' }),
  classId: uuid('class_id').notNull().references(() => classes.id, { onDelete: 'restrict' }),
  status: enrollmentStatusEnum('status').notNull().default('ACTIVE'),
  note: text('note'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('enrollments_student_year').on(t.studentId, t.schoolYearId), index('enrollments_class').on(t.classId)]);

/* ───────────── Préinscriptions ───────────── */
export const applications = pgTable('applications', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'restrict' }),
  schoolYearId: uuid('school_year_id').notNull().references(() => schoolYears.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'cascade' }),
  parentId: uuid('parent_id').notNull().references(() => parents.id, { onDelete: 'cascade' }),
  levelId: uuid('level_id').notNull().references(() => levels.id, { onDelete: 'restrict' }),
  requestedClassId: uuid('requested_class_id').references(() => classes.id, { onDelete: 'set null' }),
  assignedClassId: uuid('assigned_class_id').references(() => classes.id, { onDelete: 'set null' }),
  status: applicationStatusEnum('status').notNull().default('BROUILLON'),
  parentNote: text('parent_note'),
  previousSchool: text('previous_school'),
  previousLevel: varchar('previous_level', { length: 60 }),
  previousYear: varchar('previous_year', { length: 20 }),
  staffNote: text('staff_note'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('applications_school_status').on(t.schoolId, t.status),
  uniqueIndex('applications_one_active').on(t.studentId, t.schoolYearId).where(sql`${t.status} <> 'REFUSE'`),
]);

export const documents = pgTable('documents', {
  id: id(),
  schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'cascade' }),
  ownerStudentId: uuid('owner_student_id').references(() => students.id, { onDelete: 'cascade' }),
  applicationId: uuid('application_id').references(() => applications.id, { onDelete: 'cascade' }),
  kind: varchar('kind', { length: 40 }).notNull(), // acte_naissance, bulletin_precedent, photo, ...
  originalName: text('original_name').notNull(),
  storageKey: text('storage_key').notNull().unique(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

/* ───────────── Pédagogie (schéma prêt pour la phase 2) ───────────── */
export const attendance = pgTable('attendance', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  enrollmentId: uuid('enrollment_id').notNull().references(() => enrollments.id, { onDelete: 'cascade' }),
  date: date('date').notNull(),
  status: attendanceStatusEnum('status').notNull(),
  note: text('note'),
  recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [uniqueIndex('attendance_unique').on(t.enrollmentId, t.date)]);

export const assessments = pgTable('assessments', {
  id: id(),
  classSubjectId: uuid('class_subject_id').notNull().references(() => classSubjects.id, { onDelete: 'cascade' }),
  period: varchar('period', { length: 20 }).notNull(),
  title: text('title').notNull(),
  kind: varchar('kind', { length: 30 }).notNull().default('DEVOIR'),
  maxScore: numeric('max_score', { precision: 6, scale: 2 }).notNull().default('20'),
  weight: numeric('weight', { precision: 5, scale: 2 }).notNull().default('1'),
  date: date('date'),
});

export const grades = pgTable('grades', {
  id: id(),
  assessmentId: uuid('assessment_id').notNull().references(() => assessments.id, { onDelete: 'cascade' }),
  enrollmentId: uuid('enrollment_id').notNull().references(() => enrollments.id, { onDelete: 'cascade' }),
  score: numeric('score', { precision: 6, scale: 2 }),
  comment: text('comment'),
}, (t) => [uniqueIndex('grades_unique').on(t.assessmentId, t.enrollmentId)]);

export const reportCards = pgTable('report_cards', {
  id: id(),
  enrollmentId: uuid('enrollment_id').notNull().references(() => enrollments.id, { onDelete: 'cascade' }),
  period: varchar('period', { length: 20 }).notNull(),
  average: numeric('average', { precision: 5, scale: 2 }),
  rank: integer('rank'),
  councilDecision: text('council_decision'),
  appreciation: text('appreciation'),
  /** Copie figée des résultats au moment de la validation : un bulletin publié ne change plus. */
  snapshot: jsonb('snapshot'),
  generatedAt: timestamp('generated_at', { withTimezone: true }),
  status: reportStatusEnum('status').notNull().default('BROUILLON'),
  validatedBy: uuid('validated_by').references(() => users.id, { onDelete: 'set null' }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
}, (t) => [uniqueIndex('report_cards_unique').on(t.enrollmentId, t.period)]);

/* ───────────── Finances (schéma prêt pour la phase 3) ───────────── */
export const studentAccounts = pgTable('student_accounts', {
  id: id(),
  studentId: uuid('student_id').notNull().unique().references(() => students.id, { onDelete: 'restrict' }),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'restrict' }),
  currency: varchar('currency', { length: 3 }).notNull().default('XOF'),
  createdAt: createdAt(),
});

export const invoices = pgTable('invoices', {
  id: id(),
  accountId: uuid('account_id').notNull().references(() => studentAccounts.id, { onDelete: 'restrict' }),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'restrict' }),
  schoolYearId: uuid('school_year_id').notNull().references(() => schoolYears.id, { onDelete: 'restrict' }),
  enrollmentId: uuid('enrollment_id').references(() => enrollments.id, { onDelete: 'restrict' }),
  number: varchar('number', { length: 40 }).unique(), // attribué à l'émission
  source: varchar('source', { length: 10 }).notNull().default('AUTO'), // AUTO (frais de scolarité) | MANUEL
  status: invoiceStatusEnum('status').notNull().default('BROUILLON'),
  total: integer('total').notNull().default(0), // figé à l'émission
  dueDate: date('due_date'),
  notes: text('notes'),
  issuedAt: timestamp('issued_at', { withTimezone: true }),
  issuedBy: uuid('issued_by').references(() => users.id, { onDelete: 'set null' }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelReason: text('cancel_reason'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('invoices_auto_per_enrollment').on(t.enrollmentId).where(sql`${t.source} = 'AUTO' and ${t.status} <> 'ANNULEE'`),
  index('invoices_account').on(t.accountId),
  index('invoices_school_year').on(t.schoolId, t.schoolYearId),
]);

export const invoiceItems = pgTable('invoice_items', {
  id: id(),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  kind: varchar('kind', { length: 30 }).notNull(),
  amount: integer('amount').notNull(), // FCFA (XOF), sans décimales
});

export const payments = pgTable('payments', {
  id: id(),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'restrict' }),
  method: paymentMethodEnum('method').notNull(),
  status: paymentStatusEnum('status').notNull().default('EN_ATTENTE'),
  amount: integer('amount').notNull(),
  reference: varchar('reference', { length: 80 }).notNull().unique(), // numéro de reçu
  externalRef: varchar('external_ref', { length: 120 }), // n° de virement, transaction Mobile Money…
  paidAt: date('paid_at').notNull().default(sql`current_date`),
  note: text('note'),
  confirmedBy: uuid('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
  reverseReason: text('reverse_reason'),
  createdAt: createdAt(),
}, (t) => [index('payments_invoice').on(t.invoiceId)]);

/** Journal append-only : jamais de UPDATE/DELETE, uniquement des écritures correctives. */
export const paymentTransactions = pgTable('payment_transactions', {
  id: id(),
  paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'restrict' }),
  accountId: uuid('account_id').notNull().references(() => studentAccounts.id, { onDelete: 'restrict' }),
  invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }),
  kind: varchar('kind', { length: 20 }).notNull(), // DEBIT, CREDIT, REMISE, CORRECTION (montant signé), REMBOURSEMENT
  amount: integer('amount').notNull(),
  externalId: text('external_id'), // paymentId / txid Pi
  metadata: jsonb('metadata').notNull().default({}),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('ptx_external').on(t.externalId).where(sql`${t.externalId} is not null`), index('ptx_invoice').on(t.invoiceId)]);

export const discounts = pgTable('discounts', {
  id: id(),
  accountId: uuid('account_id').notNull().references(() => studentAccounts.id, { onDelete: 'restrict' }),
  type: discountTypeEnum('type').notNull(),
  invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }),
  value: integer('value').notNull(), // % (1-100) ou montant FCFA
  amount: integer('amount').notNull().default(0), // montant effectivement déduit, calculé à l'octroi
  reason: text('reason').notNull(),
  grantedBy: uuid('granted_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedBy: uuid('revoked_by').references(() => users.id, { onDelete: 'set null' }),
  revokeReason: text('revoke_reason'),
  createdAt: createdAt(),
});

export const paymentPlans = pgTable('payment_plans', {
  id: id(),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id, { onDelete: 'cascade' }),
  dueDate: date('due_date').notNull(),
  amount: integer('amount').notNull(),
});

export const moratoriums = pgTable('moratoriums', {
  id: id(),
  accountId: uuid('account_id').notNull().references(() => studentAccounts.id, { onDelete: 'restrict' }),
  invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }),
  planId: uuid('plan_id').references(() => paymentPlans.id, { onDelete: 'set null' }), // échéance concernée (sinon la facture entière)
  amount: integer('amount').notNull(),
  reason: text('reason').notNull(),
  oldDueDate: date('old_due_date').notNull(),
  newDueDate: date('new_due_date').notNull(),
  status: moratoriumStatusEnum('status').notNull().default('ACTIF'),
  grantedBy: uuid('granted_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
});

export const fees = pgTable('fees', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  schoolYearId: uuid('school_year_id').notNull().references(() => schoolYears.id, { onDelete: 'cascade' }),
  levelId: uuid('level_id').references(() => levels.id, { onDelete: 'cascade' }), // null = tous les niveaux
  label: text('label').notNull(),
  kind: varchar('kind', { length: 30 }).notNull().default('SCOLARITE'),
  amount: integer('amount').notNull(),
  optional: boolean('optional').notNull().default(false), // facultatif : jamais ajouté automatiquement
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('fees_unique').on(t.schoolId, t.schoolYearId, sql`coalesce(${t.levelId}, '00000000-0000-0000-0000-000000000000'::uuid)`, sql`lower(${t.label})`)]);

/** Compteurs atomiques pour les numéros de facture et de reçu (sans trou ni doublon). */
export const counters = pgTable('counters', {
  key: text('key').primaryKey(),
  value: integer('value').notNull().default(0),
});

/** Intention de paiement Pi : le serveur décide du montant ; Pi ne fait que l'exécuter. Source de vérité du flux U2A. */
export const piPaymentIntents = pgTable('pi_payment_intents', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id, { onDelete: 'restrict' }),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'restrict' }),
  amountFcfa: integer('amount_fcfa').notNull(),
  rateFcfaPerPi: integer('rate_fcfa_per_pi').notNull(),
  amountPi: numeric('amount_pi', { precision: 20, scale: 7 }).notNull(),
  network: varchar('network', { length: 10 }).notNull(), // mainnet
  status: varchar('status', { length: 12 }).notNull().default('CREE'), // CREE, APPROUVE, TERMINE, ANNULE, ECHEC
  piPaymentId: text('pi_payment_id'),
  txid: text('txid'),
  creditedFcfa: integer('credited_fcfa'),
  paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
  note: text('note'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('pi_intents_payment_id').on(t.piPaymentId).where(sql`${t.piPaymentId} is not null`),
  uniqueIndex('pi_intents_txid').on(t.txid).where(sql`${t.txid} is not null`),
  index('pi_intents_user').on(t.userId, t.status),
  index('pi_intents_invoice').on(t.invoiceId, t.status),
]);

/* ───────────── Communication ───────────── */
export const messages = pgTable('messages', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  senderId: uuid('sender_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  recipientId: uuid('recipient_id').references(() => users.id, { onDelete: 'cascade' }),
  classId: uuid('class_id').references(() => classes.id, { onDelete: 'cascade' }),
  threadId: uuid('thread_id'), // premier message de la conversation (null = message initial)
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
  archived: boolean('archived').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index('messages_recipient').on(t.recipientId, t.createdAt), index('messages_sender').on(t.senderId, t.createdAt), index('messages_thread').on(t.threadId)]);

export const announcements = pgTable('announcements', {
  id: id(),
  schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  body: text('body').notNull(),
  kind: varchar('kind', { length: 20 }).notNull().default('ACTUALITE'), // ACTUALITE, EVENEMENT, RESULTAT, TEMOIGNAGE
  imageUrl: text('image_url'),
  published: boolean('published').notNull().default(false),
  eventDate: timestamp('event_date', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const notifications = pgTable('notifications', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: varchar('type', { length: 40 }).notNull(),
  title: text('title').notNull(),
  body: text('body'),
  link: text('link'),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('notifications_user_unread').on(t.userId, t.readAt)]);

export const media = pgTable('media', {
  id: id(),
  schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'cascade' }),
  kind: varchar('kind', { length: 10 }).notNull(), // photo | video
  url: text('url').notNull(),
  storageKey: text('storage_key'),
  mimeType: varchar('mime_type', { length: 60 }),
  sizeBytes: integer('size_bytes'),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  caption: text('caption'),
  category: varchar('category', { length: 30 }).notNull().default('AUTRE'),
  publicVisible: boolean('public_visible').notNull().default(false),
  containsMinors: boolean('contains_minors').notNull().default(true),
  consentVerified: boolean('consent_verified').notNull().default(false),
  createdAt: createdAt(),
});

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'set null' }),
  action: varchar('action', { length: 80 }).notNull(),
  entity: varchar('entity', { length: 60 }),
  entityId: text('entity_id'),
  details: jsonb('details').notNull().default({}),
  ip: text('ip'),
  createdAt: createdAt(),
}, (t) => [index('audit_school_date').on(t.schoolId, t.createdAt)]);

/* ───────────── Phase 2 : périodes, règles de notation, calendrier, observations ───────────── */
export const schoolPeriods = pgTable('school_periods', {
  id: id(),
  schoolYearId: uuid('school_year_id').notNull().references(() => schoolYears.id, { onDelete: 'cascade' }),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  code: varchar('code', { length: 20 }).notNull(), // T1, S1, SEQ1…
  label: text('label').notNull(),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),
  position: integer('position').notNull().default(0),
}, (t) => [uniqueIndex('school_periods_unique').on(t.schoolYearId, t.code)]);

/** Règles de calcul : par niveau, sinon par ordre d'enseignement, sinon par défaut de l'établissement. */
export const gradingRules = pgTable('grading_rules', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  levelId: uuid('level_id').references(() => levels.id, { onDelete: 'cascade' }),
  order: educationOrderEnum('order'),
  name: text('name').notNull(),
  config: jsonb('config').notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('grading_rules_level').on(t.schoolId, t.levelId).where(sql`${t.levelId} is not null`),
  uniqueIndex('grading_rules_order').on(t.schoolId, t.order).where(sql`${t.order} is not null and ${t.levelId} is null`),
  uniqueIndex('grading_rules_default').on(t.schoolId).where(sql`${t.order} is null and ${t.levelId} is null`),
]);

export const calendarEvents = pgTable('calendar_events', {
  id: id(),
  schoolId: uuid('school_id').notNull().references(() => schools.id, { onDelete: 'cascade' }),
  classId: uuid('class_id').references(() => classes.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  kind: varchar('kind', { length: 20 }).notNull().default('EVENEMENT'), // COURS, EXAMEN, REUNION, VACANCES, FERIE, EVENEMENT
  description: text('description'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [index('calendar_school_start').on(t.schoolId, t.startsAt)]);

export const observations = pgTable('observations', {
  id: id(),
  enrollmentId: uuid('enrollment_id').notNull().references(() => enrollments.id, { onDelete: 'cascade' }),
  authorId: uuid('author_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  text: text('text').notNull(),
  visibleToParent: boolean('visible_to_parent').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index('observations_enrollment').on(t.enrollmentId)]);

/* ───────────── Boutique pédagogique (cours et guides d'accompagnement) ───────────── */
export const shopProducts = pgTable('shop_products', {
  id: id(),
  schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'cascade' }), // null = tout le réseau
  levelCode: varchar('level_code', { length: 20 }), // null = tous les niveaux (ex. CM2, TLE)
  kind: varchar('kind', { length: 20 }).notNull().default('COURS'),
  title: text('title').notNull(),
  description: text('description'),
  price: integer('price').notNull(), // dans l'unité comptable de l'application (Pi en phase de test, FCFA ensuite)
  active: boolean('active').notNull().default(true),
  storageKey: text('storage_key').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: varchar('mime_type', { length: 60 }).notNull().default('application/pdf'),
  sizeBytes: integer('size_bytes').notNull().default(0),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('shop_products_level').on(t.levelCode, t.active)]);

/** Un achat = une facture (même circuit de paiement, grand livre et reçus que les frais scolaires). L'accès au fichier suit le statut PAYEE de la facture. */
export const shopPurchases = pgTable('shop_purchases', {
  id: id(),
  productId: uuid('product_id').notNull().references(() => shopProducts.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'restrict' }),
  invoiceId: uuid('invoice_id').notNull().unique().references(() => invoices.id, { onDelete: 'restrict' }),
  buyerUserId: uuid('buyer_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('shop_purchases_student').on(t.studentId), index('shop_purchases_product').on(t.productId)]);
