/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, User } from 'firebase/auth';
import { Globe, Home, MessageSquare, PlusSquare, User as UserIcon } from 'lucide-react';
import { AppView, Character, ChatEngine, Conversation, MemoryItem } from './types';
import { BUILT_IN_CHARACTERS } from './data/characters';
import {
  auth,
  authPersistenceReady,
  deleteAllConversations,
  deleteCharacter,
  deleteConversation,
  ensureUserProfile,
  loadCharactersForUser,
  loadConversations,
  loadMemories,
  logoutUser,
  toggleCharacterVisibility,
  updatePreferredEngine,
} from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { LoginView } from './components/LoginView';
import { DiscoverView } from './components/DiscoverView';
import { ChatView } from './components/ChatView';
import { StudioView } from './components/StudioView';
import { ChatsHistoryView } from './components/ChatsHistoryView';
import { MemoriesView } from './components/MemoriesView';
import { ProfileView } from './components/ProfileView';
import { LegalModal, LegalTab } from './components/LegalModal';
import {
  CookieConsentBanner,
  loadCookieConsent,
  saveCookieConsent,
} from './components/CookieConsentBanner';

function VesperApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeView, setActiveView] = useState<AppView>('discover');
  const [customCharacters, setCustomCharacters] = useState<Character[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [activeCharacter, setActiveCharacter] = useState<Character>(BUILT_IN_CHARACTERS[0]);
  const [openVoiceOnEnter, setOpenVoiceOnEnter] = useState(false);
  const [editingCharacter, setEditingCharacter] = useState<Character | null>(null);
  const [preferredEngine, setPreferredEngine] = useState<ChatEngine>('auto');
  const [providers, setProviders] = useState({ gemini: true, grok: false, custom: false, customNodes: 0 });
  const [guestMode, setGuestMode] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('vesper_guest_mode') === '1';
    } catch {
      return false;
    }
  });
  const [returnView, setReturnView] = useState<AppView>('discover');
  const [authReason, setAuthReason] = useState<string | undefined>(undefined);
  const [chatsInitialTab, setChatsInitialTab] = useState<'chats' | 'world'>('chats');
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('privacy');
  const [cookieConsent, setCookieConsent] = useState(() => loadCookieConsent());
  const [cookieSettingsOpen, setCookieSettingsOpen] = useState(false);

  const openLegal = (tab: LegalTab) => {
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const handleSaveCookieConsent = (preferences: boolean) => {
    const saved = saveCookieConsent(preferences);
    setCookieConsent(saved);
    setCookieSettingsOpen(false);
  };

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: { providers?: { gemini?: boolean; grok?: boolean; custom?: boolean; customNodes?: number } }) => {
        if (data.providers) {
          setProviders({
            gemini: Boolean(data.providers.gemini),
            grok: Boolean(data.providers.grok),
            custom: Boolean(data.providers.custom),
            customNodes: Number(data.providers.customNodes) || 0,
          });
        }
      })
      .catch(() => {
        // Ignore transient health check errors
      });
  }, []);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let active = true;
    void authPersistenceReady.then(async () => {
      if (!active) return;
      // Complete and inspect any Google sign-in redirect before observing auth state.
      try {
        await getRedirectResult(auth);
      } catch (error) {
        console.error('Google sign-in redirect could not be completed:', error);
      }
      if (!active) return;
      unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const profile = await ensureUserProfile(nextUser);
          // Migrate accounts that previously selected the computer-only Ollama option.
          const savedEngine = profile.preferredEngine as string;
          const safeEngine: ChatEngine =
            savedEngine === 'grok' || savedEngine === 'gemini'
              ? savedEngine
              : 'auto';
          setPreferredEngine(safeEngine);
          if (savedEngine !== safeEngine) {
            void updatePreferredEngine(nextUser.uid, safeEngine);
          }
        } catch {
          // Profile creation error already logged via handleFirestoreError
        }
      }
      setAuthReady(true);
      });
    }).catch((error) => {
      console.error('Could not initialize sign-in persistence:', error);
      if (active) setAuthReady(true);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const refreshCharacters = useCallback(async () => {
    try {
      const list = await loadCharactersForUser(user?.uid || null);
      setCustomCharacters(list);
    } catch {
      // Logged in handleFirestoreError
    }
  }, [user?.uid]);

  const refreshConversations = useCallback(async () => {
    if (!user?.uid) {
      setConversations([]);
      return;
    }
    try {
      const list = await loadConversations(user.uid);
      setConversations(list);
    } catch {
      // Logged in handleFirestoreError
    }
  }, [user?.uid]);

  const refreshMemories = useCallback(async () => {
    if (!user?.uid) {
      setMemories([]);
      return;
    }
    try {
      const list = await loadMemories(user.uid);
      setMemories(list);
    } catch {
      // Logged in handleFirestoreError
    }
  }, [user?.uid]);

  useEffect(() => {
    if (!authReady) return;
    void refreshCharacters();
    void refreshConversations();
    void refreshMemories();
  }, [authReady, refreshCharacters, refreshConversations, refreshMemories]);

  const allCharacters = useMemo(() => {
    const byId = new Map<string, Character>();
    BUILT_IN_CHARACTERS.forEach((c) => byId.set(c.id, c));
    customCharacters.forEach((c) => byId.set(c.id, c));
    return Array.from(byId.values());
  }, [customCharacters]);

  const openLoginPage = (reason?: string) => {
    setAuthReason(reason);
    setReturnView((prev) => (activeView !== 'login' ? activeView : prev));
    setActiveView('login');
    window.scrollTo({ top: 0 });
  };

  const handleRequireAuth = (reason: string) => {
    openLoginPage(reason);
  };

  const handleNavigate = (view: AppView, opts?: { chatsTab?: 'chats' | 'world' }) => {
    if (view === 'studio') {
      setEditingCharacter(null);
    }
    if (view === 'chats') {
      setChatsInitialTab(opts?.chatsTab ?? 'chats');
    }
    setOpenVoiceOnEnter(false);
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartChat = (character: Character, openVoice = false) => {
    setActiveCharacter(character);
    setOpenVoiceOnEnter(openVoice);
    setActiveView('chat');
  };

  const handleResumeConversation = (conv: Conversation) => {
    const found =
      allCharacters.find((c) => c.id === conv.characterId) ||
      ({
        id: conv.characterId,
        ownerId: conv.ownerId,
        name: conv.characterName,
        tagline: conv.characterTagline,
        category: 'Companions',
        personality: 'Warm, observant, and conversational.',
        background: conv.characterTagline || 'Saved conversation character.',
        greeting: conv.lastMessage || 'Welcome back.',
        voiceName: 'Kore',
        voiceStyle: 'Warm, natural conversational voice',
        avatarUrl: conv.characterAvatar,
        isPublic: false,
      } satisfies Character);
    handleStartChat(found, false);
  };

  const handleDeleteConversation = async (conv: Conversation) => {
    if (!user?.uid) return;
    try {
      await deleteConversation(user.uid, conv.id);
      setConversations((prev) => prev.filter((c) => c.id !== conv.id));
    } catch {
      // Logged in handleFirestoreError
    }
  };

  const handleDeleteAllConversations = async () => {
    if (!user?.uid) return;
    try {
      await deleteAllConversations(user.uid);
      setConversations([]);
    } catch {
      // Logged in handleFirestoreError
    }
  };

  const handleDeleteCharacter = async (character: Character) => {
    if (!user?.uid || character.ownerId !== user.uid) return;
    try {
      await deleteCharacter(character.id);
      setCustomCharacters((prev) => prev.filter((c) => c.id !== character.id));
    } catch {
      // Logged in handleFirestoreError
    }
  };

  const handleToggleVisibility = async (character: Character) => {
    if (!user?.uid || character.ownerId !== user.uid) return;
    const nextPublic = !character.isPublic;
    try {
      await toggleCharacterVisibility(character.id, nextPublic);
      setCustomCharacters((prev) =>
        prev.map((c) => (c.id === character.id ? { ...c, isPublic: nextPublic } : c))
      );
      setActiveCharacter((prev) =>
        prev.id === character.id ? { ...prev, isPublic: nextPublic } : prev
      );
    } catch {
      // Logged in handleFirestoreError
    }
  };

  const handleCharacterSaved = (saved: Character) => {
    setCustomCharacters((prev) => {
      const idx = prev.findIndex((c) => c.id === saved.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [saved, ...prev];
    });
    setEditingCharacter(null);
    setActiveCharacter(saved);
    setOpenVoiceOnEnter(false);
    setActiveView('chat');
  };

  const handleEngineChange = (engine: ChatEngine) => {
    const safeEngine: ChatEngine =
      engine === 'grok' || engine === 'gemini' ? engine : 'auto';
    setPreferredEngine(safeEngine);
    if (user?.uid) {
      void updatePreferredEngine(user.uid, safeEngine);
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    try {
      window.sessionStorage.removeItem('vesper_guest_mode');
    } catch {
      // Ignore storage errors
    }
    setGuestMode(false);
    setAuthReason(undefined);
    setReturnView('discover');
    setConversations([]);
    setMemories([]);
    setActiveView('login');
  };

  const handleAccountDeleted = () => {
    try {
      window.sessionStorage.removeItem('vesper_guest_mode');
    } catch {
      // Ignore storage errors
    }
    setUser(null);
    setGuestMode(false);
    setAuthReason(undefined);
    setReturnView('discover');
    setConversations([]);
    setMemories([]);
    setCustomCharacters((prev) => prev.filter((c) => c.isPublic));
    setActiveCharacter(BUILT_IN_CHARACTERS[0]);
    setPreferredEngine('auto');
    setActiveView('login');
  };

  const isChatView = activeView === 'chat';
  const showLoginPage = activeView === 'login' || (authReady && !user && !guestMode);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0B0D] text-[#F4F3EF] flex flex-col items-center justify-center gap-3">
        <span className="font-display text-3xl font-medium tracking-tight text-[#F4F3EF]">
          Vesper
        </span>
        <div className="w-6 h-6 rounded-full border-2 border-white/15 border-t-[#E5A93C] animate-spin" />
      </div>
    );
  }

  if (showLoginPage) {
    const canGoBack = activeView === 'login' && (guestMode || Boolean(user));
    return (
      <>
        <LoginView
          reason={authReason}
          canGoBack={canGoBack}
          onSuccess={() => {
            try {
              window.sessionStorage.removeItem('vesper_guest_mode');
            } catch {
              // Ignore storage errors
            }
            setGuestMode(false);
            setAuthReason(undefined);
            setActiveView(returnView === 'login' ? 'discover' : returnView);
          }}
          onContinueAsGuest={() => {
            if (!user) {
              try {
                window.sessionStorage.setItem('vesper_guest_mode', '1');
              } catch {
                // Ignore storage errors
              }
              setGuestMode(true);
            }
            setAuthReason(undefined);
            setActiveView(returnView === 'login' ? 'discover' : returnView);
          }}
          onOpenLegal={openLegal}
        />
        <CookieConsentBanner
          visible={cookieSettingsOpen || cookieConsent === null}
          initialPreferences={cookieConsent?.preferences ?? true}
          onSave={handleSaveCookieConsent}
          onOpenLegal={openLegal}
          onDismiss={cookieConsent !== null ? () => setCookieSettingsOpen(false) : undefined}
        />
        <LegalModal
          isOpen={legalOpen}
          initialTab={legalTab}
          onClose={() => setLegalOpen(false)}
          onOpenCookieSettings={() => setCookieSettingsOpen(true)}
        />
      </>
    );
  }

  const mobileNavItems: Array<{
    key: string;
    label: string;
    active: boolean;
    icon: typeof Home;
    onClick: () => void;
  }> = [
    {
      key: 'discover',
      label: 'Explore',
      active: activeView === 'discover',
      icon: Home,
      onClick: () => handleNavigate('discover'),
    },
    {
      key: 'chats',
      label: 'Message',
      active: activeView === 'chats' && chatsInitialTab === 'chats',
      icon: MessageSquare,
      onClick: () => handleNavigate('chats', { chatsTab: 'chats' }),
    },
    {
      key: 'studio',
      label: 'Create',
      active: activeView === 'studio',
      icon: PlusSquare,
      onClick: () => handleNavigate('studio'),
    },
    {
      key: 'world',
      label: 'World',
      active: activeView === 'chats' && chatsInitialTab === 'world',
      icon: Globe,
      onClick: () => handleNavigate('chats', { chatsTab: 'world' }),
    },
    {
      key: 'profile',
      label: 'Profile',
      active: activeView === 'profile' || activeView === 'memories',
      icon: UserIcon,
      onClick: () => handleNavigate('profile'),
    },
  ];

  return (
    <div className="min-h-screen bg-[#0B0B0D] text-[#F4F3EF] flex flex-col">
      {!isChatView && (
        <Header
          activeView={activeView}
          activeChatsTab={chatsInitialTab}
          onNavigate={handleNavigate}
          user={user}
          onOpenAuth={() => openLoginPage(undefined)}
        />
      )}

      <div className={`flex-1 ${isChatView ? 'pb-0' : 'pb-16 sm:pb-0'}`}>
        {activeView === 'discover' && (
          <DiscoverView
            characters={allCharacters}
            currentUserId={user?.uid || null}
            memoryCount={memories.length}
            conversationCount={conversations.length}
            onStartChat={handleStartChat}
            onCreateNew={() => handleNavigate('studio')}
            onEditCharacter={(c) => {
              setEditingCharacter(c);
              setActiveView('studio');
            }}
            onDeleteCharacter={(c) => void handleDeleteCharacter(c)}
          />
        )}

        {activeView === 'chat' && (
          <ChatView
            character={activeCharacter}
            userId={user?.uid || null}
            preferredEngine={preferredEngine}
            autoOpenVoice={openVoiceOnEnter}
            providers={providers}
            onEngineChange={handleEngineChange}
            onBack={() => handleNavigate('discover')}
            onOpenWorld={() => {
              setChatsInitialTab('world');
              setOpenVoiceOnEnter(false);
              setActiveView('chats');
            }}
            onRequireAuth={handleRequireAuth}
            onConversationUpdated={() => void refreshConversations()}
            onMemoriesUpdated={() => void refreshMemories()}
          />
        )}

        {activeView === 'chats' && (
          <ChatsHistoryView
            user={user}
            conversations={conversations}
            initialTab={chatsInitialTab}
            onTabChange={setChatsInitialTab}
            onResume={handleResumeConversation}
            onDelete={(c) => void handleDeleteConversation(c)}
            onDeleteAll={handleDeleteAllConversations}
            onRefreshConversations={refreshConversations}
            onBrowse={() => handleNavigate('discover')}
            onOpenMemories={() => handleNavigate('memories')}
            onRequireAuth={handleRequireAuth}
          />
        )}

        {activeView === 'memories' && (
          <MemoriesView
            userId={user?.uid || null}
            memories={memories}
            characters={allCharacters}
            onRefresh={() => void refreshMemories()}
            onRequireAuth={handleRequireAuth}
          />
        )}

        {activeView === 'studio' && (
          <StudioView
            key={editingCharacter?.id || 'new'}
            userId={user?.uid || null}
            editingCharacter={editingCharacter}
            onSaved={handleCharacterSaved}
            onCancelEdit={() => {
              setEditingCharacter(null);
              setActiveView('discover');
            }}
            onRequireAuth={handleRequireAuth}
          />
        )}

        {activeView === 'profile' && (
          <ProfileView
            user={user}
            characters={customCharacters}
            conversationCount={conversations.length}
            onLogout={handleLogout}
            onAccountDeleted={handleAccountDeleted}
            onRequireAuth={handleRequireAuth}
            onOpenLegal={openLegal}
            onOpenCookieSettings={() => setCookieSettingsOpen(true)}
          />
        )}
      </div>

      {/* 5-icon bottom dock matching reference screenshots (hidden in full-bleed chat) */}
      {!isChatView && (
        <nav
          aria-label="Mobile navigation"
          className="sm:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-[#0B0B0D]/96 backdrop-blur-md border-t border-white/[0.07] grid grid-cols-5"
        >
          {mobileNavItems.map(({ key, label, active, icon: Icon, onClick }) => (
            <button
              key={key}
              type="button"
              onClick={onClick}
              aria-label={label}
              className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                active ? 'text-[#F4F3EF]' : 'text-[#7C7C86] hover:text-[#D4D4D8]'
              }`}
            >
              <Icon className="w-[21px] h-[21px]" strokeWidth={active ? 2.4 : 1.8} />
            </button>
          ))}
        </nav>
      )}

      <CookieConsentBanner
        visible={!isChatView && (cookieSettingsOpen || cookieConsent === null)}
        initialPreferences={cookieConsent?.preferences ?? true}
        onSave={handleSaveCookieConsent}
        onOpenLegal={openLegal}
        onDismiss={cookieConsent !== null ? () => setCookieSettingsOpen(false) : undefined}
      />

      <LegalModal
        isOpen={legalOpen}
        initialTab={legalTab}
        onClose={() => setLegalOpen(false)}
        onOpenCookieSettings={() => setCookieSettingsOpen(true)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <VesperApp />
    </ErrorBoundary>
  );
}
