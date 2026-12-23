import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronsRight,
  Copy,
  Download,
  Globe,
  Lightbulb,
  Menu,
  Mic,
  MicOff,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  Smile,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  Character,
  ChatCreativity,
  ChatEngine,
  ChatMessage,
  ChatPreferences,
  ChatReplyLength,
  ChatTextSize,
  Conversation,
  MemoryCategory,
  MemoryItem,
} from '../types';
import {
  addMemory,
  clearConversationMessages,
  deleteMemory,
  deleteSingleMessage,
  ensureConversation,
  loadMemories,
  loadMessages,
  persistMessagePair,
  updateMessageContent,
} from '../lib/firebase';
import { getAuthHeaders } from '../lib/api';
import { generateOllamaReply } from '../lib/ollama';
import { uploadCustomImage } from '../lib/media';
import { MEMORY_CATEGORIES, isValidAvatarUrl } from '../lib/validation';
import {
  abortLocalGeneration,
  ensureLocalModel,
  generateLocalReply,
  getLocalAiSnapshot,
  LocalAiSnapshot,
  subscribeLocalAi,
} from '../lib/localAi';
import { speakCharacterText, stopSpeaking, transcribeAudioBlob } from '../lib/voice';
import { AvatarImage } from './AvatarImage';
import { FormattedText } from './FormattedText';

interface ChatViewProps {
  character: Character;
  userId: string | null;
  preferredEngine: ChatEngine;
  autoOpenVoice?: boolean;
  providers: { gemini: boolean; grok: boolean; custom: boolean; customNodes: number };
  onEngineChange: (engine: ChatEngine) => void;
  onBack: () => void;
  onOpenWorld: () => void;
  onRequireAuth: (reason: string) => void;
  onConversationUpdated: () => void;
  onMemoriesUpdated: () => void;
}

type VoiceStatus = 'idle' | 'listening' | 'thinking' | 'speaking';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const CATEGORY_SUGGESTIONS: Record<string, string[]> = {
  Mentors: [
    'Help me think through a tough decision',
    'What blind spot should I watch for?',
    'Ask me one hard question right now',
    'How do I simplify what I am working on?',
    'Give me your honest first-principles take',
    'Walk me through your best habit',
  ],
  Creative: [
    'Give me a sharp opening line idea',
    'What makes a story stay unforgettable?',
    'Help me break through a creative block',
    'Pitch me an unexpected twist',
    'What are you working on late tonight?',
    'Tell me a vivid memory from your past',
  ],
  'Sci-Fi': [
    'What excites you most about deep space?',
    'Explain a wild cosmos idea simply',
    'What might first contact actually feel like?',
    'Tell me a thought experiment for tonight',
    'If you could visit one exoplanet, which one?',
    'What future invention do you hope is real?',
  ],
  History: [
    'What lesson from history gets ignored?',
    'Tell me about a quiet turning point',
    'Who deserves more credit in history?',
    'What would surprise a modern traveler?',
    'Share an overlooked story you love',
    'How did people stay calm in hard times?',
  ],
  Companions: [
    'How has your day been going?',
    'I have a lot on my mind tonight',
    'Tell me something small that made you smile',
    'Remember that I love honest, calm chats',
    'What helps you slow down after a long week?',
    'Ask me something interesting about myself',
  ],
};

const EMOJI_GROUPS: Record<string, string[]> = {
  Faces: ['😀', '😄', '😅', '😊', '😉', '😍', '😘', '😏', '🤔', '😮', '😲', '😳', '🥺', '😭', '😤', '😈', '😴', '🫠', '🤭', '😎'],
  Hearts: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💕', '💖', '💗', '💓', '✨', '💫', '🔥', '🌹', '🌙', '⭐', '🦋', '🍀'],
  Reactions: ['👍', '👎', '👏', '🙌', '🙏', '🤝', '💪', '👀', '🫶', '✌️', '🤞', '👋', '🫡', '🤷', '🤦', '💯', '🎉', '🥳', '⚡', '💥'],
  Roleplay: ['☕', '🍵', '🍷', '🥂', '🌧️', '🌆', '🕯️', '📖', '🎭', '🗡️', '🛡️', '🪄', '🗝️', '💎', '🎧', '🎶', '🚗', '🌌', '🏰', '🌊'],
};

const DEFAULT_CHAT_PREFS: ChatPreferences = {
  backgroundDim: 42,
  backgroundBlur: 0,
  textSize: 'standard',
  creativity: 'balanced',
  replyLength: 'medium',
  autoSpeak: false,
};

function loadChatPrefs(characterId: string): ChatPreferences {
  try {
    const raw = window.localStorage.getItem(`vesper_chat_settings_${characterId}`);
    if (!raw) return DEFAULT_CHAT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ChatPreferences>;
    return {
      backgroundUrlOverride:
        typeof parsed.backgroundUrlOverride === 'string' ? parsed.backgroundUrlOverride : undefined,
      backgroundDim:
        typeof parsed.backgroundDim === 'number'
          ? Math.max(0, Math.min(92, parsed.backgroundDim))
          : DEFAULT_CHAT_PREFS.backgroundDim,
      backgroundBlur:
        typeof parsed.backgroundBlur === 'number'
          ? Math.max(0, Math.min(16, parsed.backgroundBlur))
          : DEFAULT_CHAT_PREFS.backgroundBlur,
      textSize:
        parsed.textSize === 'compact' || parsed.textSize === 'large'
          ? parsed.textSize
          : 'standard',
      creativity:
        parsed.creativity === 'grounded' || parsed.creativity === 'expressive'
          ? parsed.creativity
          : 'balanced',
      replyLength:
        parsed.replyLength === 'short' || parsed.replyLength === 'detailed'
          ? parsed.replyLength
          : 'medium',
      autoSpeak: Boolean(parsed.autoSpeak),
    };
  } catch {
    return DEFAULT_CHAT_PREFS;
  }
}

function formatModelLabel(raw?: string): string {
  if (!raw) return '';
  if (raw === 'Gemini') return 'Model 1';
  if (raw === 'Grok') return 'Model 2';
  return raw;
}

