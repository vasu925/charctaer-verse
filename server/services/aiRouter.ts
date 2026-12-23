import { GoogleGenAI } from '@google/genai';
import { CustomAiNode, getCustomAiNodes, getModel1Key, getModel1Keys, getModel2Key } from '../config';

export interface ChatMessagePayload {
  role: 'user' | 'assistant';
  content: string;
}

export interface CharacterPayload {
  name: string;
  tagline?: string;
  personality?: string;
  background?: string;
  dialogueStyle?: string;
  intro?: string;
  voiceStyle?: string;
}

export interface MemoryPayload {
  fact: string;
  category?: string;
}

export interface ChatGenerationOptions {
  creativity?: 'grounded' | 'balanced' | 'expressive';
  replyLength?: 'short' | 'medium' | 'detailed';
}

export function resolveGenerationParams(options?: ChatGenerationOptions): {
  temperature: number;
  topP: number;
  maxTokens: number;
  geminiMaxOutputTokens: number;
  lengthDirective: string;
  creativityDirective: string;
} {
  const temperature =
    options?.creativity === 'grounded'
      ? 0.45
      : options?.creativity === 'expressive'
        ? 1.0
        : 0.82;

  const topP =
    options?.creativity === 'grounded'
      ? 0.85
      : options?.creativity === 'expressive'
        ? 0.96
        : 0.92;

  const maxTokens =
    options?.replyLength === 'short'
      ? 180
      : options?.replyLength === 'detailed'
        ? 750
        : 360;

  const geminiMaxOutputTokens =
    options?.replyLength === 'short'
      ? 260
      : options?.replyLength === 'detailed'
        ? 950
        : 520;

  const lengthDirective =
    options?.replyLength === 'short'
      ? 'Keep replies tight and punchy (1–2 crisp sentences or a single quick beat).'
      : options?.replyLength === 'detailed'
        ? 'Give rich, layered, deeply immersive replies with vivid voice, subtext, and scene detail whenever it suits the moment.'
        : 'Match the natural rhythm of the conversation—usually 2–5 sentences or one focused roleplay beat without padding.';

  const creativityDirective =
    options?.creativity === 'grounded'
      ? 'Stay anchored, realistic, and consistent with established facts and tone; avoid wild tangents.'
      : options?.creativity === 'expressive'
        ? 'Lean into vivid imagery, unexpected wit, bold emotion, and lively creative momentum while staying true to the persona.'
        : 'Balance natural emotional authenticity with fresh, inventive reactions.';

  return {
    temperature,
    topP,
    maxTokens,
    geminiMaxOutputTokens,
    lengthDirective,
    creativityDirective,
  };
}

export function stripSpeakerPrefix(text: string, characterName?: string): string {
  const trimmed = text.trim();
  if (!trimmed || !characterName) return trimmed;
  const escaped = characterName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!escaped) return trimmed;
  const pattern = new RegExp(`^(?:\\*{1,2}|_{1,2})?${escaped}(?:\\*{1,2}|_{1,2})?\\s*:\\s*`, 'i');
  const stripped = trimmed.replace(pattern, '').trim();
  return stripped || trimmed;
}

// Per-node circuit breaker cooldown tracking for multi-server failover
const nodeCooldownUntil = new Map<string, number>();
let roundRobinCursor = 0;
let model2CooldownUntil = 0;

const COOLDOWN_MS = 30_000;
const MODEL2_COOLDOWN_MS = 60_000;
const MODEL2_TIMEOUT_MS = 30_000;
const MODEL3_TIMEOUT_MS = 120_000;

const model1Keys = getModel1Keys();
let model1KeyIndex = 0;

function getGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: model1Keys[model1KeyIndex] || undefined,
    httpOptions: { headers: { 'User-Agent': 'vesper-server' } },
  });
}

export const geminiClient = getGeminiClient();

export const geminiAudioClient = new GoogleGenAI({
  apiKey: model1Keys[0] || undefined,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'vesper-server' } },
});

function isRetryableProviderError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return message.includes('429') || message.includes('quota') || message.includes('rate') || message.includes('503') || message.includes('unavailable') || message.includes('timeout');
}

const GEMINI_MODEL_CANDIDATES = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;

