import React, { useEffect, useState } from 'react';
import { money } from '../lib/format';
import {
  VALIDATION_LIMITS,
  type Clerk,
  type ClerkRole,
  type LocationItem,
  type Product,
  type StoreCounter,
} from '../types/pos';
import type {
  LocationFormPayload,
  ProductFormPayload,
} from '../services/posService';
import { formatFirebaseError } from '../services/posService';

type MasterKind = 'clerks' | 'products' | 'locations';

interface MastersViewProps {
  kind: MasterKind;
  isAdmin: boolean;
  clerks: Clerk[];
  products: Product[];
  locations: LocationItem[];
  counter: StoreCounter | null;
  onCreateClerk: (input: {
    loginId: string;
    name: string;
    role: ClerkRole;
  }) => Promise<void>;
  onUpdateClerk: (
    docId: string,
    input: { loginId: string; name: string; role: ClerkRole }
  ) => Promise<void>;
  onDeleteClerk: (docId: string) => Promise<void>;
  onCreateProduct: (input: ProductFormPayload, fallbackBaseId: number) => Promise<void>;
  onUpdateProduct: (docId: string, input: ProductFormPayload) => Promise<void>;
  onDeleteProduct: (docId: string) => Promise<void>;
  onCreateLocation: (input: LocationFormPayload, fallbackBaseId: number) => Promise<void>;
  onUpdateLocation: (docId: string, input: LocationFormPayload) => Promise<void>;
  onDeleteLocation: (docId: string) => Promise<void>;
  onSeedSampleMasters: (options: {
    seedClerks: boolean;
    seedProducts: boolean;
    seedLocations: boolean;
  }) => Promise<void>;
}

