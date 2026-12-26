# Security Specification — Smart Debt Ledger (Scalable Merchant Firestore Database)

## 1. Roles & Master Source of Truth
- **Developer (Admin)**: Authenticated Firebase Auth user with `request.auth.token.email == 'albsrym039@gmail.com'` AND `request.auth.token.email_verified == true`. Can provision, suspend, reactivate, update, list, and manage all `/merchants/{merchantId}` accounts and inspect merchant databases.
- **Merchant (Tenant Owner)**: Authenticated Firebase Auth user created by the developer (Email/Password synthetic identity linked via `/merchants/{merchantId}.authUid`). Has access **strictly** to their own `/merchants/{merchantId}` document (read + bounded counter/timestamp updates) and their own subcollections (`contacts`, `transactions`, `meta`), **only** while `active == true` (Master Gate).

## 2. Data Invariants
1. Every document under `/merchants/{merchantId}` enforces `isValidId(merchantId)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
2. Plaintext merchant passwords are **never** stored in Firestore (`hasOnly(...)` blocks any `password` field).
3. Only the verified developer can `create` or `delete` `/merchants/{merchantId}`, change `active`, `authUid`, `activationCode`, or `createdByEmail`.
4. Suspending a merchant (`active: false`) **synchronously revokes** all read/write access to their `contacts`, `transactions`, and `meta` subcollections via the Master Gate `get(/merchants/$(merchantId))`.
5. `allow list` on `/merchants` enforces `isDeveloper() || resource.data.authUid == request.auth.uid` — no merchant can scrape other merchants.
6. Every subcollection document enforces `incoming().merchantId == merchantId`, strict key allowlists (`hasAll`/`hasOnly`), bounded strings, numeric sanity (`amount >= 0`, `contactsCount >= 0`, `transactionsCount >= 0`), and `updatedAt == request.time`.
7. `createdAt`, `id`, `merchantId`, and `createdByEmail` are immutable on update.
8. `/test/connection` and all unmatched paths are default-denied (`allow read, write: if false;`).

## 3. Adversarial "Dirty Dozen" Payloads (All Must Be Denied)
1. **Unauthenticated read** of `/merchants/mch_1` -> DENIED (`request.auth == null`).
2. **Cross-tenant read** (Merchant A reading `/merchants/mch_B/contacts/c1`) -> DENIED (Master Gate `authUid != request.auth.uid`).
3. **Merchant scraping** (`list /merchants` without `where('authUid', '==', uid)`) -> DENIED (`allow list` requires `isDeveloper() || resource.data.authUid == request.auth.uid`).
4. **Spoofed developer email** (`email: 'albsrym039@gmail.com'`, `email_verified: false`) -> DENIED (`isDeveloper()` requires `email_verified == true`).
5. **Suspended merchant access** (`active: false` trying to write `/contacts/c1`) -> DENIED (Master Gate checks `active == true`).
6. **Self-reactivation** (suspended merchant updating `active: true`) -> DENIED (only `isDeveloper()` may change `active`).
7. **Password/shadow field injection** (`password: '123456'` or `isAdmin: true` on `/merchants/mch_1`) -> DENIED (`hasOnly` allowlist).
8. **Auth UID hijacking** (merchant updating `authUid` on their own doc) -> DENIED (`affectedKeys().hasOnly(...)` excludes `authUid`).
9. **Cross-tenant subcollection injection** (writing `merchantId: 'mch_B'` inside `/merchants/mch_A/contacts/c1`) -> DENIED (`incoming().merchantId == merchantId`).
10. **Negative or NaN transaction amount** (`amount: -500` or string `"500"`) -> DENIED (`data.amount is number && data.amount >= 0`).
11. **Oversized string / ID poisoning** (`name` > 160 chars or `contactId` with `$` / > 128 chars) -> DENIED (`isValidId` + `.size()` checks).
12. **Client timestamp forgery** (`updatedAt: "2020-01-01T00:00:00Z"`) -> DENIED (`incoming().updatedAt == request.time`).
