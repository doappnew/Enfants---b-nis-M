import { Router, type Response } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, requirePerm } from '../middleware/auth.js';
import { assertClassAccess, loadClass } from '../lib/access.js';
import { balanceOf, fmtMoney, unitName } from '../lib/money.js';
import { METHOD_LABEL } from '../lib/receiptPdf.js';

/** Exports Excel et PDF. Données de mineurs : uniquement pour le personnel autorisé, tracé dans le journal d'audit. */
export const exportsRouter = Router();
const uuid = z.string().uuid();
const NAVY = '#0b2a5b', GREY = '#5b6575', LINE = '#d5dbe5';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const day = (d: string | null) => (d ? d.split('-').reverse().join('/') : '');
const safeName = (s: string) => s.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(0, 60);

/** Neutralise l'injection de formule : une cellule texte commençant par = + - @ est préfixée pour ne jamais être évaluée. */
export const cell = (v: unknown): string | number | null => {
  if (v === null || v === undefined || v === '') return null; if (typeof v === 'number') return v;
  const s = String(v); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

async function sendXlsx(res: Response, filename: string, title: string, headers: string[], rows: (string | number | null)[][], widths?: number[], money: number[] = []) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'ENFANTS BÉNIS Schools'; wb.created = new Date();
  const ws = wb.addWorksheet(title.slice(0, 30), { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(headers).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2A5B' } }; });
  for (const r of rows) ws.addRow(r.map((v) => (typeof v === 'string' ? cell(v) : v)));
  headers.forEach((h, i) => { const col = ws.getColumn(i + 1); col.width = widths?.[i] ?? Math.max(12, h.length + 4); if (money.includes(i)) col.numFmt = '# ##0'; });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  res.set({ 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${safeName(filename)}.xlsx"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  await wb.xlsx.write(res); res.end();
}

function sendTablePdf(res: Response, filename: string, o: { title: string; subtitle: string; school: string; headers: string[]; widths: number[]; rows: string[][]; footer?: string[] }) {
  const doc = new PDFDocument({ size: 'A4', margin: 36, layout: 'landscape', info: { Title: o.title, Author: o.school } });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${safeName(filename)}.pdf"`, 'Cache-Control': 'no-store' });
  doc.pipe(res);
  const left = 36, usable = doc.page.width - 72; const total = o.widths.reduce((a, b) => a + b, 0); const w = o.widths.map((x) => (x / total) * usable);
  const head = () => {
    doc.font('Helvetica-Bold').fontSize(15).fillColor(NAVY).text(o.school, left, 34); doc.font('Helvetica-Bold').fontSize(12).text(o.title);
    doc.font('Helvetica').fontSize(9).fillColor(GREY).text(`${o.subtitle} — édité le ${new Date().toLocaleDateString('fr-FR')}`); doc.moveDown(0.6);
    let x = left; const y = doc.y; doc.rect(left, y - 2, usable, 16).fill(NAVY);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#fff'); o.headers.forEach((h, i) => { doc.text(h, x + 3, y + 1, { width: w[i] - 6, lineBreak: false }); x += w[i]; });
    doc.y = y + 18;
  };
  head(); let n = 0;
  for (const r of o.rows) {
    if (doc.y > doc.page.height - 60) { doc.addPage(); head(); }
    const y = doc.y; let x = left; doc.font('Helvetica').fontSize(8.5).fillColor('#111');
    r.forEach((v, i) => { doc.text(v, x + 3, y + 2, { width: w[i] - 6, lineBreak: false, ellipsis: true }); x += w[i]; });
    doc.moveTo(left, y + 14).lineTo(left + usable, y + 14).strokeColor(LINE).lineWidth(0.4).stroke(); doc.y = y + 15; n++;
  }
  if (o.footer?.length) { doc.moveDown(0.6).font('Helvetica-Bold').fontSize(9).fillColor(NAVY); o.footer.forEach((f) => doc.text(f, left)); }
  doc.font('Helvetica').fontSize(8).fillColor(GREY).text(`${n} ligne(s) — document confidentiel, à usage interne.`, left, doc.page.height - 40, { lineBreak: false });
  doc.end();
}

/* ───────────── Élèves ───────────── */
async function studentRows(schoolId: string, classId?: string) {
  const q = db.select({ matricule: schema.students.matricule, last: schema.students.lastName, first: schema.students.firstName, gender: schema.students.gender, birth: schema.students.birthDate, status: schema.students.status, cls: schema.classes.name, level: schema.levels.name, id: schema.students.id })
    .from(schema.enrollments).innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId)).innerJoin(schema.classes, eq(schema.classes.id, schema.enrollments.classId)).innerJoin(schema.levels, eq(schema.levels.id, schema.classes.levelId))
    .innerJoin(schema.schoolYears, and(eq(schema.schoolYears.id, schema.enrollments.schoolYearId), eq(schema.schoolYears.current, true)))
    .where(and(eq(schema.enrollments.schoolId, schoolId), eq(schema.enrollments.status, 'ACTIVE'), classId ? eq(schema.enrollments.classId, classId) : undefined)).orderBy(asc(schema.classes.name), asc(schema.students.lastName), asc(schema.students.firstName));
  return q;
}
async function studentsExport(req: import('express').Request, res: Response, kind: 'xlsx' | 'pdf') {
  const { schoolId, classId } = parse(z.object({ schoolId: uuid, classId: uuid.optional() }), req.query); assertSchool(req.user!, schoolId);
  if (classId) { const c = await loadClass(classId); if (c.schoolId !== schoolId) throw notFound(); await assertClassAccess(req.user!, c); }
  const [school] = await db.select().from(schema.schools).where(eq(schema.schools.id, schoolId));
  const rows = await studentRows(schoolId, classId);
  await audit(req, 'export.students', { entity: 'school', entityId: schoolId, schoolId, details: { format: kind, rows: rows.length, classId: classId ?? null } });
  const GENDER: Record<string, string> = { M: 'Garçon', F: 'Fille' }; const name = `eleves_${school.code}`;
  if (kind === 'xlsx') return sendXlsx(res, name, 'Élèves', ['Matricule', 'Nom', 'Prénom', 'Sexe', 'Date de naissance', 'Classe', 'Niveau', 'Statut'], rows.map((r) => [r.matricule, r.last, r.first, GENDER[r.gender ?? ''] ?? '', day(r.birth), r.cls, r.level, r.status]), [20, 22, 22, 10, 16, 16, 16, 12]);
  sendTablePdf(res, name, { school: school.name, title: classId ? `Liste de classe — ${rows[0]?.cls ?? ''}` : "Liste des élèves inscrits", subtitle: `${rows.length} élève(s)`, headers: ['Matricule', 'Nom', 'Prénom', 'Sexe', 'Naissance', 'Classe'], widths: [18, 24, 24, 8, 14, 16],
    rows: rows.map((r) => [r.matricule ?? '', r.last, r.first, GENDER[r.gender ?? ''] ?? '', day(r.birth), r.cls]) });
}
exportsRouter.get('/students.xlsx', requirePerm('students.read'), ah((req, res) => studentsExport(req, res, 'xlsx')));
exportsRouter.get('/students.pdf', requirePerm('students.read'), ah((req, res) => studentsExport(req, res, 'pdf')));

/* ───────────── Finances ───────────── */
async function financeData(schoolId: string, yearId: string) {
  const inv = await db.select({ id: schema.invoices.id, number: schema.invoices.number, status: schema.invoices.status, total: schema.invoices.total, due: schema.invoices.dueDate, last: schema.students.lastName, first: schema.students.firstName, matricule: schema.students.matricule })
    .from(schema.invoices).innerJoin(schema.studentAccounts, eq(schema.studentAccounts.id, schema.invoices.accountId)).innerJoin(schema.students, eq(schema.students.id, schema.studentAccounts.studentId))
    .where(and(eq(schema.invoices.schoolId, schoolId), eq(schema.invoices.schoolYearId, yearId))).orderBy(asc(schema.invoices.number));
  const ids = inv.map((i) => i.id);
  const led = ids.length ? await db.select({ invoiceId: schema.paymentTransactions.invoiceId, kind: schema.paymentTransactions.kind, amount: schema.paymentTransactions.amount }).from(schema.paymentTransactions).where(inArray(schema.paymentTransactions.invoiceId, ids)) : [];
  const by = new Map<string, { kind: string; amount: number }[]>(); for (const e of led) by.set(e.invoiceId!, [...(by.get(e.invoiceId!) ?? []), e]);
  const issued = inv.filter((i) => i.status !== 'BROUILLON');
  return issued.map((i) => { const out = i.status === 'ANNULEE' ? 0 : balanceOf(by.get(i.id) ?? []); return { ...i, outstanding: out, paid: i.status === 'ANNULEE' ? 0 : i.total - out }; });
}
async function financeExport(req: import('express').Request, res: Response, kind: 'xlsx' | 'pdf') {
  const { schoolId, schoolYearId } = parse(z.object({ schoolId: uuid, schoolYearId: uuid }), req.query); assertSchool(req.user!, schoolId);
  const [school] = await db.select().from(schema.schools).where(eq(schema.schools.id, schoolId));
  const [year] = await db.select().from(schema.schoolYears).where(and(eq(schema.schoolYears.id, schoolYearId), eq(schema.schoolYears.schoolId, schoolId))); if (!year) throw notFound('Année introuvable.');
  const rows = await financeData(schoolId, year.id);
  await audit(req, 'export.finance', { entity: 'school', entityId: schoolId, schoolId, details: { format: kind, rows: rows.length, year: year.label } });
  const name = `finances_${school.code}_${year.label}`;
  const ST: Record<string, string> = { EMISE: 'Émise', PARTIELLE: 'Partielle', PAYEE: 'Payée', ANNULEE: 'Annulée' };
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  if (kind === 'xlsx') {
    const pays = await db.select({ ref: schema.payments.reference, date: schema.payments.paidAt, method: schema.payments.method, amount: schema.payments.amount, ext: schema.payments.externalRef, reversed: schema.payments.reversedAt, inv: schema.invoices.number, last: schema.students.lastName, first: schema.students.firstName })
      .from(schema.payments).innerJoin(schema.invoices, eq(schema.invoices.id, schema.payments.invoiceId)).innerJoin(schema.students, eq(schema.students.id, schema.payments.studentId))
      .where(and(eq(schema.invoices.schoolId, schoolId), eq(schema.invoices.schoolYearId, year.id), eq(schema.payments.status, 'CONFIRME'))).orderBy(asc(schema.payments.paidAt), asc(schema.payments.reference));
    const wb = new ExcelJS.Workbook(); wb.creator = 'ENFANTS BÉNIS Schools';
    const addSheet = (title: string, headers: string[], data: (string | number | null)[][], money: number[]) => {
      const ws = wb.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.addRow(headers).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2A5B' } }; });
      data.forEach((r) => ws.addRow(r.map((v) => (typeof v === 'string' ? cell(v) : v)))); headers.forEach((h, i) => { ws.getColumn(i + 1).width = Math.max(14, h.length + 6); if (money.includes(i)) ws.getColumn(i + 1).numFmt = '# ##0'; });
    };
    addSheet('Factures', ['N° facture', 'Matricule', 'Élève', 'Statut', 'Échéance', `Total (${unitName()})`, `Payé (${unitName()})`, `Reste (${unitName()})`], rows.map((r) => [r.number, r.matricule, `${r.last} ${r.first}`, ST[r.status] ?? r.status, day(r.due), r.total, r.paid, r.outstanding]), [5, 6, 7]);
    addSheet('Paiements', ['N° reçu', 'Date', 'Mode', 'Facture', 'Élève', `Montant (${unitName()})`, 'Référence externe', 'Annulé'], pays.map((p) => [p.ref, day(p.date), METHOD_LABEL[p.method] ?? p.method, p.inv, `${p.last} ${p.first}`, p.amount, p.ext, p.reversed ? 'Oui' : '']), [5]);
    res.set({ 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${safeName(name)}.xlsx"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    await wb.xlsx.write(res); return res.end();
  }
  sendTablePdf(res, name, { school: school.name, title: `État des factures — ${year.label}`, subtitle: `${rows.length} facture(s)`, headers: ['N° facture', 'Élève', 'Statut', 'Total', 'Payé', 'Reste'], widths: [22, 30, 11, 13, 13, 13],
    rows: rows.map((r) => [r.number ?? '', `${r.last} ${r.first}`, ST[r.status] ?? r.status, fmtMoney(r.total), fmtMoney(r.paid), fmtMoney(r.outstanding)]),
    footer: [`Total facturé : ${fmtMoney(sum((r) => (r.status === 'ANNULEE' ? 0 : r.total)))}`, `Total encaissé : ${fmtMoney(sum((r) => r.paid))}`, `Reste à recouvrer : ${fmtMoney(sum((r) => r.outstanding))}`] });
}
exportsRouter.get('/finance.xlsx', requirePerm('finance.read'), ah((req, res) => financeExport(req, res, 'xlsx')));
exportsRouter.get('/finance.pdf', requirePerm('finance.read'), ah((req, res) => financeExport(req, res, 'pdf')));

/* ───────────── Présences ───────────── */
exportsRouter.get('/attendance.xlsx', requirePerm('attendance.write'), ah(async (req, res) => {
  const d = parse(z.object({ classId: uuid, from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), req.query);
  const cls = await loadClass(d.classId); await assertClassAccess(req.user!, cls);
  const rows = await db.select({ date: schema.attendance.date, status: schema.attendance.status, note: schema.attendance.note, last: schema.students.lastName, first: schema.students.firstName, matricule: schema.students.matricule })
    .from(schema.attendance).innerJoin(schema.enrollments, eq(schema.enrollments.id, schema.attendance.enrollmentId)).innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .where(and(eq(schema.enrollments.classId, cls.id), gte(schema.attendance.date, d.from), lte(schema.attendance.date, d.to))).orderBy(asc(schema.attendance.date), asc(schema.students.lastName));
  await audit(req, 'export.attendance', { entity: 'class', entityId: cls.id, schoolId: cls.schoolId, details: { rows: rows.length, from: d.from, to: d.to } });
  const L: Record<string, string> = { PRESENT: 'Présent(e)', ABSENT: 'Absent(e)', RETARD: 'En retard', ABSENCE_JUSTIFIEE: 'Absence justifiée' };
  await sendXlsx(res, `presences_${cls.name}_${d.from}_${d.to}`, 'Présences', ['Date', 'Matricule', 'Élève', 'Statut', 'Remarque'], rows.map((r) => [day(r.date), r.matricule, `${r.last} ${r.first}`, L[r.status] ?? r.status, r.note]), [14, 20, 28, 18, 40]);
}));
