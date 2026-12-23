import PDFDocument from 'pdfkit';

/** pdfkit has this method, but its types leave it out. */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- the only way to add to pdfkit's types
  namespace PDFKit.Mixins {
    interface PDFImage {
      openImage(src: Buffer): { width: number; height: number };
    }
  }
}

/**
 * The logo is drawn again on every document, and a transparent PNG is decoded each time, so its size
 * is kept small (trd.md §6.4: 1000 px takes about 70 ms, 2000 px about 260 ms). It prints 60 pt wide.
 */
export const LOGO_MAX_PX = 1000;
export const LOGO_MAX_BYTES = 1024 * 1024;

const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPG_START = Buffer.from([0xff, 0xd8]);

/** Why this file can't be the logo, or null when it can. Draws it once, exactly as a document would. */
export function logoProblem(bytes: Buffer, kind: 'png' | 'jpg'): string | null {
  if (bytes.length > LOGO_MAX_BYTES) return 'The logo is larger than 1 MB. Save a smaller copy and upload that.';
  const start = kind === 'png' ? PNG_START : JPG_START;
  if (!bytes.subarray(0, start.length).equals(start)) return `This is not a real .${kind} image. Export the logo again as PNG or JPG.`;
  try {
    const doc = new PDFDocument({ size: 'A4' });
    const image = doc.openImage(bytes);
    // Checked before drawing: drawing is what decodes the pixels.
    if (image.width > LOGO_MAX_PX || image.height > LOGO_MAX_PX) {
      return `The logo is ${String(image.width)} × ${String(image.height)} pixels. Use at most ${String(LOGO_MAX_PX)} on each side.`;
    }
    doc.image(bytes, 0, 0, { fit: [60, 60] });
    return null;
  } catch {
    return 'This image is damaged or in a format that can’t be printed. Export the logo again as PNG or JPG.';
  }
}
