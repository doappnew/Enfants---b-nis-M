import { Router } from 'express';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { ah, parse } from '../lib/errors.js';
import { assertSchool, requirePerm } from '../middleware/auth.js';

/** Annuaires et vues de suivi de l'administration (lecture seule ; les actions restent dans les écrans métier, avec leurs droits). */
export const directoryRouter = Router();
const q = z.object({ schoolId: z.string().uuid(), q: z.string().trim().max(80).optional(), order: z.enum(['MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL']).optional() });
const like = (s?: string) => `%${(s ?? '').replace(/[%_]/g, '')}%`;
const ordFilter = (o?: string) => (o ? sql`and l."order" = ${o}` : sql``);

/** Parents ayant au moins un enfant dans l'établissement, avec leurs enfants et le solde dû. */
directoryRouter.get('/parents', requirePerm('parents.read'), ah(async (req, res) => {
  const d = parse(q, req.query); assertSchool(req.user!, d.schoolId);
  const r = await db.execute(sql`
    select u.id, u.first_name as "firstName", u.last_name as "lastName", u.email, u.phone, u.pi_username as "piUsername", u.active,
      json_agg(json_build_object('id', s.id, 'name', s.first_name || ' ' || s.last_name, 'status', s.status, 'class', (select c.name from enrollments e join classes c on c.id = e.class_id where e.student_id = s.id and e.status in ('ACTIVE','REDOUBLEMENT') order by e.created_at desc limit 1)) order by s.first_name) as children
    from parents p join users u on u.id = p.user_id
    join parent_student_relationships r on r.parent_id = p.id join students s on s.id = r.student_id
    where s.school_id = ${d.schoolId} and (${d.q ?? ''} = '' or u.first_name ilike ${like(d.q)} or u.last_name ilike ${like(d.q)} or u.email ilike ${like(d.q)} or u.pi_username ilike ${like(d.q)} or s.last_name ilike ${like(d.q)})
      ${d.order ? sql`and exists (select 1 from enrollments e join classes c on c.id = e.class_id join levels l on l.id = c.level_id where e.student_id = s.id and e.status in ('ACTIVE','REDOUBLEMENT') and l."order" = ${d.order})` : sql``}
    group by u.id order by u.last_name, u.first_name limit 500`);
  res.json({ parents: r.rows });
}));

directoryRouter.get('/teachers', requirePerm('teachers.manage'), ah(async (req, res) => {
  const d = parse(q, req.query); assertSchool(req.user!, d.schoolId);
  const r = await db.execute(sql`
    select t.id, u.first_name as "firstName", u.last_name as "lastName", u.email, u.phone, u.active, t.speciality,
      (select count(distinct cs.class_id)::int from class_subjects cs where cs.teacher_id = t.id) as classes,
      (select coalesce(json_agg(distinct sb.name), '[]'::json) from class_subjects cs join subjects sb on sb.id = cs.subject_id where cs.teacher_id = t.id) as subjects
    from teachers t join users u on u.id = t.user_id where t.school_id = ${d.schoolId}
      and (${d.q ?? ''} = '' or u.first_name ilike ${like(d.q)} or u.last_name ilike ${like(d.q)} or t.speciality ilike ${like(d.q)})
    order by u.last_name, u.first_name limit 500`);
  res.json({ teachers: r.rows });
}));

/** Remises accordées (octroi et révocation se font dans la facture : droits « remises » séparés). */
directoryRouter.get('/discounts', requirePerm('finance.read'), ah(async (req, res) => {
  const d = parse(q, req.query); assertSchool(req.user!, d.schoolId);
  const r = await db.execute(sql`
    select dc.id, dc.type, dc.value, dc.amount, dc.reason, dc.created_at as "createdAt", dc.revoked_at as "revokedAt", dc.invoice_id as "invoiceId", i.number as "invoiceNumber",
      s.first_name || ' ' || s.last_name as student, l."order" as "order", g.first_name || ' ' || g.last_name as "grantedBy"
    from discounts dc join student_accounts a on a.id = dc.account_id join students s on s.id = a.student_id
    left join invoices i on i.id = dc.invoice_id left join users g on g.id = dc.granted_by
    left join enrollments e on e.id = i.enrollment_id left join classes c on c.id = e.class_id left join levels l on l.id = c.level_id
    where a.school_id = ${d.schoolId} ${ordFilter(d.order)} order by dc.created_at desc limit 500`);
  res.json({ discounts: r.rows });
}));

directoryRouter.get('/moratoriums', requirePerm('finance.read'), ah(async (req, res) => {
  const d = parse(q, req.query); assertSchool(req.user!, d.schoolId);
  const r = await db.execute(sql`
    select m.id, m.amount, m.reason, m.status, m.old_due_date as "oldDueDate", m.new_due_date as "newDueDate", m.created_at as "createdAt", m.invoice_id as "invoiceId", i.number as "invoiceNumber",
      s.first_name || ' ' || s.last_name as student, l."order" as "order", g.first_name || ' ' || g.last_name as "grantedBy"
    from moratoriums m join student_accounts a on a.id = m.account_id join students s on s.id = a.student_id
    left join invoices i on i.id = m.invoice_id left join users g on g.id = m.granted_by
    left join enrollments e on e.id = i.enrollment_id left join classes c on c.id = e.class_id left join levels l on l.id = c.level_id
    where a.school_id = ${d.schoolId} ${ordFilter(d.order)} order by m.created_at desc limit 500`);
  res.json({ moratoriums: r.rows });
}));

/** Suivi des notes : évaluations par classe et matière, avec le nombre de notes saisies sur l'effectif. */
directoryRouter.get('/assessments', requirePerm('grades.validate'), ah(async (req, res) => {
  const d = parse(q, req.query); assertSchool(req.user!, d.schoolId);
  const r = await db.execute(sql`
    select a.id, a.title, a.kind, a.period, a.date, a.max_score::float as "maxScore", c.name as class, sb.name as subject, l."order" as "order",
      (select count(*)::int from grades g where g.assessment_id = a.id and g.score is not null) as graded,
      (select count(*)::int from enrollments e where e.class_id = c.id and e.status in ('ACTIVE','REDOUBLEMENT')) as total
    from assessments a join class_subjects cs on cs.id = a.class_subject_id join classes c on c.id = cs.class_id join levels l on l.id = c.level_id join subjects sb on sb.id = cs.subject_id
    join school_years y on y.id = c.school_year_id and y.current = true
    where c.school_id = ${d.schoolId} ${ordFilter(d.order)} order by a.date desc nulls last, a.title limit 500`);
  res.json({ assessments: r.rows });
}));
