import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  VALIDATION_LIMITS,
  type Clerk,
  type LocationItem,
  type Product,
  type SaleLine,
  type SaleTransaction,
  type StockTransfer,
  type StoreCounter,
  type TransferLine,
} from '../types/pos';

function clampString(val: string | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function safePositiveInt(val: unknown, fallback = 1): number {
  const n = Math.round(Number(val));
  return Number.isFinite(n) && n >= 1 ? n : fallback;
}

function safeNonNegNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function formatFirebaseError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === 'string') {
      return `Database ${parsed.operationType || 'operation'} failed (${parsed.path || 'unknown'}): ${parsed.error}`;
    }
  } catch {
    // not JSON
  }
  return raw || fallback;
}

const COUNTER_ALLOWED_KEYS = [
  'ownerId',
  'nextPid',
  'nextLid',
  'nextSaleNo',
  'nextXferNo',
  'seededDemo',
  'createdAt',
  'updatedAt',
];

function isValidCounterDocData(
  data: Record<string, unknown> | undefined,
  uid: string
): boolean {
  if (!data) return false;
  const keys = Object.keys(data);
  if (
    !COUNTER_ALLOWED_KEYS.every((k) => keys.includes(k)) ||
    !keys.every((k) => COUNTER_ALLOWED_KEYS.includes(k))
  ) {
    return false;
  }
  return (
    data.ownerId === uid &&
    typeof data.nextPid === 'number' &&
    Number.isInteger(data.nextPid) &&
    data.nextPid >= 1 &&
    typeof data.nextLid === 'number' &&
    Number.isInteger(data.nextLid) &&
    data.nextLid >= 1 &&
    typeof data.nextSaleNo === 'number' &&
    Number.isInteger(data.nextSaleNo) &&
    data.nextSaleNo >= 1 &&
    typeof data.nextXferNo === 'number' &&
    Number.isInteger(data.nextXferNo) &&
    data.nextXferNo >= 1 &&
    typeof data.seededDemo === 'boolean' &&
    data.createdAt != null &&
    data.updatedAt != null
  );
}

export async function ensureStoreCounter(uid: string): Promise<StoreCounter> {
  const path = `storeCounters/${uid}`;
  const ref = doc(db, 'storeCounters', uid);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const existingData = snap.exists()
        ? (snap.data() as Record<string, unknown>)
        : undefined;

      if (snap.exists() && isValidCounterDocData(existingData, uid)) {
        return {
          ownerId: String(existingData!.ownerId),
          nextPid: safePositiveInt(existingData!.nextPid, 1),
          nextLid: safePositiveInt(existingData!.nextLid, 1),
          nextSaleNo: safePositiveInt(existingData!.nextSaleNo, 1001),
          nextXferNo: safePositiveInt(existingData!.nextXferNo, 1),
          seededDemo: Boolean(existingData!.seededDemo),
        };
      }

      const nextPid = safePositiveInt(existingData?.nextPid, 1);
      const nextLid = safePositiveInt(existingData?.nextLid, 1);
      const nextSaleNo = safePositiveInt(existingData?.nextSaleNo, 1001);
      const nextXferNo = safePositiveInt(existingData?.nextXferNo, 1);
      const seededDemo = Boolean(existingData?.seededDemo);

      tx.set(ref, {
        ownerId: uid,
        nextPid,
        nextLid,
        nextSaleNo,
        nextXferNo,
        seededDemo,
        createdAt: existingData?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return {
        ownerId: uid,
        nextPid,
        nextLid,
        nextSaleNo,
        nextXferNo,
        seededDemo,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeStoreCounter(
  uid: string,
  onData: (counter: StoreCounter) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = `storeCounters/${uid}`;
  return onSnapshot(
    doc(db, 'storeCounters', uid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onData({
        ownerId: String(d.ownerId ?? uid),
        nextPid: safePositiveInt(d.nextPid, 1),
        nextLid: safePositiveInt(d.nextLid, 1),
        nextSaleNo: safePositiveInt(d.nextSaleNo, 1001),
        nextXferNo: safePositiveInt(d.nextXferNo, 1),
        seededDemo: Boolean(d.seededDemo),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        if (onError) onError(formatFirebaseError(err, 'Unable to read store counters.'));
      }
    }
  );
}

export function subscribeClerks(
  uid: string,
  onData: (clerks: Clerk[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'clerks';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? uid),
            loginId: String(data.loginId ?? ''),
            name: String(data.name ?? ''),
          };
        })
        .sort((a, b) => a.loginId.localeCompare(b.loginId));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(formatFirebaseError(err, 'Unable to sync clerks.'));
      }
    }
  );
}

