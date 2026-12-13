import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import { downloadReceiptPdf } from '../lib/exportUtils';
import { cents, formatAuDateTime, money, taxLabel } from '../lib/format';
import type { PrinterStatus } from '../services/thermalPrinterService';
import {
  ABN,
  COMPANY,
  type RefundTransaction,
  type SaleTransaction,
} from '../types/pos';

interface ReceiptModalProps {
  sale: SaleTransaction;
  refunds?: RefundTransaction[];
  printerStatus?: PrinterStatus;
  onPrintThermal?: () => Promise<void>;
  onOpenPrinterConfig?: () => void;
  isNew: boolean;
  onClose: () => void;
}

export function ReceiptModal({
  sale,
  refunds = [],
  printerStatus,
  onPrintThermal,
  onOpenPrinterConfig,
  isNew,
  onClose,
}: ReceiptModalProps) {
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [printingThermal, setPrintingThermal] = useState(false);
  const [thermalMsg, setThermalMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const saleRefunds = refunds.filter((r) => r.saleDocId === sale.docId);
  const refundedTotalC = Math.min(
    cents(sale.total),
    saleRefunds.reduce((sum, r) => sum + cents(r.total), 0)
  );
  const refundedTaxC = Math.min(
    cents(sale.tax),
    saleRefunds.reduce((sum, r) => sum + cents(r.tax), 0)
  );
  const netTotal = Math.max(0, cents(sale.total) - refundedTotalC) / 100;
  const netTax = Math.max(0, cents(sale.tax) - refundedTaxC) / 100;

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      await downloadReceiptPdf(sale);
    } finally {
      setDownloadingPdf(false);
    }
  };
  return (
    <div
      id="modal"
      className="fixed inset-0 z-40 bg-[#0a1419]/55 flex items-center justify-center p-4 print:static print:bg-transparent print:p-0 print:block"
      role="dialog"
      aria-modal="true"
      aria-label="Sale receipt"
    >
      <div className="bg-white rounded-xl w-full max-w-[420px] max-h-[90vh] overflow-auto p-5 border border-[#cfd8dc] print:w-[72mm] print:max-h-none print:overflow-visible print:rounded-none print:border-0 print:mx-auto print:py-[4mm] print:px-0">
        <div className="font-mono text-[14px] leading-[1.4] text-[#14232b] print:text-black">
          <div className="text-center mb-2">
            <b className="text-[17px] block font-bold">{COMPANY}</b>
            <div>ABN {ABN}</div>
            <div>{sale.loc || ''}</div>
          </div>

          <div className="text-center font-bold my-1.5 border-t border-dashed border-[#cfd8dc] pt-2 print:border-black">
            Tax receipt
          </div>

          <div className="flex justify-between gap-2 text-[#5d6e77] text-[13px] print:text-black">
            <span>Receipt #{sale.receiptNo}</span>
            <span>{formatAuDateTime(sale.time)}</span>
          </div>
          <div className="flex justify-between gap-2 text-[#5d6e77] text-[13px] print:text-black">
            <span>Clerk: {sale.clerk || '-'}</span>
            <span>
              {sale.units} item{sale.units > 1 ? 's' : ''}
            </span>
          </div>
          {sale.member && (
            <div className="flex justify-between gap-2 text-[#5d6e77] text-[13px] print:text-black">
              <span>EMA member: {sale.member}</span>
              <span />
            </div>
          )}

          <div className="my-2 border-t border-dashed border-[#cfd8dc] print:border-black">
            {sale.lines.map((l, idx) => (
              <div
                key={`${l.productId}-${idx}`}
                className="flex justify-between py-1.5 border-b border-dashed border-[#cfd8dc] print:border-black"
              >
                <span>
                  {l.qty} × {l.name}
                  {l.qty > 1 && (
                    <small className="block text-[#5d6e77] print:text-black">
                      @ {money(l.price)} each
                    </small>
                  )}
                </span>
                <span className="tabular-nums shrink-0 ml-2">
                  {money(l.qty * l.price)}
                </span>
              </div>
            ))}
          </div>

          <div className="flex justify-between py-0.5 text-[#5d6e77] print:text-black">
            <span>Amount excluding tax</span>
            <span className="tabular-nums">{money(sale.total - sale.tax)}</span>
          </div>
          <div className="flex justify-between py-0.5 text-[#5d6e77] print:text-black">
            <span>Tax included{taxLabel(sale.lines)}</span>
            <span className="tabular-nums">{money(sale.tax)}</span>
          </div>
          <div className="flex justify-between items-baseline text-[24px] font-bold border-t border-[#cfd8dc] mt-2 pt-2 text-[#14232b] print:border-black print:text-black">
            <span>Total</span>
            <span className="tabular-nums">{money(sale.total)}</span>
          </div>

          {saleRefunds.length > 0 && (
            <div className="mt-2 pt-2 border-t border-dashed border-[#cfd8dc] print:border-black space-y-1 text-[13px]">
              <div className="font-bold text-[#b3402a] print:text-black">
                Refunds applied
              </div>
              {saleRefunds.map((rf) => (
                <div key={rf.docId} className="flex justify-between gap-2 text-[#b3402a] print:text-black">
                  <span>
                    {rf.ref} ({rf.units} item{rf.units > 1 ? 's' : ''})
                    {rf.reason ? ` · ${rf.reason}` : ''}
                  </span>
                  <span className="tabular-nums shrink-0">−{money(rf.total)}</span>
                </div>
              ))}
              <div className="flex justify-between text-[#5d6e77] print:text-black pt-1">
                <span>Net tax</span>
                <span className="tabular-nums">{money(netTax)}</span>
              </div>
              <div className="flex justify-between font-bold text-[18px] text-[#14232b] print:text-black">
                <span>Net total</span>
                <span className="tabular-nums">{money(netTotal)}</span>
              </div>
            </div>
          )}

          <div className="text-center text-[#5d6e77] mt-3 text-[13px] print:text-black">
            Prices include tax. Thank you.
          </div>
        </div>

        <div className="mt-4 space-y-2 no-print">
          {printerStatus?.connected && onPrintThermal && (
            <button
              type="button"
              disabled={printingThermal}
              onClick={async () => {
                if (printingThermal) return;
                setPrintingThermal(true);
                setThermalMsg(null);
                try {
                  await onPrintThermal();
                  setThermalMsg({
                    type: 'ok',
                    text: `Sent receipt #${sale.receiptNo} to ${printerStatus.name}.`,
                  });
                } catch (err) {
                  setThermalMsg({
                    type: 'err',
                    text:
                      err instanceof Error
                        ? err.message
                        : 'Could not print to thermal printer.',
                  });
                } finally {
                  setPrintingThermal(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 border border-[#0e7c66] bg-[#0e7c66] hover:bg-[#0b6654] text-white rounded-lg py-3 px-3 font-bold text-[16px] disabled:opacity-50 transition-colors"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>
                {printingThermal
                  ? 'Printing receipt...'
                  : `Print to ${printerStatus.name}`}
              </span>
            </button>
          )}

          {thermalMsg && (
            <p
              className={`text-[13px] font-medium ${
                thermalMsg.type === 'ok' ? 'text-[#0e7c66]' : 'text-[#b3402a]'
              }`}
            >
              {thermalMsg.text}
            </p>
          )}

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
              className="border border-[#cfd8dc] bg-white hover:bg-slate-50 rounded-lg py-3 px-2 font-bold text-[15px] text-[#14232b] disabled:opacity-50 transition-colors"
            >
              {downloadingPdf ? 'Generating...' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="border border-[#cfd8dc] bg-white hover:bg-slate-50 rounded-lg py-3 px-2 font-bold text-[15px] text-[#14232b] transition-colors"
            >
              Browser print
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`border rounded-lg py-3 px-2 font-bold text-[15px] transition-colors ${
                printerStatus?.connected
                  ? 'border-[#cfd8dc] bg-white hover:bg-slate-50 text-[#14232b]'
                  : 'border-[#0e7c66] bg-[#0e7c66] hover:bg-[#0b6654] text-white'
              }`}
            >
              {isNew ? 'Start next sale' : 'Close'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[#5d6e77] text-[13px] mt-2.5 no-print">
          <span>
            {printerStatus?.connected
              ? `Connected printer: ${printerStatus.name}`
              : 'No Bluetooth thermal printer connected yet.'}
          </span>
          {onOpenPrinterConfig && (
            <button
              type="button"
              onClick={onOpenPrinterConfig}
              className="text-[#0e7c66] font-bold underline"
            >
              {printerStatus?.connected ? 'Printer config' : 'Connect Bluetooth printer'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
