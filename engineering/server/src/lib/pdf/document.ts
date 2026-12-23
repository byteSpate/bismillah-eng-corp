import PDFDocument from 'pdfkit';
import type { CompanySetting } from '@shared/schemas/settings';
import { formatBizDate } from '@shared/dates';
import { amountInWords } from './amount-in-words';
import { FONTS, hasBengali } from './fonts';

/**
 * The one pdfkit kit for every printed document (trd.md §5.7): A4, header with logo and company,
 * a table that repeats its header on each page, a totals block, the amount in words, page x/y.
 */
export interface PdfColumn {
  header: string;
  width: number; // share of the table width; shares are normalised
  align?: 'left' | 'right' | 'center';
}
export interface PdfHeader {
  title: string;
  number: string;
  date: string; // BizDate
  company: CompanySetting;
  /** PNG or JPG bytes, already checked by logoProblem(). */
  logo?: Buffer | null;
}
export interface TotalRow {
  label: string;
  value: string;
  strong?: boolean;
}

const MARGIN = 40;
const FONT_SIZE = 9;
const ROW_PADDING = 4;
const COLOR_TEXT = '#111111';
const COLOR_MUTED = '#555555';
const COLOR_LINE = '#cccccc';
const COLOR_HEAD = '#f0f0f0';

export class PdfKit {
  readonly doc: PDFKit.PDFDocument;
  private readonly chunks: Buffer[] = [];
  private readonly done: Promise<Buffer>;

