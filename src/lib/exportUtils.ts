import type { jsPDF as JsPdfType } from 'jspdf';
import { ABN, COMPANY, type SaleTransaction } from '../types/pos';
import { formatAuDateTime, localDateInput, money, taxLabel } from './format';

function drawThermalReceipt(doc: JsPdfType, t: SaleTransaction): number {
  const L = 5;
  const R = 75;
  const C = 40;
  let y = 8;

  const tx = (
    s: string,
    x: number,
    opts?: { align?: 'left' | 'center' | 'right' },
    sz = 9,
    bold = false
  ) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(sz);
    doc.text(String(s), x, y, opts || {});
  };

  const rule = () => {
    doc.setLineDashPattern([1, 1], 0);
    doc.line(L, y, R, y);
    doc.setLineDashPattern([], 0);
    y += 4.5;
  };

  tx(COMPANY, C, { align: 'center' }, 11, true);
  y += 5;
  tx(`ABN ${ABN}`, C, { align: 'center' });
  y += 4.5;
  tx(t.loc || '', C, { align: 'center' });
  y += 5;
  rule();

  tx('Tax receipt', C, { align: 'center' }, 10, true);
  y += 5;
  tx(`Receipt #${t.receiptNo}`, L);
  tx(formatAuDateTime(t.time), R, { align: 'right' });
  y += 4.5;
  tx(`Clerk: ${t.clerk || '-'}`, L);
  tx(`${t.units} item${t.units > 1 ? 's' : ''}`, R, { align: 'right' });
  y += t.member ? 4.5 : 3;
  if (t.member) {
    tx(`EMA member: ${t.member}`, L);
    y += 3;
  }
  rule();

  t.lines.forEach((l) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const nm = doc.splitTextToSize(`${l.qty} x ${l.name}`, 52) as string[];
    tx(nm[0], L);
    tx(money(l.qty * l.price), R, { align: 'right' });
    y += 4.2;
    nm.slice(1).forEach((s) => {
      tx(s, L + 3);
      y += 4.2;
    });
    if (l.qty > 1) {
      tx(`@ ${money(l.price)} each`, L + 3, {}, 8);
      y += 4.2;
    }
  });

  y += 1;
  rule();
  tx('Amount excluding tax', L);
  tx(money(t.total - t.tax), R, { align: 'right' });
  y += 4.5;
  tx(`Tax included${taxLabel(t.lines)}`, L);
  tx(money(t.tax), R, { align: 'right' });
  y += 6;
  tx('Total', L, {}, 12, true);
  tx(money(t.total), R, { align: 'right' }, 12, true);
  y += 8;
  tx('Prices include tax. Thank you.', C, { align: 'center' }, 8);
  y += 4;
  return y;
}

export async function downloadReceiptPdf(t: SaleTransaction): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const probe = new jsPDF({ unit: 'mm', format: [80, 500] });
  const height = drawThermalReceipt(probe, t) + 4;
  const doc = new jsPDF({ unit: 'mm', format: [80, height] });
  drawThermalReceipt(doc, t);
  doc.save(`receipt-${t.receiptNo}.pdf`);
}

export interface SalesReportRow {
  time: number;
  ref: string | number;
  locId: number;
  locName: string;
  member: string;
  pid: number;
  pname: string;
  plu: string;
  qty: number;
  priceC: number;
  totalC: number;
  rate: number;
  taxC: number;
}

export interface TransferReportRow {
  time: number;
  ref: string;
  pid: number;
  pname: string;
  plu: string;
  fromId: number;
  toId: number;
  fromName: string;
  toName: string;
  qty: number;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportSalesReportExcel(
  rows: SalesReportRow[],
  filters: { from: string; to: string; productName: string; locationName: string; filterLocId: string }
): Promise<void> {
  const ExcelJSMod = await import('exceljs');
  const ExcelJS = ExcelJSMod.default ?? ExcelJSMod;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sales');
  const C2 = '"AU$"#,##0.00';
  const DT = 'yyyy-mm-dd hh:mm';

  ws.columns = [
    { header: 'Sale date/time', width: 18, style: { numFmt: DT } },
    { header: 'Transaction no.', width: 16 },
    { header: 'Location', width: 24 },
    { header: 'EMA member', width: 18 },
    { header: 'Product', width: 30 },
    { header: 'SKU (PLU)', width: 14 },
    { header: 'Quantity', width: 10 },
    { header: 'Unit price', width: 14, style: { numFmt: C2 } },
    { header: 'Total sale (tax incl.)', width: 22, style: { numFmt: C2 } },
    { header: 'Tax rate %', width: 11, style: { numFmt: '0.##' } },
    { header: 'Tax amount', width: 15, style: { numFmt: C2 } },
    { header: 'Net amount', width: 15, style: { numFmt: C2 } },
  ];

  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  const lt = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60000);
  const addRow = (r: SalesReportRow) =>
    ws.addRow([
      lt(r.time),
      typeof r.ref === 'number' ? `#${r.ref}` : r.ref,
      r.locName,
      r.member || '',
      r.pname,
      String(r.plu),
      r.qty,
      r.priceC / 100,
      r.totalC / 100,
      r.rate,
      r.taxC / 100,
      (r.totalC - r.taxC) / 100,
    ]);

