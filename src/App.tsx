import React, { useEffect, useMemo, useState } from 'react';
import { LogOut } from 'lucide-react';
import { MastersView } from './components/MastersView';
import { ReceiptModal } from './components/ReceiptModal';
import { ReportsView } from './components/ReportsView';
import { SalesCounterView } from './components/SalesCounterView';
import { StockTransferView } from './components/StockTransferView';
import { useFirebase } from './context/FirebaseContext';
import { money } from './lib/format';
import {
  completeSaleTransaction,
  createClerk,
  createLocation,
  createProduct,
  deleteClerk,
  deleteLocation,
  deleteProduct,
  ensureStoreCounter,
  formatFirebaseError,
  seedSampleMasters,
  subscribeClerks,
  subscribeLocations,
  subscribeProducts,
  subscribeSales,
  subscribeStoreCounter,
  subscribeTransfers,
  submitStockTransfer,
  updateClerk,
  updateLocation,
  updateProduct,
} from './services/posService';
import {
  ABN,
  COMPANY,
  type ActiveRoute,
  type Clerk,
  type LocationItem,
  type Product,
  type SaleTransaction,
  type StockTransfer,
  type StoreCounter,
} from './types/pos';

export default function App() {
  const { user, authReady, authError, signInWithGoogle, signOutUser } = useFirebase();
  const uid = user?.uid ?? null;

  const [route, setRoute] = useState<ActiveRoute>('clerks');
  const [counter, setCounter] = useState<StoreCounter | null>(null);
  const [clerks, setClerks] = useState<Clerk[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [sales, setSales] = useState<SaleTransaction[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [dbReady, setDbReady] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [activeLocId, setActiveLocId] = useState<number | null>(null);
  const [activeClerkLoginId, setActiveClerkLoginId] = useState<string | null>(null);

  const [receiptState, setReceiptState] = useState<{
    sale: SaleTransaction;
    isNew: boolean;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
  };

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2400);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    if (!authReady || !uid) {
      setCounter(null);
      setClerks([]);
      setProducts([]);
      setLocations([]);
      setSales([]);
      setTransfers([]);
      setDbReady(false);
      return;
    }

    let cancelled = false;
    setSyncError(null);

    ensureStoreCounter(uid)
      .then((c) => {
        if (!cancelled) {
          setCounter(c);
          setDbReady(true);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSyncError(formatFirebaseError(err, 'Unable to initialize database counters.'));
        }
      });

    const unsubCounter = subscribeStoreCounter(
      uid,
      (c) => {
        if (!cancelled) {
          setCounter(c);
          setDbReady(true);
        }
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubClerks = subscribeClerks(
      uid,
      (list) => {
        if (!cancelled) setClerks(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubProducts = subscribeProducts(
      uid,
      (list) => {
        if (!cancelled) setProducts(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubLocations = subscribeLocations(
      uid,
      (list) => {
        if (!cancelled) setLocations(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubSales = subscribeSales(
      uid,
      (list) => {
        if (!cancelled) setSales(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubTransfers = subscribeTransfers(
      uid,
      (list) => {
        if (!cancelled) setTransfers(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );

    return () => {
      cancelled = true;
      unsubCounter();
      unsubClerks();
      unsubProducts();
      unsubLocations();
      unsubSales();
      unsubTransfers();
    };
  }, [authReady, uid]);

  const activeLocation = useMemo(
    () => locations.find((l) => l.locationId === activeLocId) ?? null,
    [locations, activeLocId]
  );

  const activeClerk = useMemo(
    () => clerks.find((c) => c.loginId === activeClerkLoginId) ?? null,
    [clerks, activeClerkLoginId]
  );

  const salesTotalValue = useMemo(
    () => sales.reduce((acc, s) => acc + s.total, 0),
    [sales]
  );

  if (!authReady) {
    return (
      <div className="fixed inset-0 grid place-items-center bg-[#e8edef] text-[#14232b] text-[18px]">
        Connecting to shared data…
      </div>
    );
  }

  if (!user || !uid) {
    return (
      <div className="min-h-screen bg-[#e8edef] flex flex-col items-center justify-center p-5">
        <div className="max-w-[460px] w-full bg-white border border-[#cfd8dc] rounded-[10px] p-6 space-y-4">
          <div>
            <h1 className="text-[24px] font-bold text-[#14232b]">
              Stock &amp; Sales Manager
            </h1>
            <p className="text-[#5d6e77] text-[16px] mt-1">
              {COMPANY} · ABN {ABN}
            </p>
          </div>
          <p className="text-[#14232b] text-[16px]">
            Manage Clerks, Products, and Locations masters, run tax-inclusive AU$ POS
            counter sales with 80mm PDF receipts and EMA member tracking, submit
            inter-location stock transfers, and export Excel reports.
          </p>
          {authError && <p className="text-[#b3402a] text-[15px]">{authError}</p>}
          <button
            type="button"
            onClick={signInWithGoogle}
            className="w-full py-3.5 px-4 rounded-lg font-bold text-[18px] bg-[#0e7c66] text-white hover:bg-[#0b6654] transition-colors"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  const isPosMode = route === 'sales' || route === 'stock-transfer';

  return (
    <div className="min-h-screen bg-[#e8edef] text-[#14232b]">
      {/* Prominent POS Bar */}
      <div
        id="posbar"
        className="bg-[#0b5d41] px-5 py-3 flex justify-center gap-4 no-print"
      >
        <button
          type="button"
          aria-selected={route === 'sales'}
          onClick={() => setRoute('sales')}
          className={`text-[22px] sm:text-[24px] font-bold py-3.5 px-6 sm:px-12 min-h-[60px] flex-1 max-w-[380px] rounded-xl cursor-pointer transition-all ${
            route === 'sales'
              ? 'bg-[#ffd84d] text-[#3b2f00] ring-4 ring-white/50'
              : 'bg-white text-[#0b5d41] hover:bg-slate-50'
          }`}
        >
          Point of Sale
        </button>
        <button
          type="button"
          aria-selected={route === 'stock-transfer'}
          onClick={() => setRoute('stock-transfer')}
          className={`text-[22px] sm:text-[24px] font-bold py-3.5 px-6 sm:px-12 min-h-[60px] flex-1 max-w-[380px] rounded-xl cursor-pointer transition-all ${
            route === 'stock-transfer'
              ? 'bg-[#ffd84d] text-[#3b2f00] ring-4 ring-white/50'
              : 'bg-white text-[#0b5d41] hover:bg-slate-50'
          }`}
        >
          Stock Transfer
        </button>
      </div>

      {/* Masters & Reports Navigation Bar */}
      <nav
        aria-label="Modules"
        className="flex items-center gap-2.5 px-5 py-3 bg-white border-b border-[#cfd8dc] flex-wrap no-print"
      >
        <span className="text-[#5d6e77] text-[15px]">Masters</span>
        <div className="flex gap-1.5 flex-wrap">
          {(
            [
              { id: 'clerks', label: 'Clerks' },
              { id: 'products', label: 'Products' },
              { id: 'locations', label: 'Locations' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-selected={route === item.id}
              onClick={() => setRoute(item.id)}
              className={`border px-4 py-2 rounded-lg font-semibold text-[16px] transition-colors ${
                route === item.id
                  ? 'bg-[#14232b] text-[#e8edef] border-[#14232b]'
                  : 'border-[#cfd8dc] bg-transparent hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <span className="text-[#5d6e77] text-[15px] ml-2">Reports</span>
        <div className="flex gap-1.5 flex-wrap">
          {(
            [
              { id: 'transfer-report', label: 'Transfer report' },
              { id: 'sales-report', label: 'Sales report' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-selected={route === item.id}
              onClick={() => setRoute(item.id)}
              className={`border px-4 py-2 rounded-lg font-semibold text-[16px] transition-colors ${
                route === item.id
                  ? 'bg-[#14232b] text-[#e8edef] border-[#14232b]'
                  : 'border-[#cfd8dc] bg-transparent hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2 text-[14px] text-[#5d6e77]">
          <span className="hidden sm:inline truncate max-w-[180px]">
            {user.displayName || user.email}
          </span>
          <button
            type="button"
            onClick={signOutUser}
            aria-label="Sign out"
            title="Sign out"
            className="p-2 border border-[#cfd8dc] rounded-lg hover:bg-slate-50 text-[#14232b]"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </nav>

      {/* Shared DB Live Status Note */}
      <div className="max-w-[1100px] mx-auto px-5 pt-2 text-[15px] text-[#5d6e77] no-print">
        {syncError ? (
          <span className="text-[#b3402a] font-medium">{syncError}</span>
        ) : dbReady ? (
          'Connected to the shared database: changes sync live across sessions signed in to your account.'
        ) : (
          'Connecting to the shared database…'
        )}
      </div>

      {/* Store Operations Header (POS Mode Only) */}
      {isPosMode && (
        <header className="flex items-center gap-4 px-5 py-3 bg-white border-b border-[#cfd8dc] mt-2 flex-wrap no-print">
          <h1 className="text-[22px] font-bold m-0">Store operations</h1>
          <span className="text-[#5d6e77] text-[15px] font-mono tabular-nums">
            {sales.length} sales · {money(salesTotalValue)}
          </span>
          <div className="flex gap-1.5 ml-auto" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={route === 'sales'}
              onClick={() => setRoute('sales')}
              className={`border px-4 py-2 rounded-lg font-semibold text-[16px] transition-colors ${
                route === 'sales'
                  ? 'bg-[#14232b] text-[#e8edef] border-[#14232b]'
                  : 'border-[#cfd8dc] bg-transparent hover:bg-slate-50'
              }`}
            >
              Sales counter
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={route === 'stock-transfer'}
              onClick={() => setRoute('stock-transfer')}
              className={`border px-4 py-2 rounded-lg font-semibold text-[16px] transition-colors ${
                route === 'stock-transfer'
                  ? 'bg-[#14232b] text-[#e8edef] border-[#14232b]'
                  : 'border-[#cfd8dc] bg-transparent hover:bg-slate-50'
              }`}
            >
              Stock transfer
            </button>
          </div>
        </header>
      )}

      {/* Active Route View */}
      <main className="no-print">
        {(route === 'clerks' || route === 'products' || route === 'locations') && (
          <MastersView
            kind={route}
            clerks={clerks}
            products={products}
            locations={locations}
            counter={counter}
            onCreateClerk={(inp) => createClerk(uid, inp)}
            onUpdateClerk={updateClerk}
            onDeleteClerk={deleteClerk}
            onCreateProduct={(inp, base) => createProduct(uid, inp, base)}
            onUpdateProduct={updateProduct}
            onDeleteProduct={deleteProduct}
            onCreateLocation={(inp, base) => createLocation(uid, inp, base)}
            onUpdateLocation={updateLocation}
            onDeleteLocation={deleteLocation}
            onSeedSampleMasters={(options) =>
              seedSampleMasters(
                uid,
                Math.max(
                  1,
                  ...products.map((p) => (Number.isFinite(p.productId) ? p.productId + 1 : 1))
                ),
                Math.max(
                  1,
                  ...locations.map((l) => (Number.isFinite(l.locationId) ? l.locationId + 1 : 1))
                ),
                options
              )
            }
          />
        )}

        {route === 'sales' && (
          <SalesCounterView
            clerks={clerks}
            products={products}
            locations={locations}
            sales={sales}
            activeLocation={activeLocation}
            activeClerk={activeClerk}
            onStartShift={(locObj, clerkObj) => {
              setActiveLocId(locObj.locationId);
              setActiveClerkLoginId(clerkObj.loginId);
            }}
            onChangeLocation={() => setActiveLocId(null)}
            onCompleteSale={(inp) =>
              completeSaleTransaction(uid, {
                ...inp,
                fallbackNextReceiptNo: Math.max(
                  1001,
                  ...sales.map((s) => s.receiptNo + 1)
                ),
              })
            }
            onViewReceipt={(sale, isNew) => setReceiptState({ sale, isNew })}
            onToast={showToast}
          />
        )}

        {route === 'stock-transfer' && (
          <StockTransferView
            products={products}
            locations={locations}
            transfers={transfers}
            onSubmitTransfer={(inp) =>
              submitStockTransfer(uid, {
                ...inp,
                fallbackNextXferNo: Math.max(
                  1,
                  ...transfers.map(
                    (t) => (Number(String(t.ref).replace(/\D/g, '')) || 0) + 1
                  )
                ),
              })
            }
            onToast={showToast}
          />
        )}

        {(route === 'sales-report' || route === 'transfer-report') && (
          <ReportsView
            kind={route}
            products={products}
            locations={locations}
            sales={sales}
            transfers={transfers}
            onToast={showToast}
          />
        )}
      </main>

      {/* Thermal Receipt Modal */}
      {receiptState && (
        <ReceiptModal
          sale={receiptState.sale}
          isNew={receiptState.isNew}
          onClose={() => setReceiptState(null)}
        />
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed left-1/2 bottom-5 -translate-x-1/2 bg-[#14232b] text-[#e8edef] px-5 py-3 rounded-full font-semibold shadow-lg z-50 no-print"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
