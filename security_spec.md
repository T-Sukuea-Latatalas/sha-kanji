# Security Specification — 写。 (sha-kanji)

## 1. Data Invariants
1. A `/users/{userId}` document can only be read, created, or updated by `request.auth.uid == userId` with `email_verified == true`. No `list` or `delete` on `/users`.
2. `/users/{userId}/dailyLogs/{dateKey}` and `/users/{userId}/learnedSamples/{sampleId}` require parent profile ownership (`get(/databases/$(database)/documents/users/$(userId)).data.ownerId == request.auth.uid`) or strict matching `ownerId == request.auth.uid` on every write, and `resource.data.ownerId == request.auth.uid` on every `list`.
3. Every `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
4. `ownerId` and `createdAt` are immutable on update.
5. `/globalConfig/vocabSource` and `/globalVocab/{entryId}` are readable only by authenticated, email-verified users, and writable (`create`, `update`, `delete`) exclusively by the verified admin (`sukueapc1weei@gmail.com` with `email_verified == true`).
6. No email addresses, phone numbers, or OAuth tokens are ever stored in Firestore.
7. Every string and list has explicit `.size()` bounds; `keys().hasAll(...)` and `keys().hasOnly(...)` block shadow fields.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Cross-user profile read**: User B reads `/users/userA`.
2. **Cross-user profile write**: User B creates `/users/userA` with `ownerId: "userA"`.
3. **Owner spoofing**: User A creates `/users/userA` with `ownerId: "userB"`.
4. **Shadow field on profile**: User A updates `/users/userA` adding `isAdmin: true`.
5. **Unverified admin spoof**: User with `email: "sukueapc1weei@gmail.com"` and `email_verified: false` writes `/globalConfig/vocabSource`.
6. **Non-admin global vocab write**: Regular verified user creates `/globalVocab/entry-1`.
7. **Non-admin spreadsheet pointer tamper**: Regular verified user updates `/globalConfig/vocabSource`.
8. **Client timestamp forgery**: User A creates `/users/userA/dailyLogs/2026-12-26` with `updatedAt: 2020-01-01`.
9. **Oversized userName**: User A creates `/users/userA` with `userName` length 100 (`> 24`).
10. **Invalid path ID poisoning**: User A creates `/users/userA/dailyLogs/invalid_key_123456`.
11. **Oversized/wrong-length grid**: User A creates `/users/userA/learnedSamples/s1` with `grid: [1, 2, 3]` (`!= 256`).
12. **Blanket users list**: User A runs `list` on `/users`.
