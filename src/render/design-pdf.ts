import { renderDesignPage, pageNeedsRaster } from './design';
import { exportablePageIndices, type DesignDoc, type DesignElement } from './design-doc';
import { FALLBACK_FONT, fileHasGlyph, getFont } from './fonts';
import { createPdf, drawSvg, MM, registerTextFonts, writeText } from './pdf';
import { svgToPng } from './raster';

// PDF d'une création du Studio. Format imprimé : taille réelle en mm, fond perdu (BleedBox),
// zone de coupe (TrimBox) et traits de coupe facultatifs. Format écran : 1 px = 0,75 pt.
// Les pages sont vectorielles ; une page portant des effets que le PDF ne reproduit pas
// (ombres, modes de fusion, filtres d'image) est tramée à 300 dpi pour rester fidèle.
// Les pages masquées ne sont jamais exportées, même sélectionnées explicitement ;
// les éléments porteurs d'un lien reçoivent une annotation cliquable ; les notes
// du présentateur, sur demande, ferment le document en pages A4 lisibles.

export interface DesignPdfOptions {
  title: string;
  /** Pages à exporter (indices) ; toutes les pages visibles par défaut. */
  pages?: number[];
  /** Traits de coupe dans une marge de 8 mm autour du fond perdu (formats imprimés). */
  cropMarks?: boolean;
  /** Nom du projet pour le texte dynamique {{projet}}. */
  projectName?: string;
  /** Ajoute les notes des pages exportées en pages A4 à la fin du PDF. */
  includeNotes?: boolean;
}

const PRINT_DPI = 300;
const MARK_SLUG = 8 * MM;
const MARK_LENGTH = 5 * MM;
const MARK_GAP = 1.5 * MM;
const NOTES_PAGE: [number, number] = [595.28, 841.89]; // A4 en points
const NOTES_MARGIN = 56;

function setBoxes(doc: PDFKit.PDFDocument, boxes: Record<string, number[]>) {
  const data = (doc.page as unknown as { dictionary: { data: Record<string, unknown> } }).dictionary
    .data;
  Object.assign(data, boxes);
}

function drawCropMarks(
  doc: PDFKit.PDFDocument,
  trim: { x: number; y: number; width: number; height: number },
  bleed: number,
) {
  doc.save().lineWidth(0.25).strokeColor('#000000');
  const offset = bleed + MARK_GAP;
  const xs = [trim.x, trim.x + trim.width];
  const ys = [trim.y, trim.y + trim.height];
  for (const x of xs) {
    for (const y of ys) {
      const sx = x === trim.x ? -1 : 1;
      const sy = y === trim.y ? -1 : 1;
      // Trait horizontal et trait vertical, hors du fond perdu, dans le prolongement des bords.
      doc
        .moveTo(x + sx * offset, y)
        .lineTo(x + sx * (offset + MARK_LENGTH), y)
        .stroke();
      doc
        .moveTo(x, y + sy * offset)
        .lineTo(x, y + sy * (offset + MARK_LENGTH))
        .stroke();
    }
  }
  doc.restore();
}

/**
 * Annotation de lien sur l'emprise de l'élément (boîte englobante de ses coins
 * tournés, en points PDF). `origin` est le coin haut-gauche de la zone de coupe.
 */