  const sumTotals = (list: SalesReportRow[]) =>
    list.reduce(
      (a, r) => {
        a.qty += r.qty;
        a.totalC += r.totalC;
        a.taxC += r.taxC;
        return a;
      },
      { qty: 0, totalC: 0, taxC: 0 }
    );

  const addTot = (label: string, list: SalesReportRow[], fill: string) => {
    const t = sumTotals(list);
    const row = ws.addRow([
      label,
      '',
      '',
      '',
      '',
      '',
      t.qty,
      '',
      t.totalC / 100,
      '',
      t.taxC / 100,
      (t.totalC - t.taxC) / 100,
    ]);
    row.font = { bold: true };
    row.eachCell({ includeEmpty: true }, (c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    });
  };

  if (!filters.filterLocId) {
    const grouped: Record<string, SalesReportRow[]> = {};
    rows.forEach((r) => {
      (grouped[r.locName] = grouped[r.locName] || []).push(r);
    });
    Object.keys(grouped)
      .sort()
      .forEach((locName) => {
        grouped[locName].forEach(addRow);
        addTot(`Subtotal – ${locName}`, grouped[locName], 'FFE8EEF7');
      });
  } else {
    rows.forEach(addRow);
  }
  addTot('Grand total', rows, 'FFD0DBEE');

  const fs = wb.addWorksheet('Filters');
  [
    ['Report', 'Sales report'],
    ['From date', filters.from || '(any)'],
    ['To date', filters.to || '(any)'],
    ['Product', filters.productName],
    ['Location', filters.locationName],
    ['Rows', rows.length],
    ['Generated', formatAuDateTime(Date.now())],
  ].forEach((r) => fs.addRow(r));
  fs.getColumn(1).font = { bold: true };
  fs.columns = [{ width: 16 }, { width: 34 }];

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(
    blob,
    `sales-report-${localDateInput(new Date()).replace(/-/g, '')}.xlsx`
  );
}

export async function exportTransferReportExcel(
  rows: TransferReportRow[],
  filters: {
    from: string;
    to: string;
    productName: string;
    fromLocName: string;
    toLocName: string;
  }
): Promise<void> {
  const ExcelJSMod = await import('exceljs');
  const ExcelJS = ExcelJSMod.default ?? ExcelJSMod;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Stock transfers');
  const DT = 'yyyy-mm-dd hh:mm';

  ws.columns = [
    { header: 'Transfer date/time', width: 18, style: { numFmt: DT } },
    { header: 'Transfer ID', width: 14 },
    { header: 'Product', width: 30 },
    { header: 'SKU (PLU)', width: 14 },
    { header: 'From location', width: 24 },
    { header: 'To location', width: 24 },
    { header: 'Quantity', width: 10 },
  ];

  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  const lt = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60000);
  rows.forEach((r) =>
    ws.addRow([
      lt(r.time),
      r.ref,
      r.pname,
      String(r.plu),
      r.fromName,
      r.toName,
      r.qty,
    ])
  );

  const totalQty = rows.reduce((a, r) => a + r.qty, 0);
  const totRow = ws.addRow(['Total', '', '', '', '', '', totalQty]);
  totRow.font = { bold: true };
  totRow.eachCell({ includeEmpty: true }, (c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD0DBEE' } };
  });

  const fs = wb.addWorksheet('Filters');
  [
    ['Report', 'Stock transfer report'],
    ['From date', filters.from || '(any)'],
    ['To date', filters.to || '(any)'],
    ['Product', filters.productName],
    ['From location', filters.fromLocName],
    ['To location', filters.toLocName],
    ['Rows', rows.length],
    ['Generated', formatAuDateTime(Date.now())],
  ].forEach((r) => fs.addRow(r));
  fs.getColumn(1).font = { bold: true };
  fs.columns = [{ width: 16 }, { width: 34 }];

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(
    blob,
    `stock-transfer-report-${localDateInput(new Date()).replace(/-/g, '')}.xlsx`
  );
}