export function ChatView({
  character,
  userId,
  preferredEngine,
  autoOpenVoice = false,
  providers,
  onEngineChange,
  onBack,
  onOpenWorld,
  onRequireAuth,
  onConversationUpdated,
  onMemoriesUpdated,
}: ChatViewProps) {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [chatPrefs, setChatPrefs] = useState<ChatPreferences>(() => loadChatPrefs(character.id));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiTab, setEmojiTab] = useState<string>('Faces');
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const [bgUploading, setBgUploading] = useState(false);
  const [bgSettingsError, setBgSettingsError] = useState('');
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmFreshHeader, setConfirmFreshHeader] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const [newMemoryFact, setNewMemoryFact] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState<MemoryCategory>('fact');
  const [memoryBanner, setMemoryBanner] = useState('');
  const [suggestionPage, setSuggestionPage] = useState(0);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [localAi, setLocalAi] = useState<LocalAiSnapshot>(() => getLocalAiSnapshot());

  // Voice Chat overlay state
  const [voiceOpen, setVoiceOpen] = useState(autoOpenVoice);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceReply, setVoiceReply] = useState('');
  const [voiceError, setVoiceError] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bgUploadInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const autoSpeak = chatPrefs.autoSpeak;

  const updateChatPrefs = (patch: Partial<ChatPreferences>) => {
    setChatPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(`vesper_chat_settings_${character.id}`, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    setChatPrefs(loadChatPrefs(character.id));
    setEmojiOpen(false);
    setConfirmClearChat(false);
    setBgSettingsError('');
    setEditingMsgId(null);
    setEditingDraft('');
  }, [character.id]);

  useEffect(() => {
    setVoiceOpen(autoOpenVoice);
  }, [autoOpenVoice, character.id]);

  useEffect(() => subscribeLocalAi(setLocalAi), []);

  useEffect(() => {
    let active = true;
    stopSpeaking();
    setSpeakingMsgId(null);
    setError('');
    setMemoryBanner('');
    setLoading(true);

    async function init() {
      if (!userId) {
        if (!active) return;
        setConversation(null);
        setMessages([
          {
            id: `greet_${character.id}`,
            conversationId: `guest_${character.id}`,
            role: 'assistant',
            content: character.greeting,
            modelUsed: 'Greeting',
          },
        ]);
        setMemories([]);
        setLoading(false);
        return;
      }

      try {
        const [conv, mems] = await Promise.all([
          ensureConversation(userId, character),
          loadMemories(userId, character.id),
        ]);
        const msgs = await loadMessages(userId, conv.id);
        if (!active) return;
        setConversation(conv);
        setMemories(mems);
        setMessages(
          msgs.length > 0
            ? msgs
            : [
                {
                  id: `greet_${character.id}`,
                  conversationId: conv.id,
                  role: 'assistant',
                  content: character.greeting,
                  modelUsed: 'Greeting',
                },
              ]
        );
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load conversation.');
      } finally {
        if (active) setLoading(false);
      }
    }

    void init();
    return () => {
      active = false;
      stopSpeaking();
    };
  }, [character, userId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleToggleSpeak = async (msg: ChatMessage) => {
    if (speakingMsgId === msg.id) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msg.id);
    await speakCharacterText(
      msg.content,
      character.voiceName,
      character.voiceStyle,
      () => setSpeakingMsgId(msg.id),
      () => setSpeakingMsgId((prev) => (prev === msg.id ? null : prev))
    );
  };

  const extractAndSaveMemories = async (userText: string, assistantText: string) => {
    if (!userId) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/memories/extract', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          characterName: character.name,
          userMessage: userText,
          assistantMessage: assistantText,
          existingFacts: memories.map((m) => m.fact),
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        memories?: Array<{ fact: string; category: MemoryCategory; importance: 'high' | 'normal' }>;
      };
      const items = data.memories || [];
      if (items.length === 0) return;

      const created: MemoryItem[] = [];
      for (const item of items) {
        const lower = item.fact.toLowerCase();
        const duplicate = memories.some((m) => m.fact.toLowerCase() === lower);
        if (duplicate) continue;
        const saved = await addMemory(
          userId,
          character.id,
          character.name,
          item.fact,
          item.category,
          item.importance
        );
        created.push(saved);
      }

      if (created.length > 0) {
        setMemories((prev) => [...created, ...prev]);
        setMemoryBanner(
          created.length === 1
            ? `Saved memory: ${created[0].fact}`
            : `Saved ${created.length} new memories`
        );
        onMemoriesUpdated();
        setTimeout(() => setMemoryBanner(''), 5500);
      }
    } catch {
      // Background extraction should never interrupt chat flow
    }
  };

  const sendMessageText = async (
    rawText: string,
    options?: { speakReply?: boolean; fromVoice?: boolean; baseHistory?: ChatMessage[] }
  ): Promise<string | null> => {
    const text = rawText.trim();
    if (!text || sending) return null;

    setError('');
    setSending(true);
    if (options?.fromVoice) {
      setVoiceStatus('thinking');
      setVoiceError('');
    }

    const tempUserMsg: ChatMessage = {
      id: `local_u_${Date.now()}`,
      conversationId: conversation?.id || `guest_${character.id}`,
      role: 'user',
      content: text,
      modelUsed: 'User',
    };

    const tempAssistantId = `stream_a_${Date.now()}`;
    const isLocalMode = preferredEngine === 'local';
    const isOllamaMode = preferredEngine === 'ollama';
    const defaultLabel = isOllamaMode
      ? 'Ollama (Local)'
      : isLocalMode
      ? 'On-Device'
      : preferredEngine === 'custom'
        ? 'Model 3'
        : preferredEngine === 'grok'
          ? 'Model 2'
          : 'Model 1';
    const sourceHistory = options?.baseHistory ?? messages;
    const nextHistory = [...sourceHistory, tempUserMsg];
    setMessages([
      ...nextHistory,
      {
        id: tempAssistantId,
        conversationId: conversation?.id || `guest_${character.id}`,
        role: 'assistant',
        content: '',
        modelUsed: defaultLabel,
      },
    ]);
    setStreamingMsgId(tempAssistantId);
    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    try {
      let fullReply = '';
      let modelUsed = defaultLabel;

      if (isLocalMode) {
        const localHistory = nextHistory
          .filter((m) => m.modelUsed !== 'Greeting' || nextHistory.length === 1)
          .slice(-6)
          .map((m) => ({ role: m.role, content: m.content }));

        const result = await generateLocalReply(
          character,
          memories,
          localHistory,
          (chunk) => {
            fullReply += chunk;
            const snapshot = fullReply;
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, content: snapshot } : m))
            );
          },
          { creativity: chatPrefs.creativity, replyLength: chatPrefs.replyLength }
        );
        fullReply = result.reply || fullReply;
        modelUsed = result.backend === 'webgpu' ? 'On-Device GPU' : 'On-Device CPU';
      } else if (isOllamaMode) {
        const ollamaHistory = nextHistory
          .filter((m) => m.modelUsed !== 'Greeting' || nextHistory.length === 1)
          .slice(-12)
          .map((m) => ({ role: m.role, content: m.content }));
        fullReply = await generateOllamaReply(character, memories, ollamaHistory);
        modelUsed = 'Ollama llama3.1';
      } else {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            character: {
              name: character.name,
              tagline: character.tagline,
              personality: character.personality,
              background: character.background,
              dialogueStyle: character.dialogueStyle,
              intro: character.intro,
              voiceStyle: character.voiceStyle,
            },
            messages: nextHistory
              .filter((m) => m.modelUsed !== 'Greeting' || nextHistory.length === 1)
              .slice(-12)
              .map((m) => ({ role: m.role, content: m.content })),
            memories: memories.map((m) => ({ fact: m.fact, category: m.category })),
            engine:
              preferredEngine === 'custom'
                ? 'custom'
                : preferredEngine === 'grok'
                  ? 'grok'
                  : 'gemini',
            stream: true,
            chatSettings: {
              creativity: chatPrefs.creativity,
              replyLength: chatPrefs.replyLength,
            },
          }),
        });

        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';

            for (const frame of frames) {
              const line = frame
                .split('\n')
                .find((l) => l.trim().startsWith('data:'));
              if (!line) continue;
              const raw = line.trim().slice(5).trim();
              if (!raw) continue;
              let event: { type?: string; text?: string; reply?: string; modelUsed?: string; error?: string };
              try {
                event = JSON.parse(raw) as typeof event;
              } catch {
                continue;
              }
              if (event.type === 'meta' && event.modelUsed) {
                modelUsed = formatModelLabel(event.modelUsed);
                setMessages((prev) =>
                  prev.map((m) => (m.id === tempAssistantId ? { ...m, modelUsed } : m))
                );
              } else if (event.type === 'delta' && event.text) {
                fullReply += event.text;
                const snapshot = fullReply;
                setMessages((prev) =>
                  prev.map((m) => (m.id === tempAssistantId ? { ...m, content: snapshot } : m))
                );
              } else if (event.type === 'done') {
                if (event.reply) fullReply = event.reply;
                if (event.modelUsed) modelUsed = formatModelLabel(event.modelUsed);
              } else if (event.type === 'error') {
                throw new Error(event.error || 'Could not generate a response.');
              }
            }
          }
        } else {
          const data = (await res.json()) as { reply?: string; modelUsed?: string; error?: string };
          if (!res.ok || !data.reply) {
            throw new Error(data.error || 'Could not generate a response.');
          }
          fullReply = data.reply;
          modelUsed = formatModelLabel(data.modelUsed || defaultLabel);
        }
      }

      const finalReply = fullReply.trim();
      if (!finalReply) {
        throw new Error('The character did not produce a reply. Please try again.');
      }

      let finalUserId = tempUserMsg.id;
      let finalAssistantId = `local_a_${Date.now()}`;

      if (userId && conversation) {
        const persisted = await persistMessagePair(
          userId,
          conversation,
          character,
          text,
          finalReply,
          modelUsed,
          nextHistory.length + 1
        );
        finalUserId = persisted.userMsgId;
        finalAssistantId = persisted.assistantMsgId;
        setConversation((prev) =>
          prev
            ? {
                ...prev,
                lastMessage: finalReply.slice(0, 400),
                messageCount: nextHistory.length + 1,
              }
            : prev
        );
        onConversationUpdated();
      }

      const assistantMsg: ChatMessage = {
        id: finalAssistantId,
        conversationId: conversation?.id || `guest_${character.id}`,
        role: 'assistant',
        content: finalReply,
        modelUsed,
      };

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === tempUserMsg.id) return { ...m, id: finalUserId };
          if (m.id === tempAssistantId) return assistantMsg;
          return m;
        })
      );
      setStreamingMsgId(null);

      // Extract long-term memories via cloud only when not using zero-API On-Device mode
      if (!isLocalMode && !isOllamaMode) {
        void extractAndSaveMemories(text, finalReply);
      }

      if (options?.fromVoice) {
        setVoiceReply(finalReply);
        setVoiceStatus('speaking');
        await speakCharacterText(
          finalReply,
          character.voiceName,
          character.voiceStyle,
          () => setVoiceStatus('speaking'),
          () => setVoiceStatus('idle')
        );
      } else if (options?.speakReply || autoSpeak) {
        void handleToggleSpeak(assistantMsg);
      }

      return finalReply;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong.';
      setError(msg);
      setStreamingMsgId(null);
      setMessages((prev) =>
        prev.filter((m) => m.id !== tempUserMsg.id && m.id !== tempAssistantId)
      );
      if (options?.fromVoice) {
        setVoiceError(msg);
        setVoiceStatus('idle');
      }
      return null;
    } finally {
      setSending(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessageText(draft);
  };

  const handleAddMemory = async (e: FormEvent) => {
    e.preventDefault();
    if (!userId) {
      onRequireAuth('Sign in to save long-term memories for your characters.');
      return;
    }
    const fact = newMemoryFact.trim();
    if (fact.length < 3) return;
    try {
      const saved = await addMemory(
        userId,
        character.id,
        character.name,
        fact,
        newMemoryCategory,
        'high'
      );
      setMemories((prev) => [saved, ...prev]);
      setNewMemoryFact('');
      onMemoriesUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save memory.');
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      await deleteMemory(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
      onMemoriesUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete memory.');
    }
  };

  // Voice Chat Controls (Browser SpeechRecognition first, MediaRecorder + Gemini Transcribe fallback)
  const stopVoiceCapture = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const startVoiceCapture = async () => {
    stopSpeaking();
    setVoiceError('');
    setVoiceTranscript('');

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = 'en-US';
        rec.interimResults = true;
        rec.continuous = false;
        let finalText = '';

        rec.onresult = (event) => {
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0]?.transcript || '';
          }
          finalText = combined.trim();
          setVoiceTranscript(finalText);
        };

        rec.onerror = () => {
          setVoiceStatus('idle');
          setVoiceError('Microphone stopped. Tap to speak again or type below.');
        };

        rec.onend = () => {
          recognitionRef.current = null;
          if (finalText) {
            void sendMessageText(finalText, { fromVoice: true });
          } else {
            setVoiceStatus('idle');
          }
        };

        recognitionRef.current = rec;
        setVoiceStatus('listening');
        rec.start();
        return;
      } catch {
        // Fall through to MediaRecorder + /api/voice/transcribe
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Microphone access is not available in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) {
          setVoiceStatus('idle');
          return;
        }
        setVoiceStatus('thinking');
        try {
          const text = await transcribeAudioBlob(blob);
          setVoiceTranscript(text);
          if (text) {
            await sendMessageText(text, { fromVoice: true });
          } else {
            setVoiceStatus('idle');
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Transcription failed.');
          setVoiceStatus('idle');
        }
      };

      setVoiceStatus('listening');
      recorder.start();
    } catch {
      setVoiceError('Microphone permission was denied. Please allow microphone access to use voice chat.');
      setVoiceStatus('idle');
    }
  };

  const closeVoiceOverlay = () => {
    stopVoiceCapture();
    stopSpeaking();
    setVoiceStatus('idle');
    setVoiceOpen(false);
  };

  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      setDraft((prev) => prev + emoji);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleUploadChatBackground = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!userId) {
      onRequireAuth('Sign in to upload a custom chat background image.');
      return;
    }
    setBgUploading(true);
    setBgSettingsError('');
    try {
      const url = await uploadCustomImage(file);
      updateChatPrefs({ backgroundUrlOverride: url });
    } catch (err) {
      setBgSettingsError(err instanceof Error ? err.message : 'Could not upload background image.');
    } finally {
      setBgUploading(false);
    }
  };

  const handleClearChat = async () => {
    setClearingChat(true);
    setError('');
    try {
      if (userId && conversation) {
        const freshGreeting = await clearConversationMessages(userId, conversation.id, character);
        setMessages([freshGreeting]);
        setConversation((prev) =>
          prev ? { ...prev, lastMessage: character.greeting, messageCount: 1 } : prev
        );
        onConversationUpdated();
      } else {
        setMessages([
          {
            id: `greet_${character.id}_${Date.now()}`,
            conversationId: `guest_${character.id}`,
            role: 'assistant',
            content: character.greeting,
            modelUsed: 'Greeting',
          },
        ]);
      }
      setConfirmClearChat(false);
      setSettingsOpen(false);
      setEditingMsgId(null);
      setEditingDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear conversation.');
    } finally {
      setClearingChat(false);
    }
  };

  const handleCopyMessage = (msg: ChatMessage) => {
    if (!msg.content) return;
    void navigator.clipboard?.writeText(msg.content);
    setCopiedMsgId(msg.id);
    setTimeout(() => setCopiedMsgId((prev) => (prev === msg.id ? null : prev)), 1600);
  };

  const handleStartEditMessage = (msg: ChatMessage) => {
    if (sending || savingEdit || msg.id === streamingMsgId) return;
    setEditingMsgId(msg.id);
    setEditingDraft(msg.content);
    setError('');
  };

  const handleCancelEditMessage = () => {
    setEditingMsgId(null);
    setEditingDraft('');
  };

  const handleSaveEditMessage = async (msg: ChatMessage, idx: number) => {
    const trimmed = editingDraft.trim();
    if (!trimmed || savingEdit) return;
    if (trimmed === msg.content.trim()) {
      setEditingMsgId(null);
      setEditingDraft('');
      return;
    }

    const isLatest = idx === messages.length - 1;
    const isPersisted =
      Boolean(userId && conversation) &&
      !msg.id.startsWith('local_') &&
      !msg.id.startsWith('greet_') &&
      !msg.id.startsWith('stream_');

    setSavingEdit(true);
    setError('');
    try {
      const savedContent = isPersisted && conversation
        ? await updateMessageContent(conversation.id, msg.id, trimmed, isLatest)
        : trimmed.slice(0, 8000);

      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, content: savedContent } : m))
      );
      if (isLatest && conversation) {
        setConversation((prev) =>
          prev ? { ...prev, lastMessage: savedContent.slice(0, 400) } : prev
        );
        if (isPersisted) {
          onConversationUpdated();
        }
      }
      setEditingMsgId(null);
      setEditingDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save message edit.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRegenerateAt = async (assistantIdx: number) => {
    if (sending || assistantIdx < 1 || assistantIdx >= messages.length) return;
    const targetMsg = messages[assistantIdx];
    const prevMsg = messages[assistantIdx - 1];
    if (targetMsg.role !== 'assistant' || prevMsg.role !== 'user' || targetMsg.modelUsed === 'Greeting') {
      return;
    }

    setEditingMsgId(null);
    setEditingDraft('');

    const baseHistory = messages.slice(0, assistantIdx - 1);
    const removed = messages.slice(assistantIdx - 1);
    const promptToRetry = prevMsg.content;
    setMessages(baseHistory);

    if (userId && conversation) {
      const toDelete = removed
        .map((m) => m.id)
        .filter((id) => !id.startsWith('local_') && !id.startsWith('greet_') && !id.startsWith('stream_'));
      await Promise.all(
        toDelete.map((id) => deleteSingleMessage(conversation.id, id).catch(() => undefined))
      );
    }

    void sendMessageText(promptToRetry, { baseHistory });
  };

  const handleContinueReply = () => {
    if (sending) return;
    void sendMessageText('Continue naturally from where you left off without repeating yourself.');
  };

  const handleExportChat = () => {
    const lines = messages.map((m) => {
      const speaker = m.role === 'assistant' ? character.name : 'You';
      return `${speaker}:\n${m.content}\n`;
    });
    const content = `# Chat with ${character.name}\n\n${lines.join('\n')}`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${character.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-chat.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const activeBackgroundUrl =
    chatPrefs.backgroundUrlOverride !== undefined
      ? chatPrefs.backgroundUrlOverride
      : character.chatBackgroundUrl || character.avatarUrl || '';

  const messageTextSizeClass =
    chatPrefs.textSize === 'compact'
      ? 'text-[13.5px]'
      : chatPrefs.textSize === 'large'
        ? 'text-[17px]'
        : 'text-[15px]';

  const activeEngineLabel =
    preferredEngine === 'ollama'
      ? 'Ollama'
      : preferredEngine === 'ollama'
      ? 'Ollama'
      : preferredEngine === 'local'
      ? 'On-Device'
      : preferredEngine === 'custom'
        ? 'Model 3'
        : preferredEngine === 'grok'
          ? 'Model 2'
          : 'Model 1';

  const firstName = character.name.split(' ')[0];

  return (
    <div className="h-[100dvh] w-full flex overflow-hidden bg-[#0B0B0D] relative">
      {/* Main full-bleed conversation canvas */}
      <div className="flex-1 flex flex-col min-w-0 h-full relative overflow-hidden">
        {/* Edge-to-edge character portrait backdrop matching Screenshot 4 */}
        {activeBackgroundUrl && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
            <img
              src={activeBackgroundUrl}
              alt=""
              className="w-full h-full object-cover object-top scale-[1.03]"
              style={{ filter: chatPrefs.backgroundBlur > 0 ? `blur(${chatPrefs.backgroundBlur}px)` : undefined }}
            />
            {/* Measured dim overlay + top/bottom edge scrims for crisp contrast */}
            <div
              className="absolute inset-0 bg-[#0B0B0D]"
              style={{ opacity: chatPrefs.backgroundDim / 100 }}
            />
            <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/72 via-black/35 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/82 via-black/38 to-transparent" />
          </div>
        )}

        {/* Translucent floating top bar over portrait */}
        <header className="relative z-20 px-3 sm:px-5 pt-2.5 pb-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2 max-w-4xl mx-auto">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Explore"
                className="w-9 h-9 flex items-center justify-center rounded-full text-white hover:bg-black/35 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              <AvatarImage
                src={character.avatarUrl}
                alt={character.name}
                name={character.name}
                className="w-9 h-9 rounded-full shrink-0 border border-white/25"
                imgClassName="w-full h-full object-cover object-top"
              />

              <div className="min-w-0">
                <h1 className="text-[15px] font-semibold text-white truncate leading-tight drop-shadow-sm">
                  {character.name}
                </h1>
                <p className="text-[11px] text-white/75 truncate leading-tight">
                  {character.category || character.voiceName}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setConfirmFreshHeader((v) => !v)}
                aria-label="Refresh and start new chat"
                title="Refresh & start new chat"
                className="w-8 h-8 flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white transition-colors cursor-pointer shrink-0 ml-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onOpenWorld}
                aria-label="Open World feed"
                title="Open World"
                className="w-9 h-9 flex items-center justify-center rounded-full text-white/90 hover:bg-black/35 transition-colors cursor-pointer"
              >
                <Globe className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => setVoiceOpen(true)}
                aria-label="Voice chat"
                title="Voice chat"
                className="w-9 h-9 flex items-center justify-center rounded-full text-white/90 hover:bg-black/35 transition-colors cursor-pointer"
              >
                <Mic className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => updateChatPrefs({ autoSpeak: !autoSpeak })}
                aria-label={autoSpeak ? 'Mute auto-speak' : 'Enable auto-speak'}
                title={autoSpeak ? 'Auto-speak on' : 'Auto-speak off'}
                className={`hidden sm:flex w-9 h-9 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  autoSpeak ? 'text-[#E5A93C] bg-black/40' : 'text-white/90 hover:bg-black/35'
                }`}
              >
                {autoSpeak ? <Volume2 className="w-[18px] h-[18px]" /> : <VolumeX className="w-[18px] h-[18px]" />}
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Chat settings"
                title="Chat settings"
                className="w-9 h-9 flex items-center justify-center rounded-full text-white hover:bg-black/35 transition-colors cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Translucent utility chips row below header matching Screenshot 4 */}
          <div className="flex items-center gap-2 max-w-4xl mx-auto mt-1.5 pl-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="px-2.5 py-1 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md text-[11.5px] font-medium text-white/95 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border border-white/10"
            >
              <Brain className="w-3.5 h-3.5 text-[#EED697]" />
              <span>Memory{memories.length > 0 ? ` ${memories.length}` : ''}</span>
            </button>

            {character.intro && (
              <button
                type="button"
                onClick={() => setIntroOpen((v) => !v)}
                className={`px-2.5 py-1 rounded-full backdrop-blur-md text-[11.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  introOpen
                    ? 'bg-[#EED697]/25 border-[#EED697]/50 text-[#F8E7B9]'
                    : 'bg-black/45 hover:bg-black/65 border-white/10 text-white/90'
                }`}
              >
                <BookOpen className="w-3 h-3" />
                <span>Intro</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setIdeasOpen((v) => !v);
                setEmojiOpen(false);
              }}
              className="px-2.5 py-1 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md text-[11.5px] font-medium text-white/90 whitespace-nowrap shrink-0 cursor-pointer border border-white/10"
            >
              {activeEngineLabel}
            </button>
          </div>
        </header>

        {/* Inline start-fresh confirmation */}
        {confirmFreshHeader && (
          <div className="relative z-20 mx-3 sm:mx-auto max-w-2xl w-[calc(100%-1.5rem)] mt-1 px-4 py-2.5 rounded-2xl bg-[#1A1510]/95 backdrop-blur-md border border-[#E5A93C]/35 text-xs text-[#F4F3EF] flex flex-wrap items-center justify-between gap-3">
            <span>Clear this chat history and start fresh with {firstName}?</span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                disabled={clearingChat}
                onClick={() => setConfirmFreshHeader(false)}
                className="text-[#A1A1AA] hover:text-[#F4F3EF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingChat}
                onClick={() => {
                  setConfirmFreshHeader(false);
                  void handleClearChat();
                }}
                className="px-3 py-1 bg-[#E5A93C] text-[#0B0B0D] font-semibold rounded-full hover:bg-[#F2B705] cursor-pointer disabled:opacity-50"
              >
                {clearingChat ? 'Clearing...' : 'Start fresh'}
              </button>
            </div>
          </div>
        )}

        {memoryBanner && (
          <div className="relative z-20 mx-auto mt-1 px-3.5 py-1.5 rounded-full bg-black/65 backdrop-blur-md border border-[#EED697]/30 text-[11.5px] text-[#F8E7B9] flex items-center gap-2 max-w-[90%]">
            <Brain className="w-3.5 h-3.5 text-[#EED697] shrink-0" />
            <span className="truncate">{memoryBanner}</span>
          </div>
        )}

        {/* Messages stream */}
        <div className="flex-1 relative z-10 overflow-y-auto px-3.5 sm:px-6 pt-3 pb-4">
          <div className="max-w-3xl mx-auto space-y-3.5 flex flex-col">
            {!userId && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-black/55 backdrop-blur-md border border-white/10 rounded-2xl text-xs text-white/85">
                <span>Guest chat — sign in to save history &amp; memories.</span>
                <button
                  type="button"
                  onClick={() => onRequireAuth('Sign in to save your conversations and long-term memories.')}
                  className="text-[#EED697] font-semibold hover:underline cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            )}

            {introOpen && character.intro && (
              <div className="px-4 py-3 bg-[#1A1A20]/82 backdrop-blur-md border border-white/10 rounded-2xl space-y-1">
                <p className="text-[11px] font-medium text-[#EED697]">Scenario intro</p>
                <p className="text-xs text-[#E4E4E7] leading-relaxed italic whitespace-pre-wrap">
                  {character.intro}
                </p>
              </div>
            )}

            {loading ? (
              <div className="py-20 text-center text-sm text-white/70">
                Loading conversation...
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isAssistant = msg.role === 'assistant';
                const isSpeakingThis = speakingMsgId === msg.id;
                const isLastMsg = idx === messages.length - 1;
                const isEditingThis = editingMsgId === msg.id;
                const canRegenerate =
                  isAssistant &&
                  msg.modelUsed !== 'Greeting' &&
                  idx >= 1 &&
                  messages[idx - 1]?.role === 'user';

                if (!isAssistant) {
                  return (
                    <div key={msg.id} className="flex justify-end group">
                      <div className="max-w-[78%] sm:max-w-[70%] flex flex-col items-end gap-1">
                        <div
                          className={`px-3.5 py-2.5 rounded-2xl rounded-br-md bg-[#EED697] text-[#1A160E] shadow-sm ${messageTextSizeClass} leading-[1.45] whitespace-pre-wrap`}
                        >
                          <FormattedText
                            text={msg.content}
                            actionClassName="italic text-[#5C4E2E]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg)}
                          aria-label="Copy message"
                          className="px-1.5 text-[10.5px] text-white/60 hover:text-white inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                        >
                          {copiedMsgId === msg.id ? <Check className="w-3 h-3 text-[#EED697]" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex flex-col items-start gap-1 group">
                    {/* Compact inline play voice pill above/inside assistant turn matching Screenshot 4 */}
                    {msg.content && (
                      <button
                        type="button"
                        onClick={() => void handleToggleSpeak(msg)}
                        aria-label={isSpeakingThis ? 'Stop voice' : `Play ${firstName}'s voice`}
                        className={`px-2 py-0.5 rounded-full backdrop-blur-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                          isSpeakingThis
                            ? 'bg-[#EED697] text-[#1A160E]'
                            : 'bg-black/55 hover:bg-black/75 text-white/90'
                        }`}
                      >
                        {isSpeakingThis ? (
                          <>
                            <Square className="w-2.5 h-2.5 fill-current" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>{Math.max(2, Math.min(30, Math.round(msg.content.length / 26)))}&quot;</span>
                          </>
                        )}
                      </button>
                    )}

                    {isEditingThis ? (
                      <div className="w-full max-w-[92%] sm:max-w-[82%] p-3 rounded-2xl rounded-tl-md bg-[#1A1A20]/94 backdrop-blur-md border border-[#EED697]/40 shadow-lg space-y-2.5">
                        <textarea
                          value={editingDraft}
                          onChange={(e) => setEditingDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              handleCancelEditMessage();
                            } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                              e.preventDefault();
                              void handleSaveEditMessage(msg, idx);
                            }
                          }}
                          rows={Math.max(3, Math.min(10, editingDraft.split('\n').length + 1))}
                          maxLength={8000}
                          autoFocus
                          aria-label={`Edit ${character.name}'s message`}
                          className={`w-full resize-y bg-black/35 border border-white/10 rounded-xl px-3 py-2 text-[#F4F3EF] ${messageTextSizeClass} leading-[1.5] focus:outline-none focus:border-[#EED697]/60`}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            {canRegenerate && (
                              <button
                                type="button"
                                disabled={sending || savingEdit}
                                onClick={() => void handleRegenerateAt(idx)}
                                className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-white/80 hover:text-white hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
                              >
                                <RotateCw className="w-3.5 h-3.5" />
                                <span>Regenerate</span>
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={savingEdit}
                              onClick={handleCancelEditMessage}
                              className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!editingDraft.trim() || savingEdit}
                              onClick={() => void handleSaveEditMessage(msg, idx)}
                              className="px-3 py-1.5 rounded-lg text-[11.5px] font-semibold bg-[#EED697] text-[#1A160E] hover:bg-[#F4DFAA] transition-colors cursor-pointer disabled:opacity-40"
                            >
                              {savingEdit ? 'Saving...' : 'Save'}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`max-w-[88%] sm:max-w-[78%] px-4 py-3 rounded-2xl rounded-tl-md bg-[#1A1A20]/82 backdrop-blur-md text-[#F4F3EF] shadow-sm ${messageTextSizeClass} leading-[1.5] whitespace-pre-wrap`}
                      >
                        {msg.content ? (
                          <FormattedText
                            text={msg.content}
                            actionClassName="italic text-[#B5B5C0]"
                          />
                        ) : msg.id === streamingMsgId ? (
                          <span className="italic text-[#B5B5C0]">
                            {preferredEngine === 'local' && localAi.state === 'loading'
                              ? `Downloading on-device model (${localAi.progress}%)...`
                              : 'Thinking...'}
                          </span>
                        ) : null}
                      </div>
                    )}

                    {/* Quick actions bar under assistant reply */}
                    {msg.content && msg.id !== streamingMsgId && !isEditingThis && (
                      <div
                        className={`flex items-center gap-1.5 pl-1 transition-opacity ${
                          isLastMsg
                            ? 'opacity-100'
                            : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={sending || savingEdit}
                          onClick={() => handleStartEditMessage(msg)}
                          title="Edit message"
                          aria-label="Edit message"
                          className="p-1.5 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md text-white/80 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {canRegenerate && (
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => void handleRegenerateAt(idx)}
                            title={isLastMsg ? 'Regenerate reply' : 'Regenerate from here'}
                            aria-label={isLastMsg ? 'Regenerate reply' : 'Regenerate from here'}
                            className="p-1.5 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md text-white/80 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isLastMsg && msg.modelUsed !== 'Greeting' && (
                          <button
                            type="button"
                            disabled={sending}
                            onClick={handleContinueReply}
                            title="Continue reply"
                            aria-label="Continue reply"
                            className="px-2 py-1 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md text-[11px] text-white/85 hover:text-[#EED697] inline-flex items-center gap-0.5 transition-colors cursor-pointer disabled:opacity-40"
                          >
                            <ChevronsRight className="w-3.5 h-3.5" />
                            <span>Continue</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg)}
                          title="Copy reply"
                          aria-label="Copy reply"
                          className="p-1.5 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md text-white/80 hover:text-white transition-colors cursor-pointer"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-[#EED697]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {error && (
              <div className="text-xs text-rose-200 bg-rose-950/75 backdrop-blur-md border border-rose-500/30 rounded-2xl px-4 py-2.5">
                {error}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Bottom floating translucent composer matching Screenshot 4 */}
        <form
          onSubmit={handleFormSubmit}
          className="relative z-20 px-3 sm:px-6 pb-3 pt-1.5 shrink-0"
        >
          <div className="max-w-3xl mx-auto space-y-2 relative">
            {/* On-Device status strip (only when local engine active) */}
            {preferredEngine === 'local' && (
              <div className="px-3.5 py-2 bg-[#141418]/90 backdrop-blur-md border border-white/10 rounded-2xl space-y-1">
                {localAi.state === 'loading' ? (
                  <>
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-[#D4D4D8] truncate">
                        {localAi.statusText || 'Downloading on-device model...'}
                      </span>
                      <span className="font-mono text-[#EED697] tabular-nums shrink-0">
                        {localAi.progress}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-white/[0.08] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#E5A93C] transition-all duration-300"
                        style={{ width: `${Math.max(2, localAi.progress)}%` }}
                      />
                    </div>
                  </>
                ) : localAi.state === 'ready' ? (
                  <div className="flex items-center justify-between gap-3 text-[11.5px] text-[#C4C4CC]">
                    <span>On-Device ready ({localAi.backend === 'webgpu' ? 'WebGPU' : 'CPU'})</span>
                    <span className="text-[#EED697] shrink-0">No limit</span>
                  </div>
                ) : localAi.state === 'error' ? (
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-rose-300 truncate">{localAi.error}</span>
                    <button
                      type="button"
                      onClick={() => void ensureLocalModel()}
                      className="text-[#EED697] font-medium hover:underline cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 text-[11.5px] text-[#D4D4D8]">
                    <span>On-device private AI (one-time ~350 MB download)</span>
                    <button
                      type="button"
                      onClick={() => void ensureLocalModel()}
                      className="text-[#EED697] font-semibold hover:underline cursor-pointer shrink-0"
                    >
                      Download
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Quick Model Switcher + Suggestions Popover (triggered by Lightbulb or model chip) */}
            {ideasOpen && (
              <div className="p-3 bg-[#15151B]/95 backdrop-blur-lg border border-white/12 rounded-2xl shadow-2xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="flex items-center gap-1 overflow-x-auto"
                    role="group"
                    aria-label="Choose model"
                  >
                    {(
                      [
                        { id: 'gemini', label: 'Model 1' },
                        { id: 'grok', label: 'Model 2' },
                        { id: 'custom', label: 'Model 3' },
                        { id: 'local', label: 'On-Device' },
                        { id: 'ollama', label: 'Ollama' },
                      ] as Array<{ id: ChatEngine; label: string }>
                    ).map((opt) => {
                      const active =
                        opt.id === 'ollama'
                          ? preferredEngine === 'ollama'
                          : opt.id === 'local'
                          ? preferredEngine === 'local'
                          : opt.id === 'custom'
                            ? preferredEngine === 'custom'
                            : opt.id === 'grok'
                              ? preferredEngine === 'grok'
                              : preferredEngine !== 'grok' &&
                                preferredEngine !== 'custom' &&
                                preferredEngine !== 'local' && preferredEngine !== 'ollama';
                      const title =
                        opt.id === 'ollama'
                          ? 'Uses llama3.1 running on this computer through Ollama'
                          : opt.id === 'local'
                          ? 'Runs privately in your browser with zero API cost'
                          : opt.id === 'custom'
                            ? providers.custom
                              ? `Self-hosted Model 3 (${providers.customNodes} servers connected)`
                              : 'Configure CUSTOM_AI_BASE_URLS in Settings > Secrets'
                            : opt.id === 'grok' && !providers.grok
                              ? 'Model 2 falls back to Model 1 until configured'
                              : `Switch to ${opt.label}`;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onEngineChange(opt.id)}
                          title={title}
                          className={`px-3 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#EED697] text-[#1A160E] font-semibold'
                              : 'bg-white/[0.06] text-[#C4C4CC] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIdeasOpen(false)}
                    aria-label="Close suggestions"
                    className="p-1 text-[#8C8C96] hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {(CATEGORY_SUGGESTIONS[character.category] || CATEGORY_SUGGESTIONS.Companions)
                    .slice((suggestionPage * 3) % 6, ((suggestionPage * 3) % 6) + 3)
                    .map((idea) => (
                      <button
                        key={idea}
                        type="button"
                        disabled={sending}
                        onClick={() => {
                          setIdeasOpen(false);
                          void sendMessageText(idea);
                        }}
                        className="px-3 py-1.5 text-xs text-[#E4E4E7] bg-white/[0.06] hover:bg-white/[0.12] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {idea}
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => setSuggestionPage((p) => p + 1)}
                    aria-label="More suggestions"
                    className="p-1.5 text-[#A1A1AA] hover:text-white rounded-full bg-white/[0.06] shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Emoji picker popover */}
            {emojiOpen && (
              <div className="absolute bottom-full right-0 mb-2 w-80 max-w-[calc(100vw-1.5rem)] bg-[#15151B]/96 backdrop-blur-lg border border-white/15 rounded-2xl shadow-2xl p-3 space-y-2.5 z-30">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {Object.keys(EMOJI_GROUPS).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setEmojiTab(tab)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-full cursor-pointer whitespace-nowrap ${
                          emojiTab === tab
                            ? 'bg-[#EED697] text-[#1A160E]'
                            : 'text-[#A1A1AA] hover:text-[#F4F3EF]'
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setEmojiOpen(false)}
                    aria-label="Close emoji picker"
                    className="p-1 text-[#71717A] hover:text-[#F4F3EF] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {(EMOJI_GROUPS[emojiTab] || EMOJI_GROUPS.Faces).map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => insertEmoji(emoji)}
                      className="h-8 w-8 flex items-center justify-center rounded-lg hover:bg-white/10 text-lg transition-colors cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Model List Popover (opens from model button inside left of chat box) */}
            {modelMenuOpen && (
              <div
                className="absolute bottom-full left-0 mb-2 w-64 max-w-[calc(100vw-1.5rem)] bg-[#15151B]/96 backdrop-blur-lg border border-white/15 rounded-2xl shadow-2xl p-1.5 space-y-0.5 z-30"
                role="menu"
                aria-label="Choose AI model"
              >
                {(
                  [
                    {
                      id: 'gemini' as ChatEngine,
                      label: 'Model 1',
                      desc: 'Fast cloud streaming',
                    },
                    {
                      id: 'grok' as ChatEngine,
                      label: 'Model 2',
                      desc: providers.grok ? 'Alternate cloud model' : 'Falls back to Model 1 until set',
                    },
                    {
                      id: 'custom' as ChatEngine,
                      label: 'Model 3',
                      desc: providers.custom
                        ? `${providers.customNodes} self-hosted ${providers.customNodes === 1 ? 'server' : 'servers'}`
                        : 'Connect custom server URL',
                    },
                    {
                      id: 'local' as ChatEngine,
                      label: 'On-Device',
                      desc: 'Private browser AI, no cap',
                    },
                    {
                      id: 'ollama' as ChatEngine,
                      label: 'Ollama',
                      desc: 'Local llama3.1 model on this computer',
                    },
                  ]
                ).map((opt) => {
                  const active =
                    opt.id === 'ollama'
                      ? preferredEngine === 'ollama'
                      : opt.id === 'local'
                      ? preferredEngine === 'local'
                      : opt.id === 'custom'
                        ? preferredEngine === 'custom'
                        : opt.id === 'grok'
                          ? preferredEngine === 'grok'
                          : preferredEngine !== 'grok' &&
                            preferredEngine !== 'custom' &&
                            preferredEngine !== 'local';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onEngineChange(opt.id);
                        setModelMenuOpen(false);
                      }}
                      className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EED697]/15 text-[#F8E7B9]'
                          : 'text-[#E4E4E7] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold leading-tight">{opt.label}</p>
                        <p className="text-[11px] text-[#9A9AA4] truncate leading-tight mt-0.5">
                          {opt.desc}
                        </p>
                      </div>
                      {active && <Check className="w-4 h-4 text-[#EED697] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Floating rounded translucent composer pill */}
            <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-[#1C1C22]/84 backdrop-blur-md border border-white/12 shadow-lg">
              <button
                type="button"
                onClick={() => {
                  setModelMenuOpen((v) => !v);
                  setEmojiOpen(false);
                  setIdeasOpen(false);
                }}
                aria-label={`Select AI model (current: ${activeEngineLabel})`}
                aria-expanded={modelMenuOpen}
                title="Switch AI model"
                className={`h-8 px-2.5 flex items-center gap-1 rounded-full text-[11.5px] font-medium transition-colors shrink-0 cursor-pointer whitespace-nowrap ${
                  modelMenuOpen
                    ? 'bg-[#EED697] text-[#1A160E]'
                    : 'bg-white/[0.08] text-white/90 hover:bg-white/[0.15]'
                }`}
              >
                <span>{activeEngineLabel === 'On-Device' ? 'Local' : activeEngineLabel}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${modelMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    setEmojiOpen(false);
                    setIdeasOpen(false);
                    setModelMenuOpen(false);
                    void sendMessageText(draft);
                  }
                }}
                placeholder={`Message ${firstName}...`}
                maxLength={4000}
                className="flex-1 resize-none bg-transparent py-2 text-[14.5px] text-white placeholder:text-white/55 focus:outline-none max-h-28 leading-snug"
              />

              <button
                type="button"
                onClick={() => {
                  setIdeasOpen((v) => !v);
                  setEmojiOpen(false);
                  setModelMenuOpen(false);
                }}
                aria-label="Model & suggestions"
                title="Switch model or view suggestions"
                className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors shrink-0 cursor-pointer ${
                  ideasOpen ? 'bg-[#EED697]/20 text-[#EED697]' : 'text-white/80 hover:text-white hover:bg-white/10'
                }`}
              >
                <Lightbulb className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setEmojiOpen((v) => !v);
                  setIdeasOpen(false);
                  setModelMenuOpen(false);
                }}
                aria-label="Add emoji"
                title="Emoji"
                className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors shrink-0 cursor-pointer ${
                  emojiOpen ? 'bg-[#EED697]/20 text-[#EED697]' : 'text-white/80 hover:text-white hover:bg-white/10'
                }`}
              >
                <Smile className="w-[18px] h-[18px]" />
              </button>

              {sending && preferredEngine === 'local' ? (
                <button
                  type="button"
                  onClick={abortLocalGeneration}
                  aria-label="Stop generating"
                  className="w-9 h-9 flex items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors shrink-0 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  aria-label="Send message"
                  className={`w-9 h-9 flex items-center justify-center rounded-full transition-colors shrink-0 cursor-pointer ${
                    draft.trim() && !sending
                      ? 'bg-[#EED697] text-[#1A160E] hover:bg-[#F4DFAA]'
                      : 'bg-white/10 text-white/45 disabled:cursor-default'
                  }`}
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </form>

        {/* Chat Settings Drawer Modal */}
        {settingsOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Chat settings"
          >
            <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-[#121215] border border-white/15 rounded-2xl p-6 space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-2xl font-medium text-[#F4F3EF]">Chat settings</h2>
                  <p className="text-xs text-[#A1A1AA] mt-0.5">
                    Personalize your chat with {character.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close chat settings"
                  className="p-2 text-[#A1A1AA] hover:text-[#F4F3EF] rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Background image */}
              <div className="space-y-3 pb-5 border-b border-white/[0.08]">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#D4D4D8]">Chat background</p>
                  <div className="flex items-center gap-3 text-xs">
                    {chatPrefs.backgroundUrlOverride !== undefined && (
                      <button
                        type="button"
                        onClick={() => updateChatPrefs({ backgroundUrlOverride: undefined })}
                        className="text-[#E5A93C] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Default
                      </button>
                    )}
                    {activeBackgroundUrl && (
                      <button
                        type="button"
                        onClick={() => updateChatPrefs({ backgroundUrlOverride: '' })}
                        className="text-rose-400 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                <input
                  ref={bgUploadInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => void handleUploadChatBackground(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={bgUploading}
                  onClick={() => bgUploadInputRef.current?.click()}
                  className="w-full py-2 px-3.5 text-xs font-medium bg-[#1C1C23] hover:bg-[#26262F] text-[#F4F3EF] border border-white/10 rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {bgUploading ? 'Uploading...' : 'Upload custom background'}
                </button>
                <input
                  type="url"
                  value={activeBackgroundUrl.startsWith('https://') ? activeBackgroundUrl : ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v || isValidAvatarUrl(v)) {
                      setBgSettingsError('');
                      updateChatPrefs({ backgroundUrlOverride: v });
                    }
                  }}
                  placeholder="Or paste https:// background URL"
                  className="w-full px-3 py-2 text-xs bg-[#09090B] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
                />
                {bgSettingsError && <p className="text-xs text-rose-400">{bgSettingsError}</p>}

                <div className="grid grid-cols-2 gap-4 pt-1">
                  <label className="space-y-1.5 text-xs text-[#A1A1AA]">
                    <div className="flex justify-between">
                      <span>Dim</span>
                      <span className="font-mono text-[#E4E4E7]">{chatPrefs.backgroundDim}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={92}
                      value={chatPrefs.backgroundDim}
                      onChange={(e) => updateChatPrefs({ backgroundDim: Number(e.target.value) })}
                      className="w-full accent-[#E5A93C] cursor-pointer"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs text-[#A1A1AA]">
                    <div className="flex justify-between">
                      <span>Blur</span>
                      <span className="font-mono text-[#E4E4E7]">{chatPrefs.backgroundBlur}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={16}
                      value={chatPrefs.backgroundBlur}
                      onChange={(e) => updateChatPrefs({ backgroundBlur: Number(e.target.value) })}
                      className="w-full accent-[#E5A93C] cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              {/* AI Response style */}
              <div className="space-y-4 pb-5 border-b border-white/[0.08]">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#D4D4D8]">Creativity</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['grounded', 'balanced', 'expressive'] as ChatCreativity[]).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => updateChatPrefs({ creativity: opt })}
                        className={`py-2 text-xs font-medium rounded-lg border capitalize cursor-pointer ${
                          chatPrefs.creativity === opt
                            ? 'bg-[#E5A93C] text-[#09090B] border-[#E5A93C]'
                            : 'bg-[#09090B] text-[#A1A1AA] border-white/10 hover:text-[#F4F3EF]'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#D4D4D8]">Reply length</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['short', 'medium', 'detailed'] as ChatReplyLength[]).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => updateChatPrefs({ replyLength: opt })}
                        className={`py-2 text-xs font-medium rounded-lg border capitalize cursor-pointer ${
                          chatPrefs.replyLength === opt
                            ? 'bg-[#E5A93C] text-[#09090B] border-[#E5A93C]'
                            : 'bg-[#09090B] text-[#A1A1AA] border-white/10 hover:text-[#F4F3EF]'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#D4D4D8]">Message text size</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['compact', 'standard', 'large'] as ChatTextSize[]).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => updateChatPrefs({ textSize: opt })}
                        className={`py-2 text-xs font-medium rounded-lg border capitalize cursor-pointer ${
                          chatPrefs.textSize === opt
                            ? 'bg-[#E5A93C] text-[#09090B] border-[#E5A93C]'
                            : 'bg-[#09090B] text-[#A1A1AA] border-white/10 hover:text-[#F4F3EF]'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between text-xs text-[#D4D4D8] cursor-pointer pt-1">
                  <span>Auto-speak replies aloud</span>
                  <input
                    type="checkbox"
                    checked={chatPrefs.autoSpeak}
                    onChange={(e) => updateChatPrefs({ autoSpeak: e.target.checked })}
                    className="w-4 h-4 accent-[#E5A93C] cursor-pointer"
                  />
                </label>
              </div>

              {/* Export & Clear chat history */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleExportChat}
                  disabled={messages.length === 0}
                  className="w-full py-2.5 px-4 text-xs font-medium text-[#E4E4E7] bg-[#1C1C23] border border-white/10 rounded-lg hover:bg-[#26262F] transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5 text-[#EED697]" />
                  Export chat transcript (.txt)
                </button>

                {!confirmClearChat ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(true)}
                    className="w-full py-2.5 px-4 text-xs font-medium text-rose-300 border border-rose-500/30 rounded-lg hover:bg-rose-500/10 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Restart conversation
                  </button>
                ) : (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl flex items-center justify-between gap-3 text-xs">
                    <span className="text-rose-200">Clear all messages here?</span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmClearChat(false)}
                        className="text-[#D4D4D8] hover:underline cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={clearingChat}
                        onClick={() => void handleClearChat()}
                        className="text-rose-400 font-semibold hover:underline cursor-pointer disabled:opacity-60"
                      >
                        {clearingChat ? 'Clearing...' : 'Clear'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right slide-over drawer: Character profile & Long-Term Memory (works on both mobile and desktop) */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:static lg:inset-auto flex justify-end lg:block">
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-[88vw] max-w-[340px] lg:w-[340px] h-full shrink-0 flex flex-col border-l border-white/[0.08] bg-[#0F0F13]/96 backdrop-blur-xl overflow-y-auto shadow-2xl">
            <div className="p-5 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3.5 min-w-0">
                  <AvatarImage
                    src={character.avatarUrl}
                    alt={character.name}
                    name={character.name}
                    className="w-14 h-18 rounded-xl shrink-0 border border-white/10"
                  />
                  <div className="min-w-0 space-y-1">
                    <h2 className="font-display text-xl font-medium text-[#F4F3EF] truncate">
                      {character.name}
                    </h2>
                    <p className="text-xs text-[#A1A1AA] leading-relaxed">{character.tagline}</p>
                    <p className="text-xs text-[#EED697]">
                      {character.category} · {character.voiceName}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Close memory panel"
                  className="p-1.5 text-[#8C8C96] hover:text-white rounded-full cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 pb-4 border-b border-white/[0.07]">
                <h3 className="text-xs font-semibold text-[#D4D4D8]">Background</h3>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">{character.background}</p>
              </div>

              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#D4D4D8]">Long-term memory</h3>
                  <span className="font-mono text-xs text-[#71717A] tabular-nums">
                    {memories.length}
                  </span>
                </div>

                <form onSubmit={handleAddMemory} className="space-y-2">
                  <input
                    type="text"
                    value={newMemoryFact}
                    onChange={(e) => setNewMemoryFact(e.target.value)}
                    maxLength={280}
                    placeholder="Add something to remember..."
                    className="w-full px-3 py-2 text-xs bg-[#17171D] border border-white/10 rounded-xl text-[#F4F3EF] placeholder:text-[#5E5E68] focus:outline-none focus:border-[#E5A93C]"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={newMemoryCategory}
                      onChange={(e) => setNewMemoryCategory(e.target.value as MemoryCategory)}
                      aria-label="Memory category"
                      className="flex-1 px-2.5 py-1.5 text-xs bg-[#17171D] border border-white/10 rounded-xl text-[#D4D4D8] focus:outline-none focus:border-[#E5A93C]"
                    >
                      {MEMORY_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat[0].toUpperCase() + cat.slice(1)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-medium bg-[#EED697] hover:bg-[#F4DFAA] text-[#1A160E] rounded-xl transition-colors inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Save
                    </button>
                  </div>
                </form>

                {memories.length === 0 ? (
                  <p className="text-xs text-[#6E6E78] py-3">
                    No memories yet. Share details about yourself or add one above.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {memories.map((mem) => (
                      <li
                        key={mem.id}
                        className="group p-3 bg-[#17171D] border border-white/[0.06] rounded-xl space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs text-[#E4E4E7] leading-relaxed">{mem.fact}</p>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMemory(mem.id)}
                            aria-label="Forget memory"
                            className="p-1 text-[#5E5E68] hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="text-[11px] text-[#787882] capitalize">
                          {mem.category}
                          {mem.importance === 'high' ? ' · Key detail' : ''}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Full-screen Voice Chat overlay */}
      {voiceOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#09090B]/96 backdrop-blur-lg flex flex-col items-center justify-between p-8"
          role="dialog"
          aria-modal="true"
          aria-label={`Voice chat with ${character.name}`}
        >
          <div className="w-full max-w-2xl flex items-center justify-between">
            <div>
              <p className="text-xs text-[#E5A93C]">Voice conversation</p>
              <h2 className="font-display text-2xl font-medium text-[#F4F3EF]">
                {character.name}
              </h2>
            </div>
            <button
              type="button"
              onClick={closeVoiceOverlay}
              aria-label="Close voice chat"
              className="p-2.5 text-[#A1A1AA] hover:text-[#F4F3EF] border border-white/10 rounded-xl cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex flex-col items-center text-center max-w-xl w-full space-y-8">
            <div className="relative">
              <AvatarImage
                src={character.avatarUrl}
                alt={character.name}
                name={character.name}
                className="w-48 h-48 sm:w-56 sm:h-56 rounded-full border border-white/15"
              />
            </div>

            {/* Voice activity bars */}
            <div className="flex items-center justify-center gap-1.5 h-10" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
                <span
                  key={idx}
                  className={`w-1 rounded-full transition-all ${
                    voiceStatus === 'listening'
                      ? 'h-8 bg-[#E5A93C] animate-voice-wave'
                      : voiceStatus === 'speaking'
                        ? 'h-9 bg-[#F4F3EF] animate-voice-wave'
                        : voiceStatus === 'thinking'
                          ? 'h-4 bg-[#E5A93C]/70 animate-voice-wave'
                          : 'h-2 bg-white/20'
                  }`}
                  style={{ animationDelay: `${idx * 0.12}s` }}
                />
              ))}
            </div>

            <div className="space-y-2 min-h-[96px]">
              <p className="text-xs font-medium text-[#A1A1AA]">
                {voiceStatus === 'listening'
                  ? 'Listening—tap again when finished'
                  : voiceStatus === 'thinking'
                    ? `${character.name.split(' ')[0]} is thinking...`
                    : voiceStatus === 'speaking'
                      ? `${character.name.split(' ')[0]} is speaking`
                      : `Tap the microphone to talk with ${character.name.split(' ')[0]}`}
              </p>
              {voiceTranscript && (
                <p className="text-sm text-[#D4D4D8] max-w-lg mx-auto">“{voiceTranscript}”</p>
              )}
              {voiceReply && voiceStatus !== 'listening' && (
                <p className="text-base text-[#F4F3EF] max-w-lg mx-auto leading-relaxed">
                  {voiceReply}
                </p>
              )}
              {voiceError && <p className="text-xs text-rose-400">{voiceError}</p>}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                if (voiceStatus === 'listening') {
                  stopVoiceCapture();
                } else if (voiceStatus === 'speaking') {
                  stopSpeaking();
                  setVoiceStatus('idle');
                } else {
                  void startVoiceCapture();
                }
              }}
              disabled={voiceStatus === 'thinking'}
              aria-label={voiceStatus === 'listening' ? 'Stop listening' : 'Start speaking'}
              className={`w-16 h-16 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
                voiceStatus === 'listening'
                  ? 'bg-rose-500 text-white hover:bg-rose-600'
                  : 'bg-[#E5A93C] text-[#09090B] hover:bg-[#F2B705]'
              }`}
            >
              {voiceStatus === 'listening' ? (
                <MicOff className="w-6 h-6" />
              ) : voiceStatus === 'speaking' ? (
                <Square className="w-5 h-5 fill-current" />
              ) : (
                <Mic className="w-6 h-6" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