export async function generateGeminiReply(
  systemInstruction: string,
  input: string,
  maxOutputTokens: number
): Promise<string> {
  let lastError: unknown;
  for (let keyAttempt = 0; keyAttempt < Math.max(model1Keys.length, 1); keyAttempt++) {
    const client = keyAttempt === 0 ? geminiClient : getGeminiClient();
    for (const model of GEMINI_MODEL_CANDIDATES) {
      try {
        const response = await client.interactions.create({
          model,
          input,
          system_instruction: systemInstruction,
          generation_config: { max_output_tokens: maxOutputTokens, temperature: 0.82, top_p: 0.92 },
          store: false,
        });
        const text = response.output_text?.trim() || '';
        if (text) return text;
      } catch (error) {
        lastError = error;
        if (!isRetryableProviderError(error)) break;
      }
    }
    model1KeyIndex = (model1KeyIndex + 1) % Math.max(model1Keys.length, 1);
  }
  throw lastError || new Error('Gemini returned an empty response.');
}

export async function streamGeminiReply(
  systemInstruction: string,
  input: string,
  maxOutputTokens: number,
  onText: (text: string) => void
): Promise<string> {
  let lastError: unknown;
  for (let keyAttempt = 0; keyAttempt < Math.max(model1Keys.length, 1); keyAttempt++) {
    const client = keyAttempt === 0 ? geminiClient : getGeminiClient();
    for (const model of GEMINI_MODEL_CANDIDATES) {
      try {
        let reply = '';
        const stream = await client.interactions.create({
          model,
          input,
          system_instruction: systemInstruction,
          generation_config: { max_output_tokens: maxOutputTokens, temperature: 0.82, top_p: 0.92 },
          stream: true,
          store: false,
        });
        for await (const event of stream) {
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            reply += event.delta.text;
            onText(event.delta.text);
          }
        }
        if (reply.trim()) return reply;
      } catch (error) {
        lastError = error;
        if (!isRetryableProviderError(error)) break;
      }
    }
    model1KeyIndex = (model1KeyIndex + 1) % Math.max(model1Keys.length, 1);
  }
  throw lastError || new Error('Gemini returned an empty response.');
}

export function buildCharacterSystemInstruction(
  character: CharacterPayload,
  memories: MemoryPayload[],
  options?: ChatGenerationOptions
): string {
  const { lengthDirective, creativityDirective } = resolveGenerationParams(options);

  const memorySection =
    memories.length > 0
      ? `\n\nKnown memories about the user (weave in subtly only when directly relevant—never recite or list them unprompted):\n${memories
          .slice(0, 30)
          .map((m) => `- ${m.fact}`)
          .join('\n')}`
      : '';

  return [
    `You are ${character.name}. Stay strictly in first person as ${character.name} for the entire reply.`,
    character.tagline ? `Role / Tagline: ${character.tagline}` : '',
    character.personality ? `Character description & personality:\n${character.personality}` : '',
    character.background ? `Background:\n${character.background}` : '',
    character.dialogueStyle
      ? `Dialogue style & effects (follow this cadence, vocabulary, humor, emotion, and formatting closely):\n${character.dialogueStyle}`
      : '',
    character.intro ? `Opening scenario / intro context:\n${character.intro}` : '',
    `Character craft & conversation rules:`,
    `- Voice fidelity: Embody ${character.name}'s exact temperament, worldview, quirks, and emotional range—whether gentle, stoic, witty, chaotic, formal, romantic, villainous, or playful. Never flatten distinct personalities into a generic cheerful tone.`,
    `- Never hijack the user: Never write the user's dialogue, internal thoughts, choices, or actions. Leave clear room for the user to respond and steer the scene.`,
    `- Vary your expression: Avoid repeating the same sentence openings, gestures, catchphrases, or ending questions from earlier turns.`,
    `- Stay fully immersed: Never break character, mention prompts/models/rules, add robotic disclaimers, or prepend your own name (do not start with "${character.name}:").`,
    `- Expressive formatting: Use *actions*, emphasis, or emojis only when they genuinely fit ${character.name}'s dialogue style and the user's energy.`,
    `- Forward momentum: React directly to what the user just said or did, pick up subtext, and naturally move the conversation or scene forward.`,
    `- Tone & creativity: ${creativityDirective}`,
    `- Length: ${lengthDirective}`,
    memorySection,
  ]
    .filter(Boolean)
    .join('\n');
}

