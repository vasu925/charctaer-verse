import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Brain,
  Globe,
  ImagePlus,
  MessageSquare,
  RefreshCw,
  Reply,
  Search,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { Conversation, WorldPost } from '../types';
import {
  createWorldPost,
  deleteWorldPost,
  followCreator,
  getTimeMs,
  listFollowing,
  loadWorldPostsOnce,
  subscribeWorldPosts,
  unfollowCreator,
} from '../lib/firebase';
import { uploadCustomImage } from '../lib/media';
import { LIMITS } from '../lib/validation';
import { AvatarImage } from './AvatarImage';
import { FollowButton } from './FollowButton';
import { FormattedText } from './FormattedText';
import { WorldPostActions } from './WorldPostActions';

interface ChatsHistoryViewProps {
  user: User | null;
  conversations: Conversation[];
  initialTab?: 'chats' | 'world';
  onTabChange?: (tab: 'chats' | 'world') => void;
  onResume: (conversation: Conversation) => void;
  onDelete: (conversation: Conversation) => void;
  onDeleteAll: () => Promise<void>;
  onRefreshConversations: () => Promise<void>;
  onBrowse: () => void;
  onOpenMemories: () => void;
  onRequireAuth: (reason: string) => void;
}

const WORLD_EMOJIS = ['😊', '😂', '❤️', '🔥', '✨', '👍', '🎉', '😮', '🤔', '😎', '🌟', '👋'];

