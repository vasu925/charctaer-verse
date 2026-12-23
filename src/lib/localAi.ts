import { Character, MemoryItem } from '../types';

export type LocalAiState = 'idle' | 'loading' | 'ready' | 'error';
export type LocalAiBackend = 'webgpu' | 'wasm';

export interface LocalAiSnapshot {
  state: LocalAiState;
  progress: number;
  statusText: string;
  backend: LocalAiBackend | null;
  error: string;
}

interface PendingGeneration {
  characterName: string;
  onDelta: (chunk: string) => void;
  resolve: (result: { reply: string; backend: LocalAiBackend }) => void;
  reject: (err: Error) => void;
}

type WorkerMessage =
  | { type: 'progress'; progress: number; status: string }
  | { type: 'ready'; modelId: string; backend: LocalAiBackend }
  | { type: 'token'; requestId: string; text: string }
  | { type: 'done'; requestId: string; reply: string; backend: LocalAiBackend }
  | { type: 'error'; requestId?: string; error: string };

const LOCAL_MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';

let worker: Worker | null = null;
let snapshot: LocalAiSnapshot = {
  state: 'idle',
  progress: 0,
  statusText: '',
  backend: null,
  error: '',
};

const listeners = new Set<(snap: LocalAiSnapshot) => void>();
const pendingRequests = new Map<string, PendingGeneration>();
let readyWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];

