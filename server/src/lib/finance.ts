import { and, eq, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { badRequest, conflict, notFound } from './errors.js';
import { balanceOf, signed, type EntryKind } from './money.js';
import { parentUserIdsOfStudents } from './access.js';

/** Transaction Drizzle (type dérivé pour pouvoir passer `tx` aux fonctions du service). */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Invoice = typeof schema.invoices.$inferSelect;

/** Numéro séquentiel atomique : l'upsert verrouille la ligne, donc deux émissions simultanées ne partagent jamais un numéro. */
export async function nextNumber(tx: Tx, key: string, prefix: string, pad = 5): Promise<string> {
  const r = await tx.execute(sql`insert into counters (key, value) values (${key}, 1)
    on conflict (key) do update set value = counters.value + 1 returning value`);
  const v = (r.rows[0] as { value: number }).value;
  return `${prefix}-${String(v).padStart(pad, '0')}`;
}

/** Compte élève (créé à la demande pour les élèves inscrits avant la phase 3). */
export async function ensureAccount(tx: Tx, studentId: string, schoolId: string) {
  await tx.insert(schema.studentAccounts).values({ studentId, schoolId }).onConflictDoNothing();
  const [a] = await tx.select().from(schema.studentAccounts).where(eq(schema.studentAccounts.studentId, studentId));
  return a;
}

/** Verrouille la facture pour la durée de la transaction : sérialise paiements, remises et annulations concurrents. */
export async function lockInvoice(tx: Tx, invoiceId: string): Promise<Invoice> {
  const r = await tx.execute(sql`select id from invoices where id = ${invoiceId} for update`);
  if (!r.rows.length) throw notFound('Facture introuvable.');
  const [inv] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, invoiceId));
  return inv;
}

export async function invoiceOutstanding(tx: Tx | typeof db, invoiceId: string): Promise<number> {
  const rows = await tx.select({ kind: schema.paymentTransactions.kind, amount: schema.paymentTransactions.amount })
    .from(schema.paymentTransactions).where(eq(schema.paymentTransactions.invoiceId, invoiceId));
  return balanceOf(rows);
}
export async function accountBalance(tx: Tx | typeof db, accountId: string): Promise<number> {
  const rows = await tx.select({ kind: schema.paymentTransactions.kind, amount: schema.paymentTransactions.amount })
    .from(schema.paymentTransactions).where(eq(schema.paymentTransactions.accountId, accountId));
  return balanceOf(rows);
}

/** Ajoute une écriture au journal. `externalId` unique : rejouer la même opération est impossible (idempotence). */
export async function post(tx: Tx, e: { accountId: string; invoiceId: string; kind: EntryKind; amount: number; externalId: string; paymentId?: string; userId?: string | null; metadata?: Record<string, unknown> }) {
  if (!Number.isInteger(e.amount) || (e.kind !== 'CORRECTION' && e.amount <= 0) || (e.kind === 'CORRECTION' && e.amount === 0)) throw badRequest('Montant invalide.');
  await tx.insert(schema.paymentTransactions).values({
    accountId: e.accountId, invoiceId: e.invoiceId, kind: e.kind, amount: e.amount, externalId: e.externalId,
    paymentId: e.paymentId ?? null, createdBy: e.userId ?? null, metadata: e.metadata ?? {},
  });
  return signed(e.kind, e.amount);
}

/** Recalcule l'état de la facture à partir du journal (jamais saisi à la main). */
export async function refreshStatus(tx: Tx, inv: Invoice) {
  if (inv.status === 'ANNULEE' || inv.status === 'BROUILLON') return inv.status;
  const out = await invoiceOutstanding(tx, inv.id);
  const status = out <= 0 ? 'PAYEE' : out < inv.total ? 'PARTIELLE' : 'EMISE';
  if (status !== inv.status) await tx.update(schema.invoices).set({ status }).where(eq(schema.invoices.id, inv.id));
  return status;
}

export async function notifyParents(tx: Tx | typeof db, studentId: string, n: { type: string; title: string; body: string; link: string }) {
  const ids = (await parentUserIdsOfStudents([studentId])).get(studentId) ?? [];
  if (ids.length) await tx.insert(schema.notifications).values(ids.map((userId) => ({ userId, ...n })));
}

export const assertPositiveInt = (n: number, label: string) => { if (!Number.isInteger(n) || n <= 0) throw badRequest(`${label} invalide.`); };
export { conflict };

/** Montants « réservés » par des paiements Pi en cours (30 min) : on ne peut pas encaisser deux fois le même reste à payer. */
export const PI_RESERVATION_MINUTES = 30;
export async function reservedByPi(tx: Tx | typeof db, invoiceId: string): Promise<number> {
  const since = new Date(Date.now() - PI_RESERVATION_MINUTES * 60_000);
  const [r] = await tx.select({ v: sql<number>`coalesce(sum(${schema.piPaymentIntents.amountFcfa}), 0)::int` }).from(schema.piPaymentIntents)
    .where(and(eq(schema.piPaymentIntents.invoiceId, invoiceId), sql`${schema.piPaymentIntents.status} in ('CREE','APPROUVE')`, sql`${schema.piPaymentIntents.createdAt} > ${since}`));
  return r.v;
}
