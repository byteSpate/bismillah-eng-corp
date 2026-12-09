import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { SETTING_DEFAULTS } from '@shared/schemas/settings';
import { readFirstSheet, safeCell, writeWorkbook } from '../src/lib/excel/workbook';
import { amountInWords, numberInWords } from '../src/lib/pdf/amount-in-words';
import { PdfKit } from '../src/lib/pdf/document';

describe('amountInWords (South Asian grouping)', () => {
  it.each([
    [0, 'Zero'],
    [15, 'Fifteen'],
    [105, 'One Hundred Five'],
    [123456, 'One Lakh Twenty Three Thousand Four Hundred Fifty Six'],
    [10_000_000, 'One Crore'],
    [1_234_567_890, 'One Hundred Twenty Three Crore Forty Five Lakh Sixty Seven Thousand Eight Hundred Ninety'],
  ])('numberInWords(%i)', (n, words) => {
    expect(numberInWords(n)).toBe(words);
  });
  it('writes taka and paisa', () => {
    expect(amountInWords(105000)).toBe('Taka One Thousand Fifty Only');
    expect(amountInWords(12345650)).toBe('Taka One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paisa Only');
    expect(amountInWords(-50)).toBe('Minus Taka Zero and Fifty Paisa Only');
  });
});

describe('PdfKit', () => {
  it('renders a multi-page A4 document with Bangla text', async () => {
    const pdf = new PdfKit({
      title: 'Sale invoice',
      number: 'SAL-2026-000318',
      date: '2026-12-03',
      company: SETTING_DEFAULTS.company,
    });
    pdf.facts([
      ['Customer', 'রহিম উদ্দিন'],
      ['Phone', '01711000000'],
    ]);
    const rows = Array.from({ length: 80 }, (_, i) => [String(i + 1), `Cable 2.5 rm ${i}`, '12.500', '28.00', '350.00']);
    pdf.table(
      [
        { header: '#', width: 1 },
        { header: 'Item', width: 6 },
        { header: 'Qty', width: 2, align: 'right' },
        { header: 'Rate', width: 2, align: 'right' },
        { header: 'Amount', width: 2, align: 'right' },
      ],
      rows,
    );
    pdf.totals([{ label: 'Total', value: '28,000.00', strong: true }], 2_800_000);
    const buffer = await pdf.finish();
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
    const pages = buffer.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;
    expect(pages).toBeGreaterThan(1);
  });
});

describe('Excel helper', () => {
  it('escapes formula-like text', () => {
    expect(safeCell('=SUM(A1)')).toBe(`'=SUM(A1)`);
    expect(safeCell('@cmd')).toBe(`'@cmd`);
    expect(safeCell('-5 off')).toBe(`'-5 off`);
    expect(safeCell('Cable')).toBe('Cable');
  });

  it('writes a workbook and reads it back, numbers as numbers', async () => {
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c: Buffer) => chunks.push(c));
    await writeWorkbook(out, [
      {
        name: 'Products',
        columns: [
          { header: 'Code', key: 'code' },
          { header: 'Name', key: 'name' },
          { header: 'Price', key: 'price', kind: 'money' },
        ],
        rows: [
          { code: 'P-1', name: '=HYPERLINK("x")', price: 350.5 },
          { code: 'P-2', name: 'Bulb', price: '12.00' },
        ],
      },
    ]);
    const buffer = Buffer.concat(chunks);
    const copy = new Uint8Array(buffer).buffer;
    const { headers, rows } = await readFirstSheet(copy);
    expect(headers).toEqual(['Code', 'Name', 'Price']);
    expect(rows[0]).toEqual({ Code: 'P-1', Name: `'=HYPERLINK("x")`, Price: '350.5' });
    expect(rows[1]?.Price).toBe('12');
  });
});
