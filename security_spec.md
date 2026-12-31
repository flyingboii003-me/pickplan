# Security Specification — Pickplan Firestore Rules

## 1. Data Invariants

1. Every authenticated operation requires `request.auth != null` and `request.auth.token.firebase.sign_in_provider == 'password'` (username mapped to `<username>@pickplan.local` via Firebase Auth Email/Password). Unauthenticated, anonymous, or non-password callers are strictly denied.
2. `users/{userId}` holds only non-sensitive profile fields (`username`, `displayName`, `createdAt`, `updatedAt`) and is strictly readable/writable only by its owner (`request.auth.uid == userId`). `allow list` on `users` is denied.
3. Shared team collections (`wmsBatches`, `outboundShipments`, `pickingReviews`) carry `teamId == 'pickplan-main'`. Every `allow list` query explicitly checks `resource.data.teamId == 'pickplan-main'`.
4. Subcollection docs (`wmsBatches/{batchId}/chunks/{chunkId}` and `pickingReviews/{reviewId}/payload/{partId}`) verify parent existence (`exists(...)` on `get`/`delete`, `existsAfter(...)` or `exists(...)` on `create`/`update`).
5. `workspaceState/active` updates must reference an existing/pending active `wmsBatches/{activeWmsBatchId}` document via `getAfter(...)`.
6. All ID path variables (`userId`, `batchId`, `chunkId`, `shipmentId`, `dateKey`, `reviewId`, `partId`) are validated via `isValidId()` (or exact 6-digit regex for `dateKey`).
7. Immutable fields (`createdAt`, `createdBy`, `username`, `referenceCode`, `dateKey`, `sequenceNo`, `snapshotKey`, `teamId`) cannot be changed on update.
8. All timestamps (`createdAt`, `updatedAt`, `savedAt`) must equal `request.time`.
9. Every `create` enforces `hasAll` + `hasOnly` (no shadow fields). Every `update` calls `isValid[Entity](incoming())` AND checks `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Unauthenticated read/write** to `workspaceState/active`, `wmsBatches`, `outboundShipments`, or `pickingReviews` -> `PERMISSION_DENIED`.
2. **Anonymous auth token** attempting to read or write `outboundShipments/SO-1` -> `PERMISSION_DENIED`.
3. **Cross-user profile read**: User A calls `get('/users/userB')` -> `PERMISSION_DENIED`.
4. **User list scraping**: Authenticated user calls `list('/users')` -> `PERMISSION_DENIED`.
5. **Shadow field injection on create**: `pickingReviews/rev-1` create includes extra `{ isAdmin: true }` -> `PERMISSION_DENIED`.
6. **Owner spoofing on create**: User A creates `wmsBatches/b1` with `createdBy: "userB"` -> `PERMISSION_DENIED`.
7. **Timestamp forgery**: `outboundShipments/SO-1` create sets `updatedAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
8. **Immutable field mutation**: Update on `pickingReviews/rev-1` alters `referenceCode` or `sequenceNo` -> `PERMISSION_DENIED`.
9. **Path ID poisoning**: Write to `/outboundShipments/` with 200-char ID or invalid chars (`$%`) -> `PERMISSION_DENIED`.
10. **Oversized string / array DoW**: `wmsBatches/b1/chunks/c0` with `rows.size() > 200` or `fileName.size() > 200` -> `PERMISSION_DENIED`.
11. **Counter manipulation**: Update on `counters/311226` decrementing `lastSequence` or jumping by more than +1 -> `PERMISSION_DENIED`.
12. **Orphaned subcollection write**: Create `pickingReviews/missing/payload/meta-0` where parent review does not exist -> `PERMISSION_DENIED`.