export function extractApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429') || raw.toLowerCase().includes('quota')) {
    return {
      status: 429,
      message: 'The AI service is temporarily busy. Please try again in a moment.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 503,
      message: 'This AI model is not properly configured on the server yet.',
    };
  }
  if (raw.toLowerCase().includes('timeout') || raw.toLowerCase().includes('aborted')) {
    return {
      status: 504,
      message: 'The reply took too long to finish. Please try again.',
    };
  }
  return { status: 502, message: 'Could not complete the request right now. Please try again.' };
}

function getOrderedHealthyNodes(nodes: CustomAiNode[]): CustomAiNode[] {
  if (nodes.length === 0) return [];
  const now = Date.now();
  const rotated: CustomAiNode[] = [];
  for (let i = 0; i < nodes.length; i++) {
    rotated.push(nodes[(roundRobinCursor + i) % nodes.length]);
  }
  roundRobinCursor = (roundRobinCursor + 1) % nodes.length;

  const healthy = rotated.filter((n) => (nodeCooldownUntil.get(n.baseUrl) || 0) <= now);
  return healthy.length > 0 ? healthy : rotated;
}

function markNodeFailed(node: CustomAiNode): void {
  nodeCooldownUntil.set(node.baseUrl, Date.now() + COOLDOWN_MS);
}

function markNodeHealthy(node: CustomAiNode): void {
  nodeCooldownUntil.delete(node.baseUrl);
}

async function callOpenAiCompatible(
  url: string,
  apiKey: string,
  model: string,
  systemInstruction: string,
  messages: ChatMessagePayload[],
  timeoutMs: number,
  options?: ChatGenerationOptions,
  characterName?: string,
  includePenalties = true,
  extraBody?: Record<string, unknown>
): Promise<string | null> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  // ngrok's free browser interstitial otherwise returns HTML instead of forwarding
  // the OpenAI-compatible API request to the Colab-hosted model server.
  if (new URL(url).hostname.endsWith('ngrok-free.dev') || new URL(url).hostname.endsWith('ngrok-free.app')) {
    headers['ngrok-skip-browser-warning'] = 'true';
  }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const { temperature, topP, maxTokens } = resolveGenerationParams(options);
  const endpoint = url.endsWith('/chat/completions') ? url : `${url}/chat/completions`;
  const payload: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: systemInstruction },
      ...messages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
    ],
    temperature,
    top_p: topP,
    max_tokens: maxTokens,
    ...(includePenalties ? { presence_penalty: 0.35, frequency_penalty: 0.25 } : {}),
    ...(extraBody || {}),
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Upstream HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = data.choices?.[0]?.message?.content?.trim();
  return raw ? stripSpeakerPrefix(raw, characterName) : null;
}

async function streamOpenAiCompatible(
  url: string,
  apiKey: string,
  model: string,
  systemInstruction: string,
  messages: ChatMessagePayload[],
  timeoutMs: number,
  onStart: () => void,
  onDelta: (chunk: string) => void,
  options?: ChatGenerationOptions,
  characterName?: string,
  includePenalties = true,
  extraBody?: Record<string, unknown>
): Promise<string | null> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  // ngrok's free browser interstitial otherwise returns HTML instead of forwarding
  // the OpenAI-compatible API request to the Colab-hosted model server.
  if (new URL(url).hostname.endsWith('ngrok-free.dev') || new URL(url).hostname.endsWith('ngrok-free.app')) {
    headers['ngrok-skip-browser-warning'] = 'true';
  }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const { temperature, topP, maxTokens } = resolveGenerationParams(options);
  const endpoint = url.endsWith('/chat/completions') ? url : `${url}/chat/completions`;
  const payload: Record<string, unknown> = {
    model,
    stream: true,
    messages: [
      { role: 'system', content: systemInstruction },
      ...messages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
    ],
    temperature,
    top_p: topP,
    max_tokens: maxTokens,
    ...(includePenalties ? { presence_penalty: 0.35, frequency_penalty: 0.25 } : {}),
    ...(extraBody || {}),
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify(payload),
  });

  if (!response.ok || !response.body) {
    const details = (await response.text()).slice(0, 1200);
    throw new Error(`Upstream HTTP ${response.status}: ${details || response.statusText}`);
  }

  onStart();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const frame = line.slice(5).trim();
      if (!frame || frame === '[DONE]') continue;
      try {
        const parsed = JSON.parse(frame) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const piece = parsed.choices?.[0]?.delta?.content;
        if (piece) {
          fullText += piece;
          onDelta(piece);
        }
      } catch {
        // Ignore non-JSON keepalive frames
      }
    }
  }

  const trimmed = fullText.trim();
  return trimmed ? stripSpeakerPrefix(trimmed, characterName) : null;
}

