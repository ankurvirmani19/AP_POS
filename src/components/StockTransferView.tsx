import React, { useEffect, useMemo, useState } from 'react';
import { formatTransferTime } from '../lib/format';
import {
  VALIDATION_LIMITS,
  type LocationItem,
  type Product,
  type StockTransfer,
  type TransferLine,
} from '../types/pos';

interface StockTransferViewProps {
  products: Product[];
  locations: LocationItem[];
  transfers: StockTransfer[];
  onSubmitTransfer: (input: {
    from: string;
    fromId: number;
    to: string;
    toId: number;
    lines: TransferLine[];
    units: number;
  }) => Promise<StockTransfer>;
  onToast: (message: string) => void;
}

export function StockTransferView({
  products,
  locations,
  transfers,
  onSubmitTransfer,
  onToast,
}: StockTransferViewProps) {
  const [fromLocId, setFromLocId] = useState<string>('');
  const [toLocId, setToLocId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [linesMap, setLinesMap] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);

  // Sync default source/destination selections when locations load
  useEffect(() => {
    if (locations.length === 0) {
      setFromLocId('');
      setToLocId('');
      return;
    }
    if (!locations.some((l) => String(l.locationId) === fromLocId)) {
      setFromLocId(String(locations[0].locationId));
    }
    if (!locations.some((l) => String(l.locationId) === toLocId)) {
      setToLocId(
        String(locations.length > 1 ? locations[1].locationId : locations[0].locationId)
      );
    }
  }, [locations, fromLocId, toLocId]);

  // Prune deleted products
  useEffect(() => {
    setLinesMap((prev) => {
      const next: Record<number, number> = {};
      let changed = false;
      for (const k of Object.keys(prev)) {
        const pid = Number(k);
        if (products.some((p) => p.productId === pid)) {
          next[pid] = prev[pid];
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [products]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) => p.name.toLowerCase().includes(q) || p.plu.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [products, searchQuery]);

  const lineEntries = useMemo(() => {
    return Object.keys(linesMap)
      .map((idStr) => {
        const pid = Number(idStr);
        const prod = products.find((p) => p.productId === pid);
        if (!prod) return null;
        return { product: prod, qty: linesMap[pid] };
      })
      .filter((x): x is { product: Product; qty: number } => Boolean(x));
  }, [linesMap, products]);

  const sameLoc = Boolean(fromLocId && toLocId && fromLocId === toLocId);
  const badQty = lineEntries.some((x) => !(x.qty > 0));
  const totalUnits = lineEntries.reduce((a, x) => a + (x.qty || 0), 0);

  const summaryText =
    locations.length < 2
      ? 'Add at least two locations in Masters to transfer stock.'
      : sameLoc
        ? 'Source and destination must be different.'
        : lineEntries.length === 0
          ? 'No products added yet.'
          : badQty
            ? 'Enter a quantity for every product.'
            : `${lineEntries.length} product${lineEntries.length > 1 ? 's' : ''}, ${totalUnits} units to transfer`;

  const canSubmit =
    locations.length >= 2 &&
    !sameLoc &&
    lineEntries.length > 0 &&
    !badQty &&
    !busy;

  const handleAddProduct = (pid: number) => {
    setLinesMap((prev) => ({
      ...prev,
      [pid]: (prev[pid] || 0) + 1,
    }));
  };

  const handleQtyChange = (pid: number, raw: string) => {
    const v = Math.floor(Number(raw));
    setLinesMap((prev) => ({
      ...prev,
      [pid]: Number.isFinite(v) && v > 0 ? v : 0,
    }));
  };

  const handleRemoveLine = (pid: number) => {
    setLinesMap((prev) => {
      const copy = { ...prev };
      delete copy[pid];
      return copy;
    });
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    const fromObj = locations.find((l) => String(l.locationId) === fromLocId);
    const toObj = locations.find((l) => String(l.locationId) === toLocId);
    if (!fromObj || !toObj || fromObj.locationId === toObj.locationId) return;

    setBusy(true);
    try {
      const lines: TransferLine[] = lineEntries
        .slice(0, VALIDATION_LIMITS.MAX_LINE_ITEMS)
        .map(({ product, qty }) => ({
          productId: product.productId,
          name: product.name,
          plu: product.plu,
          qty,
        }));
      const tr = await onSubmitTransfer({
        from: fromObj.name,
        fromId: fromObj.locationId,
        to: toObj.name,
        toId: toObj.locationId,
        lines,
        units: totalUnits,
      });
      setLinesMap({});
      onToast(
        `Transfer ${tr.ref} submitted: ${tr.units} unit${tr.units > 1 ? 's' : ''} from ${tr.from} to ${tr.to}`
      );
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : 'Couldn’t get a transfer number. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-5 py-4 grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-4 items-start">
      {/* New Stock Transfer */}
      <section className="bg-white border border-[#cfd8dc] rounded-[10px] overflow-hidden">
        <h2 className="px-4 py-3.5 text-[18px] font-bold border-b border-[#cfd8dc]">
          New stock transfer
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 px-4 pt-3.5">
          <label className="block text-[14px] text-[#5d6e77]">
            Source location
            <select
              value={fromLocId}
              onChange={(e) => setFromLocId(e.target.value)}
              className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px]"
            >
              {locations.map((l) => (
                <option key={l.docId} value={String(l.locationId)}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[14px] text-[#5d6e77]">
            Destination location
            <select
              value={toLocId}
              onChange={(e) => setToLocId(e.target.value)}
              className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px]"
            >
              {locations.map((l) => (
                <option key={l.docId} value={String(l.locationId)}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="px-4 pt-3.5">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products to transfer"
            aria-label="Search products to transfer"
            className="w-full p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] mb-2 focus:outline-2 focus:outline-[#0e7c66]"
          />
        </div>

        <div className="px-4 pb-2 grid gap-1.5 max-h-[220px] overflow-auto">
          {!searchQuery.trim() ? (
            <p className="text-[#5d6e77] py-2 text-center">
              Type a product name to find it.
            </p>
          ) : searchResults.length === 0 ? (
            <p className="text-[#5d6e77] py-2 text-center">
              No products match that search.
            </p>
          ) : (
            searchResults.map((p) => (
              <button
                key={p.docId}
                type="button"
                onClick={() => handleAddProduct(p.productId)}
                className="flex justify-between items-center border border-[#cfd8dc] bg-white hover:border-[#0e7c66] rounded-lg px-3 py-2.5 text-left transition-colors"
              >
                <span className="font-medium text-[#14232b]">{p.name}</span>
                <b className="text-[#0e7c66]">Add</b>
              </button>
            ))
          )}
        </div>

        <div>
          {lineEntries.map(({ product, qty }) => (
            <div
              key={product.productId}
              className="grid grid-cols-[1fr_auto_auto] gap-2.5 items-center px-4 py-2.5 border-t border-[#cfd8dc]"
            >
              <span className="font-medium text-[#14232b]">{product.name}</span>
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={qty || ''}
                onChange={(e) => handleQtyChange(product.productId, e.target.value)}
                aria-label={`Quantity of ${product.name}`}
                className="w-[84px] p-2 border border-[#cfd8dc] rounded-md bg-white text-[#14232b] text-center font-mono tabular-nums"
              />
              <button
                type="button"
                onClick={() => handleRemoveLine(product.productId)}
                aria-label={`Remove ${product.name}`}
                className="w-[34px] h-[34px] border border-[#cfd8dc] bg-white rounded-md font-bold text-[18px] leading-none hover:bg-slate-50"
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-3.5 border-t border-[#cfd8dc]">
          <span className="flex-1 text-[#5d6e77] min-w-[180px]">{summaryText}</span>
          <button
            type="button"
            onClick={() => setLinesMap({})}
            className="border border-[#cfd8dc] bg-white rounded-lg px-4 py-3 font-bold text-[17px] hover:bg-slate-50"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="border border-[#0e7c66] bg-[#0e7c66] text-white rounded-lg px-5 py-3 font-bold text-[17px] hover:bg-[#0b6654] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy ? 'Submitting...' : 'Submit transfer'}
          </button>
        </div>
      </section>

      {/* Recent Transfers */}
      <section className="bg-white border border-[#cfd8dc] rounded-[10px] overflow-hidden">
        <h2 className="px-4 py-3.5 text-[18px] font-bold border-b border-[#cfd8dc]">
          Recent transfers
        </h2>
        {transfers.length === 0 ? (
          <p className="text-[#5d6e77] py-7 text-center px-4">
            No transfers yet. Submitted transfers appear here.
          </p>
        ) : (
          <div>
            {[...transfers].reverse().map((t) => (
              <div
                key={t.docId}
                className="px-4 py-3 border-b border-[#cfd8dc] grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1 items-baseline"
              >
                <span className="font-bold font-mono">{t.ref}</span>
                <span className="text-[#5d6e77] text-[14px]">
                  {formatTransferTime(t.time)} · {t.units} unit{t.units > 1 ? 's' : ''}
                  <br />
                  {t.from} to {t.to}
                </span>
                <div className="col-start-2 flex flex-wrap gap-1.5 pt-0.5">
                  {t.lines.map((l, idx) => (
                    <span
                      key={`${l.productId}-${idx}`}
                      className="bg-[#dff0ea] text-[#14232b] rounded-full px-2.5 py-0.5 text-[14px] font-semibold"
                    >
                      {l.qty} × {l.name}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
