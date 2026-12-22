# Security Specification — Smart Debt Ledger (Firebase Auth + Firestore)

## 1. Data Invariants
1. Every document in `/users/{userId}` belongs strictly to the authenticated user whose `request.auth.uid == userId`.
2. Users can only read (`get`) their own `/users/{userId}` document. Collection listing (`allow list`) is strictly denied.
3. Users must have a verified email (`request.auth.token.email_verified == true`) for creating or updating their profile.
4. `uid`, `role` (`"owner"`), and `createdAt` are immutable after document creation.
5. `createdAt` and `updatedAt` must equal server `request.time`.
6. No extra/shadow fields are allowed (`keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update).
7. Document IDs must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
8. `/test/connection` and all unmatched paths are default-denied (`allow read, write: if false;`).

## 2. Adversarial "Dirty Dozen" Payloads (All Must Be Denied)
1. **Unauthenticated read** of `/users/abc` -> DENIED (`request.auth == null`).
2. **Cross-user PII read** (`userA` reading `/users/userB`) -> DENIED (`!isOwner(userId)`).
3. **Collection list scraping** (`list /users`) -> DENIED (`allow list: if false`).
4. **Unverified email write** (`email_verified: false`) -> DENIED (`!isVerified()`).
5. **Identity spoofing on create** (`uid: "victim"` at `/users/attacker`) -> DENIED (`data.uid == request.auth.uid`).
6. **Self-assigned admin role** (`role: "admin"`) -> DENIED (`data.role == 'owner'`).
7. **Shadow field injection** (`isAdmin: true` on create/update) -> DENIED (`hasOnly`).
8. **Role escalation on update** (changing `role` from `"owner"` to `"admin"`) -> DENIED (`incoming().role == existing().role`).
9. **Immutable timestamp tampering** (changing `createdAt` on update or forging client timestamp on create) -> DENIED (`== request.time` / `== existing().createdAt`).
10. **Oversized string poisoning** (`displayName` > 120 chars or `email` > 200 chars or `photoURL` > 500 chars) -> DENIED (`.size()` guards).
11. **Invalid ID poisoning** (`/users/bad$id` or > 128 chars) -> DENIED (`isValidId(userId)`).
12. **Client deletion of profile** (`delete /users/userA`) -> DENIED (`allow delete: if false`).
