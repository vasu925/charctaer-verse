import { CharacterCategory, VoiceName, MemoryCategory, MemoryImportance } from '../types';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const LIMITS = {
  idMax: 128,
  displayNameMax: 80,
  emailMax: 160,
  characterNameMax: 60,
  categoryMax: 60,
  taglineMax: 140,
  personalityMin: 10,
  personalityMax: 2000,
  backgroundMin: 10,
  backgroundMax: 2000,
  dialogueStyleMax: 1000,
  introMax: 1000,
  greetingMin: 2,
  greetingMax: 600,
  voiceStyleMin: 2,
  voiceStyleMax: 160,
  avatarUrlMax: 500,
  chatBackgroundUrlMax: 500,
  lastMessageMax: 400,
  messageMax: 8000,
  worldPostMax: 2000,
  worldCommentMax: 600,
  memoryMin: 3,
  memoryMax: 300,
};

export const CHARACTER_CATEGORIES: CharacterCategory[] = [
  'Mentors',
  'Creative',
  'Sci-Fi',
  'History',
  'Companions',
];

export const VOICE_OPTIONS: Array<{ value: VoiceName; label: string; description: string }> = [
  { value: 'Kore', label: 'Kore', description: 'Warm, articulate, composed' },
  { value: 'Charon', label: 'Charon', description: 'Deep, calm, reflective' },
  { value: 'Puck', label: 'Puck', description: 'Lively, expressive, nimble' },
  { value: 'Fenrir', label: 'Fenrir', description: 'Grounded, resonant, steady' },
  { value: 'Zephyr', label: 'Zephyr', description: 'Airy, gentle, clear' },
];

export const VOICE_STYLE_PRESETS: string[] = [
  'Warm, gentle, conversational',
  'Playful, teasing, bright energy',
  'Deep, commanding, measured pace',
  'Soft, calm, soothing whisper',
  'Bold, dramatic, theatrical delivery',
  'Dry, deadpan, witty cadence',
];

export const DIALOGUE_EFFECT_PRESETS: string[] = [
  'Use *action descriptions* and expressive cues',
  'Sarcastic, sharp banter with playful teasing',
  'Warm, affectionate, casual everyday tone',
  'Intense, dramatic, immersive storytelling',
  'Poetic, vivid imagery and emotional depth',
  'Blunt, confident, straight to the point',
];

export const MEMORY_CATEGORIES: MemoryCategory[] = [
  'preference',
  'fact',
  'goal',
  'relationship',
  'event',
];

export const MEMORY_IMPORTANCE: MemoryImportance[] = ['high', 'normal'];

export function isValidAvatarUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed === '') return true;
  if (trimmed.length > LIMITS.avatarUrlMax) return false;
  return (
    /^\/src\/assets\/images\/[a-zA-Z0-9_.-]+$/.test(trimmed) ||
    /^\/api\/portraits\/[a-zA-Z0-9_.-]+$/.test(trimmed) ||
    /^https:\/\/.+/.test(trimmed)
  );
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, LIMITS.idMax);
  return cleaned || `id_${Date.now()}`;
}

export function truncate(str: string, max: number): string {
  const trimmed = str.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}
