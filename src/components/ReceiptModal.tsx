import React from 'react';
import { downloadReceiptPdf } from '../lib/exportUtils';
import { formatAuDateTime, money, taxLabel } from '../lib/format';
import { ABN, COMPANY, type SaleTransaction } from '../types/pos';

interface ReceiptModalProps {
  sale: SaleTransaction;
  isNew: boolean;
  onClose: () => void;
}

export function ReceiptModal({ sale, isNew, onClose }: ReceiptModalProps) {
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

          <div className="text-center text-[#5d6e77] mt-3 text-[13px] print:text-black">
            Prices include tax. Thank you.
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4 no-print">
          <button
            type="button"
            onClick={() => downloadReceiptPdf(sale)}
            className="border border-[#cfd8dc] bg-white hover:bg-slate-50 rounded-lg py-3 px-2 font-bold text-[15px] text-[#14232b] transition-colors"
          >
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="border border-[#cfd8dc] bg-white hover:bg-slate-50 rounded-lg py-3 px-2 font-bold text-[15px] text-[#14232b] transition-colors"
          >
            Print
          </button>
          <button
            type="button"
            onClick={onClose}
            className="border border-[#0e7c66] bg-[#0e7c66] hover:bg-[#0b6654] text-white rounded-lg py-3 px-2 font-bold text-[15px] transition-colors"
          >
            {isNew ? 'Start next sale' : 'Close'}
          </button>
        </div>

        <p className="text-[#5d6e77] text-[13px] mt-2.5 no-print">
          To print on the Epson TM-m30III, click Print or Download PDF and pick the printer in
          the print dialog.
        </p>
      </div>
    </div>
  );
}
