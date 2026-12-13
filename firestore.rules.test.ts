export interface DirtyDozenCase {
  id: string;
  collection: 'storeCounters' | 'clerks' | 'products' | 'locations' | 'sales' | 'refunds' | 'transfers';
  operation: 'create' | 'update' | 'delete' | 'list';
  description: string;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  { id: 'DD-01', collection: 'storeCounters', operation: 'create', description: 'Non-shared counter ID rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-02', collection: 'clerks', operation: 'create', description: 'Non 5-6 digit loginId or mismatched clerkDocId != loginId rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-03', collection: 'clerks', operation: 'create', description: 'Invalid ownerId rejected on create', expected: 'PERMISSION_DENIED' },
  { id: 'DD-04', collection: 'products', operation: 'create', description: 'Invalid doc ID rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-05', collection: 'locations', operation: 'create', description: 'Shadow field injection rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-06', collection: 'products', operation: 'update', description: 'Negative price or tax > 100 rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-07', collection: 'sales', operation: 'create', description: 'Forged createdAt != request.time rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-08', collection: 'sales', operation: 'create', description: 'Empty or >50 lines rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-09', collection: 'sales', operation: 'delete', description: 'Sale delete rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-10', collection: 'transfers', operation: 'create', description: 'Same source & destination rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-11', collection: 'transfers', operation: 'update', description: 'Transfer mutation rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-12', collection: 'refunds', operation: 'create', description: 'Refund with missing saleDocId or update/delete rejected', expected: 'PERMISSION_DENIED' },
  { id: 'DD-13', collection: 'storeCounters', operation: 'delete', description: 'Counter delete rejected', expected: 'PERMISSION_DENIED' },
];
