import PDFDocument from 'pdfkit';
import { amountInWords, unitWords, fmtMoney } from './money.js';

const NAVY = '#0b2a5b', GOLD = '#e7b94a', GREY = '#5b6575', LINE = '#d5dbe5';
export const METHOD_LABEL: Record<string, string> = { ESPECES: 'Espèces', VIREMENT: 'Virement bancaire', MOBILE_MONEY: 'Mobile Money', PI_NETWORK: 'Pi Network', AUTRE: 'Autre' };

export interface ReceiptData {
  number: string; paidAt: string; method: string; externalRef: string | null; amount: number; cancelled: boolean;
  school: { name: string; address: string | null; phone: string | null; email: string | null };
  student: { name: string; matricule: string | null; className: string | null };
  invoice: { number: string; total: number; outstanding: number; year: string };
  pi?: { amountPi: number; rate: number; network: string } | null;
  cashier: string | null;
}
const fr = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' });

/** Reçu de paiement A5 paysage-compatible (A4 portrait, moitié haute) : numéro unique, montant en chiffres et en lettres, solde restant. */
export function renderReceipt(r: ReceiptData): InstanceType<typeof PDFDocument> {
  const doc = new PDFDocument({ size: 'A5', layout: 'landscape', margin: 28, info: { Title: `Reçu ${r.number}`, Author: r.school.name } });
  const W = doc.page.width - 56;
  doc.roundedRect(28, 28, 44, 44, 10).fill(NAVY);
  doc.polygon([50, 36], [68, 44], [50, 52], [32, 44]).fill(GOLD);
  doc.path('M39 51 v8 c0 3 5 6 11 6 s11 -3 11 -6 v-8 l-11 5 z').fill('#ffffff');
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(14).text('ENFANTS BÉNIS Schools', 82, 30);
  doc.font('Helvetica').fontSize(9).fillColor(GREY).text(r.school.name, 82, 48);
  const contact = [r.school.address, r.school.phone, r.school.email].filter(Boolean).join('  ·  ');
  if (contact) doc.fontSize(8).text(contact, 82, 60, { width: W - 140 });
  doc.font('Helvetica-Bold').fontSize(13).fillColor(NAVY).text('REÇU DE PAIEMENT', 28, 34, { width: W, align: 'right' });
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text(`N° ${r.number}`, 28, 52, { width: W, align: 'right' });
  doc.font('Helvetica').fontSize(8.5).fillColor(GREY).text(`Date : ${fr(r.paidAt)}`, 28, 66, { width: W, align: 'right' });
  doc.moveTo(28, 82).lineTo(28 + W, 82).lineWidth(1.5).strokeColor(GOLD).stroke();

  const cell = (label: string, value: string, x: number, y: number, w = 200) => {
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text(label.toUpperCase(), x, y, { width: w, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text(value, x, y + 10, { width: w, lineBreak: false, ellipsis: true });
  };
  cell('Élève', r.student.name, 28, 92, 230); cell('Matricule', r.student.matricule ?? '—', 270, 92, 120); cell('Classe', r.student.className ?? '—', 400, 92, 150);
  cell('Facture', r.invoice.number, 28, 120, 230); cell('Année scolaire', r.invoice.year, 270, 120, 120);
  cell('Mode de paiement', METHOD_LABEL[r.method] ?? r.method, 400, 120, 150);
  if (r.externalRef) cell(r.pi ? 'Transaction Pi' : 'Référence', r.externalRef, 28, 148, 360);
  if (r.pi) cell('Payé en Pi', `${r.pi.amountPi} Pi (1 Pi = ${fmtMoney(r.pi.rate)})`, 400, 148, 170);

  doc.roundedRect(28, 176, W, 50, 8).lineWidth(1).strokeColor(LINE).stroke();
  doc.font('Helvetica').fontSize(8).fillColor(GREY).text('MONTANT REÇU', 40, 184, { lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(20).fillColor(NAVY).text(fmtMoney(r.amount), 40, 196, { lineBreak: false });
  const words = `Arrêté le présent reçu à la somme suivante : ${amountInWords(r.amount)} ${unitWords()}.`;
  doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#111827').text(words, 250, 186, { width: W - 232, height: 36 });

  cell('Total de la facture', fmtMoney(r.invoice.total), 28, 238, 180); cell('Reste à payer sur cette facture', fmtMoney(r.invoice.outstanding), 230, 238, 220);
  doc.font('Helvetica').fontSize(8).fillColor(GREY).text('Cachet et signature', 400, 262, { width: 150, align: 'center', lineBreak: false });
  doc.moveTo(410, 296).lineTo(550, 296).strokeColor(LINE).lineWidth(1).stroke();
  if (r.cashier) doc.fontSize(8).fillColor('#111827').text(r.cashier, 400, 300, { width: 150, align: 'center', lineBreak: false });

  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(7).fillColor(GREY).text('Document généré par ENFANTS BÉNIS Schools. Ce reçu est valable sans correction ni rature.', 28, 388, { width: W, align: 'center', lineBreak: false });
  if (r.cancelled) {
    doc.save().rotate(-18, { origin: [doc.page.width / 2, 200] }).font('Helvetica-Bold').fontSize(64).fillColor('#b42318').opacity(0.18)
      .text('ANNULÉ', 0, 170, { width: doc.page.width, align: 'center', lineBreak: false }).restore();
  }
  return doc;
}
