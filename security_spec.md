# Firestore Security Specification

## 1. Data Invariants
1. Every operator document at `/users/{userId}` can only be read or created/updated by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), and `/users` cannot be listed.
2. Every mission document `/users/{userId}/missions/{missionId}` requires an existing parent `/users/{userId}` document (Master Gate), a valid mission ID in `['Kepler-Array', 'Helios-4', 'Europa-Clip']`, strict schema keys, bounded telemetry numbers, and `ownerId == request.auth.uid`.
3. Immutable ownership (`ownerId`, `missionId`, `createdAt`) cannot change on update, and `updatedAt` must equal `request.time`.
4. Every sync log entry `/users/{userId}/syncLogs/{logId}` requires an existing parent `/users/{userId}`, strict key validation, `ownerId == request.auth.uid`, and cannot be updated once written (`allow update: if false;`).
5. `allow list` on subcollections explicitly validates `resource.data.ownerId == request.auth.uid` (no blanket client delegation).

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Unauthenticated Read/Write**: `auth = null` attempting `get /users/u1/missions/Kepler-Array` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: `auth = { uid: 'u1', token: { email_verified: false } }` attempting `create /users/u1` -> `PERMISSION_DENIED`.
3. **Cross-User Spoof**: `auth = { uid: 'u2', token: { email_verified: true } }` creating `/users/u1/missions/Kepler-Array` with `ownerId: 'u2'` -> `PERMISSION_DENIED`.
4. **OwnerId Hijack**: `auth = { uid: 'u1', token: { email_verified: true } }` creating `/users/u1/missions/Kepler-Array` with `ownerId: 'u2'` -> `PERMISSION_DENIED`.
5. **Shadow Ghost Field**: `create /users/u1/missions/Kepler-Array` with extra `isAdmin: true` field -> `PERMISSION_DENIED`.
6. **ID Poisoning**: `create /users/u1/missions/../../evil` or 200-char ID -> `PERMISSION_DENIED`.
7. **Out-of-Bounds Telemetry**: `velocity: 999` or `inclination: -45` -> `PERMISSION_DENIED`.
8. **Type Poisoning**: `inclination: "23.4"` (string instead of number) -> `PERMISSION_DENIED`.
9. **Oversized String DoW**: `summary` > 240 chars in `/users/u1/syncLogs/l1` -> `PERMISSION_DENIED`.
10. **Client Timestamp Forgery**: `createdAt: Timestamp(1999-01-01)` != `request.time` -> `PERMISSION_DENIED`.
11. **Immutable Field Mutation**: `update /users/u1/missions/Kepler-Array` changing `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
12. **Audit Log Tampering / Orphaned Subcollection**: `update /users/u1/syncLogs/l1` or `create` without parent `/users/u1` -> `PERMISSION_DENIED`.
