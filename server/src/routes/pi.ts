import { Router } from 'express';
import { z } from 'zod';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { config, piEnabledOnThisSurface } from '../config.js';
import { ah, badRequest, conflict, forbidden, HttpError, notFound, parse, pgCode } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, requirePerm, requireRole } from '../middleware/auth.js';
import { assertParentOfStudent } from './students.js';
import { invoiceOutstanding, lockInvoice, nextNumber, notifyParents, post, refreshStatus, reservedByPi } from '../lib/finance.js';
import { approvePayment, cancelPayment, completePayment, getPayment, PiApiError, samePiAmount, toPiAmount, type PiPayment } from '../lib/piApi.js';
import { fmtMoney } from '../lib/money.js';

/**
 * Paiement utilisateur → application (U2A), flux officiel Pi en 3 phases.
 * Règles : le montant est décidé ici (jamais par le navigateur) ; chaque étape revérifie auprès de Pi ; le compte de l'élève
 * n'est crédité qu'après la finalisation réussie ; toutes les routes sont rejouables (le SDK réessaie toutes les ~10 s).
 */
export const piRouter = Router();
const uuid = z.string().uuid();
const I = schema.invoices, N = schema.piPaymentIntents;
type Intent = typeof N.$inferSelect;

const payGate = (_q: import('express').Request, _r: import('express').Response, next: import('express').NextFunction) =>
  piEnabledOnThisSurface() ? next() : next(new HttpError(404, "Le paiement Pi n'existe pas sur cette application.", 'PI_NOT_HERE'));

/** Pi indisponible ou en erreur → 502 sans rien créditer ; le SDK réessaiera. */
function upstream(e: unknown): never {
  if (e instanceof PiApiError) throw new HttpError(502, e.status === 0 ? 'Le service Pi ne répond pas. Réessayez.' : `Pi a refusé l'opération (code ${e.status}).`, 'PI_UPSTREAM');
  throw e;
}
/** Avec l'unité PI les montants sont déjà en Pi : taux 1. Sinon taux fixé par l'école. */
const effectiveRate = (schoolRate: number | null) => (config.accountingUnit === 'PI' ? 1 : schoolRate);
const networkLabelOk = (n: string) => /pi network/i.test(n) && !/testnet/i.test(n);

/* ───────────── Réglages de l'école (direction) ───────────── */
piRouter.get('/settings', requirePerm('finance.read'), ah(async (req, res) => {
  const { schoolId } = parse(z.object({ schoolId: uuid }), req.query); assertSchool(req.user!, schoolId);
  const [s] = await db.select({ enabled: schema.schools.piEnabled, rate: schema.schools.piRateFcfa }).from(schema.schools).where(eq(schema.schools.id, schoolId));
  if (!s) throw notFound();
  res.json({ enabled: s.enabled, rateFcfa: effectiveRate(s.rate), unit: config.accountingUnit, network: config.pi.network, apiKeyConfigured: !!config.pi.apiKey, surface: config.appSurface });
}));
piRouter.put('/settings', requirePerm('finance.adjust'), ah(async (req, res) => {
  const d = parse(z.object({ schoolId: uuid, enabled: z.boolean(), rateFcfa: z.number().int().min(1).max(100_000_000).nullable() }), req.body); assertSchool(req.user!, d.schoolId);
  if (d.enabled && !d.rateFcfa && config.accountingUnit !== 'PI') throw badRequest("Indiquez le taux (FCFA pour 1 Pi) avant d'activer le paiement en Pi.");
  const [before] = await db.select({ enabled: schema.schools.piEnabled, rate: schema.schools.piRateFcfa }).from(schema.schools).where(eq(schema.schools.id, d.schoolId));
  await db.update(schema.schools).set({ piEnabled: d.enabled, piRateFcfa: d.rateFcfa }).where(eq(schema.schools.id, d.schoolId));
  await audit(req, 'pi.settings', { entity: 'school', entityId: d.schoolId, schoolId: d.schoolId, details: { before, after: { enabled: d.enabled, rate: d.rateFcfa } } });
  res.json({ ok: true });
}));

/* ───────────── Aides ───────────── */
async function loadIntent(id: string, forUpdate = false, tx: Pick<typeof db, 'execute' | 'select'> = db): Promise<Intent> {
  if (forUpdate) await tx.execute(sql`select id from pi_payment_intents where id = ${id} for update`);
  const [i] = await tx.select().from(N).where(eq(N.id, id));
  if (!i) throw notFound('Paiement introuvable.');
  return i;
}

