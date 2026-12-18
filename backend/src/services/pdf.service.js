import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { env } from '../config/env.js';

// Pure-ish PDF builder: takes a FULLY-FORMED ordonnance object (as returned
// by ordonnance.service getOrdonnanceDetail) plus clinic info and returns a
// Buffer. No DB access, no req/res -> reusable from any endpoint or script.
export async function buildOrdonnancePdfBuffer(ordonnance, clinic = env.clinic) {
  if (!ordonnance || !ordonnance.numero || !Array.isArray(ordonnance.lignes)) {
    throw new Error('Ordonnance invalide pour la génération PDF.');
  }

  const qrDataUrl = await QRCode.toDataURL(ordonnance.numero, { margin: 1, width: 256 });
  const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const TEAL = '#0d9488';
    const SLATE_DARK = '#1e293b';
    const SLATE = '#475569';
    const SLATE_LIGHT = '#94a3b8';
    const LINE = '#e2e8f0';
    const BOX_BG = '#f1f5f9';
    const PAGE_W = doc.page.width;
    const PAGE_H = doc.page.height;
    const MARGIN = 48;
    const CONTENT_W = PAGE_W - MARGIN * 2;
    const BOTTOM_LIMIT = PAGE_H - 90; // leave room for footer

    const formatDateFr = (iso) => {
      if (!iso) return '-';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso);
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    };

    function drawHeader(continuation = false) {
      doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(17)
        .text(clinic.name, MARGIN, MARGIN);
      doc.fillColor(SLATE).font('Helvetica').fontSize(9.5)
        .text(`${clinic.address}  •  Tél : ${clinic.phone}`, MARGIN, MARGIN + 24);
      doc.moveTo(MARGIN, MARGIN + 40).lineTo(PAGE_W - MARGIN, MARGIN + 40)
        .strokeColor(TEAL).lineWidth(2).stroke();

      if (continuation) {
        doc.fillColor(SLATE_LIGHT).font('Helvetica-Oblique').fontSize(9)
          .text(`Ordonnance ${ordonnance.numero} (suite)`, MARGIN, MARGIN + 48);
        doc.y = MARGIN + 68;
      } else {
        doc.y = MARGIN + 52;
        doc.fillColor(SLATE_DARK).font('Helvetica-Bold').fontSize(20)
          .text('Ordonnance', MARGIN, doc.y, { align: 'center' });
        doc.y += 30;
        doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(12)
          .text(`N° ${ordonnance.numero}`, MARGIN, doc.y, { align: 'center' });
        doc.y += 22;
      }
    }

    function ensureSpace(needed) {
      if (doc.y + needed > BOTTOM_LIMIT) {
        doc.addPage();
        drawHeader(true);
      }
    }

    drawHeader(false);

    // --- Doctor / Patient blocks -------------------------------------------
    const medecin = ordonnance.medecin ?? {};
    const patient = ordonnance.patient ?? {};
    const doctorName = `Dr ${medecin.prenom ?? ''} ${medecin.nom ?? ''}`.trim();
    const patientName = `${patient.prenom ?? ''} ${patient.nom ?? ''}`.trim();
    const dateText = formatDateFr(ordonnance.date_ordonnance);

    const blockTop = doc.y;
    const blockH = 86;
    const colW = (CONTENT_W - 16) / 2;

    // Doctor box (left)
    doc.roundedRect(MARGIN, blockTop, colW, blockH, 8).fillColor(BOX_BG).fill();
    doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(9)
      .text('MÉDECIN', MARGIN + 12, blockTop + 10);
    doc.fillColor(SLATE_DARK).font('Helvetica-Bold').fontSize(12)
      .text(doctorName, MARGIN + 12, blockTop + 26);
    doc.fillColor(SLATE).font('Helvetica').fontSize(10)
      .text(medecin.specialite ?? '-', MARGIN + 12, blockTop + 44);
    if (medecin.numero_ordre) {
      doc.text(`N° d'ordre : ${medecin.numero_ordre}`, MARGIN + 12, blockTop + 60);
    }

    // Patient box (right)
    const rx = MARGIN + colW + 16;
    doc.roundedRect(rx, blockTop, colW, blockH, 8).fillColor(BOX_BG).fill();
    doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(9)
      .text('PATIENT', rx + 12, blockTop + 10);
    doc.fillColor(SLATE_DARK).font('Helvetica-Bold').fontSize(12)
      .text(patientName || '-', rx + 12, blockTop + 26);
    doc.fillColor(SLATE).font('Helvetica').fontSize(10)
      .text(`Âge : ${patient.age ?? '-'} ans`, rx + 12, blockTop + 44);
    doc.text(`CIN : ${patient.cin ?? '-'}`, rx + 12, blockTop + 60);

    doc.y = blockTop + blockH + 14;
    doc.fillColor(SLATE).font('Helvetica').fontSize(10)
      .text(`Date : ${dateText}`, MARGIN, doc.y);
    doc.moveTo(MARGIN, doc.y + 4).lineTo(PAGE_W - MARGIN, doc.y + 4)
      .strokeColor(LINE).lineWidth(1).stroke();
    doc.y += 18;

    // --- Medicaments ---------------------------------------------------------
    ordonnance.lignes.forEach((ligne, index) => {
      const detailLines = [];
      if (ligne.dosage) detailLines.push(['Dosage', ligne.dosage]);
      if (ligne.frequence) detailLines.push(['Fréquence', ligne.frequence]);
      if (ligne.duree) detailLines.push(['Durée', ligne.duree]);
      if (ligne.instructions) detailLines.push(['Instructions', ligne.instructions]);

      // Rough height estimate to trigger clean page breaks.
      const estimated = 22 + detailLines.reduce((acc, [, txt]) => acc + 15 + Math.ceil(String(txt).length / 72) * 13, 0);
      ensureSpace(estimated + 8);

      doc.fillColor(SLATE_DARK).font('Helvetica-Bold').fontSize(12)
        .text(`${index + 1}. ${ligne.medicament}`, MARGIN, doc.y, { width: CONTENT_W });

      for (const [label, value] of detailLines) {
        doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(10)
          .text(`${label} : `, MARGIN + 18, doc.y, { continued: true, width: CONTENT_W - 18 });
        doc.fillColor(SLATE).font('Helvetica')
          .text(String(value), { width: CONTENT_W - 18 });
      }
      doc.moveDown(0.55);
    });

    // --- Remarques -----------------------------------------------------------
    if (ordonnance.remarques) {
      ensureSpace(60);
      doc.moveTo(MARGIN, doc.y).lineTo(PAGE_W - MARGIN, doc.y)
        .strokeColor(LINE).lineWidth(1).stroke();
      doc.y += 10;
      doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(11).text('Remarques', MARGIN, doc.y);
      doc.y += 4;
      doc.fillColor(SLATE).font('Helvetica').fontSize(10.5)
        .text(String(ordonnance.remarques), MARGIN, doc.y, { width: CONTENT_W });
      doc.y += 8;
    }

    // --- QR code (bottom left) + signature (bottom right) --------------------
    ensureSpace(110);
    const bottomY = doc.y + 6;
    doc.image(qrBuffer, MARGIN, bottomY, { width: 84, height: 84 });
    doc.fillColor(SLATE_LIGHT).font('Helvetica').fontSize(8)
      .text(ordonnance.numero, MARGIN, bottomY + 88, { width: 84, align: 'center' });

    const sigX = PAGE_W - MARGIN - 220;
    doc.fillColor(SLATE_DARK).font('Helvetica-Bold').fontSize(10.5)
      .text('Signature et cachet du médecin', sigX, bottomY + 6, { width: 220, align: 'right' });
    doc.moveTo(sigX + 40, bottomY + 66).lineTo(PAGE_W - MARGIN, bottomY + 66)
      .strokeColor(SLATE_LIGHT).lineWidth(1).stroke();

    // --- Footers with page numbers (buffered pages) --------------------------
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.fillColor(SLATE_LIGHT).font('Helvetica').fontSize(8)
        .text(
          `${clinic.name}  •  Page ${i - range.start + 1} / ${range.count}`,
          MARGIN,
          PAGE_H - 36,
          { width: CONTENT_W, align: 'center' }
        );
    }

    doc.end();
  });
}

export default buildOrdonnancePdfBuffer;