  constructor(private readonly header: PdfHeader) {
    this.doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true, info: { Title: header.title } });
    this.doc.registerFont('regular', FONTS.regular);
    this.doc.registerFont('semibold', FONTS.semibold);
    this.doc.registerFont('bengali', FONTS.bengali);
    this.doc.registerFont('bengali-semibold', FONTS.bengaliSemibold);
    this.done = new Promise((resolve, reject) => {
      this.doc.on('data', (c: Buffer) => this.chunks.push(c));
      this.doc.on('end', () => {
        resolve(Buffer.concat(this.chunks));
      });
      this.doc.on('error', reject);
    });
    this.drawHeader();
  }

  private get contentWidth(): number {
    return this.doc.page.width - MARGIN * 2;
  }
  private get bottom(): number {
    return this.doc.page.height - MARGIN - 20;
  }

  /** Picks the Bangla font when the text has Bangla in it. */
  font(text: string, weight: 'regular' | 'semibold' = 'regular'): this {
    const bengali = hasBengali(text);
    this.doc.font(bengali ? (weight === 'semibold' ? 'bengali-semibold' : 'bengali') : weight);
    return this;
  }

  private drawHeader(): void {
    const { doc } = this;
    const { company, title, number, date, logo } = this.header;
    const top = MARGIN;
    let textX = MARGIN;
    if (logo) {
      doc.image(logo, MARGIN, top, { fit: [60, 60] });
      textX = MARGIN + 70;
    }
    this.font(company.name, 'semibold');
    doc.fillColor(COLOR_TEXT).fontSize(14).text(company.name, textX, top, { width: 300 });
    this.font(company.address);
    doc.fontSize(FONT_SIZE).fillColor(COLOR_MUTED);
    const lines = [company.address, [company.phone, company.email].filter(Boolean).join(' · '), company.binNo ? `BIN ${company.binNo}` : '']
      .filter(Boolean)
      .join('\n');
    if (lines) doc.text(lines, textX, doc.y, { width: 300 });

    const right = doc.page.width - MARGIN - 200;
    this.font(title, 'semibold');
    doc.fillColor(COLOR_TEXT).fontSize(16).text(title, right, top, { width: 200, align: 'right' });
    doc.font('regular').fontSize(FONT_SIZE).fillColor(COLOR_MUTED);
    doc.text(`No. ${number}`, right, doc.y + 2, { width: 200, align: 'right' });
    doc.text(`Date ${formatBizDate(date)}`, right, doc.y, { width: 200, align: 'right' });

    const lineY = Math.max(doc.y, top + 64) + 8;
    doc.moveTo(MARGIN, lineY).lineTo(doc.page.width - MARGIN, lineY).strokeColor(COLOR_LINE).stroke();
    doc.x = MARGIN;
    doc.y = lineY + 10;
    doc.fillColor(COLOR_TEXT);
  }

  /** Two-column "label: value" facts block (customer, address, reference …). */
  facts(rows: readonly [string, string][]): this {
    const { doc } = this;
    for (const [label, value] of rows) {
      const y = doc.y;
      doc.font('semibold').fontSize(FONT_SIZE).fillColor(COLOR_MUTED).text(label, MARGIN, y, { width: 110 });
      this.font(value);
      doc.fillColor(COLOR_TEXT).text(value, MARGIN + 115, y, { width: this.contentWidth - 115 });
    }
    doc.moveDown(0.8);
    return this;
  }

  private columnWidths(columns: readonly PdfColumn[]): number[] {
    const total = columns.reduce((s, c) => s + c.width, 0);
    return columns.map((c) => (c.width / total) * this.contentWidth);
  }

  private row(cells: readonly string[], columns: readonly PdfColumn[], widths: number[], head: boolean): void {
    const { doc } = this;
    doc.fontSize(FONT_SIZE);
    const heights = cells.map((text, i) => {
      this.font(text, head ? 'semibold' : 'regular');
      return doc.heightOfString(text, { width: (widths[i] ?? 0) - ROW_PADDING * 2 });
    });
    const height = Math.max(...heights, FONT_SIZE) + ROW_PADDING * 2;
    if (doc.y + height > this.bottom) {
      doc.addPage();
      doc.y = MARGIN;
      if (!head) this.row(columns.map((c) => c.header), columns, widths, true);
    }
    const y = doc.y;
    if (head) doc.rect(MARGIN, y, this.contentWidth, height).fill(COLOR_HEAD);
    let x = MARGIN;
    cells.forEach((text, i) => {
      const width = widths[i] ?? 0;
      this.font(text, head ? 'semibold' : 'regular');
      doc.fillColor(COLOR_TEXT).text(text, x + ROW_PADDING, y + ROW_PADDING, {
        width: width - ROW_PADDING * 2,
        align: columns[i]?.align ?? 'left',
      });
      x += width;
    });
    doc
      .moveTo(MARGIN, y + height)
      .lineTo(MARGIN + this.contentWidth, y + height)
      .strokeColor(COLOR_LINE)
      .stroke();
    doc.x = MARGIN;
    doc.y = y + height;
  }

  /** Line-item table; the header row repeats on every new page. */
  table(columns: readonly PdfColumn[], rows: readonly (readonly string[])[]): this {
    const widths = this.columnWidths(columns);
    this.row(columns.map((c) => c.header), columns, widths, true);
    for (const r of rows) this.row(r, columns, widths, false);
    this.doc.moveDown(0.8);
    return this;
  }

  /** Right-aligned totals block, then the grand total in words. */
  totals(rows: readonly TotalRow[], grandTotalPaisa?: number): this {
    const { doc } = this;
    const width = 240;
    const x = doc.page.width - MARGIN - width;
    for (const r of rows) {
      if (doc.y + 16 > this.bottom) {
        doc.addPage();
        doc.y = MARGIN;
      }
      const y = doc.y;
      doc.font(r.strong ? 'semibold' : 'regular').fontSize(r.strong ? 11 : FONT_SIZE).fillColor(COLOR_TEXT);
      doc.text(r.label, x, y, { width: width / 2 });
      doc.text(r.value, x + width / 2, y, { width: width / 2, align: 'right' });
      doc.y = y + (r.strong ? 16 : 13);
    }
    if (grandTotalPaisa !== undefined) {
      doc.moveDown(0.5);
      doc.font('regular').fontSize(FONT_SIZE).fillColor(COLOR_MUTED);
      doc.text(`In words: ${amountInWords(grandTotalPaisa)}`, MARGIN, doc.y, { width: this.contentWidth });
    }
    doc.fillColor(COLOR_TEXT);
    doc.x = MARGIN;
    return this;
  }

  /** Writes "Page x / y" on every page and returns the finished file. */
  async finish(): Promise<Buffer> {
    const { doc } = this;
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      doc
        .font('regular')
        .fontSize(8)
        .fillColor(COLOR_MUTED)
        .text(`Page ${i + 1} / ${range.count}`, MARGIN, doc.page.height - MARGIN, {
          width: this.contentWidth,
          align: 'right',
          lineBreak: false,
        });
    }
    doc.end();
    return this.done;
  }
}
