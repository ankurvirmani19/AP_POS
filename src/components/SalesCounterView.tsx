import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  cents,
  formatAuShortDateTime,
  inDateRange,
  localDateInput,
  money,
} from '../lib/format';
import {
  ABN,
  COMPANY,
  VALIDATION_LIMITS,
  type Clerk,
  type LocationItem,
  type Product,
  type RefundTransaction,
  type SaleLine,
  type SaleTransaction,
} from '../types/pos';

interface SalesCounterViewProps {
  products: Product[];
  locations: LocationItem[];
  sales: SaleTransaction[];
  refunds: RefundTransaction[];
  activeLocation: LocationItem | null;
  activeClerk: Clerk | null;
  signedInClerk?: Clerk | null;
  onStartShift: (loc: LocationItem, clerk: Clerk) => void;
  onChangeLocation: () => void;
  onCompleteSale: (input: {
    lines: SaleLine[];
    units: number;
    total: number;
    tax: number;
    loc: string;
    locId: number;
    clerk: string;
    member: string;
  }) => Promise<SaleTransaction>;
  onSubmitRefund: (input: {
    sale: SaleTransaction;
    refundQuantities: Record<number, number>;
    clerk: string;
    reason: string;
  }) => Promise<RefundTransaction>;
  onViewReceipt: (sale: SaleTransaction, isNew: boolean) => void;
  onToast: (message: string) => void;
}

