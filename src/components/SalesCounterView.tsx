import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatAuTime, money } from '../lib/format';
import {
  ABN,
  COMPANY,
  VALIDATION_LIMITS,
  type Clerk,
  type LocationItem,
  type Product,
  type SaleLine,
  type SaleTransaction,
} from '../types/pos';

interface SalesCounterViewProps {
  clerks: Clerk[];
  products: Product[];
  locations: LocationItem[];
  sales: SaleTransaction[];
  activeLocation: LocationItem | null;
  activeClerk: Clerk | null;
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
  onViewReceipt: (sale: SaleTransaction, isNew: boolean) => void;
  onToast: (message: string) => void;
}

export function SalesCounterView({
  clerks,
  products,
  locations,
  sales,
  activeLocation,
  activeClerk,
  onStartShift,
  onChangeLocation,
  onCompleteSale,
  onViewReceipt,
  onToast,
}: SalesCounterViewProps) {
  const [subTab, setSubTab] = useState<'sale' | 'hist'>('sale');
  const [selectedLocId, setSelectedLocId] = useState<string>('');
  const [selectedClerkLoginId, setSelectedClerkLoginId] = useState<string>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('pos-profile-v1') || '{}');
      return saved.clerkId || '';
    } catch {
      return '';
    }
  });
  const [clerkIdInput, setClerkIdInput] = useState('');
  const [clerkIdError, setClerkIdError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);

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

  const handleClerkInputChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 6);
    setClerkIdInput(digits);
    const match = clerks.find((c) => c.loginId === digits);
    setSelectedClerkLoginId(match ? match.loginId : '');
    const miss =
      digits.length >= 5 &&
      !match &&
      !clerks.some((c) => c.loginId.startsWith(digits));
    setClerkIdError(
      miss
        ? 'No clerk found with that login ID. Check the ID or choose from the list.'
        : null
    );
  };

  const canStartShift = Boolean(
    selectedLocId &&
      selectedClerkLoginId &&
      locations.some((l) => String(l.locationId) === selectedLocId) &&
      clerks.some((c) => c.loginId === selectedClerkLoginId)
  );

  const handleStartClick = () => {
    const locObj = locations.find((l) => String(l.locationId) === selectedLocId);
    const clerkObj = clerks.find((c) => c.loginId === selectedClerkLoginId);
    if (!locObj || !clerkObj) return;
    try {
      localStorage.setItem(
        'pos-profile-v1',
        JSON.stringify({ clerkId: clerkObj.loginId })
      );
    } catch {
      // ignore storage errors
    }
    onStartShift(locObj, clerkObj);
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
    if (busy || !activeLocation || !activeClerk || cartEntries.length === 0) return;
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
        clerk: `${activeClerk.name} (${activeClerk.loginId})`,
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

  // Summary across sales
  const historySummary = useMemo(() => {
    const units = sales.reduce((a, t) => a + t.units, 0);
    const value = sales.reduce((a, t) => a + t.total, 0);
    const tax = sales.reduce((a, t) => a + t.tax, 0);
    return { count: sales.length, units, value, tax };
  }, [sales]);

  if (!activeLocation || !activeClerk) {
    return (
      <div className="max-w-[460px] mx-auto my-12 px-5">
        <section className="bg-white border border-[#cfd8dc] rounded-[10px] p-5.5 space-y-3">
          <div>
            <h2 className="text-[22px] font-bold text-[#14232b]">Start sales</h2>
            <p className="text-[#5d6e77] text-[16px] mt-1">
              Choose the location and enter who is serving. Sales can start once both are
              filled in. Receipts are issued for {COMPANY}, ABN {ABN}.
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

          <label className="block text-[14px] text-[#5d6e77]">
            Clerk
            <select
              value={selectedClerkLoginId}
              onChange={(e) => {
                setSelectedClerkLoginId(e.target.value);
                setClerkIdInput('');
                setClerkIdError(null);
              }}
              className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px]"
            >
              <option value="">Select a clerk</option>
              {clerks.map((c) => (
                <option key={c.docId} value={c.loginId}>
                  {c.name} ({c.loginId})
                </option>
              ))}
            </select>
          </label>

          <label className="block text-[14px] text-[#5d6e77]">
            Or enter clerk login ID
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              autoComplete="off"
              placeholder="5 or 6 digit ID"
              value={clerkIdInput}
              onChange={(e) => handleClerkInputChange(e.target.value)}
              className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px]"
            />
          </label>

          {clerkIdError && <div className="text-[#b3402a] text-[15px]">{clerkIdError}</div>}

          {(locations.length === 0 || clerks.length === 0) && (
            <div className="text-[#b3402a] text-[15px]">
              Add at least one location and one clerk in the masters first.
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
            {activeLocation.name} · Clerk: {activeClerk.name} ({activeClerk.loginId})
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
        /* Today's transactions */
        <div className="max-w-[1280px] mx-auto px-5 py-4">
          <section className="bg-white border border-[#cfd8dc] rounded-[10px] overflow-hidden">
            <h2 className="px-4 py-3.5 text-[18px] font-bold border-b border-[#cfd8dc]">
              Today’s transactions
            </h2>
            <div className="flex flex-wrap gap-6 px-4 py-3.5 border-b border-[#cfd8dc]">
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Transactions</span>
                <b className="text-[24px] font-mono tabular-nums">{historySummary.count}</b>
              </div>
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Products sold</span>
                <b className="text-[24px] font-mono tabular-nums">{historySummary.units}</b>
              </div>
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Sales value</span>
                <b className="text-[24px] font-mono tabular-nums">
                  {money(historySummary.value)}
                </b>
              </div>
              <div>
                <span className="block text-[#5d6e77] text-[14px]">Tax included</span>
                <b className="text-[24px] font-mono tabular-nums">
                  {money(historySummary.tax)}
                </b>
              </div>
            </div>

            {sales.length === 0 ? (
              <p className="text-[#5d6e77] py-7 text-center">
                No transactions yet. Completed sales appear here.
              </p>
            ) : (
              <div>
                {[...sales].reverse().map((t) => (
                  <div
                    key={t.docId}
                    className="px-4 py-3 border-b border-[#cfd8dc] grid grid-cols-[auto_1fr_auto] gap-x-3.5 gap-y-1 items-baseline"
                  >
                    <span className="font-bold font-mono">#{t.receiptNo}</span>
                    <span className="text-[#5d6e77] text-[14px]">
                      {formatAuTime(t.time)} · {t.units} item{t.units > 1 ? 's' : ''}
                      {t.loc ? ` · ${t.loc}` : ''}
                      {t.member ? ` · EMA ${t.member}` : ''}
                    </span>
                    <span className="font-bold text-[19px] row-span-2 col-start-3 text-right font-mono tabular-nums">
                      {money(t.total)}
                      <small className="block text-[13px] font-medium text-[#5d6e77]">
                        incl. tax {money(t.tax)}
                      </small>
                    </span>
                    <div className="col-start-2 text-[#5d6e77] flex flex-wrap items-center gap-1.5">
                      {t.lines.map((l, idx) => (
                        <span
                          key={`${l.productId}-${idx}`}
                          className="bg-[#dff0ea] text-[#14232b] rounded-full px-2.5 py-0.5 text-[14px] font-semibold"
                        >
                          {l.qty} × {l.name}
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={() => onViewReceipt(t, false)}
                        className="text-[#0e7c66] font-bold underline px-1.5 py-0.5 text-[15px]"
                      >
                        View receipt
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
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