export function subscribeProducts(
  uid: string,
  onData: (products: Product[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'products';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d, idx) => {
          const data = d.data();
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? uid),
            productId: safePositiveInt(data.productId, idx + 1),
            plu: String(data.plu ?? data.sku ?? idx + 1001),
            name: String(data.name ?? ''),
            desc: String(data.desc ?? ''),
            cost: data.cost == null ? null : safeNonNegNumber(data.cost, 0),
            price: safeNonNegNumber(data.price, 0),
            tax: Math.min(100, safeNonNegNumber(data.tax, 10)),
          };
        })
        .sort((a, b) => a.productId - b.productId);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(formatFirebaseError(err, 'Unable to sync products.'));
      }
    }
  );
}

export function subscribeLocations(
  uid: string,
  onData: (locations: LocationItem[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'locations';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d, idx) => {
          const data = d.data();
          const locId = safePositiveInt(data.locationId, idx + 1);
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? uid),
            locationId: locId,
            name: String(data.name ?? ''),
            taskLocId: String(data.taskLocId ?? `TL${locId}`),
            venueName: String(data.venueName ?? ''),
            venueId: String(data.venueId ?? ''),
            costCenter: String(data.costCenter ?? ''),
            serviceType: String(data.serviceType ?? ''),
          };
        })
        .sort((a, b) => a.locationId - b.locationId);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(formatFirebaseError(err, 'Unable to sync locations.'));
      }
    }
  );
}

export function subscribeSales(
  uid: string,
  onData: (sales: SaleTransaction[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'sales';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SaleTransaction[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const rawLines = Array.isArray(data.lines) ? data.lines : [];
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? uid),
            receiptNo: safePositiveInt(data.receiptNo, 1001),
            time: safePositiveInt(data.time, Date.now()),
            lines: rawLines.map((l) => ({
              productId: safePositiveInt(l.productId, 1),
              name: String(l.name ?? ''),
              plu: String(l.plu ?? ''),
              price: safeNonNegNumber(l.price, 0),
              taxRate: safeNonNegNumber(l.taxRate, 0.1),
              qty: safePositiveInt(l.qty, 1),
            })),
            units: safePositiveInt(data.units, 1),
            total: safeNonNegNumber(data.total, 0),
            tax: safeNonNegNumber(data.tax, 0),
            loc: String(data.loc ?? ''),
            locId: safePositiveInt(data.locId, 1),
            clerk: String(data.clerk ?? ''),
            member: String(data.member ?? ''),
          };
        })
        .sort((a, b) => a.receiptNo - b.receiptNo);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(formatFirebaseError(err, 'Unable to sync sales.'));
      }
    }
  );
}

export function subscribeTransfers(
  uid: string,
  onData: (transfers: StockTransfer[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'transfers';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: StockTransfer[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const rawLines = Array.isArray(data.lines) ? data.lines : [];
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? uid),
            ref: String(data.ref ?? ''),
            time: safePositiveInt(data.time, Date.now()),
            from: String(data.from ?? ''),
            fromId: safePositiveInt(data.fromId, 1),
            to: String(data.to ?? ''),
            toId: safePositiveInt(data.toId, 1),
            lines: rawLines.map((l) => ({
              productId: safePositiveInt(l.productId, 1),
              name: String(l.name ?? ''),
              plu: String(l.plu ?? ''),
              qty: safePositiveInt(l.qty, 1),
            })),
            units: safePositiveInt(data.units, 1),
          };
        })
        .sort((a, b) => a.time - b.time);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(formatFirebaseError(err, 'Unable to sync transfers.'));
      }
    }
  );
}

// --- Clerks CRUD ---
export async function createClerk(
  uid: string,
  input: { loginId: string; name: string }
): Promise<void> {
  const ref = doc(collection(db, 'clerks'));
  try {
    await setDoc(ref, {
      ownerId: uid,
      loginId: input.loginId.trim(),
      name: clampString(input.name, VALIDATION_LIMITS.MAX_CLERK_NAME),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `clerks/${ref.id}`);
  }
}

export async function updateClerk(
  docId: string,
  input: { loginId: string; name: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'clerks', docId), {
      loginId: input.loginId.trim(),
      name: clampString(input.name, VALIDATION_LIMITS.MAX_CLERK_NAME),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `clerks/${docId}`);
  }
}

export async function deleteClerk(docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'clerks', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `clerks/${docId}`);
  }
}

