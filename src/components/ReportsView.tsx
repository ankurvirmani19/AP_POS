import React, { useEffect, useMemo, useState } from 'react';
import {
  exportSalesReportExcel,
  exportTransferReportExcel,
  type SalesReportRow,
  type TransferReportRow,
} from '../lib/exportUtils';
import {
  allocTax,
  cents,
  formatAuShortDateTime,
  inDateRange,
  localDateInput,
  money,
} from '../lib/format';
import type {
  LocationItem,
  Product,
  RefundTransaction,
  SaleTransaction,
  StockTransfer,
} from '../types/pos';

interface ReportsViewProps {
  kind: 'sales-report' | 'transfer-report';
  readOnly?: boolean;
  products: Product[];
  locations: LocationItem[];
  sales: SaleTransaction[];
  refunds?: RefundTransaction[];
  transfers: StockTransfer[];
  onToast: (message: string) => void;
}

const PAGE_SIZE = 50;

export function ReportsView({
  kind,
  readOnly = false,
  products,
  locations,
  sales,
  refunds = [],
  transfers,
  onToast,
}: ReportsViewProps) {
  const isSales = kind === 'sales-report';

  const [fromDate, setFromDate] = useState(() =>
    isSales ? localDateInput(new Date()) : ''
  );
  const [toDate, setToDate] = useState(() =>
    isSales ? localDateInput(new Date()) : ''
  );
  const [filterPid, setFilterPid] = useState('');
  const [filterLocId, setFilterLocId] = useState('');
  const [filterFromLocId, setFilterFromLocId] = useState('');
  const [filterToLocId, setFilterToLocId] = useState('');
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setPage(0);
    if (kind === 'sales-report') {
      const today = localDateInput(new Date());
      setFromDate(today);
      setToDate(today);
    } else {
      setFromDate('');
      setToDate('');
    }
    setFilterPid('');
    setFilterLocId('');
    setFilterFromLocId('');
    setFilterToLocId('');
  }, [kind]);

  const locNameById = (id: number, stored?: string) => {
    const found = locations.find((l) => l.locationId === id);
    if (found) return found.name;
    return stored ? `${stored} (removed)` : 'Unknown location';
  };

  const sortedProducts = useMemo(
    () => [...products].sort((a, b) => a.name.localeCompare(b.name)),
    [products]
  );

  const salesRows: SalesReportRow[] = useMemo(() => {
    if (!isSales) return [];
    const rows: SalesReportRow[] = [];
    const memberBySaleId = new Map<string, string>();
    sales.forEach((t) => {
      memberBySaleId.set(t.docId, t.member || '');
      const ls = t.lines.map((l) => ({
        l,
        totalC: cents(l.qty * l.price),
        rate: l.taxRate != null ? Math.round(l.taxRate * 10000) / 100 : 10,
      }));
      const tx = allocTax(ls, cents(t.tax));
      ls.forEach((x, i) => {
        const p = products.find((pr) => pr.productId === x.l.productId);
        rows.push({
          time: t.time,
          ref: `#${t.receiptNo}`,
          locId: t.locId,
          locName: locNameById(t.locId, t.loc),
          member: t.member || '',
          pid: x.l.productId,
          pname: p ? p.name : x.l.name,
          plu: p ? p.plu : x.l.plu || '',
          qty: x.l.qty,
          priceC: cents(x.l.price),
          totalC: x.totalC,
          rate: x.rate,
          taxC: tx[i],
        });
      });
    });

    refunds.forEach((r) => {
      const ls = r.lines.map((l) => ({
        l,
        totalC: cents(l.qty * l.price),
        rate: l.taxRate != null ? Math.round(l.taxRate * 10000) / 100 : 10,
      }));
      const tx = allocTax(ls, cents(r.tax));
      const member = memberBySaleId.get(r.saleDocId) || '';
      ls.forEach((x, i) => {
        const p = products.find((pr) => pr.productId === x.l.productId);
        rows.push({
          time: r.time,
          ref: `${r.ref} (#${r.receiptNo})`,
          locId: r.locId,
          locName: locNameById(r.locId, r.loc),
          member,
          pid: x.l.productId,
          pname: `${p ? p.name : x.l.name} [Refund]`,
          plu: p ? p.plu : x.l.plu || '',
          qty: -x.l.qty,
          priceC: cents(x.l.price),
          totalC: -x.totalC,
          rate: x.rate,
          taxC: -tx[i],
        });
      });
    });

    return rows
      .filter(
        (r) =>
          inDateRange(r.time, fromDate, toDate) &&
          (!filterPid || String(r.pid) === filterPid) &&
          (!filterLocId || String(r.locId) === filterLocId)
      )
      .sort(
        (a, b) => b.time - a.time || String(b.ref).localeCompare(String(a.ref))
      );
  }, [isSales, sales, refunds, products, locations, fromDate, toDate, filterPid, filterLocId]);

  const transferRows: TransferReportRow[] = useMemo(() => {
    if (isSales) return [];
    const rows: TransferReportRow[] = [];
    transfers.forEach((t) => {
      t.lines.forEach((l) => {
        const p = products.find((pr) => pr.productId === l.productId);
        rows.push({
          time: t.time,
          ref: t.ref,
          pid: l.productId,
          pname: p ? p.name : l.name,
          plu: p ? p.plu : l.plu || '',
          fromId: t.fromId,
          toId: t.toId,
          fromName: locNameById(t.fromId, t.from),
          toName: locNameById(t.toId, t.to),
          qty: l.qty,
        });
      });
    });

    return rows
      .filter(
        (r) =>
          inDateRange(r.time, fromDate, toDate) &&
          (!filterPid || String(r.pid) === filterPid) &&
          (!filterFromLocId || String(r.fromId) === filterFromLocId) &&
          (!filterToLocId || String(r.toId) === filterToLocId)
      )
      .sort((a, b) => b.time - a.time || b.ref.localeCompare(a.ref));
  }, [
    isSales,
    transfers,
    products,
    locations,
    fromDate,
    toDate,
    filterPid,
    filterFromLocId,
    filterToLocId,
  ]);

  const activeCount = isSales ? salesRows.length : transferRows.length;
  const totalPages = Math.max(1, Math.ceil(activeCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);

  const salesSummary = useMemo(() => {
    return salesRows.reduce(
      (a, r) => {
        a.qty += r.qty;
        a.totalC += r.totalC;
        a.taxC += r.taxC;
        return a;
      },
      { qty: 0, totalC: 0, taxC: 0 }
    );
  }, [salesRows]);

  const transferTotalQty = useMemo(
    () => transferRows.reduce((a, r) => a + r.qty, 0),
    [transferRows]
  );

  const handleReset = () => {
    if (isSales) {
      const today = localDateInput(new Date());
      setFromDate(today);
      setToDate(today);
    } else {
      setFromDate('');
      setToDate('');
    }
    setFilterPid('');
    setFilterLocId('');
    setFilterFromLocId('');
    setFilterToLocId('');
    setPage(0);
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const productName = filterPid
        ? products.find((p) => String(p.productId) === filterPid)?.name || 'All products'
        : 'All products';

      if (isSales) {
        const locationName = filterLocId
          ? locations.find((l) => String(l.locationId) === filterLocId)?.name ||
            'All locations'
          : 'All locations';
        await exportSalesReportExcel(salesRows, {
          from: fromDate,
          to: toDate,
          productName,
          locationName,
          filterLocId,
        });
      } else {
        const fromLocName = filterFromLocId
          ? locations.find((l) => String(l.locationId) === filterFromLocId)?.name ||
            'All locations'
          : 'All locations';
        const toLocName = filterToLocId
          ? locations.find((l) => String(l.locationId) === filterToLocId)?.name ||
            'All locations'
          : 'All locations';
        await exportTransferReportExcel(transferRows, {
          from: fromDate,
          to: toDate,
          productName,
          fromLocName,
          toLocName,
        });
      }
    } catch {
      onToast('Could not save the Excel file.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="max-w-[1100px] mx-auto px-5 py-4 space-y-4">
      <section className="bg-white border border-[#cfd8dc] rounded-[10px] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#cfd8dc] flex items-center justify-between gap-3">
          <h2 className="text-[18px] font-bold">
            {isSales ? 'Sales report' : 'Stock transfer report'}
          </h2>
          {readOnly && (
            <span className="text-[14px] font-semibold text-[#5d6e77]">
              Read-only access
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 px-4 pt-3.5">
          <label className="block text-[14px] text-[#5d6e77]">
            From date
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(0);
              }}
              className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[16px]"
            />
          </label>
          <label className="block text-[14px] text-[#5d6e77]">
            To date
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(0);
              }}
              className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[16px]"
            />
          </label>
          <label className="block text-[14px] text-[#5d6e77]">
            Product
            <select
              value={filterPid}
              onChange={(e) => {
                setFilterPid(e.target.value);
                setPage(0);
              }}
              className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[16px]"
            >
              <option value="">All products</option>
              {sortedProducts.map((p) => (
                <option key={p.docId} value={String(p.productId)}>
                  {p.name} ({p.plu})
                </option>
              ))}
            </select>
          </label>

          {isSales ? (
            <label className="block text-[14px] text-[#5d6e77]">
              Location
              <select
                value={filterLocId}
                onChange={(e) => {
                  setFilterLocId(e.target.value);
                  setPage(0);
                }}
                className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[16px]"
              >
                <option value="">All locations</option>
                {locations.map((l) => (
                  <option key={l.docId} value={String(l.locationId)}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="block text-[14px] text-[#5d6e77]">
                From location
                <select
                  value={filterFromLocId}
                  onChange={(e) => {
                    setFilterFromLocId(e.target.value);
                    setPage(0);
                  }}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[16px]"
                >
                  <option value="">All locations</option>
                  {locations.map((l) => (
                    <option key={l.docId} value={String(l.locationId)}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                To location
                <select
                  value={filterToLocId}
                  onChange={(e) => {
                    setFilterToLocId(e.target.value);
                    setPage(0);
                  }}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[16px]"
                >
                  <option value="">All locations</option>
                  {locations.map((l) => (
                    <option key={l.docId} value={String(l.locationId)}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-3.5 border-t border-[#cfd8dc] mt-3.5">
          <span className="flex-1 text-[#5d6e77] min-w-[200px] font-mono tabular-nums text-[15px]">
            {isSales
              ? `Total sales ${money(salesSummary.totalC / 100)} · Tax ${money(
                  salesSummary.taxC / 100
                )} · Net ${money((salesSummary.totalC - salesSummary.taxC) / 100)}`
              : `Total quantity transferred: ${transferTotalQty}`}
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="border border-[#cfd8dc] bg-white rounded-lg px-4 py-2.5 font-bold text-[16px] hover:bg-slate-50"
          >
            Reset filters
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting}
            className="border border-[#0e7c66] bg-[#0e7c66] text-white rounded-lg px-4 py-2.5 font-bold text-[16px] hover:bg-[#0b6654] disabled:opacity-50"
          >
            {exporting ? 'Exporting...' : 'Download Excel'}
          </button>
        </div>
      </section>

      <section className="bg-white border border-[#cfd8dc] rounded-[10px] overflow-hidden">
        <h2 className="px-4 py-3.5 text-[18px] font-bold border-b border-[#cfd8dc]">
          {activeCount} row{activeCount === 1 ? '' : 's'}
        </h2>

        {activeCount === 0 ? (
          <p className="text-[#5d6e77] py-7 text-center">
            No records match these filters.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="text-[14px] font-semibold text-[#5d6e77]">
                    {isSales ? (
                      <>
                        <th className="py-2.5 px-4">Date / time</th>
                        <th className="py-2.5 px-4">Transaction</th>
                        <th className="py-2.5 px-4">Location</th>
                        <th className="py-2.5 px-4">EMA member</th>
                        <th className="py-2.5 px-4">Product</th>
                        <th className="py-2.5 px-4">SKU (PLU)</th>
                        <th className="py-2.5 px-4 text-right">Qty</th>
                        <th className="py-2.5 px-4 text-right">Unit price</th>
                        <th className="py-2.5 px-4 text-right">Total (tax incl.)</th>
                        <th className="py-2.5 px-4 text-right">Tax %</th>
                        <th className="py-2.5 px-4 text-right">Tax amount</th>
                      </>
                    ) : (
                      <>
                        <th className="py-2.5 px-4">Date / time</th>
                        <th className="py-2.5 px-4">Transfer ID</th>
                        <th className="py-2.5 px-4">Product</th>
                        <th className="py-2.5 px-4">SKU (PLU)</th>
                        <th className="py-2.5 px-4">From</th>
                        <th className="py-2.5 px-4">To</th>
                        <th className="py-2.5 px-4 text-right">Qty</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {isSales
                    ? salesRows
                        .slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)
                        .map((r, idx) => (
                          <tr key={`${r.ref}-${r.pid}-${idx}`} className="border-t border-[#cfd8dc]">
                            <td className="py-2.5 px-4 whitespace-nowrap text-[14px]">
                              {formatAuShortDateTime(r.time)}
                            </td>
                            <td className="py-2.5 px-4 font-mono">
                              {typeof r.ref === 'number' ? `#${r.ref}` : r.ref}
                            </td>
                            <td className="py-2.5 px-4">{r.locName}</td>
                            <td className="py-2.5 px-4">{r.member}</td>
                            <td className="py-2.5 px-4 font-medium">{r.pname}</td>
                            <td className="py-2.5 px-4 font-mono">{r.plu}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {r.qty}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {money(r.priceC / 100)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                              {money(r.totalC / 100)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {r.rate}%
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {money(r.taxC / 100)}
                            </td>
                          </tr>
                        ))
                    : transferRows
                        .slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)
                        .map((r, idx) => (
                          <tr key={`${r.ref}-${r.pid}-${idx}`} className="border-t border-[#cfd8dc]">
                            <td className="py-2.5 px-4 whitespace-nowrap text-[14px]">
                              {formatAuShortDateTime(r.time)}
                            </td>
                            <td className="py-2.5 px-4 font-mono">{r.ref}</td>
                            <td className="py-2.5 px-4 font-medium">{r.pname}</td>
                            <td className="py-2.5 px-4 font-mono">{r.plu}</td>
                            <td className="py-2.5 px-4">{r.fromName}</td>
                            <td className="py-2.5 px-4">{r.toName}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                              {r.qty}
                            </td>
                          </tr>
                        ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-[#cfd8dc]">
              <span className="flex-1 text-[#5d6e77] text-[15px] tabular-nums">
                Showing {safePage * PAGE_SIZE + 1}–
                {Math.min((safePage + 1) * PAGE_SIZE, activeCount)} of {activeCount}
              </span>
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="border border-[#cfd8dc] bg-white rounded-lg px-3.5 py-2 text-[15px] font-bold disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="border border-[#cfd8dc] bg-white rounded-lg px-3.5 py-2 text-[15px] font-bold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