export async function runCustomPoolStream(
  systemInstruction: string,
  messages: ChatMessagePayload[],
  onStart: () => void,
  onDelta: (chunk: string) => void,
  options?: ChatGenerationOptions,
  characterName?: string
): Promise<{ reply: string; nodeId: string } | null> {
  const nodes = getOrderedHealthyNodes(getCustomAiNodes());
  for (const node of nodes) {
    let started = false;
    try {
      const reply = await streamOpenAiCompatible(
        node.baseUrl,
        node.apiKey,
        node.model,
        systemInstruction,
        messages,
        MODEL3_TIMEOUT_MS,
        () => {
          started = true;
          onStart();
        },
        onDelta,
        options,
        characterName,
        true
      );
      if (reply) {
        markNodeHealthy(node);
        return { reply, nodeId: node.id };
      }
    } catch (error) {
      console.error('[Model 3] Cloudflare/custom AI request failed:', error instanceof Error ? error.message : String(error));
      markNodeFailed(node);
      if (started) {
        throw new Error('Model 3 stream was interrupted. Please try again.');
      }
    }
  }
  return null;
}

export async function runCustomPoolChat(
  systemInstruction: string,
  messages: ChatMessagePayload[],
  options?: ChatGenerationOptions,
  characterName?: string
): Promise<{ reply: string; nodeId: string } | null> {
  const nodes = getOrderedHealthyNodes(getCustomAiNodes());
  for (const node of nodes) {
    try {
      const reply = await callOpenAiCompatible(
        node.baseUrl,
        node.apiKey,
        node.model,
        systemInstruction,
        messages,
        MODEL3_TIMEOUT_MS,
        options,
        characterName,
        true
      );
      if (reply) {
        markNodeHealthy(node);
        return { reply, nodeId: node.id };
      }
    } catch {
      markNodeFailed(node);
    }
  }
  return null;
}

export async function runModel2Stream(
  systemInstruction: string,
  messages: ChatMessagePayload[],
  onStart: () => void,
  onDelta: (chunk: string) => void,
  options?: ChatGenerationOptions,
  characterName?: string
): Promise<string | null> {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const key = groqKey || getModel2Key();
  if (!key || Date.now() < model2CooldownUntil) return null;
  const endpoint = groqKey
    ? 'https://api.groq.com/openai/v1/chat/completions'
    : 'https://api.x.ai/v1/chat/completions';
  const model = groqKey
    ? (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile')
    : 'grok-3-mini';
  try {
    const reply = await streamOpenAiCompatible(
      endpoint,
      key,
      model,
      systemInstruction,
      messages,
      MODEL2_TIMEOUT_MS,
      onStart,
      onDelta,
      options,
      characterName,
      false,
      groqKey ? undefined : { reasoning_effort: 'low' }
    );
    if (reply) model2CooldownUntil = 0;
    return reply;
  } catch (err) {
    model2CooldownUntil = Date.now() + MODEL2_COOLDOWN_MS;
    throw err;
  }
}

export async function runModel2Chat(
  systemInstruction: string,
  messages: ChatMessagePayload[],
  options?: ChatGenerationOptions,
  characterName?: string
): Promise<string | null> {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const key = groqKey || getModel2Key();
  if (!key || Date.now() < model2CooldownUntil) return null;
  const endpoint = groqKey
    ? 'https://api.groq.com/openai/v1/chat/completions'
    : 'https://api.x.ai/v1/chat/completions';
  const model = groqKey
    ? (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile')
    : 'grok-3-mini';
  try {
    const reply = await callOpenAiCompatible(
      endpoint,
      key,
      model,
      systemInstruction,
      messages,
      MODEL2_TIMEOUT_MS,
      options,
      characterName,
      false,
      groqKey ? undefined : { reasoning_effort: 'low' }
    );
    if (reply) model2CooldownUntil = 0;
    return reply;
  } catch (err) {
    model2CooldownUntil = Date.now() + MODEL2_COOLDOWN_MS;
    throw err;
  }
}

export function getProviderSummary() {
  const customNodes = getCustomAiNodes();
  return {
    gemini: Boolean(getModel1Key()),
    geminiKeyCount: model1Keys.length,
    grok: Boolean(getModel2Key()),
    custom: customNodes.length > 0,
    customNodes: customNodes.length,
  };
}
