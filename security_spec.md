# Security Specification

## 1. Data Invariants
- A `UserProfile` document at `/users/{userId}` can only be read, created, or updated by its authenticated owner (`request.auth.uid == userId`).
- A `Character` document at `/characters/{characterId}` can only be created, updated, or deleted by its creator (`ownerId == request.auth.uid`). Read/list access is granted to its owner or when `isPublic == true`.
- A `Conversation` document at `/conversations/{conversationId}` and every child `Message` under `/conversations/{conversationId}/messages/{messageId}` are strictly private to the conversation owner (`ownerId == request.auth.uid`).
- A `Memory` document at `/memories/{memoryId}` is strictly private to its owner (`ownerId == request.auth.uid`).
- All timestamps (`createdAt`, `updatedAt`) are verified against `request.time`.
- All document IDs match `^[a-zA-Z0-9_\-]+$` and are bounded to 128 characters.

## 2. Adversarial Test Payloads
1. Cross-user profile read: User B attempts `get /users/{userA}` -> DENIED.
2. Shadow field on profile create: User A creates profile with `isAdmin: true` -> DENIED.
3. Forged character ownerId: User A creates character with `ownerId: userB` -> DENIED.
4. Invalid avatar scheme: Character created with `avatarUrl: "javascript:alert(1)"` -> DENIED.
5. Oversized character personality: `personality` length > 2000 -> DENIED.
6. Character ID poisoning: `characterId` containing spaces or > 128 chars -> DENIED.
7. Cross-user conversation list: User B lists `/conversations` without `ownerId == userB` filter -> DENIED.
8. Orphaned message creation: User B attempts to add a message inside User A's conversation -> DENIED.
9. Immutable ownerId mutation: User A updates `ownerId` on an existing memory -> DENIED.
10. Client-spoofed timestamp: User A creates memory with `createdAt` not equal to `request.time` -> DENIED.
11. Unbounded message payload: Message `content` length > 8000 -> DENIED.
12. Unauthenticated write: Signed-out user writes to `/memories/{id}` -> DENIED.
