# Security Specification — Road to 2000 Elo Firestore Mirror

## 1. Data Invariants
1. **Verified User & Read-Only Viewer Boundary**: No unauthenticated or unverified user (`email_verified != true`) may read `/players`, `/dailyRecords`, `/users`, or `/googleAccounts`. Verified non-owner Google users may ONLY read `/players/alpharomeo1500` and its `dailyRecords` if their `/googleAccounts/{uid}` status is `'active'` (never suspended/blocked), and have ZERO write privileges on `/players/**`, `/broadcastMessages/**`, `/siteActivity/**`, `/blockedIpHashes/**`, or `/securityControl/**`.
2. **Strict Ownership & PII Isolation**: Every `PlayerMirror` and `DailySyncRecord` write requires verified Owner (`isAdmin() || ownerUid == request.auth.uid`). Every `GoogleAccount` document contains PII (`email`, `lastIp`, `ipHistory`) and may ONLY be `get`-read by `accountId == request.auth.uid || isAdmin()`, and `list`-queried strictly by `isAdmin()`.
3. **Self-Role & Moderation Escalation Lock**: On `/googleAccounts/{accountId}`, non-admin users CANNOT set `role: 'owner'`, CANNOT set `status` to anything other than `'active'` on create, and CANNOT modify `status`, `statusReason`, `role`, `customName`, `customTag`, `tagColor`, `adminNote`, `uid`, `email`, `firstSeenAt`, or `createdAt` on update.
4. **Parent Gate Relational Sync & Global A2F Revocation**: `DailySyncRecord` requires parent `/players/{playerId}` ownership (`existsAfter/getAfter`). `/securityControl/global` contains zero PII and is writable strictly by `isAdmin()`.
5. **Temporal & Structural Integrity**: `createdAt == request.time` on creation and immutable on update; `updatedAt == request.time` on every write. Exact `hasAll` / `hasOnly` field allowlists prevent shadow fields.

## 2. "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read**: `get(/players/alpharomeo1500)` with `auth = null`.
2. **Unverified Email Spoof**: `setDoc(/players/alpharomeo1500)` with `email = 'romeo.brawlstars59@gmail.com'` and `email_verified = false`.
3. **Cross-Tenant Identity Spoofing**: Non-owner Google user attempts to write or update `/players/alpharomeo1500` or its `dailyRecords`.
4. **Shadow Field Injection**: Create `/players/alpharomeo1500` or `/googleAccounts/{uid}` with extra `isAdmin: true` field.
5. **Client Timestamp Forgery**: Create `/players/alpharomeo1500` with `createdAt: '2020-01-01T00:00:00Z'` instead of `request.time`.
6. **Immutable `createdAt` / `firstSeenAt` Tampering**: Update `/players/alpharomeo1500` or `/googleAccounts/{uid}` while modifying `createdAt` or `firstSeenAt`.
7. **Privilege Escalation on `/googleAccounts`**: Viewer creates or updates own `/googleAccounts/{uid}` setting `role: 'owner'` or unblocking own `status: 'active'`.
8. **Path ID Poisoning (Denial of Wallet)**: Create `/players/<1.5KB-junk-id>` or `/players/Alpha!Invalid` violating `^[a-z0-9_\-]+$` / `size() <= 40`.
9. **Orphaned Daily Record**: Create `/players/unknown_player/dailyRecords/2026-11-10` when parent `/players/unknown_player` does not exist.
10. **Daily Record `dayKey` Mismatch**: Create `/players/alpharomeo1500/dailyRecords/2026-11-10` with `dayKey: '2026-11-11'`.
11. **Value Type / Bounds Poisoning**: Update `bestRating: 99999` or `customName` > 80 chars or `ipHistory` > 10 items.
12. **Blanket List Query Scraping & PII Leak**: Non-owner authenticated user executes `list` on `/googleAccounts`, `/users`, or `/visitors`.
13. **Unauthorized Global A2F Revocation**: Non-admin user attempts write to `/securityControl/global`.