/** Récupère le paiement chez Pi et vérifie tout ce que le navigateur pourrait falsifier. */
async function validatedPayment(user: NonNullable<Express.Request['user']>, paymentId: string) {
  const [me] = await db.select({ piUid: schema.users.piUid }).from(schema.users).where(eq(schema.users.id, user.id));
  let payment: PiPayment;
  try { payment = await getPayment(paymentId); } catch (e) {
    if (e instanceof PiApiError && e.status === 404) throw notFound('Paiement inconnu de Pi.');
    return upstream(e);
  }
  const intentId = typeof payment.metadata?.intentId === 'string' ? payment.metadata.intentId : '';
  if (!uuid.safeParse(intentId).success) throw badRequest('Paiement sans référence valide.');
  const intent = await loadIntent(intentId);
  // Même message pour « inexistant » et « appartient à un autre » : on ne révèle pas l'existence du paiement d'autrui.
  if (intent.userId !== user.id || !me?.piUid || payment.user_uid !== me.piUid) throw notFound('Paiement introuvable.');
  if (payment.identifier !== paymentId) throw badRequest('Identifiant de paiement incohérent.');
  if (payment.direction !== 'user_to_app') throw badRequest('Sens de paiement inattendu.');
  if (!samePiAmount(payment.amount, intent.amountPi)) throw conflict('Le montant ne correspond pas à celui calculé par le serveur.');
  if (!networkLabelOk(payment.network)) throw conflict(`Réseau Pi inattendu (Pi Network attendu).`);
  if (config.pi.appWallet && payment.to_address && payment.to_address !== config.pi.appWallet) throw conflict("Le portefeuille destinataire n'est pas celui de l'application.");
  if (intent.piPaymentId && intent.piPaymentId !== paymentId) throw conflict('Cette intention est déjà liée à un autre paiement.');
  return { payment, intent };
}

const notifyFinance = async (schoolId: string, title: string, body: string) => {
  const staff = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.schoolId, schoolId), inArray(schema.users.role, ['COMPTABLE', 'DIRECTEUR']), eq(schema.users.active, true)));
  if (staff.length) await db.insert(schema.notifications).values(staff.map((u) => ({ userId: u.id, type: 'finance.pi_alert', title, body, link: '/admin/caisse' })));
};

/**
 * Finalisation : Pi d'abord (/complete), crédit ensuite. Rejouable : si Pi a déjà finalisé ou si le crédit a déjà eu lieu, rien n'est refait.
 * Les doublons sont impossibles : verrou sur la facture + verrou sur l'intention + index unique sur le txid et sur l'écriture comptable.
 */
