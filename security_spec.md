# Stock & Sales Manager Security Specification

## 1. Data Invariants
1. **Owner-Scoped Isolation**: All `storeCounters`, `clerks`, `products`, `locations`, `sales`, and `transfers` records belong strictly to `ownerId == request.auth.uid` with `email_verified == true` for writes.
2. **Sequential & Structural Integrity**: Clerk `loginId` must match `^[0-9]{5,6}$`. Product `price >= 0` and `tax` between `0` and `100`. Transfer `fromId != toId` and `from != to`.
3. **Immutable Sales & Transfers Ledger**: Completed `sales` and `transfers` cannot be updated or deleted (`allow update, delete: if false`).
4. **Temporal & Key Enforcement**: `createdAt == request.time`, `updatedAt == request.time` on create; `createdAt == existing().createdAt` and `affectedKeys().hasOnly(...)` on update; strict `hasAll`/`hasOnly` on every entity.

## 2. The "Dirty Dozen" Payloads
1. Clerk creation with spoofed `ownerId` -> `PERMISSION_DENIED`.
2. Clerk creation with 4-digit or alpha `loginId` -> `PERMISSION_DENIED`.
3. Unverified email user writing to `products` -> `PERMISSION_DENIED`.
4. Oversized (>128 char) or invalid document ID -> `PERMISSION_DENIED`.
5. Shadow field injection (`extraAdmin: true`) on `locations` -> `PERMISSION_DENIED`.
6. Product with negative `price` or `tax > 100` -> `PERMISSION_DENIED`.
7. Sale creation with forged `createdAt` != `request.time` -> `PERMISSION_DENIED`.
8. Sale creation with empty `lines: []` or >50 items -> `PERMISSION_DENIED`.
9. Sale update or delete attempt -> `PERMISSION_DENIED`.
10. Stock transfer where `fromId == toId` -> `PERMISSION_DENIED`.
11. Transfer update or delete attempt -> `PERMISSION_DENIED`.
12. Unscoped `list` query on `sales` or `products` without `ownerId == uid` -> `PERMISSION_DENIED`.
