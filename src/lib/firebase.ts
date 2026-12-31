import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithRedirect,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  deleteUser,
  reauthenticateWithPopup,
  reauthenticateWithCredential,
  EmailAuthProvider,
  browserLocalPersistence,
  setPersistence,
  signOut,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getCountFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  Character,
  ChatEngine,
  ChatMessage,
  Conversation,
  FollowRecord,
  MemoryCategory,
  MemoryImportance,
  MemoryItem,
  UserProfile,
  WorldComment,
  WorldPost,
} from '../types';
import { LIMITS, isValidAvatarUrl, sanitizeId, truncate } from './validation';

const runtimeFirebaseConfig = {
  ...firebaseConfig,
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey,
};

const app = initializeApp(runtimeFirebaseConfig);
export const db = getFirestore(app, runtimeFirebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
// Persist the signed-in session across reloads and browser restarts until the user signs out.
export const authPersistenceReady = setPersistence(auth, browserLocalPersistence);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function createClientId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return sanitizeId(`${prefix}_${Date.now()}_${random}`);
}

// Auth actions
export async function signInWithGoogle(): Promise<User> {
  await authPersistenceReady;
  // Redirect-based Google auth avoids popup APIs that may be unavailable in embedded browsers.
  await signInWithRedirect(auth, googleProvider);
  // The browser navigates away; onAuthStateChanged completes profile setup after returning.
  throw new Error('Redirecting to Google sign-in...');
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  await authPersistenceReady;
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function registerWithEmail(
  displayName: string,
  email: string,
  password: string
): Promise<User> {
  await authPersistenceReady;
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const safeName = truncate(displayName, LIMITS.displayNameMax) || 'Member';
  await updateProfile(cred.user, { displayName: safeName });
  await ensureUserProfile(cred.user, safeName);
  return cred.user;
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

const inFlightProfiles = new Map<string, Promise<UserProfile>>();

// User Profile
export async function ensureUserProfile(user: User, fallbackName?: string): Promise<UserProfile> {
  const existingPromise = inFlightProfiles.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<UserProfile> => {
    const path = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);

    // Ensure the auth token is ready for Firestore rules immediately after sign-in
    await user.getIdToken();

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const email = truncate(user.email || `${user.uid}@local.vesper`, LIMITS.emailMax);
    const displayName = truncate(
      fallbackName || user.displayName || email.split('@')[0] || 'Member',
      LIMITS.displayNameMax
    );
    const cleanPhotoURL =
      user.photoURL && user.photoURL.startsWith('https://')
        ? truncate(user.photoURL, LIMITS.avatarUrlMax)
        : undefined;

    const profile: UserProfile = {
      uid: user.uid,
      displayName,
      email,
      ...(cleanPhotoURL ? { photoURL: cleanPhotoURL } : {}),
      preferredEngine: 'auto',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(ref, profile);
      return profile;
    } catch (error) {
      // Handle multi-tab / simultaneous creation race where the profile was just created
      const retrySnap = await getDoc(ref).catch(() => null);
      if (retrySnap?.exists()) {
        return retrySnap.data() as UserProfile;
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  })();

  inFlightProfiles.set(user.uid, task);
  try {
    return await task;
  } finally {
    inFlightProfiles.delete(user.uid);
  }
}

export async function updatePreferredEngine(uid: string, engine: ChatEngine): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredEngine: engine,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserDisplayName(uid: string, displayName: string): Promise<string> {
  const safeName = truncate(displayName, LIMITS.displayNameMax) || 'Member';
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: safeName,
      updatedAt: serverTimestamp(),
    });
    if (auth.currentUser && auth.currentUser.uid === uid) {
      await updateProfile(auth.currentUser, { displayName: safeName });
    }
    return safeName;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Custom Characters
export async function loadCharactersForUser(uid: string | null): Promise<Character[]> {
  const path = 'characters';
  try {
    const publicQuery = query(
      collection(db, path),
      where('isPublic', '==', true),
      limit(50)
    );
    const publicSnap = await getDocs(publicQuery);
    const map = new Map<string, Character>();
    publicSnap.forEach((d) => map.set(d.id, d.data() as Character));

    if (uid) {
      const ownQuery = query(
        collection(db, path),
        where('ownerId', '==', uid),
        limit(50)
      );
      const ownSnap = await getDocs(ownQuery);
      ownSnap.forEach((d) => map.set(d.id, d.data() as Character));
    }

    return Array.from(map.values());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCharacter(
  uid: string,
  input: Omit<Character, 'id' | 'ownerId' | 'createdAt' | 'updatedAt' | 'isBuiltIn'>,
  existingId?: string
): Promise<Character> {
  const id = existingId ? sanitizeId(existingId) : createClientId('char');
  const path = `characters/${id}`;
  try {
    const payload = {
      id,
      ownerId: uid,
      name: truncate(input.name, LIMITS.characterNameMax),
      tagline: truncate(input.tagline, LIMITS.taglineMax),
      category: truncate(input.category || '', LIMITS.categoryMax) || 'Custom',
      personality: truncate(input.personality, LIMITS.personalityMax),
      background: truncate(input.background, LIMITS.backgroundMax),
      dialogueStyle: truncate(input.dialogueStyle || '', LIMITS.dialogueStyleMax),
      intro: truncate(input.intro || '', LIMITS.introMax),
      greeting: truncate(input.greeting, LIMITS.greetingMax),
      voiceName: input.voiceName,
      voiceStyle: truncate(input.voiceStyle, LIMITS.voiceStyleMax),
      avatarUrl: truncate(input.avatarUrl, LIMITS.avatarUrlMax),
      chatBackgroundUrl: truncate(input.chatBackgroundUrl || '', LIMITS.chatBackgroundUrlMax),
      isPublic: Boolean(input.isPublic),
    };

    const ref = doc(db, 'characters', id);
    if (existingId) {
      await updateDoc(ref, {
        name: payload.name,
        tagline: payload.tagline,
        category: payload.category,
        personality: payload.personality,
        background: payload.background,
        dialogueStyle: payload.dialogueStyle,
        intro: payload.intro,
        greeting: payload.greeting,
        voiceName: payload.voiceName,
        voiceStyle: payload.voiceStyle,
        avatarUrl: payload.avatarUrl,
        chatBackgroundUrl: payload.chatBackgroundUrl,
        isPublic: payload.isPublic,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return payload;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function toggleCharacterVisibility(
  characterId: string,
  isPublic: boolean
): Promise<void> {
  const path = `characters/${characterId}`;
  try {
    await updateDoc(doc(db, 'characters', characterId), {
      isPublic: Boolean(isPublic),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCharacter(characterId: string): Promise<void> {
  const path = `characters/${characterId}`;
  try {
    await deleteDoc(doc(db, 'characters', characterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Conversations & Messages
export async function loadConversations(uid: string): Promise<Conversation[]> {
  const path = 'conversations';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Conversation);
  } catch {
    // Fallback without orderBy if composite index is still building
    try {
      const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as Conversation);
      return list.sort((a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
  }
}

export function getTimeMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    const fn = (ts as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn.call(ts);
  }
  return 0;
}

export async function loadMessages(uid: string, conversationId: string): Promise<ChatMessage[]> {
  const path = `conversations/${conversationId}/messages`;
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(120)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ChatMessage);
  } catch {
    try {
      const q = query(
        collection(db, 'conversations', conversationId, 'messages'),
        where('ownerId', '==', uid),
        limit(120)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as ChatMessage)
        .sort((a, b) => getTimeMs(a.createdAt) - getTimeMs(b.createdAt));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
  }
}

const inFlightConversations = new Map<string, Promise<Conversation>>();

export async function ensureConversation(
  uid: string,
  character: Character
): Promise<Conversation> {
  const convId = sanitizeId(`conv_${uid.slice(0, 12)}_${character.id}`);
  const existingPromise = inFlightConversations.get(convId);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<Conversation> => {
    const path = `conversations/${convId}`;
    const ref = doc(db, 'conversations', convId);

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (snap.exists()) {
      return snap.data() as Conversation;
    }

    const conv: Conversation = {
      id: convId,
      ownerId: uid,
      characterId: sanitizeId(character.id),
      characterName: truncate(character.name, LIMITS.characterNameMax),
      characterAvatar: truncate(character.avatarUrl, LIMITS.avatarUrlMax),
      characterTagline: truncate(character.tagline, LIMITS.taglineMax),
      lastMessage: truncate(character.greeting, LIMITS.lastMessageMax),
      messageCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(ref, conv);
      const msgId = createClientId('msg');
      batch.set(doc(db, 'conversations', convId, 'messages', msgId), {
        id: msgId,
        ownerId: uid,
        conversationId: convId,
        role: 'assistant',
        content: truncate(character.greeting, LIMITS.messageMax),
        modelUsed: 'Greeting',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return conv;
    } catch (error) {
      const retrySnap = await getDoc(ref).catch(() => null);
      if (retrySnap?.exists()) {
        return retrySnap.data() as Conversation;
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  })();

  inFlightConversations.set(convId, task);
  try {
    return await task;
  } finally {
    inFlightConversations.delete(convId);
  }
}

export async function persistMessagePair(
  uid: string,
  conversation: Conversation,
  character: Character,
  userText: string,
  assistantText: string,
  modelUsed: string,
  newTotalCount: number
): Promise<{ userMsgId: string; assistantMsgId: string }> {
  const convId = conversation.id;
  const path = `conversations/${convId}/messages`;
  try {
    const batch = writeBatch(db);
    const userMsgId = createClientId('msg');
    const assistantMsgId = createClientId('msg');

    batch.set(doc(db, 'conversations', convId, 'messages', userMsgId), {
      id: userMsgId,
      ownerId: uid,
      conversationId: convId,
      role: 'user',
      content: truncate(userText, LIMITS.messageMax),
      modelUsed: 'User',
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'conversations', convId, 'messages', assistantMsgId), {
      id: assistantMsgId,
      ownerId: uid,
      conversationId: convId,
      role: 'assistant',
      content: truncate(assistantText, LIMITS.messageMax),
      modelUsed: truncate(modelUsed, 60),
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'conversations', convId), {
      characterName: truncate(character.name, LIMITS.characterNameMax),
      characterAvatar: truncate(character.avatarUrl, LIMITS.avatarUrlMax),
      characterTagline: truncate(character.tagline, LIMITS.taglineMax),
      lastMessage: truncate(assistantText, LIMITS.lastMessageMax),
      messageCount: newTotalCount,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return { userMsgId, assistantMsgId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteConversation(uid: string, conversationId: string): Promise<void> {
  const convPath = `conversations/${conversationId}`;
  const messagesPath = `conversations/${conversationId}/messages`;

  while (true) {
    let msgSnap;
    try {
      msgSnap = await getDocs(
        query(
          collection(db, 'conversations', conversationId, 'messages'),
          where('ownerId', '==', uid),
          limit(100)
        )
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, messagesPath);
    }

    if (msgSnap.empty) break;

    try {
      const batch = writeBatch(db);
      msgSnap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, messagesPath);
    }

    if (msgSnap.size < 100) break;
  }

  try {
    await deleteDoc(doc(db, 'conversations', conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, convPath);
  }
}

export async function clearConversationMessages(
  uid: string,
  conversationId: string,
  character: Character
): Promise<ChatMessage> {
  const path = `conversations/${conversationId}/messages`;
  try {
    while (true) {
      const msgSnap = await getDocs(
        query(
          collection(db, 'conversations', conversationId, 'messages'),
          where('ownerId', '==', uid),
          limit(200)
        )
      );
      if (msgSnap.empty) break;
      const batch = writeBatch(db);
      msgSnap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      if (msgSnap.size < 200) break;
    }

    const msgId = createClientId('msg');
    const greeting = truncate(character.greeting, LIMITS.messageMax);
    const batch = writeBatch(db);
    batch.set(doc(db, 'conversations', conversationId, 'messages', msgId), {
      id: msgId,
      ownerId: uid,
      conversationId,
      role: 'assistant',
      content: greeting,
      modelUsed: 'Greeting',
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversations', conversationId), {
      lastMessage: truncate(character.greeting, LIMITS.lastMessageMax),
      messageCount: 1,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      id: msgId,
      ownerId: uid,
      conversationId,
      role: 'assistant',
      content: greeting,
      modelUsed: 'Greeting',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Long-Term Memories
export async function loadMemories(uid: string, characterId?: string): Promise<MemoryItem[]> {
  const path = 'memories';
  try {
    const q = characterId
      ? query(
          collection(db, path),
          where('ownerId', '==', uid),
          where('characterId', '==', sanitizeId(characterId)),
          limit(60)
        )
      : query(collection(db, path), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as MemoryItem)
      .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addMemory(
  uid: string,
  characterId: string,
  characterName: string,
  fact: string,
  category: MemoryCategory,
  importance: MemoryImportance = 'normal'
): Promise<MemoryItem> {
  const id = createClientId('mem');
  const path = `memories/${id}`;
  try {
    const payload: MemoryItem = {
      id,
      ownerId: uid,
      characterId: sanitizeId(characterId),
      characterName: truncate(characterName, LIMITS.characterNameMax),
      fact: truncate(fact, LIMITS.memoryMax),
      category,
      importance,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'memories', id), payload);
    return { ...payload, createdAt: Date.now(), updatedAt: Date.now() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemory(
  memoryId: string,
  updates: { fact: string; category: MemoryCategory; importance: MemoryImportance }
): Promise<void> {
  const path = `memories/${memoryId}`;
  try {
    await updateDoc(doc(db, 'memories', memoryId), {
      fact: truncate(updates.fact, LIMITS.memoryMax),
      category: updates.category,
      importance: updates.importance,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemory(memoryId: string): Promise<void> {
  const path = `memories/${memoryId}`;
  try {
    await deleteDoc(doc(db, 'memories', memoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reauthenticateCurrentUserWithGoogle(): Promise<void> {
  if (!auth.currentUser) throw new Error('You are signed out. Please sign in again.');
  await reauthenticateWithPopup(auth.currentUser, googleProvider);
}

export async function reauthenticateCurrentUserWithPassword(password: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser?.email) throw new Error('No email/password account is currently signed in.');
  const credential = EmailAuthProvider.credential(currentUser.email, password);
  await reauthenticateWithCredential(currentUser, credential);
}

export async function deleteUserAccountAndData(
  uid: string,
  onProgress?: (status: string) => void
): Promise<void> {
  // 1. Delete all memories
  onProgress?.('Deleting saved memories...');
  while (true) {
    const snap = await getDocs(
      query(collection(db, 'memories'), where('ownerId', '==', uid), limit(200))
    );
    if (snap.empty) break;
    const batch = writeBatch(db);
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (snap.size < 200) break;
  }

  // 2. Delete all conversations and their nested messages
  onProgress?.('Deleting conversations and messages...');
  while (true) {
    const convSnap = await getDocs(
      query(collection(db, 'conversations'), where('ownerId', '==', uid), limit(50))
    );
    if (convSnap.empty) break;
    for (const convDoc of convSnap.docs) {
      await deleteConversation(uid, convDoc.id);
    }
    if (convSnap.size < 50) break;
  }

  // 3. Delete all characters created by this user
  onProgress?.('Deleting your created characters...');
  while (true) {
    const charSnap = await getDocs(
      query(collection(db, 'characters'), where('ownerId', '==', uid), limit(200))
    );
    if (charSnap.empty) break;
    const batch = writeBatch(db);
    charSnap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (charSnap.size < 200) break;
  }

  // 4. Delete all World posts by this user
  onProgress?.('Deleting your World posts...');
  while (true) {
    const postSnap = await getDocs(
      query(collection(db, 'worldPosts'), where('ownerId', '==', uid), limit(200))
    );
    if (postSnap.empty) break;
    const batch = writeBatch(db);
    postSnap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (postSnap.size < 200) break;
  }

  // 5. Delete outgoing follow records owned by this user
  onProgress?.('Removing follow connections...');
  while (true) {
    const followSnap = await getDocs(
      query(collection(db, 'follows'), where('followerId', '==', uid), limit(200))
    );
    if (followSnap.empty) break;
    const batch = writeBatch(db);
    followSnap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (followSnap.size < 200) break;
  }

  // 6. Delete user profile document
  onProgress?.('Removing account profile...');
  await deleteDoc(doc(db, 'users', uid));

  // 5. Clear local chat preferences for this browser
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('vesper_')) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage access errors
  }

  // 6. Delete Firebase Authentication record
  if (auth.currentUser && auth.currentUser.uid === uid) {
    onProgress?.('Deleting login account...');
    await deleteUser(auth.currentUser);
  }
}

export async function deleteAllConversations(uid: string): Promise<void> {
  const path = 'conversations';
  while (true) {
    let snap;
    try {
      snap = await getDocs(
        query(collection(db, path), where('ownerId', '==', uid), limit(50))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
    if (snap.empty) break;
    for (const convDoc of snap.docs) {
      await deleteConversation(uid, convDoc.id);
    }
    if (snap.size < 50) break;
  }
}

// Public Live World Feed
export function subscribeWorldPosts(
  onUpdate: (posts: WorldPost[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(
    collection(db, 'worldPosts'),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as WorldPost);
      onUpdate(list);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function loadWorldPostsOnce(): Promise<WorldPost[]> {
  const path = 'worldPosts';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as WorldPost);
  } catch {
    try {
      const q = query(collection(db, path), limit(60));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as WorldPost)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
  }
}

export async function createWorldPost(
  user: User,
  rawContent: string,
  rawImageUrl?: string
): Promise<WorldPost> {
  const id = createClientId('post');
  const path = `worldPosts/${id}`;
  const content = truncate(rawContent, LIMITS.worldPostMax);
  const imageUrl = rawImageUrl?.trim() ? truncate(rawImageUrl, LIMITS.avatarUrlMax) : '';
  const authorName = truncate(
    user.displayName || user.email?.split('@')[0] || 'Member',
    LIMITS.displayNameMax
  );
  const authorAvatar =
    user.photoURL && user.photoURL.startsWith('https://')
      ? truncate(user.photoURL, LIMITS.avatarUrlMax)
      : '';

  const docData = {
    id,
    ownerId: user.uid,
    authorName,
    ...(authorAvatar ? { authorAvatar } : {}),
    content,
    ...(imageUrl ? { imageUrl } : {}),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'worldPosts', id), docData);
    return {
      ...docData,
      createdAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteWorldPost(postId: string): Promise<void> {
  const path = `worldPosts/${postId}`;
  try {
    await deleteDoc(doc(db, 'worldPosts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// World Post Likes & Comments
export async function getWorldPostEngagement(
  postId: string,
  uid: string | null
): Promise<{ likeCount: number; liked: boolean; commentCount: number }> {
  const likesCol = collection(db, 'worldPosts', postId, 'likes');
  const commentsCol = collection(db, 'worldPosts', postId, 'comments');
  try {
    const [likeSnap, commentSnap, myLikeSnap] = await Promise.all([
      getCountFromServer(likesCol),
      getCountFromServer(commentsCol),
      uid ? getDoc(doc(db, 'worldPosts', postId, 'likes', uid)) : Promise.resolve(null),
    ]);
    return {
      likeCount: likeSnap.data().count,
      commentCount: commentSnap.data().count,
      liked: Boolean(myLikeSnap?.exists()),
    };
  } catch {
    return { likeCount: 0, commentCount: 0, liked: false };
  }
}

export async function toggleWorldPostLike(
  postId: string,
  uid: string,
  currentlyLiked: boolean
): Promise<void> {
  const path = `worldPosts/${postId}/likes/${uid}`;
  const ref = doc(db, 'worldPosts', postId, 'likes', uid);
  try {
    if (currentlyLiked) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      currentlyLiked ? OperationType.DELETE : OperationType.CREATE,
      path
    );
  }
}

export async function loadWorldComments(postId: string): Promise<WorldComment[]> {
  const path = `worldPosts/${postId}/comments`;
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as WorldComment);
  } catch {
    try {
      const q = query(collection(db, path), limit(60));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as WorldComment)
        .sort((a, b) => getTimeMs(a.createdAt) - getTimeMs(b.createdAt));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
  }
}

export async function createWorldComment(
  user: User,
  postId: string,
  rawContent: string
): Promise<WorldComment> {
  const id = createClientId('cmt');
  const path = `worldPosts/${postId}/comments/${id}`;
  const content = truncate(rawContent, LIMITS.worldCommentMax);
  const authorName = truncate(
    user.displayName || user.email?.split('@')[0] || 'Member',
    LIMITS.displayNameMax
  );
  const authorAvatar =
    user.photoURL && user.photoURL.startsWith('https://')
      ? truncate(user.photoURL, LIMITS.avatarUrlMax)
      : '';

  const docData = {
    id,
    postId,
    ownerId: user.uid,
    authorName,
    ...(authorAvatar ? { authorAvatar } : {}),
    content,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'worldPosts', postId, 'comments', id), docData);
    return {
      ...docData,
      createdAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteWorldComment(postId: string, commentId: string): Promise<void> {
  const path = `worldPosts/${postId}/comments/${commentId}`;
  try {
    await deleteDoc(doc(db, 'worldPosts', postId, 'comments', commentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteSingleMessage(
  conversationId: string,
  messageId: string
): Promise<void> {
  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'conversations', conversationId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateMessageContent(
  conversationId: string,
  messageId: string,
  content: string,
  updateConversationPreview = false
): Promise<string> {
  const cleaned = content.trim().slice(0, 8000);
  if (!cleaned) {
    throw new Error('Message content cannot be empty.');
  }
  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
      content: cleaned,
    });
    if (updateConversationPreview) {
      await updateDoc(doc(db, 'conversations', conversationId), {
        lastMessage: cleaned.slice(0, 400),
        updatedAt: serverTimestamp(),
      });
    }
    return cleaned;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Creator Follow / Followers (zero PII stored)
export function getFollowId(followerId: string, targetId: string): string {
  return sanitizeId(`${followerId}_${targetId}`);
}

export async function getFollowCounts(
  uid: string
): Promise<{ followers: number; following: number }> {
  try {
    const [followersSnap, followingSnap] = await Promise.all([
      getCountFromServer(query(collection(db, 'follows'), where('targetId', '==', uid))),
      getCountFromServer(query(collection(db, 'follows'), where('followerId', '==', uid))),
    ]);
    return {
      followers: followersSnap.data().count,
      following: followingSnap.data().count,
    };
  } catch {
    return { followers: 0, following: 0 };
  }
}

export async function listFollowers(uid: string): Promise<FollowRecord[]> {
  const path = 'follows';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('targetId', '==', uid), limit(100))
    );
    return snap.docs
      .map((d) => d.data() as FollowRecord)
      .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listFollowing(uid: string): Promise<FollowRecord[]> {
  const path = 'follows';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('followerId', '==', uid), limit(100))
    );
    return snap.docs
      .map((d) => d.data() as FollowRecord)
      .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function followCreator(
  user: User,
  targetId: string,
  targetName: string,
  targetAvatar?: string
): Promise<FollowRecord> {
  const safeTargetId = sanitizeId(targetId);
  if (safeTargetId === user.uid) {
    throw new Error('You cannot follow yourself.');
  }
  const followId = getFollowId(user.uid, safeTargetId);
  const path = `follows/${followId}`;
  const followerName = truncate(user.displayName || 'Member', LIMITS.displayNameMax) || 'Member';
  const safeTargetName = truncate(targetName || 'Creator', LIMITS.displayNameMax) || 'Creator';
  const followerAvatar =
    user.photoURL && isValidAvatarUrl(user.photoURL) && user.photoURL.length <= LIMITS.avatarUrlMax
      ? user.photoURL
      : '';
  const safeTargetAvatar =
    targetAvatar && isValidAvatarUrl(targetAvatar) && targetAvatar.length <= LIMITS.avatarUrlMax
      ? targetAvatar
      : '';

  const docData = {
    id: followId,
    followerId: user.uid,
    targetId: safeTargetId,
    followerName,
    ...(followerAvatar ? { followerAvatar } : {}),
    targetName: safeTargetName,
    ...(safeTargetAvatar ? { targetAvatar: safeTargetAvatar } : {}),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'follows', followId), docData);
    return {
      ...docData,
      createdAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function unfollowCreator(followerId: string, targetId: string): Promise<void> {
  const followId = getFollowId(followerId, sanitizeId(targetId));
  const path = `follows/${followId}`;
  try {
    await deleteDoc(doc(db, 'follows', followId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