function emit(patch: Partial<LocalAiSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function getWorker(): Worker {
  if (worker) return worker;

  worker = new Worker(new URL('../workers/localAi.worker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const data = event.data;

    if (data.type === 'progress') {
      emit({
        state: 'loading',
        progress: data.progress,
        statusText: data.status,
        error: '',
      });
      return;
    }

    if (data.type === 'ready') {
      emit({
        state: 'ready',
        progress: 100,
        statusText: data.backend === 'webgpu' ? 'On-device GPU ready' : 'On-device CPU ready',
        backend: data.backend,
        error: '',
      });
      const waiters = readyWaiters;
      readyWaiters = [];
      for (const w of waiters) w.resolve();
      return;
    }

    if (data.type === 'token') {
      const pending = pendingRequests.get(data.requestId);
      if (pending) pending.onDelta(data.text);
      return;
    }

    if (data.type === 'done') {
      const pending = pendingRequests.get(data.requestId);
      if (pending) {
        pendingRequests.delete(data.requestId);
        pending.resolve({
          reply: stripSpeakerPrefix(data.reply, pending.characterName),
          backend: data.backend,
        });
      }
      return;
    }

    if (data.type === 'error') {
      const err = new Error(data.error || 'On-device AI encountered an error.');
      if (data.requestId) {
        const pending = pendingRequests.get(data.requestId);
        if (pending) {
          pendingRequests.delete(data.requestId);
          pending.reject(err);
          return;
        }
      }
      emit({
        state: 'error',
        error: err.message,
        statusText: '',
      });
      const waiters = readyWaiters;
      readyWaiters = [];
      for (const w of waiters) w.reject(err);
    }
  };

  worker.onerror = (ev) => {
    const msg = ev.message || 'Could not start the on-device AI worker.';
    emit({ state: 'error', error: msg, statusText: '' });
    const err = new Error(msg);
    const waiters = readyWaiters;
    readyWaiters = [];
    for (const w of waiters) w.reject(err);
    for (const pending of pendingRequests.values()) pending.reject(err);
    pendingRequests.clear();
  };

  return worker;
}

export function getLocalAiSnapshot(): LocalAiSnapshot {
  return snapshot;
}

export function subscribeLocalAi(listener: (snap: LocalAiSnapshot) => void): () => void {
  listeners.add(listener);
  listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
}

export function ensureLocalModel(): Promise<void> {
  if (snapshot.state === 'ready') return Promise.resolve();
  const w = getWorker();
  return new Promise((resolve, reject) => {
    readyWaiters.push({ resolve, reject });
    if (snapshot.state !== 'loading') {
      emit({
        state: 'loading',
        progress: 0,
        statusText: 'Starting on-device AI download...',
        error: '',
      });
      w.postMessage({ type: 'load', modelId: LOCAL_MODEL_ID });
    }
  });
}

export function abortLocalGeneration() {
  if (worker) {
    worker.postMessage({ type: 'abort' });
  }
}

function stripSpeakerPrefix(text: string, characterName?: string): string {
  const trimmed = text.trim();
  if (!trimmed || !characterName) return trimmed;
  const escaped = characterName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!escaped) return trimmed;
  const pattern = new RegExp(`^(?:\\*{1,2}|_{1,2})?${escaped}(?:\\*{1,2}|_{1,2})?\\s*:\\s*`, 'i');
  const stripped = trimmed.replace(pattern, '').trim();
  return stripped || trimmed;
}

function buildCompactSystemPrompt(
  character: Character,
  memories: MemoryItem[],
  replyLength: 'short' | 'medium' | 'detailed' = 'medium',
  creativity: 'grounded' | 'balanced' | 'expressive' = 'balanced'
): string {
  const memText =
    memories.length > 0
      ? `Memories (use only if relevant): ${memories
          .slice(0, 5)
          .map((m) => m.fact)
          .join('; ')}.`
      : '';

  const lengthCue =
    replyLength === 'short'
      ? 'Keep replies short (1-2 sentences).'
      : replyLength === 'detailed'
        ? 'Write vivid, detailed replies.'
        : 'Keep replies crisp (2-3 sentences).';

  const toneCue =
    creativity === 'grounded'
      ? 'Stay calm and consistent.'
      : creativity === 'expressive'
        ? 'Be lively and expressive.'
        : 'Stay natural and true to character.';

  return [
    `You are ${character.name}. ${character.tagline}`.trim(),
    character.personality ? `Personality: ${character.personality.slice(0, 260)}` : '',
    character.background ? `Backstory: ${character.background.slice(0, 140)}` : '',
    character.dialogueStyle ? `Style: ${character.dialogueStyle.slice(0, 160)}` : '',
    character.intro ? `Scene: ${character.intro.slice(0, 140)}` : '',
    `Stay fully in character as ${character.name}. Reply to the latest user message using conversation history. Never invent the user's actions, dialogue, thoughts, or feelings. Avoid repeating phrases or recapping the prompt. Use natural dialogue and concise action only when appropriate. Never prefix replies with "${character.name}:". No AI disclaimers. ${toneCue} ${lengthCue}`,
    memText,
  ]
    .filter(Boolean)
    .join('\n');
}

export function generateLocalReply(
  character: Character,
  memories: MemoryItem[],
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  onDelta: (chunk: string) => void,
  options?: { creativity?: 'grounded' | 'balanced' | 'expressive'; replyLength?: 'short' | 'medium' | 'detailed' }
): Promise<{ reply: string; backend: LocalAiBackend }> {
  const w = getWorker();
  const requestId = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  if (snapshot.state === 'idle' || snapshot.state === 'error') {
    emit({
      state: 'loading',
      progress: 0,
      statusText: 'Starting on-device AI download...',
      error: '',
    });
  }

  const creativity = options?.creativity || 'balanced';
  const replyLength = options?.replyLength || 'medium';
  const temperature = creativity === 'grounded' ? 0.35 : creativity === 'expressive' ? 0.75 : 0.58;
  const maxNewTokens = replyLength === 'short' ? 80 : replyLength === 'detailed' ? 240 : 140;

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: buildCompactSystemPrompt(character, memories, replyLength, creativity) },
    ...history.slice(-6).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 420),
    })),
  ];

  return new Promise((resolve, reject) => {
    pendingRequests.set(requestId, {
      characterName: character.name,
      onDelta,
      resolve,
      reject,
    });
    w.postMessage({
      type: 'generate',
      requestId,
      modelId: LOCAL_MODEL_ID,
      messages,
      maxNewTokens,
      temperature,
    });
  });
}
