# Security Specification (`Lisan`)

## 1. Data Invariants
1. User PII (`email`, private preferences, usage counters) lives exclusively under `/users/{userId}/private/{docId}` and is readable/writable only by `userId == request.auth.uid` or verified admin.
2. User learning progress (`/users/{userId}/progress/{wordId}`) and AI sessions (`/users/{userId}/ai_sessions/{sessionId}`) belong strictly to `userId` and verify `uid == request.auth.uid` on every write.
3. Community posts (`/community_posts/{postId}`) require verified email auth, immutable `authorUid == request.auth.uid` on create, `visibility == 'public'`, and atomic comment count updates when posting comments.
4. Curriculum words (`/curriculum_words/{wordId}`) are writable only by verified admins (`abodenoman2009@gmail.com` with `email_verified == true` or `/admins/{uid}` doc).
5. Moderation reports (`/reports/{reportId}`) are created only with `status == 'open'` and `reporterUid == request.auth.uid`, and can only be read or resolved by verified admins.
6. All document IDs match `^[a-zA-Z0-9_-]+$` (max 128 chars), all strings enforce `.size()` upper bounds, and all timestamps verify `request.time`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write on `/users/u1/private/info` -> `PERMISSION_DENIED`
2. Cross-user read on `/users/u2/private/info` by `u1` -> `PERMISSION_DENIED`
3. Cross-user write on `/users/u2/progress/word_1` by `u1` -> `PERMISSION_DENIED`
4. Identity spoofing: `u1` creating `/community_posts/p1` with `authorUid: "u2"` -> `PERMISSION_DENIED`
5. Shadow update: `u1` updating `/users/u1` adding ghost key `isAdmin: true` -> `PERMISSION_DENIED`
6. Email spoofing: user with `email: "abodenoman2009@gmail.com"` and `email_verified: false` writing `/curriculum_words/w1` -> `PERMISSION_DENIED`
7. Path poisoning: writing `/community_posts/<2000-char-id>` -> `PERMISSION_DENIED`
8. Timestamp forgery: creating `/community_posts/p1` with `createdAt` in the past instead of `request.time` -> `PERMISSION_DENIED`
9. State shortcutting: creating `/reports/r1` with `status: "resolved"` as non-admin -> `PERMISSION_DENIED`
10. Terminal state mutation: updating a resolved `/reports/r1` back to `"open"` as non-admin -> `PERMISSION_DENIED`
11. Unbounded payload: creating `/community_posts/p1` with `content` > 1000 chars -> `PERMISSION_DENIED`
12. Query scraping: `list` on `/users/{userId}/private` or `/reports` as non-admin -> `PERMISSION_DENIED`
