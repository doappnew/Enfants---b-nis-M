import PDFDocument from 'pdfkit';

/** PDF d'exemple généré à la demande (évite de dépendre du disque, éphémère sur l'hébergement gratuit). Remplacé par le vrai guide quand l'administrateur l'importe. */
export function samplePdf(title: string, levelName: string | null): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.rect(0, 0, doc.page.width, 120).fill('#0b2a5b');
    doc.fillColor('#e7b84a').fontSize(11).text('ENFANTS BÉNIS SCHOOLS — BIBLIOTHÈQUE', 56, 44);
    doc.fillColor('#ffffff').fontSize(24).text(title, 56, 64, { width: doc.page.width - 112 });
    doc.fillColor('#0b2a5b').fontSize(16).text(`Niveau : ${levelName ?? 'tous niveaux'}`, 56, 170);
    doc.moveDown().fontSize(12).fillColor('#334155').text("Ceci est un document d'exemple, fourni pour tester l'achat et le paiement en Pi Network (phase de test). Le contenu réel sera publié par l'administration de l'école.");
    doc.moveDown().text("Si vous lisez ce fichier, votre paiement de test a bien été confirmé et le téléchargement protégé fonctionne.");
    doc.end();
  });
}
