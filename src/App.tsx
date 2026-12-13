import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Printer } from 'lucide-react';
import { MastersView } from './components/MastersView';
import { PrinterConfigModal } from './components/PrinterConfigModal';
import { ReceiptModal } from './components/ReceiptModal';
import { ReportsView } from './components/ReportsView';
import { SalesCounterView } from './components/SalesCounterView';
import { StockTransferView } from './components/StockTransferView';
import { money } from './lib/format';
import {
  connectBluetoothPrinter,
  connectSerialPrinter,
  disconnectThermalPrinter,
  getPrinterStatus,
  loadPrinterSettings,
  printReceiptThermal,
  printTestThermal,
  savePrinterSettings,
  subscribePrinterStatus,
  tryReconnectAuthorizedPrinter,
  type PrinterSettings,
  type PrinterStatus,
} from './services/thermalPrinterService';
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
  subscribeRefunds,
  subscribeSales,
  subscribeStoreCounter,
  subscribeTransfers,
  submitRefundTransaction,
  submitStockTransfer,
  updateClerk,
  updateLocation,
  updateProduct,
} from './services/posService';
import {
  ABN,
  COMPANY,
  VALIDATION_LIMITS,
  type ActiveRoute,
  type Clerk,
  type LocationItem,
  type Product,
  type RefundTransaction,
  type SaleTransaction,
  type StockTransfer,
  type StoreCounter,
} from './types/pos';

