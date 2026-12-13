import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  VALIDATION_LIMITS,
  type Clerk,
  type ClerkRole,
  type LocationItem,
  type Product,
  type RefundTransaction,
  type SaleLine,
  type SaleTransaction,
  type StockTransfer,
  type StoreCounter,
  type TransferLine,
} from '../types/pos';

function normalizeClerkRole(raw: unknown): ClerkRole {
  return raw === 'Cashier' ? 'Cashier' : 'Admin';
}

export const SHARED_STORE_ID = 'shared-store';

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

const COUNTER_REQUIRED_KEYS = [
  'ownerId',
  'nextPid',
  'nextLid',
  'nextSaleNo',
  'nextXferNo',
  'seededDemo',
  'createdAt',
  'updatedAt',
];

const COUNTER_ALLOWED_KEYS = [...COUNTER_REQUIRED_KEYS, 'nextRefundNo'];

function isValidCounterDocData(
  data: Record<string, unknown> | undefined
): boolean {
  if (!data) return false;
  const keys = Object.keys(data);
  if (
    !COUNTER_REQUIRED_KEYS.every((k) => keys.includes(k)) ||
    !keys.every((k) => COUNTER_ALLOWED_KEYS.includes(k))
  ) {
    return false;
  }
  const hasValidRefundNo =
    !('nextRefundNo' in data) ||
    (typeof data.nextRefundNo === 'number' &&
      Number.isInteger(data.nextRefundNo) &&
      data.nextRefundNo >= 1);

  return (
    data.ownerId === SHARED_STORE_ID &&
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
    hasValidRefundNo &&
    typeof data.seededDemo === 'boolean' &&
    data.createdAt != null &&
    data.updatedAt != null
  );
}