function addLinkAnnotations(
  doc: PDFKit.PDFDocument,
  elements: DesignElement[],
  origin: { x: number; y: number },
  scale: number,
) {
  for (const el of elements) {
    if (!el.link || el.hidden) continue;
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    const rad = (el.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const corners = [
      [-el.width / 2, -el.height / 2],
      [el.width / 2, -el.height / 2],
      [el.width / 2, el.height / 2],
      [-el.width / 2, el.height / 2],
    ].map(([dx, dy]) => [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos]);
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    const x = origin.x + Math.min(...xs) * scale;
    const y = origin.y + Math.min(...ys) * scale;
    const width = (Math.max(...xs) - Math.min(...xs)) * scale;
    const height = (Math.max(...ys) - Math.min(...ys)) * scale;
    if (width > 0 && height > 0) doc.link(x, y, width, height, el.link);
  }
}

/** Ne garde que les caractères que la police des notes sait écrire (pas d'emoji). */
function printableNotes(text: string): string {
  const [latin, extended] = getFont(FALLBACK_FONT).files['400'];
  return Array.from(text)
    .filter(
      (char) =>
        /\s/.test(char) || fileHasGlyph(latin, char) || (extended && fileHasGlyph(extended, char)),
    )
    .join('');
}

function addNotesPages(doc: PDFKit.PDFDocument, design: DesignDoc, indices: number[]) {
  const noted = indices.filter((i) => design.pages[i].notes?.trim());
  if (!noted.length) return;
  registerTextFonts(doc);
  for (const pageIndex of noted) {
    const page = design.pages[pageIndex];
    doc.addPage({ size: NOTES_PAGE, margin: 0 });
    const width = NOTES_PAGE[0] - 2 * NOTES_MARGIN;
    const title = (
      page.name?.trim()
        ? `Notes — page ${pageIndex + 1} : ${page.name.trim()}`
        : `Notes — page ${pageIndex + 1}`
    ).slice(0, 80);
    writeText(doc, printableNotes(title), NOTES_MARGIN, NOTES_MARGIN, {
      font: 'bold',
      size: 16,
      width,
    });
    writeText(doc, printableNotes(page.notes!.trim()), NOTES_MARGIN, NOTES_MARGIN + 36, {
      size: 11,
      width,
      lineGap: 5,
    });
  }
}

export function designToPdf(design: DesignDoc, options: DesignPdfOptions): Promise<Buffer> {
  const print = design.print ?? null;
  const trimW = print ? print.widthMm * MM : design.width * 0.75;
  const trimH = print ? print.heightMm * MM : design.height * 0.75;
  const scale = trimW / design.width;
  const bleed = print ? print.bleedMm * MM : 0;
  const slug = print && options.cropMarks ? MARK_SLUG : 0;
  const pageW = trimW + 2 * (bleed + slug);
  const pageH = trimH + 2 * (bleed + slug);
  // Pages masquées exclues dans tous les cas ; rien à exporter = erreur claire
  // plutôt qu'un PDF vide ou une page cachée exportée en douce.
  const indices = exportablePageIndices(design, options.pages);
  if (!indices.length) {
    throw new Error('Aucune page visible à exporter : toutes les pages sont masquées');
  }

  const pdf = createPdf({ size: [pageW, pageH], title: options.title });
  indices.forEach((pageIndex, i) => {
    if (i > 0) pdf.doc.addPage({ size: [pageW, pageH], margin: 0 });
    const svg = renderDesignPage(design, pageIndex, { bleed: bleed / scale, projectName: options.projectName });
    const x = slug;
    const y = slug;
    const width = trimW + 2 * bleed;
    const height = trimH + 2 * bleed;
    if (pageNeedsRaster(design.pages[pageIndex])) {
      const px = Math.min(12_000, Math.round((width / 72) * PRINT_DPI));
      pdf.doc.image(svgToPng(svg, { size: px }), x, y, { width, height });
    } else {
      drawSvg(pdf.doc, svg, x, y, width, height, 'stretch');
    }
    addLinkAnnotations(pdf.doc, design.pages[pageIndex].elements, { x: slug + bleed, y: slug + bleed }, scale);
    if (print) {
      // Coordonnées PDF : origine en bas à gauche.
      setBoxes(pdf.doc, {
        BleedBox: [slug, slug, pageW - slug, pageH - slug],
        TrimBox: [slug + bleed, slug + bleed, pageW - slug - bleed, pageH - slug - bleed],
      });
      if (slug) {
        drawCropMarks(
          pdf.doc,
          { x: slug + bleed, y: slug + bleed, width: trimW, height: trimH },
          bleed,
        );
      }
    }
  });
  if (options.includeNotes) addNotesPages(pdf.doc, design, indices);
  return pdf.done();
}