const CLERK_SESSION_KEY = 'pos-clerk-session-v1';

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>('clerks');
  const [counter, setCounter] = useState<StoreCounter | null>(null);
  const [clerks, setClerks] = useState<Clerk[]>([]);
  const [clerksLoaded, setClerksLoaded] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [sales, setSales] = useState<SaleTransaction[]>([]);
  const [refunds, setRefunds] = useState<RefundTransaction[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [dbReady, setDbReady] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Clerk Login Gate state
  const [loggedInClerkId, setLoggedInClerkId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(CLERK_SESSION_KEY) || null;
    } catch {
      return null;
    }
  });
  const [gateLoginInput, setGateLoginInput] = useState('');
  const [gateError, setGateError] = useState<string | null>(null);

  // First-time setup (only when shared database has 0 clerks)
  const [setupLoginId, setSetupLoginId] = useState('');
  const [setupClerkName, setSetupClerkName] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);

  const [activeLocId, setActiveLocId] = useState<number | null>(null);
  const pendingClerkRenameRef = useRef<{ docId: string; from: string; to: string } | null>(null);

  const [receiptState, setReceiptState] = useState<{
    sale: SaleTransaction;
    isNew: boolean;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Thermal printer state & settings (available to both Admin and Cashier)
  const [printerStatus, setPrinterStatus] = useState<PrinterStatus>(() =>
    getPrinterStatus()
  );
  const [printerSettings, setPrinterSettings] = useState<PrinterSettings>(() =>
    loadPrinterSettings()
  );
  const [showPrinterConfig, setShowPrinterConfig] = useState(false);

  useEffect(() => {
    const unsub = subscribePrinterStatus(setPrinterStatus);
    void tryReconnectAuthorizedPrinter();
    return unsub;
  }, []);

  const handleUpdatePrinterSettings = (next: PrinterSettings) => {
    setPrinterSettings(next);
    savePrinterSettings(next);
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
  };

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2400);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    let cancelled = false;
    setSyncError(null);

    ensureStoreCounter()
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
      (list) => {
        if (!cancelled) {
          setClerks(list);
          setClerksLoaded(true);
          setDbReady(true);
        }
      },
      (msg) => {
        if (!cancelled) {
          setSyncError(msg);
          setClerksLoaded(true);
        }
      }
    );
    const unsubProducts = subscribeProducts(
      (list) => {
        if (!cancelled) setProducts(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubLocations = subscribeLocations(
      (list) => {
        if (!cancelled) setLocations(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubSales = subscribeSales(
      (list) => {
        if (!cancelled) setSales(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubRefunds = subscribeRefunds(
      (list) => {
        if (!cancelled) setRefunds(list);
      },
      (msg) => {
        if (!cancelled) setSyncError(msg);
      }
    );
    const unsubTransfers = subscribeTransfers(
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
      unsubRefunds();
      unsubTransfers();
    };
  }, []);

  const loggedInClerk = useMemo(() => {
    if (!loggedInClerkId) return null;
    return clerks.find((c) => c.loginId === loggedInClerkId) ?? null;
  }, [clerks, loggedInClerkId]);

  const isAdmin = loggedInClerk?.role === 'Admin';

  // Keep Cashiers off the Admin-only Clerks management route
  useEffect(() => {
    if (loggedInClerk && loggedInClerk.role !== 'Admin' && route === 'clerks') {
      setRoute('sales');
    }
  }, [loggedInClerk, route]);

  // Clear saved clerk session if clerk was deleted from Masters
  useEffect(() => {
    const rename = pendingClerkRenameRef.current;
    if (rename && clerks.some((c) => c.loginId === rename.to)) {
      pendingClerkRenameRef.current = null;
      return;
    }
    if (rename && clerks.some((c) => c.docId === rename.docId && c.loginId === rename.from)) {
      return;
    }
    if (clerksLoaded && loggedInClerkId && !loggedInClerk) {
      setLoggedInClerkId(null);
      setActiveLocId(null);
      try {
        localStorage.removeItem(CLERK_SESSION_KEY);
      } catch {
        // ignore storage errors
      }
    }
  }, [clerksLoaded, clerks, loggedInClerkId, loggedInClerk]);

  const activeLocation = useMemo(
    () => locations.find((l) => l.locationId === activeLocId) ?? null,
    [locations, activeLocId]
  );

  const salesTotalValue = useMemo(() => {
    const gross = sales.reduce((acc, s) => acc + s.total, 0);
    const refunded = refunds.reduce((acc, r) => acc + r.total, 0);
    return Math.max(0, gross - refunded);
  }, [sales, refunds]);

  const handleClerkGateLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    const code = gateLoginInput.trim();
    if (!VALIDATION_LIMITS.CLERK_ID_PATTERN.test(code)) {
      setGateError('Enter a valid 5 or 6 digit clerk login ID.');
      return;
    }
    const found = clerks.find((c) => c.loginId === code);
    if (!found) {
      setGateError(
        'No clerk found with that login ID. Check your ID or ask an administrator to add you in Clerks.'
      );
      return;
    }
    setLoggedInClerkId(found.loginId);
    if (found.role !== 'Admin') {
      setRoute('sales');
    }
    setGateLoginInput('');
    try {
      localStorage.setItem(CLERK_SESSION_KEY, found.loginId);
    } catch {
      // ignore storage errors
    }
  };

  const handleFirstClerkSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    const id = setupLoginId.trim();
    const name = setupClerkName.trim();
    if (!VALIDATION_LIMITS.CLERK_ID_PATTERN.test(id)) {
      setGateError('Login ID must be 5 or 6 digits.');
      return;
    }
    if (!name) {
      setGateError('Enter the clerk name.');
      return;
    }
    setSetupBusy(true);
    try {
      await createClerk({ loginId: id, name, role: 'Admin' });
      setLoggedInClerkId(id);
      try {
        localStorage.setItem(CLERK_SESSION_KEY, id);
      } catch {
        // ignore storage errors
      }
      setSetupLoginId('');
      setSetupClerkName('');
    } catch (err) {
      setGateError(formatFirebaseError(err, 'Unable to create clerk.'));
    } finally {
      setSetupBusy(false);
    }
  };

  const handleSeedInitialWorkspace = async () => {
    setGateError(null);
    setSetupBusy(true);
    try {
      await seedSampleMasters(1, 1, {
        seedClerks: true,
        seedProducts: products.length === 0,
        seedLocations: locations.length === 0,
      });
      setLoggedInClerkId('13885');
      try {
        localStorage.setItem(CLERK_SESSION_KEY, '13885');
      } catch {
        // ignore storage errors
      }
    } catch (err) {
      setGateError(formatFirebaseError(err, 'Unable to load sample clerks.'));
    } finally {
      setSetupBusy(false);
    }
  };

  const handleSwitchClerk = () => {
    setLoggedInClerkId(null);
    setActiveLocId(null);
    setGateLoginInput('');
    setGateError(null);
    try {
      localStorage.removeItem(CLERK_SESSION_KEY);
    } catch {
      // ignore storage errors
    }
  };

  if (!clerksLoaded) {
    return (
      <div className="fixed inset-0 grid place-items-center bg-[#e8edef] text-[#14232b] text-[18px]">
        Connecting to shared database…
      </div>
    );
  }

  if (!loggedInClerk) {
    return (
      <div className="min-h-screen bg-[#e8edef] flex flex-col items-center justify-center p-5">
        <div className="max-w-[460px] w-full bg-white border border-[#cfd8dc] rounded-[10px] p-6 space-y-4">
          <div>
            <h1 className="text-[24px] font-bold text-[#14232b]">
              POS Sales &amp; Stock Transfer
            </h1>
            <p className="text-[#5d6e77] text-[16px] mt-1">
              {COMPANY} · ABN {ABN}
            </p>
          </div>

          {syncError && (
            <p className="text-[#b3402a] text-[15px] font-medium">{syncError}</p>
          )}

          {clerks.length > 0 ? (
            <form onSubmit={handleClerkGateLogin} className="space-y-3">
              <p className="text-[#14232b] text-[16px]">
                Enter your clerk login ID to access the shared POS terminal. All sales,
                stock transfers, and updates sync live across every connected browser.
              </p>
              <label className="block text-[14px] text-[#5d6e77]">
                Clerk login ID
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="off"
                  autoFocus
                  placeholder="5 or 6 digit ID"
                  value={gateLoginInput}
                  onChange={(e) => {
                    setGateLoginInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setGateError(null);
                  }}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[18px] font-mono tracking-wider focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              {gateError && <p className="text-[#b3402a] text-[15px]">{gateError}</p>}
              <button
                type="submit"
                className="w-full py-3.5 px-4 rounded-lg font-bold text-[18px] bg-[#0e7c66] text-white hover:bg-[#0b6654] transition-colors"
              >
                Login
              </button>
            </form>
          ) : (
            <form onSubmit={handleFirstClerkSetup} className="space-y-3">
              <p className="text-[#14232b] text-[16px]">
                No clerks exist in the shared database yet. Create your first Admin clerk login ID
                below, or load sample clerks and products to get started.
              </p>
              <label className="block text-[14px] text-[#5d6e77]">
                Login ID (5 or 6 digits)
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="off"
                  placeholder="e.g. 13885"
                  value={setupLoginId}
                  onChange={(e) => {
                    setSetupLoginId(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setGateError(null);
                  }}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] font-mono focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Clerk name
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.MAX_CLERK_NAME}
                  placeholder="e.g. Ankur"
                  value={setupClerkName}
                  onChange={(e) => {
                    setSetupClerkName(e.target.value);
                    setGateError(null);
                  }}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              {gateError && <p className="text-[#b3402a] text-[15px]">{gateError}</p>}
              <button
                type="submit"
                disabled={setupBusy}
                className="w-full py-3.5 px-4 rounded-lg font-bold text-[18px] bg-[#0e7c66] text-white hover:bg-[#0b6654] disabled:opacity-50 transition-colors"
              >
                {setupBusy ? 'Creating clerk...' : 'Create clerk & enter'}
              </button>
              <button
                type="button"
                disabled={setupBusy}
                onClick={handleSeedInitialWorkspace}
                className="w-full py-2.5 px-4 rounded-lg font-semibold text-[16px] border border-[#cfd8dc] bg-white text-[#0e7c66] hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                Load sample clerks &amp; products
              </button>
            </form>
          )}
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
              ...(isAdmin ? [{ id: 'clerks' as const, label: 'Clerks' }] : []),
              { id: 'products' as const, label: 'Products' },
              { id: 'locations' as const, label: 'Locations' },
            ]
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

        <div className="ml-auto flex items-center gap-2 text-[14px] text-[#5d6e77] flex-wrap">
          <button
            type="button"
            onClick={() => setShowPrinterConfig(true)}
            title="Configure Bluetooth thermal receipt printer"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg font-semibold transition-colors ${
              printerStatus.connected
                ? 'border-[#0e7c66] bg-[#f0f7f5] text-[#0e7c66] hover:bg-[#e1f1ec]'
                : 'border-[#cfd8dc] bg-white text-[#14232b] hover:bg-slate-50'
            }`}
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>
              {printerStatus.connected ? printerStatus.name : 'Printer config'}
            </span>
          </button>
          <span className="truncate max-w-[240px] font-medium text-[#14232b]">
            {loggedInClerk.name} ({loggedInClerk.loginId} · {loggedInClerk.role})
          </span>
          <button
            type="button"
            onClick={handleSwitchClerk}
            aria-label="Switch clerk"
            title="Switch clerk"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#cfd8dc] rounded-lg hover:bg-slate-50 text-[#14232b] font-semibold"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Switch clerk</span>
          </button>
        </div>
      </nav>

      {/* Shared DB Live Status Note */}
      <div className="max-w-[1100px] mx-auto px-5 pt-2 text-[15px] text-[#5d6e77] no-print">
        {syncError ? (
          <span className="text-[#b3402a] font-medium">{syncError}</span>
        ) : dbReady ? (
          'Connected to the shared database: changes sync live for everyone using this page.'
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
        {((route === 'clerks' && isAdmin) ||
          route === 'products' ||
          route === 'locations') && (
          <MastersView
            kind={route}
            isAdmin={isAdmin}
            clerks={clerks}
            products={products}
            locations={locations}
            counter={counter}
            onCreateClerk={(inp) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return createClerk(inp);
            }}
            onUpdateClerk={async (docId, inp) => {
              if (!isAdmin) throw new Error('Admin role required.');
              const prevClerk = clerks.find((c) => c.docId === docId);
              const nextId = inp.loginId.trim();
              const isSelfRename =
                Boolean(prevClerk) &&
                loggedInClerkId === prevClerk!.loginId &&
                nextId !== prevClerk!.loginId;
              if (isSelfRename && prevClerk) {
                pendingClerkRenameRef.current = {
                  docId,
                  from: prevClerk.loginId,
                  to: nextId,
                };
              }
              try {
                await updateClerk(docId, inp);
                if (isSelfRename) {
                  setLoggedInClerkId(nextId);
                  try {
                    localStorage.setItem(CLERK_SESSION_KEY, nextId);
                  } catch {
                    // ignore storage errors
                  }
                }
              } catch (err) {
                if (isSelfRename) pendingClerkRenameRef.current = null;
                throw err;
              }
            }}
            onDeleteClerk={(docId) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return deleteClerk(docId);
            }}
            onCreateProduct={(inp, base) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return createProduct(inp, base);
            }}
            onUpdateProduct={(docId, inp) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return updateProduct(docId, inp);
            }}
            onDeleteProduct={(docId) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return deleteProduct(docId);
            }}
            onCreateLocation={(inp, base) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return createLocation(inp, base);
            }}
            onUpdateLocation={(docId, inp) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return updateLocation(docId, inp);
            }}
            onDeleteLocation={(docId) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return deleteLocation(docId);
            }}
            onSeedSampleMasters={(options) => {
              if (!isAdmin) return Promise.reject(new Error('Admin role required.'));
              return seedSampleMasters(
                Math.max(
                  1,
                  ...products.map((p) => (Number.isFinite(p.productId) ? p.productId + 1 : 1))
                ),
                Math.max(
                  1,
                  ...locations.map((l) => (Number.isFinite(l.locationId) ? l.locationId + 1 : 1))
                ),
                options
              );
            }}
          />
        )}

        {route === 'sales' && (
          <SalesCounterView
            products={products}
            locations={locations}
            sales={sales}
            refunds={refunds}
            activeLocation={activeLocation}
            activeClerk={loggedInClerk}
            signedInClerk={loggedInClerk}
            onStartShift={(locObj) => {
              setActiveLocId(locObj.locationId);
            }}
            onChangeLocation={() => setActiveLocId(null)}
            onCompleteSale={async (inp) => {
              const completed = await completeSaleTransaction({
                ...inp,
                fallbackNextReceiptNo: Math.max(
                  1001,
                  ...sales.map((s) => (Number.isFinite(s.receiptNo) ? s.receiptNo + 1 : 1001))
                ),
              });
              if (printerStatus.connected && printerSettings.autoPrintOnSale) {
                printReceiptThermal(completed, refunds)
                  .then(() =>
                    showToast(
                      `Receipt #${completed.receiptNo} printed on ${printerStatus.name}.`
                    )
                  )
                  .catch((err) =>
                    showToast(
                      err instanceof Error
                        ? `Sale saved, but printer failed: ${err.message}`
                        : 'Sale saved, but thermal printing failed.'
                    )
                  );
              }
              return completed;
            }}
            onSubmitRefund={(inp) =>
              submitRefundTransaction({
                ...inp,
                fallbackNextRefundNo: Math.max(
                  1,
                  ...refunds.map((r) => (Number.isFinite(r.refundNo) ? r.refundNo + 1 : 1))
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
              submitStockTransfer({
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
            readOnly={!isAdmin}
            products={products}
            locations={locations}
            sales={sales}
            refunds={refunds}
            transfers={transfers}
            onToast={showToast}
          />
        )}
      </main>

      {/* Thermal Receipt Modal */}
      {receiptState && (
        <ReceiptModal
          sale={receiptState.sale}
          refunds={refunds}
          printerStatus={printerStatus}
          onPrintThermal={() =>
            printReceiptThermal(receiptState.sale, refunds)
          }
          onOpenPrinterConfig={() => setShowPrinterConfig(true)}
          isNew={receiptState.isNew}
          onClose={() => setReceiptState(null)}
        />
      )}

      {/* Bluetooth Thermal Printer Config Modal (Admin & Cashier) */}
      {showPrinterConfig && (
        <PrinterConfigModal
          status={printerStatus}
          settings={printerSettings}
          onUpdateSettings={handleUpdatePrinterSettings}
          onConnectBluetooth={async () => {
            const connected = await connectBluetoothPrinter();
            setPrinterSettings(loadPrinterSettings());
            showToast(`Connected to ${connected.name}.`);
          }}
          onConnectSerial={async (baudRate) => {
            const connected = await connectSerialPrinter(baudRate);
            setPrinterSettings(loadPrinterSettings());
            showToast(`Connected to ${connected.name}.`);
          }}
          onDisconnect={async () => {
            await disconnectThermalPrinter();
            showToast('Thermal printer disconnected.');
          }}
          onTestPrint={() => printTestThermal()}
          onClose={() => setShowPrinterConfig(false)}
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