async function finalize(user: NonNullable<Express.Request['user']>, paymentId: string, clientTxid?: string) {
  const { payment, intent } = await validatedPayment(user, paymentId);
  if (intent.status === 'TERMINE') return { ok: true, already: true, creditedFcfa: intent.creditedFcfa ?? 0 };
  const txid = payment.transaction?.txid;
  if (!txid) throw conflict("Aucune transaction n'est enregistrée pour ce paiement.");
  if (clientTxid && clientTxid !== txid) throw conflict('La transaction ne correspond pas au paiement.');
  if (payment.status.cancelled || payment.status.user_cancelled) throw conflict('Ce paiement a été annulé.');
  if (!intent.piPaymentId) throw conflict("Ce paiement n'a pas été approuvé par le serveur.");
  if (intent.status !== 'APPROUVE' && intent.status !== 'ANNULE') throw conflict('Ce paiement ne peut plus être finalisé.');

  let completed = payment.status.developer_completed;
  if (!completed) {
    try { const r = await completePayment(paymentId, txid); completed = r.status.developer_completed; }
    catch (e) {
      // Pi a pu finaliser une première fois (réessai simultané) : on relit l'état avant de conclure à un échec.
      try { completed = (await getPayment(paymentId)).status.developer_completed; } catch { /* on tombe sur l'erreur d'origine */ }
      if (!completed) return upstream(e);
    }
  }
  if (!completed) throw new HttpError(502, "Pi n'a pas confirmé la finalisation : aucun crédit n'a été effectué.", 'PI_NOT_COMPLETED');

  const out = await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, intent.invoiceId);
    const cur = await loadIntent(intent.id, true, tx);
    if (cur.status === 'TERMINE') return { already: true, credited: cur.creditedFcfa ?? 0, surplus: 0 };
    const outstanding = await invoiceOutstanding(tx, inv.id);
    // Cas limite : la facture a été réglée autrement entre-temps. Le Pi est déjà parti : on ne crédite que le dû et on alerte la caisse du surplus.
    const credited = inv.status === 'ANNULEE' ? 0 : Math.max(0, Math.min(cur.amountFcfa, outstanding));
    let paymentRowId: string | null = null;
    if (credited > 0) {
      const [school] = await tx.select().from(schema.schools).where(eq(schema.schools.id, inv.schoolId));
      const [year] = await tx.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, inv.schoolYearId));
      const [acc] = await tx.select().from(schema.studentAccounts).where(eq(schema.studentAccounts.id, inv.accountId));
      const reference = await nextNumber(tx, `receipt:${inv.schoolId}:${inv.schoolYearId}`, `RC-${school.code}-${year.label}`);
      const [p] = await tx.insert(schema.payments).values({ invoiceId: inv.id, studentId: acc.studentId, method: 'PI_NETWORK', status: 'CONFIRME', amount: credited, reference, externalRef: txid,
        note: `Pi ${cur.amountPi}${config.accountingUnit === 'PI' ? '' : ` au taux de ${cur.rateFcfaPerPi} FCFA`}`, confirmedBy: null }).returning();
      paymentRowId = p.id;
      await post(tx, { accountId: inv.accountId, invoiceId: inv.id, kind: 'CREDIT', amount: credited, externalId: `payment:${p.id}`, paymentId: p.id, userId: null, metadata: { reference, method: 'PI_NETWORK', txid, piPaymentId: paymentId } });
      const st = await refreshStatus(tx, inv);
      await notifyParents(tx, acc.studentId, { type: 'finance.payment', title: 'Paiement Pi reçu', body: `Reçu ${reference} : ${fmtMoney(credited)}${st === 'PAYEE' ? ' — facture soldée.' : '.'}`, link: '/parent' });
    }
    await tx.update(N).set({ status: 'TERMINE', txid, creditedFcfa: credited, paymentId: paymentRowId, updatedAt: new Date() }).where(eq(N.id, cur.id));
    return { already: false, credited, surplus: cur.amountFcfa - credited };
  });
  if (!out.already) {
    await audit(null, 'pi.payment_completed', { userId: user.id, entity: 'pi_intent', entityId: intent.id, schoolId: intent.schoolId, details: { piPaymentId: paymentId, amountPi: intent.amountPi, credited: out.credited, surplus: out.surplus, network: config.pi.network } });
    if (out.surplus > 0) {
      await audit(null, 'pi.surplus', { userId: user.id, entity: 'pi_intent', entityId: intent.id, schoolId: intent.schoolId, details: { surplusFcfa: out.surplus } });
      await notifyFinance(intent.schoolId, 'Paiement Pi en surplus', `Un paiement Pi dépasse le dû de ${fmtMoney(out.surplus)} (la facture avait été réglée entre-temps). Remboursement manuel à prévoir. Transaction ${txid.slice(0, 12)}…`);
    }
  }
  return { ok: true, already: out.already, creditedFcfa: out.credited };
}

/** Avant de créer une nouvelle intention : règle les intentions ouvertes de l'utilisateur (un seul paiement Pi ouvert à la fois, côté Pi). */
async function settleOpenIntents(user: NonNullable<Express.Request['user']>) {
  const open = await db.select().from(N).where(and(eq(N.userId, user.id), inArray(N.status, ['CREE', 'APPROUVE'])));
  for (const i of open) {
    if (i.status === 'CREE' || !i.piPaymentId) { await db.update(N).set({ status: 'ANNULE', note: 'remplacée', updatedAt: new Date() }).where(and(eq(N.id, i.id), eq(N.status, 'CREE'))); continue; }
    let p: PiPayment;
    try { p = await getPayment(i.piPaymentId); } catch (e) { return upstream(e); }
    if (p.transaction?.txid && !p.status.cancelled && !p.status.user_cancelled) {
      try { await finalize(user, i.piPaymentId, p.transaction.txid); } catch (e) { if (e instanceof HttpError) throw conflict("Un paiement Pi précédent est en cours de traitement : patientez un instant puis réessayez."); throw e; }
    } else {
      await db.update(N).set({ status: 'ANNULE', note: 'remplacée', updatedAt: new Date() }).where(and(eq(N.id, i.id), eq(N.status, 'APPROUVE')));
      if (!p.status.cancelled && !p.status.user_cancelled) { try { await cancelPayment(i.piPaymentId); } catch { /* Pi annule seul le paiement sans transaction à l'ouverture du suivant */ } }
    }
  }
}

