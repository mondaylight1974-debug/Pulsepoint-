# PulsePilot Security Specification

## Data Invariants
1. Every document in `users`, `socialAccounts`, `posts`, `reminders`, `automations`, `chatMessages`, and `activityLogs` must have `ownerId == request.auth.uid`.
2. Users can only read, list, create, update, and delete documents they own (`request.auth.token.email_verified == true` for writes).
3. All document IDs must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars.
4. `ownerId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. `activityLogs` and `chatMessages` are append-only (no client updates); `activityLogs` cannot be modified or deleted by clients.
6. Posts reaching `archived` state cannot be edited back into active states without deleting/creating fresh records (Wait: users may unarchive via dedicated flow or we keep `published` records immutable except archiving!). Let's lock `archived` and keep `published` able to be archived only.
7. Arrays (`hashtags`, `platforms`) are strictly bounded (`<= 15` items / `<= 7` items) with element type verification on index 0.
8. Zero shadow fields allowed (`keys().hasOnly(...)` on create, `diff().affectedKeys().hasOnly(...)` on update).

## The "Dirty Dozen" Attack Payloads
1. Cross-user read: User B attempts `get /posts/{userAPostId}` -> DENIED.
2. Blanket list scrape: User B attempts `list /posts` without `where('ownerId', '==', userB)` -> DENIED.
3. Identity spoof on create: User A creates `/posts/p1` with `ownerId: userB` -> DENIED.
4. Unverified email write: User with `email_verified: false` attempts to create `/posts/p2` -> DENIED.
5. Shadow field injection: User A creates `/posts/p3` with extra field `isAdmin: true` -> DENIED.
6. ID poisoning: User A creates `/posts/${'a'.repeat(300)}` -> DENIED.
7. Timestamp spoofing: User A creates `/posts/p4` with client `createdAt: new Date(2020, 0, 1)` -> DENIED.
8. Immutable field overwrite: User A updates `/posts/p1` changing `ownerId` or `createdAt` -> DENIED.
9. Oversized caption DoS: User A updates `/posts/p1` with 10,000-char caption -> DENIED.
10. Unbounded array poisoning: User A creates `/posts/p5` with 25 hashtags -> DENIED.
11. Audit log tampering: User A attempts `update` or `delete` on `/activityLogs/log1` -> DENIED.
12. Published post rewrite: User A attempts to overwrite `caption` on a post whose `status == 'published'` -> DENIED.