export function MastersView({
  kind,
  isAdmin,
  clerks,
  products,
  locations,
  counter,
  onCreateClerk,
  onUpdateClerk,
  onDeleteClerk,
  onCreateProduct,
  onUpdateProduct,
  onDeleteProduct,
  onCreateLocation,
  onUpdateLocation,
  onDeleteLocation,
  onSeedSampleMasters,
}: MastersViewProps) {
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [pendingDeleteDocId, setPendingDeleteDocId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Clerk fields
  const [clerkLoginId, setClerkLoginId] = useState('');
  const [clerkName, setClerkName] = useState('');
  const [clerkRole, setClerkRole] = useState<ClerkRole>('Cashier');

  // Product fields
  const [prodPlu, setProdPlu] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodCost, setProdCost] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodTax, setProdTax] = useState('10');

  // Location fields
  const [locName, setLocName] = useState('');
  const [locTaskId, setLocTaskId] = useState('');
  const [locVenueName, setLocVenueName] = useState('');
  const [locVenueId, setLocVenueId] = useState('');
  const [locCostCenter, setLocCostCenter] = useState('');
  const [locServiceType, setLocServiceType] = useState('');

  const resetForm = () => {
    setEditingDocId(null);
    setPendingDeleteDocId(null);
    setError(null);
    setClerkLoginId('');
    setClerkName('');
    setClerkRole('Cashier');
    setProdPlu('');
    setProdName('');
    setProdDesc('');
    setProdCost('');
    setProdPrice('');
    setProdTax('10');
    setLocName('');
    setLocTaskId('');
    setLocVenueName('');
    setLocVenueId('');
    setLocCostCenter('');
    setLocServiceType('');
  };

  useEffect(() => {
    resetForm();
  }, [kind]);

  const nextPidPreview = Math.max(
    Number.isFinite(counter?.nextPid) ? counter!.nextPid : 1,
    1,
    ...products.map((p) => (Number.isFinite(p.productId) ? p.productId + 1 : 1))
  );
  const nextLidPreview = Math.max(
    Number.isFinite(counter?.nextLid) ? counter!.nextLid : 1,
    1,
    ...locations.map((l) => (Number.isFinite(l.locationId) ? l.locationId + 1 : 1))
  );

  const editingProduct =
    kind === 'products' && editingDocId
      ? products.find((p) => p.docId === editingDocId) ?? null
      : null;
  const editingLocation =
    kind === 'locations' && editingDocId
      ? locations.find((l) => l.docId === editingDocId) ?? null
      : null;

  const trimmedClerkLoginId = clerkLoginId.trim();
  const conflictingClerk =
    kind === 'clerks' && trimmedClerkLoginId.length >= 5
      ? clerks.find(
          (c) => c.loginId === trimmedClerkLoginId && c.docId !== editingDocId
        ) ?? null
      : null;

  const duplicateClerkLoginIds = new Set<string>();
  if (kind === 'clerks') {
    const seen = new Set<string>();
    for (const c of clerks) {
      if (seen.has(c.loginId)) {
        duplicateClerkLoginIds.add(c.loginId);
      } else {
        seen.add(c.loginId);
      }
    }
  }

  const startEditClerk = (c: Clerk) => {
    setEditingDocId(c.docId);
    setPendingDeleteDocId(null);
    setError(null);
    setClerkLoginId(c.loginId);
    setClerkName(c.name);
    setClerkRole(c.role);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startEditProduct = (p: Product) => {
    setEditingDocId(p.docId);
    setPendingDeleteDocId(null);
    setError(null);
    setProdPlu(p.plu);
    setProdName(p.name);
    setProdDesc(p.desc);
    setProdCost(p.cost == null ? '' : String(p.cost));
    setProdPrice(String(p.price));
    setProdTax(String(p.tax));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startEditLocation = (l: LocationItem) => {
    setEditingDocId(l.docId);
    setPendingDeleteDocId(null);
    setError(null);
    setLocName(l.name);
    setLocTaskId(l.taskLocId);
    setLocVenueName(l.venueName);
    setLocVenueId(l.venueId);
    setLocCostCenter(l.costCenter);
    setLocServiceType(l.serviceType);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isAdmin) {
      setError('Only Admin clerks can modify master records.');
      return;
    }

    if (kind === 'clerks') {
      const id = clerkLoginId.trim();
      const name = clerkName.trim();
      if (!VALIDATION_LIMITS.CLERK_ID_PATTERN.test(id)) {
        setError('Login ID must be 5 or 6 digits.');
        return;
      }
      if (!name) {
        setError('Enter the clerk name.');
        return;
      }
      if (clerks.some((c) => c.loginId === id && c.docId !== editingDocId)) {
        setError(`Login ID ${id} is already assigned to another clerk.`);
        return;
      }

      setSaving(true);
      try {
        if (editingDocId) {
          await onUpdateClerk(editingDocId, { loginId: id, name, role: clerkRole });
        } else {
          await onCreateClerk({ loginId: id, name, role: clerkRole });
        }
        resetForm();
      } catch (err) {
        setError(formatFirebaseError(err, 'Unable to save clerk.'));
      } finally {
        setSaving(false);
      }
      return;
    }

    if (kind === 'products') {
      const plu = prodPlu.trim();
      const name = prodName.trim();
      const desc = prodDesc.trim();
      const parsedCost = prodCost.trim() === '' ? null : parseFloat(prodCost);
      const parsedPrice = parseFloat(prodPrice);
      const parsedTax = prodTax.trim() === '' ? 10 : parseFloat(prodTax);

      if (!plu) {
        setError('Product PLU is required.');
        return;
      }
      if (
        products.some(
          (p) => p.plu.toLowerCase() === plu.toLowerCase() && p.docId !== editingDocId
        )
      ) {
        setError('That PLU is already used by another product.');
        return;
      }
      if (!name) {
        setError('Enter the product name.');
        return;
      }
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        setError('Selling price is required (0 is allowed).');
        return;
      }
      if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
        setError('Cost price cannot be negative.');
        return;
      }
      if (!Number.isFinite(parsedTax) || parsedTax < 0 || parsedTax > 100) {
        setError('Tax % must be between 0 and 100.');
        return;
      }

      const payload: ProductFormPayload = {
        plu,
        name,
        desc,
        cost: parsedCost,
        price: parsedPrice,
        tax: parsedTax,
      };

      setSaving(true);
      try {
        if (editingDocId) {
          await onUpdateProduct(editingDocId, payload);
        } else {
          await onCreateProduct(payload, nextPidPreview);
        }
        resetForm();
      } catch (err) {
        setError(formatFirebaseError(err, 'Unable to save product.'));
      } finally {
        setSaving(false);
      }
      return;
    }

    // locations
    const name = locName.trim();
    const taskLocId = locTaskId.trim();
    if (!name) {
      setError('Enter the location name.');
      return;
    }
    if (!taskLocId) {
      setError('Task Location ID is required.');
      return;
    }
    if (
      locations.some(
        (l) => l.name.toLowerCase() === name.toLowerCase() && l.docId !== editingDocId
      )
    ) {
      setError('That location already exists.');
      return;
    }

    const payload: LocationFormPayload = {
      name,
      taskLocId,
      venueName: locVenueName.trim(),
      venueId: locVenueId.trim(),
      costCenter: locCostCenter.trim(),
      serviceType: locServiceType.trim(),
    };

    setSaving(true);
    try {
      if (editingDocId) {
        await onUpdateLocation(editingDocId, payload);
      } else {
        await onCreateLocation(payload, nextLidPreview);
      }
      resetForm();
    } catch (err) {
      setError(formatFirebaseError(err, 'Unable to save location.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClick = async (docId: string) => {
    if (!isAdmin) return;
    if (pendingDeleteDocId !== docId) {
      setPendingDeleteDocId(docId);
      return;
    }
    setSaving(true);
    try {
      if (kind === 'clerks') await onDeleteClerk(docId);
      else if (kind === 'products') await onDeleteProduct(docId);
      else await onDeleteLocation(docId);
      if (editingDocId === docId) resetForm();
      setPendingDeleteDocId(null);
    } catch (err) {
      setError(formatFirebaseError(err, 'Unable to delete record.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSeed = async () => {
    if (!isAdmin) return;
    setSeeding(true);
    setError(null);
    try {
      await onSeedSampleMasters({
        seedClerks: kind === 'clerks' && clerks.length === 0,
        seedProducts: kind === 'products' && products.length === 0,
        seedLocations: kind === 'locations' && locations.length === 0,
      });
    } catch (err) {
      setError(formatFirebaseError(err, 'Unable to load sample data.'));
    } finally {
      setSeeding(false);
    }
  };

  const singularLabel =
    kind === 'clerks' ? 'clerk' : kind === 'products' ? 'product' : 'location';
  const pluralLabel =
    kind === 'clerks' ? 'Clerks' : kind === 'products' ? 'Products' : 'Locations';
  const showSeedAction =
    isAdmin &&
    ((kind === 'clerks' && clerks.length === 0) ||
      (kind === 'products' && products.length === 0) ||
      (kind === 'locations' && locations.length === 0));

  return (
    <div className="max-w-[1000px] mx-auto px-5 py-4 space-y-4">
      {isAdmin && (
      <form
        onSubmit={handleSave}
        className="bg-white border border-[#cfd8dc] rounded-[10px] overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-[#cfd8dc] flex items-center justify-between gap-3">
          <h2 className="text-[18px] font-bold text-[#14232b]">
            {editingDocId ? `Edit ${singularLabel}` : `New ${singularLabel}`}
          </h2>
          {showSeedAction && (
            <button
              type="button"
              onClick={handleSeed}
              disabled={seeding}
              className="px-3 py-1.5 text-sm font-semibold border border-[#cfd8dc] rounded-lg hover:bg-slate-50 text-[#0e7c66]"
            >
              {seeding ? 'Loading...' : `Load sample ${pluralLabel.toLowerCase()}`}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 px-4 pt-3.5">
          {kind === 'clerks' && (
            <>
              <label className="block text-[14px] text-[#5d6e77]">
                Login ID (5 or 6 digits, unique)
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={clerkLoginId}
                  onChange={(e) => {
                    setClerkLoginId(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setError(null);
                  }}
                  maxLength={6}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] font-mono focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Clerk name
                <input
                  type="text"
                  value={clerkName}
                  onChange={(e) => setClerkName(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_CLERK_NAME}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Role
                <select
                  value={clerkRole}
                  onChange={(e) =>
                    setClerkRole(e.target.value === 'Admin' ? 'Admin' : 'Cashier')
                  }
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                >
                  <option value="Admin">Admin</option>
                  <option value="Cashier">Cashier</option>
                </select>
              </label>
            </>
          )}

          {kind === 'products' && (
            <>
              <label className="block text-[14px] text-[#5d6e77]">
                Product ID (system generated)
                <input
                  readOnly
                  value={editingProduct ? editingProduct.productId : nextPidPreview}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-slate-50 text-[#5d6e77] text-[17px] font-mono tabular-nums"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Product PLU (required, unique)
                <input
                  type="text"
                  value={prodPlu}
                  onChange={(e) => setProdPlu(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_PLU}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] font-mono focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Product name
                <input
                  type="text"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_PRODUCT_NAME}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Product description
                <input
                  type="text"
                  value={prodDesc}
                  onChange={(e) => setProdDesc(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_PRODUCT_DESC}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Cost price (AU$, optional)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={prodCost}
                  onChange={(e) => setProdCost(e.target.value)}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] font-mono tabular-nums focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Selling price (AU$, required, 0 allowed)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={prodPrice}
                  onChange={(e) => setProdPrice(e.target.value)}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] font-mono tabular-nums focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Tax % (default 10)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  inputMode="decimal"
                  value={prodTax}
                  onChange={(e) => setProdTax(e.target.value)}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] font-mono tabular-nums focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
            </>
          )}

          {kind === 'locations' && (
            <>
              <label className="block text-[14px] text-[#5d6e77]">
                Location ID (system generated)
                <input
                  readOnly
                  value={editingLocation ? editingLocation.locationId : nextLidPreview}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-slate-50 text-[#5d6e77] text-[17px] font-mono tabular-nums"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Location name
                <input
                  type="text"
                  value={locName}
                  onChange={(e) => setLocName(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_LOCATION_NAME}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Task Location ID (required)
                <input
                  type="text"
                  value={locTaskId}
                  onChange={(e) => setLocTaskId(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_TASK_LOC_ID}
                  placeholder={`TL${nextLidPreview}`}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Task Venue Name
                <input
                  type="text"
                  value={locVenueName}
                  onChange={(e) => setLocVenueName(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_VENUE_NAME}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Task Venue ID
                <input
                  type="text"
                  value={locVenueId}
                  onChange={(e) => setLocVenueId(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_VENUE_ID}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Cost Center
                <input
                  type="text"
                  value={locCostCenter}
                  onChange={(e) => setLocCostCenter(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_COST_CENTER}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
              <label className="block text-[14px] text-[#5d6e77]">
                Service Type
                <input
                  type="text"
                  value={locServiceType}
                  onChange={(e) => setLocServiceType(e.target.value)}
                  maxLength={VALIDATION_LIMITS.MAX_SERVICE_TYPE}
                  className="w-full mt-1 p-3 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[17px] focus:outline-2 focus:outline-[#0e7c66]"
                />
              </label>
            </>
          )}
        </div>

        {conflictingClerk && !error && (
          <div className="text-[#b3402a] px-4 pt-2.5 text-[15px]">
            Login ID {conflictingClerk.loginId} is already assigned to {conflictingClerk.name}.
          </div>
        )}
        {error && <div className="text-[#b3402a] px-4 pt-2.5 text-[15px]">{error}</div>}

        <div className="flex items-center justify-end gap-2 px-4 py-3.5 border-t border-[#cfd8dc] mt-3.5">
          {editingDocId && (
            <button
              type="button"
              onClick={resetForm}
              className="border border-[#cfd8dc] bg-white rounded-lg px-4 py-2.5 font-bold text-[17px] hover:bg-slate-50"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={saving || Boolean(conflictingClerk)}
            className="border border-[#0e7c66] bg-[#0e7c66] text-white rounded-lg px-5 py-2.5 font-bold text-[17px] hover:bg-[#0b6654] disabled:opacity-50"
          >
            {saving
              ? 'Saving...'
              : editingDocId
                ? 'Update'
                : `Add ${singularLabel}`}
          </button>
        </div>
      </form>
      )}

      <section className="bg-white border border-[#cfd8dc] rounded-[10px] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#cfd8dc] flex items-center justify-between gap-3">
          <h2 className="text-[18px] font-bold">
            {pluralLabel} (
            {kind === 'clerks'
              ? clerks.length
              : kind === 'products'
                ? products.length
                : locations.length}
            )
          </h2>
          {!isAdmin && (
            <span className="text-[14px] font-semibold text-[#5d6e77]">
              Read-only access
            </span>
          )}
        </div>

        {kind === 'clerks' &&
          (clerks.length === 0 ? (
            <p className="text-[#5d6e77] py-7 text-center">
              No records yet. Add the first one above.
            </p>
          ) : (
            <div className="overflow-x-auto">
              {duplicateClerkLoginIds.size > 0 && (
                <div className="px-4 py-2.5 bg-red-50 border-b border-[#cfd8dc] text-[#b3402a] text-[14px]">
                  Duplicate clerk login IDs exist from earlier records. Edit or delete duplicates so every clerk has a unique ID.
                </div>
              )}
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="text-[14px] font-semibold text-[#5d6e77]">
                    <th className="py-2.5 px-4">Login ID</th>
                    <th className="py-2.5 px-4">Clerk name</th>
                    <th className="py-2.5 px-4">Role</th>
                    {isAdmin && <th className="py-2.5 px-4" />}
                  </tr>
                </thead>
                <tbody>
                  {clerks.map((c) => {
                    const isDup = duplicateClerkLoginIds.has(c.loginId);
                    return (
                      <tr key={c.docId} className="border-t border-[#cfd8dc]">
                        <td className="py-2.5 px-4 font-mono tabular-nums">
                          {c.loginId}
                          {isDup && (
                            <span className="ml-2 text-[12px] font-sans font-semibold text-[#b3402a]">
                              Duplicate ID
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-medium">{c.name}</td>
                        <td
                          className={`py-2.5 px-4 font-semibold ${
                            c.role === 'Admin' ? 'text-[#0b5d41]' : 'text-[#5d6e77]'
                          }`}
                        >
                          {c.role}
                        </td>
                        {isAdmin && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => startEditClerk(c)}
                              className="border border-[#cfd8dc] bg-white rounded-lg px-3.5 py-2 text-[15px] font-bold hover:bg-slate-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteClick(c.docId)}
                              className="border border-[#cfd8dc] bg-white rounded-lg px-3.5 py-2 text-[15px] font-bold text-[#b3402a] hover:bg-red-50"
                            >
                              {pendingDeleteDocId === c.docId ? 'Confirm delete?' : 'Delete'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}

        {kind === 'products' &&
          (products.length === 0 ? (
            <p className="text-[#5d6e77] py-7 text-center">
              {isAdmin
                ? 'No records yet. Add the first one above.'
                : 'No products in the catalog yet.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="text-[14px] font-semibold text-[#5d6e77]">
                    <th className="py-2.5 px-4">Product ID</th>
                    <th className="py-2.5 px-4">Product PLU</th>
                    <th className="py-2.5 px-4">Product name</th>
                    <th className="py-2.5 px-4">Product description</th>
                    <th className="py-2.5 px-4 text-right">Cost price</th>
                    <th className="py-2.5 px-4 text-right">Selling price</th>
                    <th className="py-2.5 px-4 text-right">Tax %</th>
                    {isAdmin && <th className="py-2.5 px-4" />}
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.docId} className="border-t border-[#cfd8dc]">
                      <td className="py-2.5 px-4 font-mono tabular-nums">{p.productId}</td>
                      <td className="py-2.5 px-4 font-mono">{p.plu}</td>
                      <td className="py-2.5 px-4 font-medium">{p.name}</td>
                      <td className="py-2.5 px-4 text-[#5d6e77]">{p.desc}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {p.cost == null ? '' : money(p.cost)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {money(p.price)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{p.tax}%</td>
                      {isAdmin && (
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => startEditProduct(p)}
                            className="border border-[#cfd8dc] bg-white rounded-lg px-3.5 py-2 text-[15px] font-bold hover:bg-slate-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(p.docId)}
                            className="border border-[#cfd8dc] bg-white rounded-lg px-3.5 py-2 text-[15px] font-bold text-[#b3402a] hover:bg-red-50"
                          >
                            {pendingDeleteDocId === p.docId ? 'Confirm delete?' : 'Delete'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

        {kind === 'locations' &&
          (locations.length === 0 ? (
            <p className="text-[#5d6e77] py-7 text-center">
              {isAdmin
                ? 'No records yet. Add the first one above.'
                : 'No locations configured yet.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="text-[14px] font-semibold text-[#5d6e77]">
                    <th className="py-2.5 px-4">Location ID</th>
                    <th className="py-2.5 px-4">Location name</th>
                    <th className="py-2.5 px-4">Task Location ID</th>
                    <th className="py-2.5 px-4">Task Venue Name</th>
                    <th className="py-2.5 px-4">Task Venue ID</th>
                    <th className="py-2.5 px-4">Cost Center</th>
                    <th className="py-2.5 px-4">Service Type</th>
                    {isAdmin && <th className="py-2.5 px-4" />}
                  </tr>
                </thead>
                <tbody>
                  {locations.map((l) => (
                    <tr key={l.docId} className="border-t border-[#cfd8dc]">
                      <td className="py-2.5 px-4 font-mono tabular-nums">{l.locationId}</td>
                      <td className="py-2.5 px-4 font-medium">{l.name}</td>
                      <td className="py-2.5 px-4 font-mono">{l.taskLocId}</td>
                      <td className="py-2.5 px-4">{l.venueName}</td>
                      <td className="py-2.5 px-4 font-mono">{l.venueId}</td>
                      <td className="py-2.5 px-4">{l.costCenter}</td>
                      <td className="py-2.5 px-4">{l.serviceType}</td>
                      {isAdmin && (
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => startEditLocation(l)}
                            className="border border-[#cfd8dc] bg-white rounded-lg px-3.5 py-2 text-[15px] font-bold hover:bg-slate-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(l.docId)}
                            className="border border-[#cfd8dc] bg-white rounded-lg px-3.5 py-2 text-[15px] font-bold text-[#b3402a] hover:bg-red-50"
                          >
                            {pendingDeleteDocId === l.docId ? 'Confirm delete?' : 'Delete'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </section>
    </div>
  );
}