// --- Products CRUD ---
export interface ProductFormPayload {
  plu: string;
  name: string;
  desc: string;
  cost: number | null;
  price: number;
  tax: number;
}

export async function createProduct(
  uid: string,
  input: ProductFormPayload,
  fallbackBaseId: number
): Promise<void> {
  const prodRef = doc(collection(db, 'products'));
  const counterRef = doc(db, 'storeCounters', uid);
  try {
    await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextPid, 1);
      const safeFallback = safePositiveInt(fallbackBaseId, 1);
      const assignedId = Math.max(currentNext, safeFallback);

      if (counterSnap.exists() && isValidCounterDocData(d, uid)) {
        tx.update(counterRef, {
          nextPid: assignedId + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: uid,
          nextPid: assignedId + 1,
          nextLid: safePositiveInt(d?.nextLid, 1),
          nextSaleNo: safePositiveInt(d?.nextSaleNo, 1001),
          nextXferNo: safePositiveInt(d?.nextXferNo, 1),
          seededDemo: Boolean(d?.seededDemo),
          createdAt: d?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(prodRef, {
        ownerId: uid,
        productId: assignedId,
        plu: clampString(input.plu, VALIDATION_LIMITS.MAX_PLU),
        name: clampString(input.name, VALIDATION_LIMITS.MAX_PRODUCT_NAME),
        desc: clampString(input.desc, VALIDATION_LIMITS.MAX_PRODUCT_DESC),
        cost:
          input.cost == null
            ? null
            : Math.min(VALIDATION_LIMITS.MAX_PRICE, safeNonNegNumber(input.cost, 0)),
        price: Math.min(VALIDATION_LIMITS.MAX_PRICE, safeNonNegNumber(input.price, 0)),
        tax: Math.min(100, safeNonNegNumber(input.tax, 10)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `products/${prodRef.id}`);
  }
}

export async function updateProduct(
  docId: string,
  input: ProductFormPayload
): Promise<void> {
  try {
    await updateDoc(doc(db, 'products', docId), {
      plu: clampString(input.plu, VALIDATION_LIMITS.MAX_PLU),
      name: clampString(input.name, VALIDATION_LIMITS.MAX_PRODUCT_NAME),
      desc: clampString(input.desc, VALIDATION_LIMITS.MAX_PRODUCT_DESC),
      cost:
        input.cost == null
          ? null
          : Math.min(VALIDATION_LIMITS.MAX_PRICE, safeNonNegNumber(input.cost, 0)),
      price: Math.min(VALIDATION_LIMITS.MAX_PRICE, safeNonNegNumber(input.price, 0)),
      tax: Math.min(100, safeNonNegNumber(input.tax, 10)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${docId}`);
  }
}

export async function deleteProduct(docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'products', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${docId}`);
  }
}

// --- Locations CRUD ---
export interface LocationFormPayload {
  name: string;
  taskLocId: string;
  venueName: string;
  venueId: string;
  costCenter: string;
  serviceType: string;
}

export async function createLocation(
  uid: string,
  input: LocationFormPayload,
  fallbackBaseId: number
): Promise<void> {
  const locRef = doc(collection(db, 'locations'));
  const counterRef = doc(db, 'storeCounters', uid);
  try {
    await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextLid, 1);
      const safeFallback = safePositiveInt(fallbackBaseId, 1);
      const assignedId = Math.max(currentNext, safeFallback);

      if (counterSnap.exists() && isValidCounterDocData(d, uid)) {
        tx.update(counterRef, {
          nextLid: assignedId + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: uid,
          nextPid: safePositiveInt(d?.nextPid, 1),
          nextLid: assignedId + 1,
          nextSaleNo: safePositiveInt(d?.nextSaleNo, 1001),
          nextXferNo: safePositiveInt(d?.nextXferNo, 1),
          seededDemo: Boolean(d?.seededDemo),
          createdAt: d?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(locRef, {
        ownerId: uid,
        locationId: assignedId,
        name: clampString(input.name, VALIDATION_LIMITS.MAX_LOCATION_NAME),
        taskLocId: clampString(input.taskLocId, VALIDATION_LIMITS.MAX_TASK_LOC_ID),
        venueName: clampString(input.venueName, VALIDATION_LIMITS.MAX_VENUE_NAME),
        venueId: clampString(input.venueId, VALIDATION_LIMITS.MAX_VENUE_ID),
        costCenter: clampString(input.costCenter, VALIDATION_LIMITS.MAX_COST_CENTER),
        serviceType: clampString(input.serviceType, VALIDATION_LIMITS.MAX_SERVICE_TYPE),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `locations/${locRef.id}`);
  }
}

export async function updateLocation(
  docId: string,
  input: LocationFormPayload
): Promise<void> {
  try {
    await updateDoc(doc(db, 'locations', docId), {
      name: clampString(input.name, VALIDATION_LIMITS.MAX_LOCATION_NAME),
      taskLocId: clampString(input.taskLocId, VALIDATION_LIMITS.MAX_TASK_LOC_ID),
      venueName: clampString(input.venueName, VALIDATION_LIMITS.MAX_VENUE_NAME),
      venueId: clampString(input.venueId, VALIDATION_LIMITS.MAX_VENUE_ID),
      costCenter: clampString(input.costCenter, VALIDATION_LIMITS.MAX_COST_CENTER),
      serviceType: clampString(input.serviceType, VALIDATION_LIMITS.MAX_SERVICE_TYPE),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `locations/${docId}`);
  }
}

export async function deleteLocation(docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'locations', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `locations/${docId}`);
  }
}

// --- Sales & Stock Transfers ---
export async function completeSaleTransaction(
  uid: string,
  input: {
    lines: SaleLine[];
    units: number;
    total: number;
    tax: number;
    loc: string;
    locId: number;
    clerk: string;
    member: string;
    fallbackNextReceiptNo: number;
  }
): Promise<SaleTransaction> {
  const saleRef = doc(collection(db, 'sales'));
  const counterRef = doc(db, 'storeCounters', uid);
  const now = Date.now();

  try {
    const receiptNo = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextSaleNo, 1001);
      const assignedNo = Math.max(currentNext, safePositiveInt(input.fallbackNextReceiptNo, 1001));

      if (counterSnap.exists() && isValidCounterDocData(d, uid)) {
        tx.update(counterRef, {
          nextSaleNo: assignedNo + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: uid,
          nextPid: safePositiveInt(d?.nextPid, 1),
          nextLid: safePositiveInt(d?.nextLid, 1),
          nextSaleNo: assignedNo + 1,
          nextXferNo: safePositiveInt(d?.nextXferNo, 1),
          seededDemo: Boolean(d?.seededDemo),
          createdAt: d?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(saleRef, {
        ownerId: uid,
        receiptNo: assignedNo,
        time: now,
        lines: input.lines.slice(0, VALIDATION_LIMITS.MAX_LINE_ITEMS),
        units: safePositiveInt(input.units, 1),
        total: safeNonNegNumber(input.total, 0),
        tax: safeNonNegNumber(input.tax, 0),
        loc: clampString(input.loc, VALIDATION_LIMITS.MAX_LOCATION_NAME),
        locId: safePositiveInt(input.locId, 1),
        clerk: clampString(input.clerk, 100),
        member: clampString(input.member, VALIDATION_LIMITS.MAX_MEMBER),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return assignedNo;
    });

    return {
      docId: saleRef.id,
      ownerId: uid,
      receiptNo,
      time: now,
      lines: input.lines.slice(0, VALIDATION_LIMITS.MAX_LINE_ITEMS),
      units: safePositiveInt(input.units, 1),
      total: safeNonNegNumber(input.total, 0),
      tax: safeNonNegNumber(input.tax, 0),
      loc: clampString(input.loc, VALIDATION_LIMITS.MAX_LOCATION_NAME),
      locId: safePositiveInt(input.locId, 1),
      clerk: clampString(input.clerk, 100),
      member: clampString(input.member, VALIDATION_LIMITS.MAX_MEMBER),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sales/${saleRef.id}`);
  }
}

export async function submitStockTransfer(
  uid: string,
  input: {
    from: string;
    fromId: number;
    to: string;
    toId: number;
    lines: TransferLine[];
    units: number;
    fallbackNextXferNo: number;
  }
): Promise<StockTransfer> {
  const xferRef = doc(collection(db, 'transfers'));
  const counterRef = doc(db, 'storeCounters', uid);
  const now = Date.now();

  try {
    const refStr = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextXferNo, 1);
      const assignedNo = Math.max(currentNext, safePositiveInt(input.fallbackNextXferNo, 1));
      const refCode = `ST-${String(assignedNo).padStart(4, '0')}`;

      if (counterSnap.exists() && isValidCounterDocData(d, uid)) {
        tx.update(counterRef, {
          nextXferNo: assignedNo + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: uid,
          nextPid: safePositiveInt(d?.nextPid, 1),
          nextLid: safePositiveInt(d?.nextLid, 1),
          nextSaleNo: safePositiveInt(d?.nextSaleNo, 1001),
          nextXferNo: assignedNo + 1,
          seededDemo: Boolean(d?.seededDemo),
          createdAt: d?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(xferRef, {
        ownerId: uid,
        ref: refCode,
        time: now,
        from: clampString(input.from, VALIDATION_LIMITS.MAX_LOCATION_NAME),
        fromId: safePositiveInt(input.fromId, 1),
        to: clampString(input.to, VALIDATION_LIMITS.MAX_LOCATION_NAME),
        toId: safePositiveInt(input.toId, 1),
        lines: input.lines.slice(0, VALIDATION_LIMITS.MAX_LINE_ITEMS),
        units: safePositiveInt(input.units, 1),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return refCode;
    });

    return {
      docId: xferRef.id,
      ownerId: uid,
      ref: refStr,
      time: now,
      from: clampString(input.from, VALIDATION_LIMITS.MAX_LOCATION_NAME),
      fromId: safePositiveInt(input.fromId, 1),
      to: clampString(input.to, VALIDATION_LIMITS.MAX_LOCATION_NAME),
      toId: safePositiveInt(input.toId, 1),
      lines: input.lines.slice(0, VALIDATION_LIMITS.MAX_LINE_ITEMS),
      units: safePositiveInt(input.units, 1),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `transfers/${xferRef.id}`);
  }
}

export async function seedSampleMasters(
  uid: string,
  currentPidBase: number,
  currentLidBase: number,
  options: { seedClerks: boolean; seedProducts: boolean; seedLocations: boolean } = {
    seedClerks: true,
    seedProducts: true,
    seedLocations: true,
  }
): Promise<void> {
  const counterRef = doc(db, 'storeCounters', uid);
  try {
    const snap = await getDoc(counterRef);
    const existingData = snap.exists()
      ? (snap.data() as Record<string, unknown>)
      : undefined;

    const batch = writeBatch(db);
    let pid = Math.max(
      safePositiveInt(existingData?.nextPid, 1),
      safePositiveInt(currentPidBase, 1)
    );
    let lid = Math.max(
      safePositiveInt(existingData?.nextLid, 1),
      safePositiveInt(currentLidBase, 1)
    );

    if (options.seedClerks) {
      const sampleClerks = [
        { loginId: '13885', name: 'Ankur' },
        { loginId: '10234', name: 'Aisha Rahman' },
      ];
      sampleClerks.forEach((c) => {
        batch.set(doc(collection(db, 'clerks')), {
          ownerId: uid,
          loginId: c.loginId,
          name: c.name,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }

    if (options.seedLocations) {
      const sampleLocations = [
        { name: 'Main warehouse', taskLocId: `TL${lid}` },
        { name: 'Store front', taskLocId: `TL${lid + 1}` },
        { name: 'Back store room', taskLocId: `TL${lid + 2}` },
      ];
      sampleLocations.forEach((l) => {
        batch.set(doc(collection(db, 'locations')), {
          ownerId: uid,
          locationId: lid++,
          name: l.name,
          taskLocId: l.taskLocId,
          venueName: '',
          venueId: '',
          costCenter: '',
          serviceType: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }

    if (options.seedProducts) {
      const sampleProducts = [
        { plu: '1001', name: 'Bottled water 600 ml', price: 2.5 },
        { plu: '1002', name: 'Cola 375 ml can', price: 3.0 },
        { plu: '1003', name: 'Orange juice 1 L', price: 5.5 },
        { plu: '1004', name: 'Instant coffee 100 g', price: 8.9 },
        { plu: '1005', name: 'Potato chips 150 g', price: 4.0 },
      ];
      sampleProducts.forEach((p) => {
        batch.set(doc(collection(db, 'products')), {
          ownerId: uid,
          productId: pid++,
          plu: p.plu,
          name: p.name,
          desc: '',
          cost: null,
          price: p.price,
          tax: 10,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }

    if (snap.exists() && isValidCounterDocData(existingData, uid)) {
      batch.update(counterRef, {
        nextPid: pid,
        nextLid: lid,
        seededDemo: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(counterRef, {
        ownerId: uid,
        nextPid: pid,
        nextLid: lid,
        nextSaleNo: safePositiveInt(existingData?.nextSaleNo, 1001),
        nextXferNo: safePositiveInt(existingData?.nextXferNo, 1),
        seededDemo: true,
        createdAt: existingData?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `storeCounters/${uid}`);
  }
}