/* ───────────── Phase 0 : le serveur décide du montant ───────────── */
const parentOnly = requireRole('PARENT');
async function invoiceForParent(user: NonNullable<Express.Request['user']>, invoiceId: string) {
  const [row] = await db.select({ inv: I, studentId: schema.studentAccounts.studentId, school: schema.schools }).from(I)
    .innerJoin(schema.studentAccounts, eq(schema.studentAccounts.id, I.accountId)).innerJoin(schema.schools, eq(schema.schools.id, I.schoolId)).where(eq(I.id, invoiceId));
  if (!row) throw notFound('Facture introuvable.');
  await assertParentOfStudent(user, row.studentId);
  return row;
}

piRouter.post('/intents', payGate, parentOnly, ah(async (req, res) => {
  const d = parse(z.object({ invoiceId: uuid, amountFcfa: z.number().int().positive().max(1_000_000_000) }), req.body);
  const [me] = await db.select({ piUid: schema.users.piUid }).from(schema.users).where(eq(schema.users.id, req.user!.id));
  if (!me?.piUid) throw new HttpError(400, 'Connectez-vous avec Pi pour payer en Pi.', 'PI_LOGIN_REQUIRED');
  const { inv, school } = await invoiceForParent(req.user!, d.invoiceId);
  const rate = effectiveRate(school.piRateFcfa);
  if (!school.piEnabled || !rate) throw conflict("Le paiement en Pi n'est pas activé pour cet établissement.");
  await settleOpenIntents(req.user!);
  const intent = await db.transaction(async (tx) => {
    const live = await lockInvoice(tx, inv.id);
    if (live.status !== 'EMISE' && live.status !== 'PARTIELLE') throw conflict("Cette facture n'accepte pas de paiement.");
    const available = (await invoiceOutstanding(tx, inv.id)) - (await reservedByPi(tx, inv.id));
    if (d.amountFcfa > available) throw badRequest(`Le montant dépasse le reste à payer (${fmtMoney(Math.max(available, 0))}).`);
    const [i] = await tx.insert(N).values({ userId: req.user!.id, invoiceId: inv.id, schoolId: inv.schoolId, amountFcfa: d.amountFcfa, rateFcfaPerPi: rate,
      amountPi: String(toPiAmount(d.amountFcfa, rate)), network: config.pi.network }).returning();
    return i;
  });
  await audit(req, 'pi.intent_created', { entity: 'pi_intent', entityId: intent.id, schoolId: inv.schoolId, details: { amountFcfa: d.amountFcfa, amountPi: intent.amountPi, rate: intent.rateFcfaPerPi, invoice: inv.number } });
  res.status(201).json({ intentId: intent.id, amount: Number(intent.amountPi), memo: `${inv.notes || 'Frais de scolarité'} ${inv.number} — ${school.name}`.slice(0, 120), metadata: { intentId: intent.id }, amountFcfa: intent.amountFcfa, rateFcfaPerPi: intent.rateFcfaPerPi });
}));

