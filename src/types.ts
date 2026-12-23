export type CharacterCategory = string;
export type VoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
export type MemoryCategory = 'preference' | 'fact' | 'goal' | 'relationship' | 'event';
export type MemoryImportance = 'high' | 'normal';
export type ChatEngine = 'auto' | 'gemini' | 'grok' | 'custom' | 'local' | 'ollama';
export type AppView = 'login' | 'discover' | 'chat' | 'chats' | 'memories' | 'studio' | 'profile';
export type ChatCreativity = 'grounded' | 'balanced' | 'expressive';
export type ChatReplyLength = 'short' | 'medium' | 'detailed';
export type ChatTextSize = 'compact' | 'standard' | 'large';

export interface ChatPreferences {
  backgroundUrlOverride?: string;
  backgroundDim: number;
  backgroundBlur: number;
  textSize: ChatTextSize;
  creativity: ChatCreativity;
  replyLength: ChatReplyLength;
  autoSpeak: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  preferredEngine: ChatEngine;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Character {
  id: string;
  ownerId: string;
  name: string;
  tagline: string;
  category: CharacterCategory;
  personality: string;
  background: string;
  dialogueStyle?: string;
  intro?: string;
  greeting: string;
  voiceName: VoiceName;
  voiceStyle: string;
  avatarUrl: string;
  chatBackgroundUrl?: string;
  isPublic: boolean;
  isBuiltIn?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  ownerId: string;
  characterId: string;
  characterName: string;
  characterAvatar: string;
  characterTagline: string;
  lastMessage: string;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  ownerId?: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  modelUsed: string;
  createdAt?: unknown;
}

export interface MemoryItem {
  id: string;
  ownerId: string;
  characterId: string;
  characterName: string;
  fact: string;
  category: MemoryCategory;
  importance: MemoryImportance;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorldPost {
  id: string;
  ownerId: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  imageUrl?: string;
  createdAt?: unknown;
}

export interface WorldComment {
  id: string;
  postId: string;
  ownerId: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  createdAt?: unknown;
}

export interface FollowRecord {
  id: string;
  followerId: string;
  targetId: string;
  followerName: string;
  followerAvatar?: string;
  targetName: string;
  targetAvatar?: string;
  createdAt?: unknown;
}