export async function ensureStoreCounter(): Promise<StoreCounter> {
  const path = `storeCounters/${SHARED_STORE_ID}`;
  const ref = doc(db, 'storeCounters', SHARED_STORE_ID);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const existingData = snap.exists()
        ? (snap.data() as Record<string, unknown>)
        : undefined;

      if (snap.exists() && isValidCounterDocData(existingData)) {
        return {
          ownerId: SHARED_STORE_ID,
          nextPid: safePositiveInt(existingData!.nextPid, 1),
          nextLid: safePositiveInt(existingData!.nextLid, 1),
          nextSaleNo: safePositiveInt(existingData!.nextSaleNo, 1001),
          nextXferNo: safePositiveInt(existingData!.nextXferNo, 1),
          nextRefundNo: safePositiveInt(existingData!.nextRefundNo, 1),
          seededDemo: Boolean(existingData!.seededDemo),
        };
      }

      const nextPid = safePositiveInt(existingData?.nextPid, 1);
      const nextLid = safePositiveInt(existingData?.nextLid, 1);
      const nextSaleNo = safePositiveInt(existingData?.nextSaleNo, 1001);
      const nextXferNo = safePositiveInt(existingData?.nextXferNo, 1);
      const nextRefundNo = safePositiveInt(existingData?.nextRefundNo, 1);
      const seededDemo = Boolean(existingData?.seededDemo);

      tx.set(ref, {
        ownerId: SHARED_STORE_ID,
        nextPid,
        nextLid,
        nextSaleNo,
        nextXferNo,
        nextRefundNo,
        seededDemo,
        createdAt: existingData?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return {
        ownerId: SHARED_STORE_ID,
        nextPid,
        nextLid,
        nextSaleNo,
        nextXferNo,
        nextRefundNo,
        seededDemo,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeStoreCounter(
  onData: (counter: StoreCounter) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = `storeCounters/${SHARED_STORE_ID}`;
  return onSnapshot(
    doc(db, 'storeCounters', SHARED_STORE_ID),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onData({
        ownerId: String(d.ownerId ?? SHARED_STORE_ID),
        nextPid: safePositiveInt(d.nextPid, 1),
        nextLid: safePositiveInt(d.nextLid, 1),
        nextSaleNo: safePositiveInt(d.nextSaleNo, 1001),
        nextXferNo: safePositiveInt(d.nextXferNo, 1),
        nextRefundNo: safePositiveInt(d.nextRefundNo, 1),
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
  onData: (clerks: Clerk[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'clerks';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? SHARED_STORE_ID),
            loginId: String(data.loginId ?? ''),
            name: String(data.name ?? ''),
            role: normalizeClerkRole(data.role),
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
  onData: (products: Product[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'products';
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d, idx) => {
          const data = d.data();
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? SHARED_STORE_ID),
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
  onData: (locations: LocationItem[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'locations';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d, idx) => {
          const data = d.data();
          const locId = safePositiveInt(data.locationId, idx + 1);
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? SHARED_STORE_ID),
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
  onData: (sales: SaleTransaction[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'sales';
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SaleTransaction[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const rawLines = Array.isArray(data.lines) ? data.lines : [];
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? SHARED_STORE_ID),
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
  onData: (transfers: StockTransfer[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'transfers';
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: StockTransfer[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const rawLines = Array.isArray(data.lines) ? data.lines : [];
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? SHARED_STORE_ID),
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

export function subscribeRefunds(
  onData: (refunds: RefundTransaction[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'refunds';
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: RefundTransaction[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const rawLines = Array.isArray(data.lines) ? data.lines : [];
          return {
            docId: d.id,
            ownerId: String(data.ownerId ?? SHARED_STORE_ID),
            refundNo: safePositiveInt(data.refundNo, 1),
            ref: String(data.ref ?? ''),
            saleDocId: String(data.saleDocId ?? ''),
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
            reason: String(data.reason ?? ''),
          };
        })
        .sort((a, b) => a.refundNo - b.refundNo);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(formatFirebaseError(err, 'Unable to sync refunds.'));
      }
    }
  );
}

class ClerkValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClerkValidationError';
  }
}

class RefundValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RefundValidationError';
  }
}

// --- Clerks CRUD ---
export async function createClerk(input: {
  loginId: string;
  name: string;
  role?: ClerkRole;
}): Promise<void> {
  const id = input.loginId.trim();
  const name = clampString(input.name, VALIDATION_LIMITS.MAX_CLERK_NAME);
  const role: ClerkRole = normalizeClerkRole(input.role);
  if (!VALIDATION_LIMITS.CLERK_ID_PATTERN.test(id)) {
    throw new ClerkValidationError('Login ID must be 5 or 6 digits.');
  }
  if (!name) {
    throw new ClerkValidationError('Enter the clerk name.');
  }

  const ref = doc(db, 'clerks', id);
  try {
    const existingByField = await getDocs(
      query(collection(db, 'clerks'), where('loginId', '==', id), limit(5))
    );
    if (!existingByField.empty) {
      const existingName = String(existingByField.docs[0].data()?.name || 'another clerk');
      throw new ClerkValidationError(
        `Login ID ${id} is already assigned to ${existingName}.`
      );
    }

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const existingName = String(snap.data()?.name || 'another clerk');
        throw new ClerkValidationError(
          `Login ID ${id} is already assigned to ${existingName}.`
        );
      }
      tx.set(ref, {
        ownerId: SHARED_STORE_ID,
        loginId: id,
        name,
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof ClerkValidationError) throw error;
    handleFirestoreError(error, OperationType.CREATE, `clerks/${id}`);
  }
}

export async function updateClerk(
  docId: string,
  input: { loginId: string; name: string; role?: ClerkRole }
): Promise<void> {
  const newId = input.loginId.trim();
  const name = clampString(input.name, VALIDATION_LIMITS.MAX_CLERK_NAME);
  const role: ClerkRole = normalizeClerkRole(input.role);
  if (!VALIDATION_LIMITS.CLERK_ID_PATTERN.test(newId)) {
    throw new ClerkValidationError('Login ID must be 5 or 6 digits.');
  }
  if (!name) {
    throw new ClerkValidationError('Enter the clerk name.');
  }

  try {
    const allClerksSnap = await getDocs(
      query(collection(db, 'clerks'), limit(200))
    );
    const conflictDoc = allClerksSnap.docs.find(
      (d) => d.id !== docId && String(d.data()?.loginId ?? '') === newId
    );
    if (conflictDoc) {
      const existingName = String(conflictDoc.data()?.name || 'another clerk');
      throw new ClerkValidationError(
        `Login ID ${newId} is already assigned to ${existingName}.`
      );
    }

    const currentDoc = allClerksSnap.docs.find((d) => d.id === docId);
    if (currentDoc) {
      const prevRole = normalizeClerkRole(currentDoc.data()?.role);
      const adminCount = allClerksSnap.docs.filter(
        (d) => normalizeClerkRole(d.data()?.role) === 'Admin'
      ).length;
      if (prevRole === 'Admin' && role !== 'Admin' && adminCount <= 1) {
        throw new ClerkValidationError(
          'At least one Admin clerk is required to manage the workspace.'
        );
      }
    }

    await runTransaction(db, async (tx) => {
      const oldRef = doc(db, 'clerks', docId);
      const oldSnap = await tx.get(oldRef);
      if (!oldSnap.exists()) {
        throw new ClerkValidationError('This clerk record no longer exists.');
      }

      const oldLoginId = String(oldSnap.data()?.loginId ?? '');
      if (oldLoginId === newId) {
        tx.update(oldRef, {
          name,
          role,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      const newRef = doc(db, 'clerks', newId);
      const newSnap = await tx.get(newRef);
      if (newSnap.exists()) {
        const existingName = String(newSnap.data()?.name || 'another clerk');
        throw new ClerkValidationError(
          `Login ID ${newId} is already assigned to ${existingName}.`
        );
      }

      tx.set(newRef, {
        ownerId: SHARED_STORE_ID,
        loginId: newId,
        name,
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.delete(oldRef);
    });
  } catch (error) {
    if (error instanceof ClerkValidationError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `clerks/${docId}`);
  }
}

export async function deleteClerk(docId: string): Promise<void> {
  try {
    const allClerksSnap = await getDocs(
      query(collection(db, 'clerks'), limit(200))
    );
    const target = allClerksSnap.docs.find((d) => d.id === docId);
    if (target) {
      const targetRole = normalizeClerkRole(target.data()?.role);
      const adminCount = allClerksSnap.docs.filter(
        (d) => normalizeClerkRole(d.data()?.role) === 'Admin'
      ).length;
      if (targetRole === 'Admin' && adminCount <= 1) {
        throw new ClerkValidationError(
          'At least one Admin clerk is required. Add another Admin before deleting this one.'
        );
      }
    }
    await deleteDoc(doc(db, 'clerks', docId));
  } catch (error) {
    if (error instanceof ClerkValidationError) throw error;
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
  input: ProductFormPayload,
  fallbackBaseId: number
): Promise<void> {
  const prodRef = doc(collection(db, 'products'));
  const counterRef = doc(db, 'storeCounters', SHARED_STORE_ID);
  try {
    await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextPid, 1);
      const safeFallback = safePositiveInt(fallbackBaseId, 1);
      const assignedId = Math.max(currentNext, safeFallback);

      if (counterSnap.exists() && isValidCounterDocData(d)) {
        tx.update(counterRef, {
          nextPid: assignedId + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: SHARED_STORE_ID,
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
        ownerId: SHARED_STORE_ID,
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
  input: LocationFormPayload,
  fallbackBaseId: number
): Promise<void> {
  const locRef = doc(collection(db, 'locations'));
  const counterRef = doc(db, 'storeCounters', SHARED_STORE_ID);
  try {
    await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextLid, 1);
      const safeFallback = safePositiveInt(fallbackBaseId, 1);
      const assignedId = Math.max(currentNext, safeFallback);

      if (counterSnap.exists() && isValidCounterDocData(d)) {
        tx.update(counterRef, {
          nextLid: assignedId + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: SHARED_STORE_ID,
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
        ownerId: SHARED_STORE_ID,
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
export async function completeSaleTransaction(input: {
  lines: SaleLine[];
  units: number;
  total: number;
  tax: number;
  loc: string;
  locId: number;
  clerk: string;
  member: string;
  fallbackNextReceiptNo: number;
}): Promise<SaleTransaction> {
  const saleRef = doc(collection(db, 'sales'));
  const counterRef = doc(db, 'storeCounters', SHARED_STORE_ID);
  const now = Date.now();

  try {
    const receiptNo = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextSaleNo, 1001);
      const assignedNo = Math.max(
        currentNext,
        safePositiveInt(input.fallbackNextReceiptNo, 1001)
      );

      if (counterSnap.exists() && isValidCounterDocData(d)) {
        tx.update(counterRef, {
          nextSaleNo: assignedNo + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: SHARED_STORE_ID,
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
        ownerId: SHARED_STORE_ID,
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
      ownerId: SHARED_STORE_ID,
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

export async function submitStockTransfer(input: {
  from: string;
  fromId: number;
  to: string;
  toId: number;
  lines: TransferLine[];
  units: number;
  fallbackNextXferNo: number;
}): Promise<StockTransfer> {
  const xferRef = doc(collection(db, 'transfers'));
  const counterRef = doc(db, 'storeCounters', SHARED_STORE_ID);
  const now = Date.now();

  try {
    const refStr = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextXferNo, 1);
      const assignedNo = Math.max(
        currentNext,
        safePositiveInt(input.fallbackNextXferNo, 1)
      );
      const refCode = `ST-${String(assignedNo).padStart(4, '0')}`;

      if (counterSnap.exists() && isValidCounterDocData(d)) {
        tx.update(counterRef, {
          nextXferNo: assignedNo + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: SHARED_STORE_ID,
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
        ownerId: SHARED_STORE_ID,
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
      ownerId: SHARED_STORE_ID,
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

export async function submitRefundTransaction(input: {
  sale: SaleTransaction;
  refundQuantities: Record<number, number>;
  clerk: string;
  reason: string;
  fallbackNextRefundNo: number;
}): Promise<RefundTransaction> {
  const { sale } = input;
  const refundRef = doc(collection(db, 'refunds'));
  const saleRef = doc(db, 'sales', sale.docId);
  const counterRef = doc(db, 'storeCounters', SHARED_STORE_ID);
  const now = Date.now();

  try {
    const existingRefundsSnap = await getDocs(
      query(
        collection(db, 'refunds'),
        where('saleDocId', '==', sale.docId),
        limit(100)
      )
    );

    const refundedQtyByPid: Record<number, number> = {};
    let alreadyRefundedTotalC = 0;
    let alreadyRefundedTaxC = 0;

    existingRefundsSnap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      alreadyRefundedTotalC += Math.round(safeNonNegNumber(data.total, 0) * 100);
      alreadyRefundedTaxC += Math.round(safeNonNegNumber(data.tax, 0) * 100);
      const prevLines = Array.isArray(data.lines) ? data.lines : [];
      prevLines.forEach((l) => {
        const pid = safePositiveInt(l.productId, 1);
        refundedQtyByPid[pid] =
          (refundedQtyByPid[pid] || 0) + safePositiveInt(l.qty, 1);
      });
    });

    // Merge original sale lines by productId so duplicate product IDs cannot exceed remaining qty
    const mergedSaleLines = new Map<number, SaleLine>();
    sale.lines.forEach((l) => {
      const existingLine = mergedSaleLines.get(l.productId);
      if (existingLine) {
        existingLine.qty += l.qty;
      } else {
        mergedSaleLines.set(l.productId, { ...l });
      }
    });

    const refundLines: SaleLine[] = [];
    let isFullRemainingRefund = true;

    for (const line of mergedSaleLines.values()) {
      const prevRefunded = refundedQtyByPid[line.productId] || 0;
      const remainingQty = Math.max(0, line.qty - prevRefunded);
      const rawReq = input.refundQuantities[line.productId] ?? 0;
      const reqQty = Math.round(Number(rawReq));

      if (!Number.isFinite(reqQty) || reqQty < 0) {
        throw new RefundValidationError('Refund quantities must be zero or positive.');
      }
      if (reqQty > remainingQty) {
        throw new RefundValidationError(
          `Cannot refund ${reqQty} × ${line.name}; only ${remainingQty} remaining on receipt #${sale.receiptNo}.`
        );
      }
      if (reqQty < remainingQty) {
        isFullRemainingRefund = false;
      }
      if (reqQty > 0) {
        refundLines.push({
          productId: line.productId,
          name: clampString(line.name, VALIDATION_LIMITS.MAX_PRODUCT_NAME) || 'Item',
          plu: clampString(line.plu, VALIDATION_LIMITS.MAX_PLU),
          price: safeNonNegNumber(line.price, 0),
          taxRate: Math.min(1, safeNonNegNumber(line.taxRate, 0.1)),
          qty: reqQty,
        });
      }
    }

    if (refundLines.length === 0) {
      throw new RefundValidationError('Select at least one item quantity to refund.');
    }

    const units = refundLines.reduce((sum, l) => sum + l.qty, 0);
    const saleTotalC = Math.round(safeNonNegNumber(sale.total, 0) * 100);
    const saleTaxC = Math.round(safeNonNegNumber(sale.tax, 0) * 100);
    const remainingTotalC = Math.max(0, saleTotalC - alreadyRefundedTotalC);
    const remainingTaxC = Math.max(0, saleTaxC - alreadyRefundedTaxC);

    let refundTotalC: number;
    let refundTaxC: number;
    if (isFullRemainingRefund) {
      refundTotalC = remainingTotalC;
      refundTaxC = remainingTaxC;
    } else {
      const lineTotalC = refundLines.reduce(
        (sum, l) => sum + Math.round(l.qty * l.price * 100),
        0
      );
      const rawTaxC = refundLines.reduce(
        (sum, l) =>
          sum + (l.qty * l.price * 100 * l.taxRate) / (1 + l.taxRate),
        0
      );
      refundTotalC = Math.min(remainingTotalC, Math.max(0, lineTotalC));
      refundTaxC = Math.min(remainingTaxC, Math.max(0, Math.round(rawTaxC)));
    }

    const total = refundTotalC / 100;
    const tax = refundTaxC / 100;
    const reason = clampString(input.reason, VALIDATION_LIMITS.MAX_REFUND_REASON);
    const clerkStr = clampString(input.clerk, 100) || 'Clerk';
    const locStr = clampString(sale.loc, VALIDATION_LIMITS.MAX_LOCATION_NAME) || 'Store';
    const locId = safePositiveInt(sale.locId, 1);

    const assigned = await runTransaction(db, async (tx) => {
      const saleSnap = await tx.get(saleRef);
      if (!saleSnap.exists()) {
        throw new RefundValidationError('Original receipt no longer exists in the database.');
      }

      const counterSnap = await tx.get(counterRef);
      const d = counterSnap.exists()
        ? (counterSnap.data() as Record<string, unknown>)
        : undefined;
      const currentNext = safePositiveInt(d?.nextRefundNo, 1);
      const refundNo = Math.max(
        currentNext,
        safePositiveInt(input.fallbackNextRefundNo, 1)
      );
      const refCode = `RF-${String(refundNo).padStart(4, '0')}`;

      if (counterSnap.exists() && isValidCounterDocData(d)) {
        tx.update(counterRef, {
          nextRefundNo: refundNo + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          ownerId: SHARED_STORE_ID,
          nextPid: safePositiveInt(d?.nextPid, 1),
          nextLid: safePositiveInt(d?.nextLid, 1),
          nextSaleNo: safePositiveInt(d?.nextSaleNo, 1001),
          nextXferNo: safePositiveInt(d?.nextXferNo, 1),
          nextRefundNo: refundNo + 1,
          seededDemo: Boolean(d?.seededDemo),
          createdAt: d?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(refundRef, {
        ownerId: SHARED_STORE_ID,
        refundNo,
        ref: refCode,
        saleDocId: sale.docId,
        receiptNo: sale.receiptNo,
        time: now,
        lines: refundLines.slice(0, VALIDATION_LIMITS.MAX_LINE_ITEMS),
        units,
        total,
        tax,
        loc: locStr,
        locId,
        clerk: clerkStr,
        reason,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return { refundNo, refCode };
    });

    return {
      docId: refundRef.id,
      ownerId: SHARED_STORE_ID,
      refundNo: assigned.refundNo,
      ref: assigned.refCode,
      saleDocId: sale.docId,
      receiptNo: sale.receiptNo,
      time: now,
      lines: refundLines.slice(0, VALIDATION_LIMITS.MAX_LINE_ITEMS),
      units,
      total,
      tax,
      loc: locStr,
      locId,
      clerk: clerkStr,
      reason,
    };
  } catch (error) {
    if (error instanceof RefundValidationError) throw error;
    handleFirestoreError(error, OperationType.CREATE, `refunds/${refundRef.id}`);
  }
}

export async function seedSampleMasters(
  currentPidBase: number,
  currentLidBase: number,
  options: { seedClerks: boolean; seedProducts: boolean; seedLocations: boolean } = {
    seedClerks: true,
    seedProducts: true,
    seedLocations: true,
  }
): Promise<void> {
  const counterRef = doc(db, 'storeCounters', SHARED_STORE_ID);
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
      const existingClerksSnap = await getDocs(
        query(collection(db, 'clerks'), limit(200))
      );
      const usedLoginIds = new Set(
        existingClerksSnap.docs.map((d) => String(d.data()?.loginId ?? ''))
      );
      const sampleClerks: Array<{ loginId: string; name: string; role: ClerkRole }> = [
        { loginId: '13885', name: 'Ankur', role: 'Admin' },
        { loginId: '10234', name: 'Aisha Rahman', role: 'Cashier' },
      ];
      sampleClerks.forEach((c) => {
        if (usedLoginIds.has(c.loginId)) return;
        batch.set(doc(db, 'clerks', c.loginId), {
          ownerId: SHARED_STORE_ID,
          loginId: c.loginId,
          name: c.name,
          role: c.role,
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
          ownerId: SHARED_STORE_ID,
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
          ownerId: SHARED_STORE_ID,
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

    if (snap.exists() && isValidCounterDocData(existingData)) {
      batch.update(counterRef, {
        nextPid: pid,
        nextLid: lid,
        seededDemo: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(counterRef, {
        ownerId: SHARED_STORE_ID,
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
    handleFirestoreError(error, OperationType.WRITE, `storeCounters/${SHARED_STORE_ID}`);
  }
}
