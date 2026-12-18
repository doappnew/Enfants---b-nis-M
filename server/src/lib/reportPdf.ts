import PDFDocument from 'pdfkit';
import type { Snapshot } from './reportData.js';

const NAVY = '#0b2a5b', GOLD = '#e7b94a', GREY = '#5b6575', LINE = '#d5dbe5';
const fmt = (n: number | null | undefined, d = 2) => (n === null || n === undefined ? '—' : n.toFixed(d).replace('.', ','));

export interface PdfMeta { councilDecision: string | null; appreciation: string | null; provisional: boolean }

/** Bulletin A4 : logo, identité, notes, coefficients, moyennes, appréciations, décision du conseil, signatures. */
export function renderReportCard(s: Snapshot, meta: PdfMeta): InstanceType<typeof PDFDocument> {
  const doc = new PDFDocument({ size: 'A4', margin: 36, info: { Title: `Bulletin ${s.student.name} — ${s.periodLabel}`, Author: s.school.name } });
  const W = doc.page.width - 72;

  // En-tête : logo vectoriel + établissement
  doc.roundedRect(36, 36, 52, 52, 12).fill(NAVY);
  doc.polygon([62, 46], [84, 56], [62, 66], [40, 56]).fill(GOLD);
  doc.path('M47 63 v10 c0 4 6 7 15 7 s15 -3 15 -7 v-10 l-15 6 z').fill('#ffffff');
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(16).text('ENFANTS BÉNIS Schools', 100, 40);
  doc.font('Helvetica').fontSize(10).fillColor(GREY).text(s.school.name, 100, 60);
  const contact = [s.school.address, s.school.phone, s.school.email].filter(Boolean).join('  ·  ');
  if (contact) doc.fontSize(8.5).text(contact, 100, 74, { width: W - 64 });
  doc.moveTo(36, 100).lineTo(36 + W, 100).lineWidth(2).strokeColor(GOLD).stroke();

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(15).text(`BULLETIN DE NOTES — ${s.periodLabel.toUpperCase()}`, 36, 110, { width: W, align: 'center' });
  doc.font('Helvetica').fontSize(10).fillColor(GREY).text(`Année scolaire ${s.year}`, { width: W, align: 'center' });
  if (meta.provisional) doc.fillColor('#b42318').font('Helvetica-Bold').fontSize(10).text('DOCUMENT PROVISOIRE — non validé par la direction', { width: W, align: 'center' });

  // Identité
  let y = 158;
  doc.roundedRect(36, y, W, 58, 8).lineWidth(1).strokeColor(LINE).stroke();
  const cell = (label: string, value: string, x: number, yy: number) => {
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(label.toUpperCase(), x, yy);
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#111827').text(value, x, yy + 11, { width: 200 });
  };
  cell('Élève', s.student.name, 48, y + 8); cell('Matricule', s.student.matricule ?? '—', 300, y + 8);
  cell('Classe', `${s.className} (${s.levelName})`, 48, y + 33); cell('Effectif', String(s.classSize), 300, y + 33);
  cell('Né(e) le', new Date(s.student.birthDate).toLocaleDateString('fr-FR'), 430, y + 8);

  // Tableau des matières
  y += 74;
  const cols = [{ t: 'Matière', w: 175, a: 'left' as const }, { t: 'Coef.', w: 40, a: 'center' as const }, { t: `Moy. /${s.scale}`, w: 62, a: 'center' as const }, { t: 'Points', w: 52, a: 'center' as const }, { t: 'Moy. classe', w: 62, a: 'center' as const }, { t: 'Appréciation', w: W - 391, a: 'left' as const }];
  doc.rect(36, y, W, 22).fill(NAVY);
  let x = 36; doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#ffffff');
  for (const c of cols) { doc.text(c.t, x + 5, y + 7, { width: c.w - 10, align: c.a }); x += c.w; }
  y += 22;
  s.subjects.forEach((sub, i) => {
    if (i % 2 === 0) doc.rect(36, y, W, 21).fill('#f4f6fa');
    const vals = [sub.name, String(sub.coefficient).replace('.', ','), fmt(sub.average, s.decimals), fmt(sub.points, s.decimals), fmt(sub.classAverage, s.decimals), sub.appreciation ?? '—'];
    x = 36; doc.font('Helvetica').fontSize(9.5).fillColor(sub.average !== null && sub.average < s.passMark ? '#b42318' : '#111827');
    cols.forEach((c, k) => { if (k !== 0 && k !== 5) doc.fillColor(sub.average !== null && sub.average < s.passMark && k === 2 ? '#b42318' : '#111827'); doc.text(vals[k], x + 5, y + 6, { width: c.w - 10, align: c.a, lineBreak: false, ellipsis: true }); x += c.w; });
    y += 21;
  });
  doc.moveTo(36, y).lineTo(36 + W, y).lineWidth(1).strokeColor(LINE).stroke();

  // Synthèse
  y += 14;
  const box = (label: string, value: string, bx: number, w: number, hi = false) => {
    doc.roundedRect(bx, y, w, 46, 8).fillAndStroke(hi ? '#e8f6ef' : '#f4f6fa', hi ? '#1f9d63' : LINE);
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(label.toUpperCase(), bx + 8, y + 8, { width: w - 16 });
    doc.font('Helvetica-Bold').fontSize(15).fillColor(hi ? '#167348' : NAVY).text(value, bx + 8, y + 22, { width: w - 16 });
  };
  const bw = (W - 24) / 4;
  box('Moyenne générale', `${fmt(s.average, s.decimals)} / ${s.scale}`, 36, bw, s.passed === true);
  box('Rang', s.rank ? `${s.rank}${s.rank === 1 ? 'er' : 'e'} / ${s.classSize}` : '—', 36 + bw + 8, bw);
  box('Moyenne de la classe', fmt(s.classAverage, s.decimals), 36 + 2 * (bw + 8), bw);
  box('Min / Max classe', `${fmt(s.classMin, 1)} / ${fmt(s.classMax, 1)}`, 36 + 3 * (bw + 8), bw);
  y += 60;

  doc.font('Helvetica-Bold').fontSize(10).fillColor(NAVY).text('Appréciation générale', 36, y);
  doc.font('Helvetica').fontSize(10).fillColor('#111827').text(meta.appreciation ?? s.appreciation ?? '—', 36, y + 14, { width: W });
  y += 46;
  doc.font('Helvetica-Bold').fontSize(10).fillColor(NAVY).text('Décision du conseil de classe', 36, y);
  doc.roundedRect(36, y + 14, W, 40, 6).strokeColor(LINE).stroke();
  doc.font('Helvetica').fontSize(10).fillColor('#111827').text(meta.councilDecision ?? '', 44, y + 21, { width: W - 16 });

  // Signatures
  y = Math.max(y + 80, 660);
  const sw = (W - 20) / 3;
  ['Le Directeur', 'Le Professeur principal', 'Le Parent / Tuteur'].forEach((label, i) => {
    const sx = 36 + i * (sw + 10);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(NAVY).text(label, sx, y, { width: sw, align: 'center' });
    doc.moveTo(sx + 10, y + 62).lineTo(sx + sw - 10, y + 62).lineWidth(0.8).strokeColor(GREY).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text('Signature', sx, y + 66, { width: sw, align: 'center' });
  });
  doc.page.margins.bottom = 0; // le pied de page ne doit pas déclencher une seconde page
  doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text(`Édité le ${new Date().toLocaleDateString('fr-FR')} — ENFANTS BÉNIS Schools. Barème : /${s.scale} · Moyenne de passage : ${s.passMark}.`, 36, 792, { width: W, align: 'center', lineBreak: false });
  return doc;
}