function formatInboxTime(ts: unknown): string {
  const ms = getTimeMs(ts);
  if (!ms) return 'Now';
  const now = new Date();
  const date = new Date(ms);
  const diffSec = Math.max(0, Math.floor((now.getTime() - ms) / 1000));
  if (diffSec < 60) return 'Now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isToday) {
    return `${Math.floor(diffSec / 3600)}h`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return 'Yesterday';
  }
  const diffDays = Math.floor(diffSec / 86400);
  if (diffDays < 7) {
    return date.toLocaleDateString(undefined, { weekday: 'short' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function ChatsHistoryView({
  user,
  conversations,
  initialTab = 'chats',
  onTabChange,
  onResume,
  onDelete,
  onDeleteAll,
  onRefreshConversations,
  onBrowse,
  onOpenMemories,
  onRequireAuth,
}: ChatsHistoryViewProps) {
  const [tab, setTab] = useState<'chats' | 'world'>(initialTab);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshingChats, setRefreshingChats] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  // World feed state
  const [posts, setPosts] = useState<WorldPost[]>([]);
  const [worldLoading, setWorldLoading] = useState(false);
  const [worldError, setWorldError] = useState('');
  const [draft, setDraft] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);
  const [posting, setPosting] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [refreshingWorld, setRefreshingWorld] = useState(false);
  const [followingIds, setFollowingIds] = useState<Set<string>>(() => new Set());

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const switchTab = (next: 'chats' | 'world') => {
    setTab(next);
    onTabChange?.(next);
  };

  useEffect(() => {
    if (tab !== 'world') return;
    setWorldLoading(true);
    setWorldError('');

    if (user?.uid) {
      void listFollowing(user.uid)
        .then((list) => setFollowingIds(new Set(list.map((f) => f.targetId))))
        .catch(() => undefined);
    } else {
      setFollowingIds(new Set());
    }

    const unsubscribe = subscribeWorldPosts(
      (list) => {
        setPosts(list);
        setWorldLoading(false);
      },
      () => {
        void loadWorldPostsOnce()
          .then((fallback) => {
            setPosts(fallback);
            setWorldLoading(false);
          })
          .catch(() => {
            setWorldError('Could not load World posts right now.');
            setWorldLoading(false);
          });
      }
    );

    return unsubscribe;
  }, [tab]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.characterName.toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q) ||
        c.characterTagline.toLowerCase().includes(q)
    );
  }, [conversations, searchQuery]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter(
      (p) =>
        p.content.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q)
    );
  }, [posts, searchQuery]);

  const handleRefreshChats = async () => {
    setRefreshingChats(true);
    try {
      await onRefreshConversations();
    } finally {
      setRefreshingChats(false);
    }
  };

  const handleConfirmDeleteAll = async () => {
    setDeletingAll(true);
    try {
      await onDeleteAll();
      setConfirmDeleteAll(false);
    } finally {
      setDeletingAll(false);
    }
  };

  const handleRefreshWorld = async () => {
    setRefreshingWorld(true);
    setWorldError('');
    try {
      const fresh = await loadWorldPostsOnce();
      setPosts(fresh);
    } catch {
      setWorldError('Could not refresh World posts.');
    } finally {
      setRefreshingWorld(false);
    }
  };

  const handleUploadImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!user) {
      onRequireAuth('Sign in to upload images and post in World.');
      return;
    }
    setUploadingImg(true);
    setWorldError('');
    try {
      const uploadedUrl = await uploadCustomImage(file);
      setImageUrl(uploadedUrl);
    } catch (err) {
      setWorldError(err instanceof Error ? err.message : 'Could not upload image.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth('Sign in to post messages and images in World.');
      return;
    }
    const cleanText = draft.trim();
    if (!cleanText && !imageUrl) return;

    setPosting(true);
    setWorldError('');
    try {
      await createWorldPost(user, cleanText, imageUrl || undefined);
      setDraft('');
      setImageUrl('');
      setEmojiOpen(false);
    } catch (err) {
      setWorldError(err instanceof Error ? err.message : 'Could not publish post.');
    } finally {
      setPosting(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    setConfirmDeletePostId(null);
    setWorldError('');
    try {
      await deleteWorldPost(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    } catch (err) {
      setWorldError(err instanceof Error ? err.message : 'Could not delete post.');
    }
  };

  const handleReplyToAuthor = (authorName: string) => {
    if (!user) {
      onRequireAuth('Sign in to reply in World.');
      return;
    }
    const mention = `@${authorName.split(' ')[0]} `;
    setDraft((prev) => (prev.startsWith(mention) ? prev : `${mention}${prev}`));
    composerRef.current?.focus();
    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <main className="max-w-[780px] mx-auto px-4 sm:px-6 pt-3 sm:pt-5 pb-20 sm:pb-16">
      {/* Top tab bar matching Screenshot 1 */}
      <div className="flex items-center justify-between gap-4 pb-3">
        <div className="flex items-center gap-6" role="tablist" aria-label="Message sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'chats'}
            onClick={() => switchTab('chats')}
            className={`relative pb-2 text-[19px] sm:text-[21px] font-semibold tracking-tight transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'chats' ? 'text-[#F4F3EF]' : 'text-[#8C8C96] hover:text-[#D4D4D8]'
            }`}
          >
            Message
            {tab === 'chats' && (
              <span
                aria-hidden="true"
                className="absolute left-0 right-0 bottom-0 h-[2.5px] bg-[#E5A93C] rounded-full"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'world'}
            onClick={() => switchTab('world')}
            className={`relative pb-2 text-[19px] sm:text-[21px] font-semibold tracking-tight transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'world' ? 'text-[#F4F3EF]' : 'text-[#8C8C96] hover:text-[#D4D4D8]'
            }`}
          >
            World
            {tab === 'world' && (
              <span
                aria-hidden="true"
                className="absolute left-0 right-0 bottom-0 h-[2.5px] bg-[#E5A93C] rounded-full"
              />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => switchTab(tab === 'chats' ? 'world' : 'chats')}
            aria-label={tab === 'chats' ? 'Switch to World' : 'Switch to Messages'}
            title={tab === 'chats' ? 'Open World' : 'Back to Messages'}
            className="w-9 h-9 flex items-center justify-center rounded-full text-[#D4D4D8] hover:text-[#F4F3EF] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <Globe className="w-[19px] h-[19px]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setSearchQuery('');
            }}
            aria-label="Search"
            className="w-9 h-9 flex items-center justify-center rounded-full text-[#D4D4D8] hover:text-[#F4F3EF] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            {searchOpen ? <X className="w-[19px] h-[19px]" /> : <Search className="w-[19px] h-[19px]" />}
          </button>

          {tab === 'chats' && user && conversations.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmDeleteAll((v) => !v)}
              aria-label="Delete all chats"
              title="Delete all chats"
              className="w-9 h-9 flex items-center justify-center rounded-full text-[#A1A1AA] hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-[18px] h-[18px]" />
            </button>
          )}
        </div>
      </div>

      {/* Expandable search */}
      {searchOpen && (
        <div className="mb-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tab === 'world' ? 'Search World posts...' : 'Search conversations...'}
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#16161B] border border-white/10 rounded-full text-[#F4F3EF] placeholder:text-[#6E6E78] focus:outline-none focus:border-[#E5A93C]"
            />
          </div>
        </div>
      )}

      {/* Tab 1: Message Inbox */}
      {tab === 'chats' && (
        <div className="space-y-5">
          {/* 3-icon shortcut strip */}
          <div className="grid grid-cols-3 gap-3 pt-1 pb-2">
            <button
              type="button"
              onClick={() => switchTab('world')}
              className="flex flex-col items-center gap-2 group cursor-pointer"
            >
              <span className="w-12 h-12 rounded-2xl bg-[#13231D] flex items-center justify-center text-[#34D399] group-hover:scale-[1.04] transition-transform">
                <Globe className="w-5 h-5" />
              </span>
              <span className="text-[12px] text-[#D4D4D8] font-medium">World</span>
            </button>

            <button
              type="button"
              onClick={onOpenMemories}
              className="flex flex-col items-center gap-2 group cursor-pointer"
            >
              <span className="w-12 h-12 rounded-2xl bg-[#26151B] flex items-center justify-center text-[#FB7185] group-hover:scale-[1.04] transition-transform">
                <Brain className="w-5 h-5" />
              </span>
              <span className="text-[12px] text-[#D4D4D8] font-medium">Memories</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRefreshChats()}
              disabled={refreshingChats}
              className="flex flex-col items-center gap-2 group cursor-pointer disabled:opacity-60"
            >
              <span className="w-12 h-12 rounded-2xl bg-[#121F2D] flex items-center justify-center text-[#38BDF8] group-hover:scale-[1.04] transition-transform">
                <RefreshCw className={`w-5 h-5 ${refreshingChats ? 'animate-spin' : ''}`} />
              </span>
              <span className="text-[12px] text-[#D4D4D8] font-medium">Refresh</span>
            </button>
          </div>

          {confirmDeleteAll && (
            <div className="p-3.5 bg-rose-500/10 border border-rose-500/25 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-rose-200">
                Delete all {conversations.length} saved conversations and start fresh?
              </p>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  disabled={deletingAll}
                  onClick={() => setConfirmDeleteAll(false)}
                  className="text-xs text-[#D4D4D8] hover:underline cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingAll}
                  onClick={() => void handleConfirmDeleteAll()}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-rose-600 text-white rounded-full hover:bg-rose-500 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {deletingAll ? 'Deleting...' : 'Delete all'}
                </button>
              </div>
            </div>
          )}

          {!user ? (
            <div className="py-16 px-6 text-center bg-[#141418] rounded-2xl space-y-3">
              <MessageSquare className="w-7 h-7 text-[#E5A93C] mx-auto" />
              <h2 className="text-lg font-semibold text-[#F4F3EF]">Sign in to see messages</h2>
              <p className="text-sm text-[#8C8C96] max-w-sm mx-auto">
                Keep your character conversations synced across sessions, or explore World right away.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onRequireAuth('Sign in to access your saved conversation history.')}
                  className="px-5 py-2.5 text-xs font-semibold bg-[#E5A93C] text-[#0B0B0D] rounded-full hover:bg-[#F2B705] transition-colors cursor-pointer"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => switchTab('world')}
                  className="px-5 py-2.5 text-xs font-medium text-[#F4F3EF] bg-white/[0.06] rounded-full hover:bg-white/[0.1] transition-colors cursor-pointer"
                >
                  Open World
                </button>
              </div>
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="py-16 px-6 text-center bg-[#141418] rounded-2xl space-y-3">
              <h2 className="text-lg font-semibold text-[#F4F3EF]">
                {searchQuery ? 'No matching chats' : 'No conversations yet'}
              </h2>
              <p className="text-sm text-[#8C8C96] max-w-sm mx-auto">
                {searchQuery
                  ? 'Try another search term.'
                  : 'Start talking with any character on Explore and it will show up here.'}
              </p>
              {!searchQuery && (
                <button
                  type="button"
                  onClick={onBrowse}
                  className="mt-1 px-5 py-2.5 text-xs font-semibold bg-[#E5A93C] text-[#0B0B0D] rounded-full hover:bg-[#F2B705] transition-colors cursor-pointer"
                >
                  Explore characters
                </button>
              )}
            </div>
          ) : (
            /* Clean flat vertical chat list matching Screenshot 1 */
            <div className="space-y-0.5">
              {filteredConversations.map((conv) => (
                <div
                  key={conv.id}
                  className="flex items-center gap-3 px-1.5 py-2.5 rounded-2xl hover:bg-white/[0.04] transition-colors group"
                >
                  <button
                    type="button"
                    onClick={() => onResume(conv)}
                    className="flex-1 flex items-center gap-3.5 text-left min-w-0 cursor-pointer"
                  >
                    <AvatarImage
                      src={conv.characterAvatar}
                      alt={conv.characterName}
                      name={conv.characterName}
                      className="w-12 h-12 rounded-full shrink-0 bg-[#1B1B22]"
                      imgClassName="w-full h-full object-cover object-top"
                    />

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <h2 className="text-[15px] font-semibold text-[#F4F3EF] group-hover:text-[#E5A93C] transition-colors truncate">
                          {conv.characterName}
                        </h2>
                        <span className="text-[11.5px] text-[#787882] tabular-nums shrink-0">
                          {formatInboxTime(conv.updatedAt)}
                        </span>
                      </div>
                      <p className="text-[13px] text-[#A1A1AA] truncate">
                        <FormattedText
                          text={conv.lastMessage || conv.characterTagline}
                          actionClassName="italic text-[#B4B4BC]"
                        />
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDelete(conv)}
                    aria-label={`Delete conversation with ${conv.characterName}`}
                    className="p-2 text-[#5E5E68] hover:text-rose-400 transition-colors rounded-full opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Smooth Public World Feed */}
      {tab === 'world' && (
        <div className="space-y-4 pt-1">
          <form
            onSubmit={handlePublish}
            className="p-4 bg-[#141418] border border-white/[0.07] rounded-2xl space-y-3"
          >
            <div className="flex items-start gap-3">
              <AvatarImage
                src={user?.photoURL || ''}
                alt={user?.displayName || 'You'}
                name={user?.displayName || user?.email || 'Guest'}
                className="w-9 h-9 rounded-full shrink-0 mt-0.5"
              />
              <textarea
                ref={composerRef}
                rows={2}
                value={draft}
                maxLength={LIMITS.worldPostMax}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handlePublish(e);
                  }
                }}
                placeholder={
                  user
                    ? 'Post a message or photo to everyone in World...'
                    : 'Sign in to post a message or photo in World...'
                }
                className="flex-1 resize-none bg-[#0B0B0D] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm text-[#F4F3EF] placeholder:text-[#62626C] focus:outline-none focus:border-[#E5A93C] max-h-36"
              />
            </div>

            {imageUrl && (
              <div className="relative rounded-xl overflow-hidden border border-white/10 bg-[#0B0B0D] max-h-64 w-fit ml-12">
                <img src={imageUrl} alt="Upload preview" className="max-h-64 w-auto object-cover" />
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  aria-label="Remove attached image"
                  className="absolute top-2 right-2 p-1.5 bg-black/75 text-white rounded-full hover:bg-black cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {emojiOpen && (
              <div className="ml-12 flex flex-wrap gap-1 p-2 bg-[#0B0B0D] border border-white/10 rounded-xl w-fit">
                {WORLD_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setDraft((prev) => prev + em)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/10 text-base cursor-pointer"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            <div className="pl-12 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => void handleUploadImage(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingImg}
                  onClick={() => {
                    if (!user) {
                      onRequireAuth('Sign in to upload an image in World.');
                      return;
                    }
                    fileInputRef.current?.click();
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-[#D4D4D8] bg-[#1C1C22] rounded-full hover:bg-[#26262F] transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#E5A93C]" />
                  {uploadingImg ? 'Uploading...' : 'Photo'}
                </button>

                <button
                  type="button"
                  onClick={() => setEmojiOpen((v) => !v)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    emojiOpen
                      ? 'bg-[#E5A93C]/15 text-[#E5A93C]'
                      : 'text-[#D4D4D8] bg-[#1C1C22] hover:bg-[#26262F]'
                  }`}
                >
                  <Smile className="w-3.5 h-3.5" />
                  Emoji
                </button>

                <button
                  type="button"
                  onClick={() => void handleRefreshWorld()}
                  disabled={refreshingWorld}
                  title="Refresh World feed"
                  aria-label="Refresh World feed"
                  className="w-8 h-8 flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F3EF] rounded-full bg-[#1C1C22] hover:bg-[#26262F] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingWorld ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <button
                type="submit"
                disabled={posting || uploadingImg || (Boolean(user) && !draft.trim() && !imageUrl)}
                className="px-4 py-1.5 text-xs font-semibold bg-[#E5A93C] text-[#0B0B0D] rounded-full hover:bg-[#F2B705] transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
                {posting ? 'Posting...' : user ? 'Post' : 'Sign in'}
              </button>
            </div>
          </form>

          {worldError && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-4 py-3">
              {worldError}
            </p>
          )}

          {worldLoading ? (
            <div className="py-16 text-center text-sm text-[#71717A]">Loading World feed...</div>
          ) : filteredPosts.length === 0 ? (
            <div className="p-12 text-center bg-[#141418] rounded-2xl space-y-2">
              <Globe className="w-7 h-7 text-[#E5A93C] mx-auto" />
              <h2 className="text-lg font-semibold text-[#F4F3EF]">No posts yet</h2>
              <p className="text-sm text-[#8C8C96]">
                Be the first to share a message or photo with everyone.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPosts.map((post) => {
                const isAuthor = Boolean(user && post.ownerId === user.uid);
                return (
                  <article
                    key={post.id}
                    className="p-4 bg-[#141418] border border-white/[0.06] rounded-2xl space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarImage
                          src={post.authorAvatar || ''}
                          alt={post.authorName}
                          name={post.authorName}
                          className="w-9 h-9 rounded-full shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#F4F3EF] truncate">
                            {post.authorName}
                          </p>
                          <p className="text-[11px] text-[#787882] tabular-nums">
                            {formatInboxTime(post.createdAt)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isAuthor && post.ownerId && post.ownerId !== 'system' && (
                          <FollowButton
                            size="xs"
                            isFollowing={followingIds.has(post.ownerId)}
                            onToggle={async () => {
                              if (!user) {
                                onRequireAuth('Sign in to follow creators.');
                                return;
                              }
                              const already = followingIds.has(post.ownerId);
                              if (already) {
                                await unfollowCreator(user.uid, post.ownerId);
                                setFollowingIds((prev) => {
                                  const next = new Set(prev);
                                  next.delete(post.ownerId);
                                  return next;
                                });
                              } else {
                                await followCreator(user, post.ownerId, post.authorName, post.authorAvatar);
                                setFollowingIds((prev) => new Set(prev).add(post.ownerId));
                              }
                            }}
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => handleReplyToAuthor(post.authorName)}
                          title={`Reply to ${post.authorName}`}
                          aria-label={`Reply to ${post.authorName}`}
                          className="p-1.5 text-[#787882] hover:text-[#E5A93C] rounded-full transition-colors cursor-pointer"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                        {isAuthor && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePostId(post.id)}
                            title="Delete post"
                            aria-label="Delete post"
                            className="p-1.5 text-[#787882] hover:text-rose-400 rounded-full transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {post.content && (
                      <p className="text-[14.5px] text-[#F4F3EF] leading-relaxed whitespace-pre-wrap">
                        <FormattedText text={post.content} actionClassName="italic text-[#B4B4BC]" />
                      </p>
                    )}

                    {post.imageUrl && (
                      <div className="rounded-xl overflow-hidden bg-[#0B0B0D]">
                        <img
                          src={post.imageUrl}
                          alt={`Post by ${post.authorName}`}
                          loading="lazy"
                          className="w-full max-h-[460px] object-contain bg-[#0B0B0D]"
                        />
                      </div>
                    )}

                    <WorldPostActions
                      postId={post.id}
                      postContent={post.content}
                      user={user}
                      onRequireAuth={onRequireAuth}
                    />

                    {confirmDeletePostId === post.id && (
                      <div className="p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center justify-between gap-2 text-xs">
                        <span className="text-rose-300">Delete this post?</span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePostId(null)}
                            className="text-[#D4D4D8] hover:underline cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePost(post.id)}
                            className="text-rose-400 font-semibold hover:underline cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