/* ───────────── Phase I : approbation ───────────── */
piRouter.post('/approve', payGate, parentOnly, ah(async (req, res) => {
  const { paymentId } = parse(z.object({ paymentId: z.string().min(5).max(200) }), req.body);
  const { payment, intent } = await validatedPayment(req.user!, paymentId);
  if (payment.status.cancelled || payment.status.user_cancelled) throw conflict('Ce paiement a été annulé.');
  if (intent.status === 'TERMINE') throw conflict('Ce paiement est déjà terminé.');
  if (intent.status === 'ANNULE' || intent.status === 'ECHEC') throw conflict('Cette intention de paiement a été annulée.');
  // Revérification juste avant d'autoriser l'utilisateur à signer : la facture doit toujours pouvoir recevoir ce montant.
  const out = await invoiceOutstanding(db, intent.invoiceId);
  const [inv] = await db.select({ status: I.status }).from(I).where(eq(I.id, intent.invoiceId));
  if (!inv || (inv.status !== 'EMISE' && inv.status !== 'PARTIELLE') || intent.amountFcfa > out) {
    await db.update(N).set({ status: 'ANNULE', note: 'facture modifiée avant approbation', updatedAt: new Date() }).where(eq(N.id, intent.id));
    try { await cancelPayment(paymentId); } catch { /* meilleur effort */ }
    throw conflict("La facture a changé : le paiement a été annulé. Rechargez la page.");
  }
  const upd = await db.update(N).set({ piPaymentId: paymentId, status: 'APPROUVE', updatedAt: new Date() })
    .where(and(eq(N.id, intent.id), inArray(N.status, ['CREE', 'APPROUVE']), sql`(${N.piPaymentId} is null or ${N.piPaymentId} = ${paymentId})`)).returning({ id: N.id });
  if (!upd.length) throw conflict('Cette intention est déjà liée à un autre paiement.');
  if (!payment.status.developer_approved) { try { await approvePayment(paymentId); } catch (e) { return upstream(e); } }
  await audit(req, 'pi.payment_approved', { entity: 'pi_intent', entityId: intent.id, schoolId: intent.schoolId, details: { piPaymentId: paymentId } });
  res.json({ ok: true });
}));

/* ───────────── Phase III : finalisation ───────────── */
piRouter.post('/complete', payGate, parentOnly, ah(async (req, res) => {
  const d = parse(z.object({ paymentId: z.string().min(5).max(200), txid: z.string().min(5).max(200) }), req.body);
  res.json(await finalize(req.user!, d.paymentId, d.txid));
}));

/** Paiement trouvé « incomplet » à la connexion : on ne croit que Pi (le DTO envoyé par le navigateur sert uniquement d'identifiant). */
piRouter.post('/incomplete', payGate, parentOnly, ah(async (req, res) => {
  const d = parse(z.object({ paymentId: z.string().min(5).max(200) }), req.body);
  const { payment, intent } = await validatedPayment(req.user!, d.paymentId);
  if (payment.transaction?.txid && !payment.status.cancelled && !payment.status.user_cancelled) return res.json({ resolved: true, ...(await finalize(req.user!, d.paymentId, payment.transaction.txid)) });
  if (payment.status.cancelled || payment.status.user_cancelled) await db.update(N).set({ status: 'ANNULE', updatedAt: new Date() }).where(and(eq(N.id, intent.id), inArray(N.status, ['CREE', 'APPROUVE'])));
  res.json({ resolved: false });
}));

/* ───────────── Annulation par l'utilisateur ───────────── */
piRouter.post('/cancel', payGate, parentOnly, ah(async (req, res) => {
  const d = parse(z.object({ paymentId: z.string().min(5).max(200) }), req.body);
  const { payment, intent } = await validatedPayment(req.user!, d.paymentId);
  if (payment.transaction?.txid && !payment.status.cancelled && !payment.status.user_cancelled) throw conflict('Une transaction est déjà soumise : le paiement sera finalisé.');
  await db.update(N).set({ status: 'ANNULE', note: 'annulé par l\'utilisateur', updatedAt: new Date() }).where(and(eq(N.id, intent.id), inArray(N.status, ['CREE', 'APPROUVE'])));
  await audit(req, 'pi.payment_cancelled', { entity: 'pi_intent', entityId: intent.id, schoolId: intent.schoolId });
  res.json({ ok: true });
}));

/** Rapprochement manuel (caisse) : paiements Pi approuvés mais jamais finalisés depuis plus d'une heure. */
piRouter.get('/pending', requirePerm('finance.read'), ah(async (req, res) => {
  const { schoolId } = parse(z.object({ schoolId: uuid }), req.query); assertSchool(req.user!, schoolId);
  const rows = await db.select().from(N).where(and(eq(N.schoolId, schoolId), eq(N.status, 'APPROUVE'), sql`${N.updatedAt} < now() - interval '1 hour'`));
  res.json({ pending: rows.map((r) => ({ id: r.id, amountFcfa: r.amountFcfa, amountPi: r.amountPi, createdAt: r.createdAt, piPaymentId: r.piPaymentId })) });
}));
void forbidden; void pgCode;
