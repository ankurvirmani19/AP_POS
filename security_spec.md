# Stock & Sales Manager Security Specification

## 1. Data Invariants
1. **Shared Store Workspace (No Google Login Required)**: All terminals and browsers sync to the shared POS database (`ownerId == 'shared-store'` for new records) with Clerk Login ID gating (`^[0-9]{5,6}$`) in the application UI.
2. **Unique Clerk Login IDs, Roles & Structural Integrity**: Clerk `loginId` must match `^[0-9]{5,6}$` and be unique (`clerkDocId == loginId` on create; immutable `loginId` on in-place update), with `role` in `['Admin', 'Cashier']`. Product `price >= 0` and `tax` between `0` and `100`. Transfer `fromId != toId` and `from != to`.
3. **Immutable Sales, Refunds & Transfers Ledger**: Completed `sales`, `refunds`, and `transfers` cannot be updated or deleted (`allow update, delete: if false`). Every refund must reference an existing `sales/{saleDocId}` receipt (`exists(...)`) and have a valid `RF-<n>` reference.
4. **Temporal & Key Enforcement**: `createdAt == request.time`, `updatedAt == request.time` on create; `createdAt == existing().createdAt` and `affectedKeys().hasOnly(...)` on update; strict `hasAll`/`hasOnly` on every entity.

## 2. The "Dirty Dozen" Payloads
1. StoreCounter creation for non-shared ID (`other-id`) -> `PERMISSION_DENIED`.
2. Clerk creation with 4-digit or alpha `loginId` -> `PERMISSION_DENIED`.
3. Clerk creation with invalid `ownerId` (not `shared-store`) -> `PERMISSION_DENIED`.
4. Oversized (>128 char) or invalid document ID -> `PERMISSION_DENIED`.
5. Shadow field injection (`extraAdmin: true`) on `locations` -> `PERMISSION_DENIED`.
6. Product with negative `price` or `tax > 100` -> `PERMISSION_DENIED`.
7. Sale creation with forged `createdAt` != `request.time` -> `PERMISSION_DENIED`.
8. Sale creation with empty `lines: []` or >50 items -> `PERMISSION_DENIED`.
9. Sale update or delete attempt -> `PERMISSION_DENIED`.
10. Stock transfer where `fromId == toId` -> `PERMISSION_DENIED`.
11. Transfer update or delete attempt -> `PERMISSION_DENIED`.
12. Refund creation referencing a non-existent `saleDocId` or refund mutation/delete attempt -> `PERMISSION_DENIED`.
13. Counter deletion attempt (`storeCounters/shared-store`) -> `PERMISSION_DENIED`.