export function SalesCounterView({
  products,
  locations,
  sales,
  refunds,
  activeLocation,
  activeClerk,
  signedInClerk = null,
  onStartShift,
  onChangeLocation,
  onCompleteSale,
  onSubmitRefund,
  onViewReceipt,
  onToast,
}: SalesCounterViewProps) {
  const [subTab, setSubTab] = useState<'sale' | 'hist'>('sale');
  const [selectedLocId, setSelectedLocId] = useState<string>('');

  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);

  // Datewise transactions filter state (defaults to today; user can search any date range or clear)
  const [txFromDate, setTxFromDate] = useState(() => localDateInput(new Date()));
  const [txToDate, setTxToDate] = useState(() => localDateInput(new Date()));
  const [txSearchQuery, setTxSearchQuery] = useState('');

  // Refund modal state
  const [refundTarget, setRefundTarget] = useState<SaleTransaction | null>(null);
  const [refundQtys, setRefundQtys] = useState<Record<number, number>>({});
  const [refundReason, setRefundReason] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  // EMA member prompt modal
  const [showMemberDialog, setShowMemberDialog] = useState(false);
  const [memberValue, setMemberValue] = useState('');
  const memberInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (showMemberDialog) {
      setTimeout(() => memberInputRef.current?.focus(), 30);
    }
  }, [showMemberDialog]);

  // Keep cart pruned if product deleted
  useEffect(() => {
    setCart((prev) => {
      const next: Record<number, number> = {};
      let changed = false;
      for (const key of Object.keys(prev)) {
        const pid = Number(key);
        if (products.some((p) => p.productId === pid)) {
          next[pid] = prev[pid];
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [products]);

  const effectiveClerk = activeClerk ?? signedInClerk;

  const canStartShift = Boolean(
    selectedLocId &&
      effectiveClerk &&
      locations.some((l) => String(l.locationId) === selectedLocId)
  );

  const handleStartClick = () => {
    const locObj = locations.find((l) => String(l.locationId) === selectedLocId);
    if (!locObj || !effectiveClerk) return;
    onStartShift(locObj, effectiveClerk);
    setSubTab('sale');
  };

  const filteredProducts = useMemo(() => {
    const f = searchQuery.trim().toLowerCase();
    if (!f) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(f) || p.plu.toLowerCase().includes(f)
    );
  }, [products, searchQuery]);

  const cartEntries = useMemo(() => {
    return Object.keys(cart)
      .map((idStr) => {
        const pid = Number(idStr);
        const prod = products.find((p) => p.productId === pid);
        if (!prod) return null;
        return { product: prod, qty: cart[pid] };
      })
      .filter((x): x is { product: Product; qty: number } => Boolean(x));
  }, [cart, products]);

  const cartTotals = useMemo(() => {
    let units = 0;
    let total = 0;
    let taxRaw = 0;
    for (const { product, qty } of cartEntries) {
      const rate = product.tax / 100;
      units += qty;
      total += qty * product.price;
      taxRaw += (qty * product.price * rate) / (1 + rate);
    }
    const tax = Math.round(taxRaw * 100) / 100;
    return {
      units,
      total,
      tax,
      exTax: total - tax,
    };
  }, [cartEntries]);

  const addOne = (pid: number) => {
    setCart((prev) => ({ ...prev, [pid]: (prev[pid] || 0) + 1 }));
  };

  const changeQty = (pid: number, delta: number) => {
    setCart((prev) => {
      const nextQty = (prev[pid] || 0) + delta;
      const copy = { ...prev };
      if (nextQty <= 0) delete copy[pid];
      else copy[pid] = nextQty;
      return copy;
    });
  };

  const handleOpenMemberDialog = () => {
    if (busy || cartEntries.length === 0) return;
    setMemberValue('');
    setShowMemberDialog(true);
  };

  const finalizeSale = async (member: string) => {
    if (busy || !activeLocation || !effectiveClerk || cartEntries.length === 0) return;
    setShowMemberDialog(false);
    setBusy(true);
    try {
      const lines: SaleLine[] = cartEntries.slice(0, VALIDATION_LIMITS.MAX_LINE_ITEMS).map(({ product, qty }) => ({
        productId: product.productId,
        name: product.name,
        plu: product.plu,
        price: product.price,
        taxRate: product.tax / 100,
        qty,
      }));
      const completed = await onCompleteSale({
        lines,
        units: cartTotals.units,
        total: cartTotals.total,
        tax: cartTotals.tax,
        loc: activeLocation.name,
        locId: activeLocation.locationId,
        clerk: `${effectiveClerk.name} (${effectiveClerk.loginId})`,
        member: member.trim().slice(0, VALIDATION_LIMITS.MAX_MEMBER),
      });
      setCart({});
      onViewReceipt(completed, true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not complete sale. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeLocationClick = () => {
    if (cartEntries.length > 0) {
      onToast('Complete or clear the current sale before changing location.');
      return;
    }
    setSelectedLocId('');
    onChangeLocation();
  };

  // Refund rollup keyed by saleDocId
  const refundInfoBySaleId = useMemo(() => {
    const map = new Map<
      string,
      {
        refunds: RefundTransaction[];
        refundedQtyByPid: Record<number, number>;
        refundedUnits: number;
        refundedTotalC: number;
        refundedTaxC: number;
      }
    >();

    for (const r of refunds) {
      let entry = map.get(r.saleDocId);
      if (!entry) {
        entry = {
          refunds: [],
          refundedQtyByPid: {},
          refundedUnits: 0,
          refundedTotalC: 0,
          refundedTaxC: 0,
        };
        map.set(r.saleDocId, entry);
      }
      entry.refunds.push(r);
      entry.refundedUnits += r.units;
      entry.refundedTotalC += cents(r.total);
      entry.refundedTaxC += cents(r.tax);
      for (const l of r.lines) {
        entry.refundedQtyByPid[l.productId] =
          (entry.refundedQtyByPid[l.productId] || 0) + l.qty;
      }
    }

    return map;
  }, [refunds]);

  // Datewise + text filtered transactions, newest first
  const filteredSales = useMemo(() => {
    const q = txSearchQuery.trim().toLowerCase();
    return sales
      .filter((t) => {
        if (!inDateRange(t.time, txFromDate, txToDate)) return false;
        if (!q) return true;
        const linkedRefunds = refundInfoBySaleId.get(t.docId)?.refunds ?? [];
        return (
          `#${t.receiptNo}`.includes(q) ||
          String(t.receiptNo).includes(q) ||
          t.loc.toLowerCase().includes(q) ||
          t.clerk.toLowerCase().includes(q) ||
          t.member.toLowerCase().includes(q) ||
          t.lines.some(
            (l) =>
              l.name.toLowerCase().includes(q) || l.plu.toLowerCase().includes(q)
          ) ||
          linkedRefunds.some(
            (r) =>
              r.ref.toLowerCase().includes(q) ||
              r.reason.toLowerCase().includes(q)
          )
        );
      })
      .sort((a, b) => b.time - a.time || b.receiptNo - a.receiptNo);
  }, [sales, txFromDate, txToDate, txSearchQuery, refundInfoBySaleId]);

  const historySummary = useMemo(() => {
    let grossUnits = 0;
    let grossTotalC = 0;
    let grossTaxC = 0;
    let refundedUnits = 0;
    let refundedTotalC = 0;
    let refundedTaxC = 0;

    for (const t of filteredSales) {
      grossUnits += t.units;
      grossTotalC += cents(t.total);
      grossTaxC += cents(t.tax);
      const info = refundInfoBySaleId.get(t.docId);
      if (info) {
        refundedUnits += Math.min(t.units, info.refundedUnits);
        refundedTotalC += Math.min(cents(t.total), info.refundedTotalC);
        refundedTaxC += Math.min(cents(t.tax), info.refundedTaxC);
      }
    }

    return {
      count: filteredSales.length,
      grossUnits,
      refundedUnits,
      netUnits: Math.max(0, grossUnits - refundedUnits),
      grossTotal: grossTotalC / 100,
      refundedTotal: refundedTotalC / 100,
      netTotal: (grossTotalC - refundedTotalC) / 100,
      netTax: (grossTaxC - refundedTaxC) / 100,
    };
  }, [filteredSales, refundInfoBySaleId]);

  const openRefundModal = (sale: SaleTransaction) => {
    const info = refundInfoBySaleId.get(sale.docId);
    const mergedByPid = new Map<number, SaleLine>();
    for (const l of sale.lines) {
      const existing = mergedByPid.get(l.productId);
      if (existing) existing.qty += l.qty;
      else mergedByPid.set(l.productId, { ...l });
    }
    const initialQtys: Record<number, number> = {};
    for (const line of mergedByPid.values()) {
      const prevRefunded = info?.refundedQtyByPid[line.productId] || 0;
      const remaining = Math.max(0, line.qty - prevRefunded);
      // Default to 0 on multi-item/multi-unit receipts so cashier picks partial or clicks "Refund all remaining",
      // or default to full remaining when there is only 1 remaining unit on the entire sale.
      const totalRemaining = Array.from(mergedByPid.values()).reduce(
        (acc, item) =>
          acc + Math.max(0, item.qty - (info?.refundedQtyByPid[item.productId] || 0)),
        0
      );
      initialQtys[line.productId] = totalRemaining === 1 ? remaining : 0;
    }
    setRefundTarget(sale);
    setRefundQtys(initialQtys);
    setRefundReason('');
  };

  const refundModalData = useMemo(() => {
    if (!refundTarget) return null;
    const info = refundInfoBySaleId.get(refundTarget.docId);
    const mergedLines = new Map<number, SaleLine>();
    for (const l of refundTarget.lines) {
      const existing = mergedLines.get(l.productId);
      if (existing) existing.qty += l.qty;
      else mergedLines.set(l.productId, { ...l });
    }

    const items = Array.from(mergedLines.values()).map((line) => {
      const refundedQty = info?.refundedQtyByPid[line.productId] || 0;
      const remainingQty = Math.max(0, line.qty - refundedQty);
      const selectedQty = Math.min(
        remainingQty,
        Math.max(0, refundQtys[line.productId] || 0)
      );
      return {
        line,
        purchasedQty: line.qty,
        refundedQty,
        remainingQty,
        selectedQty,
      };
    });

    const selectedUnits = items.reduce((a, x) => a + x.selectedQty, 0);
    const totalRemainingUnits = items.reduce((a, x) => a + x.remainingQty, 0);
    const isFullRemaining =
      selectedUnits > 0 && selectedUnits === totalRemainingUnits;

    const saleTotalC = cents(refundTarget.total);
    const saleTaxC = cents(refundTarget.tax);
    const prevRefundedTotalC = info?.refundedTotalC ?? 0;
    const prevRefundedTaxC = info?.refundedTaxC ?? 0;
    const remainingTotalC = Math.max(0, saleTotalC - prevRefundedTotalC);
    const remainingTaxC = Math.max(0, saleTaxC - prevRefundedTaxC);

    let previewTotalC = 0;
    let previewTaxC = 0;
    if (selectedUnits > 0) {
      if (isFullRemaining) {
        previewTotalC = remainingTotalC;
        previewTaxC = remainingTaxC;
      } else {
        const lineTotalC = items.reduce(
          (a, x) => a + Math.round(x.selectedQty * x.line.price * 100),
          0
        );
        const rawTaxC = items.reduce(
          (a, x) =>
            a +
            (x.selectedQty * x.line.price * 100 * x.line.taxRate) /
              (1 + x.line.taxRate),
          0
        );
        previewTotalC = Math.min(remainingTotalC, Math.max(0, lineTotalC));
        previewTaxC = Math.min(remainingTaxC, Math.max(0, Math.round(rawTaxC)));
      }
    }

    return {
      items,
      selectedUnits,
      totalRemainingUnits,
      remainingTotal: remainingTotalC / 100,
      alreadyRefundedTotal: prevRefundedTotalC / 100,
      previewTotal: previewTotalC / 100,
      previewTax: previewTaxC / 100,
    };
  }, [refundTarget, refundQtys, refundInfoBySaleId]);

  const handleSetAllRemaining = () => {
    if (!refundModalData) return;
    const next: Record<number, number> = {};
    for (const item of refundModalData.items) {
      next[item.line.productId] = item.remainingQty;
    }
    setRefundQtys(next);
  };

  const handleConfirmRefund = async () => {
    if (!refundTarget || !refundModalData || refundBusy || !effectiveClerk) return;
    if (refundModalData.selectedUnits <= 0) {
      onToast('Select at least one item quantity to refund.');
      return;
    }
    setRefundBusy(true);
    try {
      const created = await onSubmitRefund({
        sale: refundTarget,
        refundQuantities: refundQtys,
        clerk: `${effectiveClerk.name} (${effectiveClerk.loginId})`,
        reason: refundReason,
      });
      setRefundTarget(null);
      setRefundQtys({});
      setRefundReason('');
      onToast(
        `Refund ${created.ref} recorded (${money(created.total)}) for receipt #${created.receiptNo}.`
      );
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : 'Could not process refund. Please try again.'
      );
    } finally {
      setRefundBusy(false);
    }
  };

  if (!activeLocation || !effectiveClerk) {
    return (
      <div className="max-w-[460px] mx-auto my-12 px-5">
        <section className="bg-white border border-[#cfd8dc] rounded-[10px] p-5.5 space-y-3">
          <div>
            <h2 className="text-[22px] font-bold text-[#14232b]">Start sales</h2>
            <p className="text-[#5d6e77] text-[16px] mt-1">
              Choose the location to start selling
              {effectiveClerk
                ? ` as ${effectiveClerk.name} (${effectiveClerk.loginId})`
                : ''}
              . Receipts are issued for {COMPANY}, ABN {ABN}.
            </p>
          </div>

          <label className="block text-[14px] text-[#5d6e77]">
            Location
            <select
              value={selectedLocId}
              onChange={(e) => setSelectedLocId(e.target.value)}
              className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px]"
            >
              <option value="">Select a location</option>
              {locations.map((l) => (
                <option key={l.docId} value={String(l.locationId)}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>

          {locations.length === 0 && (
            <div className="text-[#b3402a] text-[15px]">
              Add at least one location in Locations master first.
            </div>
          )}

          <button
            type="button"
            onClick={handleStartClick}
            disabled={!canStartShift}
            className="w-full py-3.5 px-4 rounded-lg font-bold text-[18px] bg-[#0e7c66] text-white hover:bg-[#0b6654] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Start sales
          </button>
        </section>
      </div>
    );
  }

  return (
    <div>
      {/* Subnav */}
      <nav className="bg-[#e8edef] px-5 py-2 border-b border-[#cfd8dc] flex items-center gap-4 flex-wrap">
        <div className="flex gap-1.5" role="tablist" aria-label="Sales counter views">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'sale'}
            onClick={() => setSubTab('sale')}
            className={`px-4 py-2 rounded-lg font-semibold text-[16px] border transition-colors ${
              subTab === 'sale'
                ? 'bg-[#14232b] text-[#e8edef] border-[#14232b]'
                : 'border-[#cfd8dc] bg-transparent text-[#14232b] hover:bg-white/60'
            }`}
          >
            New sale
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'hist'}
            onClick={() => setSubTab('hist')}
            className={`px-4 py-2 rounded-lg font-semibold text-[16px] border transition-colors ${
              subTab === 'hist'
                ? 'bg-[#14232b] text-[#e8edef] border-[#14232b]'
                : 'border-[#cfd8dc] bg-transparent text-[#14232b] hover:bg-white/60'
            }`}
          >
            Transactions
          </button>
        </div>

        <div className="ml-auto flex items-center gap-1.5 text-[#5d6e77] text-[15px]">
          <span>Selling from</span>
          <b className="text-[#14232b]">
            {activeLocation.name} · Clerk: {effectiveClerk.name} ({effectiveClerk.loginId})
          </b>
          <button
            type="button"
            onClick={handleChangeLocationClick}
            className="text-[#0e7c66] font-bold underline px-1.5 py-1"
          >
            Change location
          </button>
        </div>
      </nav>

      {subTab === 'sale' ? (
        <div className="max-w-[1280px] mx-auto px-5 py-4 grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-4 items-start">
          {/* Left Sticky Current Sale Panel */}
          <aside
            className="bg-white border border-[#cfd8dc] rounded-[10px] flex flex-col lg:sticky lg:top-3 lg:h-[calc(100vh-220px)] min-h-[340px]"
            aria-label="Current sale"
          >
            <h2 className="px-4 py-3 text-[18px] font-bold border-b border-[#cfd8dc]">
              Current sale
            </h2>

            <div className="flex-1 overflow-auto px-4 py-1">
              {cartEntries.length === 0 ? (
                <p className="text-[#5d6e77] py-7 text-center">
                  Tap a product to add it to this sale.
                </p>
              ) : (
                cartEntries.map(({ product, qty }) => (
                  <div
                    key={product.productId}
                    className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 py-2.5 border-b border-[#cfd8dc]"
                  >
                    <span className="font-semibold text-[#14232b]">{product.name}</span>
                    <span className="font-bold text-right font-mono tabular-nums">
                      {money(qty * product.price)}
                    </span>
                    <span className="flex items-center gap-1.5 text-[#5d6e77]">
                      <button
                        type="button"
                        onClick={() => changeQty(product.productId, -1)}
                        aria-label="Remove one"
                        className="w-[34px] h-[34px] border border-[#cfd8dc] bg-white rounded-md font-bold text-[18px] leading-none hover:bg-slate-50"
                      >
                        −
                      </button>
                      <b className="min-w-[26px] text-center text-[#14232b] font-mono tabular-nums">
                        {qty}
                      </b>
                      <button
                        type="button"
                        onClick={() => changeQty(product.productId, 1)}
                        aria-label="Add one"
                        className="w-[34px] h-[34px] border border-[#cfd8dc] bg-white rounded-md font-bold text-[18px] leading-none hover:bg-slate-50"
                      >
                        +
                      </button>
                      <span className="font-mono tabular-nums">× {money(product.price)}</span>
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="px-4 py-3 border-t border-[#cfd8dc]">
              <div className="flex justify-between text-[#5d6e77]">
                <span>Items</span>
                <span className="font-mono tabular-nums">{cartTotals.units}</span>
              </div>
              <div className="flex justify-between text-[#5d6e77]">
                <span>Amount excluding tax</span>
                <span className="font-mono tabular-nums">{money(cartTotals.exTax)}</span>
              </div>
              <div className="flex justify-between text-[#5d6e77]">
                <span>Tax included in total</span>
                <span className="font-mono tabular-nums">{money(cartTotals.tax)}</span>
              </div>
              <div className="flex justify-between text-[#14232b] text-[26px] font-bold mt-1">
                <span>Total</span>
                <span className="font-mono tabular-nums">{money(cartTotals.total)}</span>
              </div>
              <div className="grid grid-cols-[1fr_2fr] gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => setCart({})}
                  className="border border-[#cfd8dc] bg-white rounded-lg py-3.5 px-3 font-bold text-[18px] hover:bg-slate-50"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={handleOpenMemberDialog}
                  disabled={cartEntries.length === 0 || busy}
                  className="border border-[#0e7c66] bg-[#0e7c66] text-white rounded-lg py-3.5 px-3 font-bold text-[18px] hover:bg-[#0b6654] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {busy ? 'Saving...' : 'Complete sale'}
                </button>
              </div>
            </div>
          </aside>

          {/* Right Product Grid */}
          <section>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products"
              aria-label="Search products"
              className="w-full p-3.5 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] mb-3 focus:outline-2 focus:outline-[#0e7c66]"
            />

            {filteredProducts.length === 0 ? (
              <p className="text-[#5d6e77] py-7 text-center">
                No products match that search.
              </p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
                {filteredProducts.map((p) => {
                  const qty = cart[p.productId] || 0;
                  return (
                    <button
                      key={p.docId}
                      type="button"
                      onClick={() => addOne(p.productId)}
                      className="bg-white border border-[#cfd8dc] hover:border-[#0e7c66] active:scale-[0.97] rounded-lg p-3.5 text-left min-h-[92px] flex flex-col justify-between relative transition-transform"
                    >
                      {qty > 0 && (
                        <span className="absolute top-2 right-2 bg-[#0e7c66] text-white rounded-full min-w-[24px] px-2 py-0.5 text-[14px] font-bold text-center font-mono tabular-nums">
                          {qty}
                        </span>
                      )}
                      <span className="font-semibold text-[18px] leading-[1.15] text-[#14232b] pr-6">
                        {p.name}
                      </span>
                      <span className="font-bold text-[20px] text-[#0e7c66] font-mono tabular-nums mt-2">
                        {money(p.price)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Datewise transactions & refunds */
        <div className="max-w-[1280px] mx-auto px-5 py-4 space-y-4">
          <section className="bg-white border border-[#cfd8dc] rounded-[10px] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#cfd8dc] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[18px] font-bold">Transactions</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const today = localDateInput(new Date());
                    setTxFromDate(today);
                    setTxToDate(today);
                  }}
                  className="border border-[#cfd8dc] bg-white rounded-lg px-3 py-1.5 font-semibold text-[14px] hover:bg-slate-50"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTxFromDate('');
                    setTxToDate('');
                    setTxSearchQuery('');
                  }}
                  className="border border-[#cfd8dc] bg-white rounded-lg px-3 py-1.5 font-semibold text-[14px] hover:bg-slate-50"
                >
                  All dates
                </button>
              </div>
            </div>

            {/* Datewise & keyword search bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[180px_180px_1fr] gap-3 px-4 py-3.5 border-b border-[#cfd8dc] bg-[#f8fafb]">
              <label className="block text-[14px] text-[#5d6e77]">
                From date
                <input
                  type="date"
                  value={txFromDate}
                  onChange={(e) => setTxFromDate(e.target.value)}
                  className="w-full mt-1 p-2.5 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[15px]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                To date
                <input
                  type="date"
                  value={txToDate}
                  onChange={(e) => setTxToDate(e.target.value)}
                  className="w-full mt-1 p-2.5 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[15px]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Search receipt, product, location, clerk, or EMA member
                <input
                  type="search"
                  value={txSearchQuery}
                  onChange={(e) => setTxSearchQuery(e.target.value)}
                  placeholder="e.g. #1001, Cola, Store front, or RF-0001"
                  className="w-full mt-1 p-2.5 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[15px]"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-6 px-4 py-3.5 border-b border-[#cfd8dc]">
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Transactions</span>
                <b className="text-[22px] font-mono tabular-nums">{historySummary.count}</b>
              </div>
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Net items</span>
                <b className="text-[22px] font-mono tabular-nums">
                  {historySummary.netUnits}
                </b>
              </div>
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Gross sales</span>
                <b className="text-[22px] font-mono tabular-nums">
                  {money(historySummary.grossTotal)}
                </b>
              </div>
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Refunded</span>
                <b
                  className={`text-[22px] font-mono tabular-nums ${
                    historySummary.refundedTotal > 0 ? 'text-[#b3402a]' : ''
                  }`}
                >
                  {money(historySummary.refundedTotal)}
                </b>
              </div>
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Net sales</span>
                <b className="text-[22px] font-mono tabular-nums text-[#0e7c66]">
                  {money(historySummary.netTotal)}
                </b>
              </div>
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Net tax included</span>
                <b className="text-[22px] font-mono tabular-nums">
                  {money(historySummary.netTax)}
                </b>
              </div>
            </div>

            {filteredSales.length === 0 ? (
              <p className="text-[#5d6e77] py-8 text-center">
                {sales.length === 0
                  ? 'No transactions yet. Completed sales appear here.'
                  : 'No transactions match the selected dates or search.'}
              </p>
            ) : (
              <div>
                {filteredSales.map((t) => {
                  const rInfo = refundInfoBySaleId.get(t.docId);
                  const refundedTotalC = rInfo ? Math.min(cents(t.total), rInfo.refundedTotalC) : 0;
                  const refundedTaxC = rInfo ? Math.min(cents(t.tax), rInfo.refundedTaxC) : 0;
                  const netTotalC = Math.max(0, cents(t.total) - refundedTotalC);
                  const netTaxC = Math.max(0, cents(t.tax) - refundedTaxC);
                  const totalRefundedUnits = rInfo ? rInfo.refundedUnits : 0;
                  const remainingUnits = Math.max(0, t.units - totalRefundedUnits);
                  const isFullyRefunded = remainingUnits === 0;
                  const isPartiallyRefunded =
                    !isFullyRefunded && (totalRefundedUnits > 0 || refundedTotalC > 0);

                  return (
                    <div
                      key={t.docId}
                      className="px-4 py-3.5 border-b border-[#cfd8dc] grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-start"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                          <span className="font-bold font-mono text-[16px]">
                            #{t.receiptNo}
                          </span>
                          <span className="text-[#5d6e77] text-[14px]">
                            {formatAuShortDateTime(t.time)} · {t.units} item
                            {t.units > 1 ? 's' : ''}
                            {t.loc ? ` · ${t.loc}` : ''}
                            {t.clerk ? ` · Clerk ${t.clerk}` : ''}
                            {t.member ? ` · EMA ${t.member}` : ''}
                          </span>
                          {isFullyRefunded && (
                            <span className="text-[13px] font-bold text-[#b3402a]">
                              · Fully refunded
                            </span>
                          )}
                          {isPartiallyRefunded && (
                            <span className="text-[13px] font-bold text-[#b3402a]">
                              · Partially refunded ({money(refundedTotalC / 100)})
                            </span>
                          )}
                        </div>

                        <div className="text-[#5d6e77] flex flex-wrap items-center gap-1.5">
                          {t.lines.map((l, idx) => {
                            const lineRefunded =
                              rInfo?.refundedQtyByPid[l.productId] || 0;
                            return (
                              <span
                                key={`${l.productId}-${idx}`}
                                className="bg-[#dff0ea] text-[#14232b] rounded-md px-2.5 py-0.5 text-[14px] font-semibold"
                              >
                                {l.qty} × {l.name}
                                {lineRefunded > 0 && (
                                  <span className="text-[#b3402a] font-normal">
                                    {' '}
                                    ({lineRefunded} refunded)
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>

                        {rInfo && rInfo.refunds.length > 0 && (
                          <div className="text-[13px] text-[#5d6e77] space-y-0.5 pt-0.5">
                            {rInfo.refunds.map((rf) => (
                              <div key={rf.docId} className="font-mono">
                                Refund {rf.ref} ({formatAuShortDateTime(rf.time)}) ·{' '}
                                <span className="text-[#b3402a] font-semibold">
                                  −{money(rf.total)}
                                </span>{' '}
                                ({rf.units} item{rf.units > 1 ? 's' : ''})
                                {rf.reason ? ` · ${rf.reason}` : ''}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-row md:flex-col items-center md:items-end justify-between gap-2 shrink-0">
                        <div className="text-left md:text-right font-mono tabular-nums">
                          {refundedTotalC > 0 ? (
                            <>
                              <div className="font-bold text-[19px] text-[#14232b]">
                                {money(netTotalC / 100)}
                              </div>
                              <small className="block text-[13px] text-[#5d6e77]">
                                orig {money(t.total)} · net tax {money(netTaxC / 100)}
                              </small>
                            </>
                          ) : (
                            <>
                              <div className="font-bold text-[19px] text-[#14232b]">
                                {money(t.total)}
                              </div>
                              <small className="block text-[13px] text-[#5d6e77]">
                                incl. tax {money(t.tax)}
                              </small>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onViewReceipt(t, false)}
                            className="border border-[#cfd8dc] bg-white hover:bg-slate-50 rounded-lg px-3 py-1.5 text-[14px] font-bold text-[#0e7c66]"
                          >
                            View receipt
                          </button>
                          <button
                            type="button"
                            disabled={isFullyRefunded}
                            onClick={() => openRefundModal(t)}
                            className={`border rounded-lg px-3 py-1.5 text-[14px] font-bold transition-colors ${
                              isFullyRefunded
                                ? 'border-[#cfd8dc] bg-slate-100 text-[#5d6e77] opacity-55 cursor-not-allowed'
                                : 'border-[#b3402a] bg-white text-[#b3402a] hover:bg-[#fdf2f0]'
                            }`}
                          >
                            {isFullyRefunded ? 'Fully refunded' : 'Refund'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Partial / Full Refund Modal */}
      {refundTarget && refundModalData && (
        <div
          className="fixed inset-0 z-40 bg-[#0a1419]/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Refund receipt #${refundTarget.receiptNo}`}
        >
          <div className="bg-white rounded-xl w-full max-w-[540px] max-h-[90vh] flex flex-col border border-[#cfd8dc] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#cfd8dc] flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[20px] font-bold text-[#14232b]">
                  Refund receipt #{refundTarget.receiptNo}
                </h3>
                <p className="text-[14px] text-[#5d6e77]">
                  {formatAuShortDateTime(refundTarget.time)} · {refundTarget.loc}
                </p>
              </div>
              <button
                type="button"
                onClick={handleSetAllRemaining}
                className="border border-[#0e7c66] text-[#0e7c66] hover:bg-[#f0f7f5] rounded-lg px-3 py-1.5 text-[14px] font-bold shrink-0"
              >
                Refund all remaining
              </button>
            </div>

            <div className="flex-1 overflow-auto p-5 space-y-4">
              {refundModalData.alreadyRefundedTotal > 0 && (
                <div className="bg-[#fdf2f0] border border-[#e5c2bb] rounded-lg px-3.5 py-2.5 text-[14px] text-[#b3402a] font-medium">
                  Already refunded: {money(refundModalData.alreadyRefundedTotal)} · Remaining
                  balance: {money(refundModalData.remainingTotal)}
                </div>
              )}

              <div className="space-y-2.5">
                {refundModalData.items.map(
                  ({ line, purchasedQty, refundedQty, remainingQty, selectedQty }) => (
                    <div
                      key={line.productId}
                      className="border border-[#cfd8dc] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-[180px] flex-1">
                        <div className="font-semibold text-[#14232b] text-[16px]">
                          {line.name}
                        </div>
                        <div className="text-[13px] text-[#5d6e77] font-mono tabular-nums">
                          {money(line.price)} each · Purchased {purchasedQty}
                          {refundedQty > 0 ? ` · Refunded ${refundedQty}` : ''} ·{' '}
                          <span className="font-semibold text-[#14232b]">
                            Remaining {remainingQty}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={selectedQty <= 0}
                          onClick={() =>
                            setRefundQtys((prev) => ({
                              ...prev,
                              [line.productId]: Math.max(0, selectedQty - 1),
                            }))
                          }
                          aria-label={`Decrease refund quantity for ${line.name}`}
                          className="w-[34px] h-[34px] border border-[#cfd8dc] bg-white rounded-md font-bold text-[18px] leading-none hover:bg-slate-50 disabled:opacity-40"
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={remainingQty}
                          value={selectedQty}
                          disabled={remainingQty === 0}
                          aria-label={`Refund quantity for ${line.name}`}
                          onChange={(e) => {
                            const parsed = Math.round(Number(e.target.value) || 0);
                            const clamped = Math.max(0, Math.min(remainingQty, parsed));
                            setRefundQtys((prev) => ({
                              ...prev,
                              [line.productId]: clamped,
                            }));
                          }}
                          className="w-[54px] text-center py-1.5 border border-[#cfd8dc] rounded-md font-mono tabular-nums font-bold text-[#14232b]"
                        />
                        <button
                          type="button"
                          disabled={selectedQty >= remainingQty}
                          onClick={() =>
                            setRefundQtys((prev) => ({
                              ...prev,
                              [line.productId]: Math.min(remainingQty, selectedQty + 1),
                            }))
                          }
                          aria-label={`Increase refund quantity for ${line.name}`}
                          className="w-[34px] h-[34px] border border-[#cfd8dc] bg-white rounded-md font-bold text-[18px] leading-none hover:bg-slate-50 disabled:opacity-40"
                        >
                          +
                        </button>
                        <span className="min-w-[82px] text-right font-mono tabular-nums font-bold text-[#14232b]">
                          {money(selectedQty * line.price)}
                        </span>
                      </div>
                    </div>
                  )
                )}
              </div>

              <label className="block text-[14px] text-[#5d6e77]">
                Reason for refund (optional)
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.MAX_REFUND_REASON}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g. Wrong order, damaged item, customer request"
                  className="w-full mt-1 p-2.5 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[15px]"
                />
              </label>

              <div className="border-t border-[#cfd8dc] pt-3 space-y-1 text-[15px]">
                <div className="flex justify-between text-[#5d6e77]">
                  <span>Items to refund</span>
                  <span className="font-mono tabular-nums">
                    {refundModalData.selectedUnits} of{' '}
                    {refundModalData.totalRemainingUnits} remaining
                  </span>
                </div>
                <div className="flex justify-between text-[#5d6e77]">
                  <span>Tax included in refund</span>
                  <span className="font-mono tabular-nums">
                    {money(refundModalData.previewTax)}
                  </span>
                </div>
                <div className="flex justify-between text-[22px] font-bold text-[#b3402a] pt-1">
                  <span>Refund amount</span>
                  <span className="font-mono tabular-nums">
                    {money(refundModalData.previewTotal)}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#cfd8dc] flex gap-2.5 bg-[#f8fafb]">
              <button
                type="button"
                disabled={refundBusy}
                onClick={() => {
                  setRefundTarget(null);
                  setRefundQtys({});
                  setRefundReason('');
                }}
                className="flex-1 border border-[#cfd8dc] bg-white rounded-lg py-3 font-bold text-[16px] hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={refundBusy || refundModalData.selectedUnits === 0}
                onClick={() => void handleConfirmRefund()}
                className="flex-1 border border-[#b3402a] bg-[#b3402a] text-white rounded-lg py-3 font-bold text-[16px] hover:bg-[#963320] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {refundBusy
                  ? 'Processing refund...'
                  : `Confirm refund (${money(refundModalData.previewTotal)})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EMA Member Modal */}
      {showMemberDialog && (
        <div
          className="fixed inset-0 z-40 bg-[#0a1419]/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="EMA member"
        >
          <div className="bg-white rounded-xl w-full max-w-[420px] p-5 border border-[#cfd8dc]">
            <h3 className="text-[20px] font-bold text-[#14232b]">EMA member</h3>
            <p className="text-[#5d6e77] mt-1 mb-3">
              Scan the member card, or type a member number or name. This is optional.
            </p>
            <input
              ref={memberInputRef}
              type="text"
              autoComplete="off"
              maxLength={VALIDATION_LIMITS.MAX_MEMBER}
              value={memberValue}
              onChange={(e) => setMemberValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void finalizeSale(memberValue);
                } else if (e.key === 'Escape') {
                  setShowMemberDialog(false);
                }
              }}
              placeholder="Scan or type EMA member"
              aria-label="EMA member number or name"
              className="w-full p-3.5 text-[20px] border-2 border-[#0e7c66] rounded-lg bg-white text-[#14232b]"
            />
            <div className="flex gap-2 mt-3.5">
              <button
                type="button"
                onClick={() => setShowMemberDialog(false)}
                className="flex-1 border border-[#cfd8dc] bg-white rounded-lg py-3 font-bold text-[17px] hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => finalizeSale('')}
                className="flex-1 border border-[#cfd8dc] bg-white rounded-lg py-3 font-bold text-[17px] hover:bg-slate-50"
              >
                Skip
              </button>
              <button
                type="button"
                onClick={() => finalizeSale(memberValue)}
                className="flex-1 border border-[#0e7c66] bg-[#0e7c66] text-white rounded-lg py-3 font-bold text-[17px] hover:bg-[#0b6654]"
              >
                Complete sale
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
