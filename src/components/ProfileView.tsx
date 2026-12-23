import { FormEvent, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  Copy,
  LogOut,
  Pencil,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { Character, FollowRecord, WorldPost } from '../types';
import {
  deleteUserAccountAndData,
  followCreator,
  getFollowCounts,
  getTimeMs,
  listFollowers,
  listFollowing,
  loadWorldPostsOnce,
  reauthenticateCurrentUserWithGoogle,
  reauthenticateCurrentUserWithPassword,
  unfollowCreator,
  updateUserDisplayName,
} from '../lib/firebase';
import { LIMITS } from '../lib/validation';
import { AvatarImage } from './AvatarImage';
import { FollowButton } from './FollowButton';
import { LegalTab } from './LegalModal';

interface ProfileViewProps {
  user: User | null;
  characters: Character[];
  conversationCount: number;
  onLogout: () => Promise<void>;
  onAccountDeleted: () => void;
  onRequireAuth: (reason: string) => void;
  onOpenLegal: (tab: LegalTab) => void;
  onOpenCookieSettings: () => void;
}

type ProfileTab = 'followers' | 'following' | 'creators';

interface CreatorSummary {
  uid: string;
  name: string;
  avatar?: string;
  source: string;
}

function formatShortDate(ts: unknown): string {
  const ms = getTimeMs(ts);
  if (!ms) return 'Just now';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function ProfileView({
  user,
  characters,
  conversationCount,
  onLogout,
  onAccountDeleted,
  onRequireAuth,
  onOpenLegal,
  onOpenCookieSettings,
}: ProfileViewProps) {
  const [activeTab, setActiveTab] = useState<ProfileTab>('followers');
  const [editingName, setEditingName] = useState(false);
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [savingName, setSavingName] = useState(false);
  const [nameFeedback, setNameFeedback] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  // Follow & Followers state
  const [followers, setFollowers] = useState<FollowRecord[]>([]);
  const [following, setFollowing] = useState<FollowRecord[]>([]);
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [followsLoading, setFollowsLoading] = useState(false);
  const [followError, setFollowError] = useState('');
  const [creatorSearch, setCreatorSearch] = useState('');
  const [worldCreators, setWorldCreators] = useState<WorldPost[]>([]);

  // Account deletion flow
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteInput, setDeleteInput] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');

  useEffect(() => {
    setDisplayName(user?.displayName || '');
  }, [user?.displayName]);

  useEffect(() => {
    if (!user?.uid) {
      setFollowers([]);
      setFollowing([]);
      setFollowerCount(0);
      setFollowingCount(0);
      setWorldCreators([]);
      return;
    }

    let active = true;
    setFollowsLoading(true);
    setFollowError('');

    Promise.all([
      getFollowCounts(user.uid),
      listFollowers(user.uid).catch(() => [] as FollowRecord[]),
      listFollowing(user.uid).catch(() => [] as FollowRecord[]),
      loadWorldPostsOnce().catch(() => [] as WorldPost[]),
    ])
      .then(([counts, followersList, followingList, posts]) => {
        if (!active) return;
        setFollowerCount(counts.followers);
        setFollowingCount(counts.following);
        setFollowers(followersList);
        setFollowing(followingList);
        setWorldCreators(posts);
      })
      .catch(() => {
        if (active) setFollowError('Could not load followers right now.');
      })
      .finally(() => {
        if (active) setFollowsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user?.uid]);

  const followingIds = useMemo(() => new Set(following.map((f) => f.targetId)), [following]);

  // Discover real creators from World posts, public characters, and followers (excluding self)
  const discoverableCreators = useMemo<CreatorSummary[]>(() => {
    if (!user?.uid) return [];
    const byId = new Map<string, CreatorSummary>();

    for (const post of worldCreators) {
      if (!post.ownerId || post.ownerId === user.uid || post.ownerId === 'system') continue;
      if (!byId.has(post.ownerId)) {
        byId.set(post.ownerId, {
          uid: post.ownerId,
          name: post.authorName || 'Creator',
          avatar: post.authorAvatar,
          source: 'World creator',
        });
      }
    }

    for (const char of characters) {
      if (!char.isPublic || !char.ownerId || char.ownerId === user.uid || char.ownerId === 'system') {
        continue;
      }
      if (!byId.has(char.ownerId)) {
        byId.set(char.ownerId, {
          uid: char.ownerId,
          name: `Creator · ${char.name}`,
          avatar: char.avatarUrl,
          source: `Created ${char.name}`,
        });
      }
    }

    for (const f of followers) {
      if (!f.followerId || f.followerId === user.uid) continue;
      if (!byId.has(f.followerId)) {
        byId.set(f.followerId, {
          uid: f.followerId,
          name: f.followerName || 'Member',
          avatar: f.followerAvatar,
          source: 'Follows you',
        });
      }
    }

    const term = creatorSearch.trim().toLowerCase();
    const list = Array.from(byId.values());
    if (!term) return list;
    return list.filter(
      (c) => c.name.toLowerCase().includes(term) || c.uid.toLowerCase().includes(term)
    );
  }, [user?.uid, worldCreators, characters, followers, creatorSearch]);

  if (!user) {
    return (
      <main className="max-w-[760px] mx-auto px-6 py-24 text-center space-y-5">
        <p className="text-xs text-[#E5A93C]">Account</p>
        <h1 className="font-display text-4xl font-medium text-[#F4F3EF]">Your profile</h1>
        <p className="text-sm text-[#9A9AA4] max-w-md mx-auto">
          Sign in to manage your account, see your followers, and follow creators across Vesper.
        </p>
        <button
          type="button"
          onClick={() => onRequireAuth('Sign in to view your profile, followers, and creators.')}
          className="px-6 py-3 text-sm font-semibold text-[#0B0B0D] bg-[#E5A93C] rounded-full hover:bg-[#F2B705] transition-colors cursor-pointer"
        >
          Sign in
        </button>
      </main>
    );
  }

  const myCharacters = characters.filter((c) => c.ownerId === user.uid);
  const publicCount = myCharacters.filter((c) => c.isPublic).length;
  const isGoogleUser = user.providerData.some((p) => p.providerId === 'google.com');
  const shortUid = user.uid.slice(0, 10);
  const displayLabel = user.displayName || user.email?.split('@')[0] || 'Member';

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) return;
    setSavingName(true);
    setNameFeedback('');
    try {
      await updateUserDisplayName(user.uid, trimmed);
      setNameFeedback('Saved');
      setEditingName(false);
      setTimeout(() => setNameFeedback(''), 3000);
    } catch (err) {
      setNameFeedback(err instanceof Error ? err.message : 'Could not update name.');
    } finally {
      setSavingName(false);
    }
  };

  const handleCopyUid = () => {
    void navigator.clipboard?.writeText(user.uid);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  const handleToggleFollow = async (targetId: string, targetName: string, targetAvatar?: string) => {
    setFollowError('');
    try {
      if (followingIds.has(targetId)) {
        await unfollowCreator(user.uid, targetId);
        setFollowing((prev) => prev.filter((f) => f.targetId !== targetId));
        setFollowingCount((c) => Math.max(0, c - 1));
      } else {
        const record = await followCreator(user, targetId, targetName, targetAvatar);
        setFollowing((prev) => [record, ...prev.filter((f) => f.targetId !== targetId)]);
        setFollowingCount((c) => c + 1);
      }
    } catch (err) {
      setFollowError(err instanceof Error ? err.message : 'Could not update follow status.');
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteInput.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Please type DELETE to confirm permanent account deletion.');
      return;
    }
    // Verify the account before deleting any Firestore data. This prevents a
    // recent-login failure from leaving a partially deleted account behind.
    setDeleteError('Please verify your identity before deletion. Your data has not been deleted yet.');
    setDeleteStatus('');
    setNeedsReauth(true);
    setReauthPassword('');
  };

  const handleReauthAndDelete = async () => {
    setDeletingAccount(true);
    setDeleteError('');
    try {
      if (isGoogleUser) {
        await reauthenticateCurrentUserWithGoogle();
      } else {
        await reauthenticateCurrentUserWithPassword(reauthPassword);
      }
      setNeedsReauth(false);
      await deleteUserAccountAndData(user.uid, (status) => setDeleteStatus(status));
      onAccountDeleted();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setDeleteError(code === 'auth/wrong-password' || code === 'auth/invalid-credential'
        ? 'That password was not accepted. Please try again.'
        : err instanceof Error ? err.message : 'Re-authentication failed.');
      setDeleteStatus('');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <main className="relative pb-24">
      {/* Subtle atmospheric backdrop */}
      <div className="relative overflow-hidden bg-[#121614]">
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 pointer-events-none"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-[#1B2B22] via-[#121514] to-[#0B0B0D] pointer-events-none"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-black/35 via-[#0B0B0D]/60 to-[#0B0B0D] pointer-events-none"
        />

        <div className="relative max-w-[960px] mx-auto px-4 sm:px-6 pt-4 pb-6 space-y-6">
          {/* Top-right action icons */}
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditingName((v) => !v)}
              aria-label="Edit profile name"
              title="Edit name"
              className="w-9 h-9 flex items-center justify-center rounded-full text-[#E4E4E7] hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Pencil className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => void onLogout()}
              aria-label="Sign out"
              title="Sign out"
              className="w-9 h-9 flex items-center justify-center rounded-full text-[#E4E4E7] hover:bg-white/10 transition-colors cursor-pointer"
            >
              <LogOut className="w-[18px] h-[18px]" />
            </button>
          </div>

          {/* Identity row */}
          <div className="flex items-center gap-4">
            <AvatarImage
              src={user.photoURL || ''}
              alt={displayLabel}
              name={displayLabel}
              className="w-[68px] h-[68px] sm:w-20 sm:h-20 rounded-2xl shrink-0 border border-white/15 bg-[#1D2D24]"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <h1 className="text-[22px] sm:text-2xl font-bold text-[#F4F3EF] truncate">
                  {displayLabel}
                </h1>
                {nameFeedback && (
                  <span className="text-xs text-[#E5A93C] shrink-0">{nameFeedback}</span>
                )}
              </div>

              <button
                type="button"
                onClick={handleCopyUid}
                className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#E4E4E7] transition-colors cursor-pointer"
              >
                <span className="font-mono">UID: {shortUid}</span>
                {copiedId ? (
                  <Check className="w-3 h-3 text-[#E5A93C]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>

              <p className="text-xs text-[#B4B4BC] truncate">{user.email}</p>
            </div>
          </div>

          {/* Inline display name edit form */}
          {editingName && (
            <form onSubmit={handleSaveName} className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                autoFocus
                maxLength={LIMITS.displayNameMax}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Display name"
                aria-label="Display name"
                className="flex-1 min-w-[180px] max-w-xs px-3.5 py-2 text-xs bg-[#0B0B0D]/80 border border-white/15 rounded-full text-[#F4F3EF] focus:outline-none focus:border-[#E5A93C]"
              />
              <button
                type="submit"
                disabled={savingName || !displayName.trim()}
                className="px-4 py-2 text-xs font-semibold bg-[#E5A93C] text-[#0B0B0D] rounded-full hover:bg-[#F2B705] transition-colors cursor-pointer disabled:opacity-50"
              >
                {savingName ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => setEditingName(false)}
                className="px-3 py-2 text-xs text-[#A1A1AA] hover:text-[#F4F3EF] cursor-pointer"
              >
                Cancel
              </button>
            </form>
          )}

          {/* Clean stats row focused on Followers, Following, Public, and Chats */}
          <div className="flex items-center justify-between gap-4 pt-2">
            <div className="grid grid-cols-4 gap-4 sm:gap-10 flex-1 max-w-md">
              <button
                type="button"
                onClick={() => setActiveTab('followers')}
                className="text-left group cursor-pointer"
              >
                <p className="text-lg sm:text-xl font-bold text-[#F4F3EF] group-hover:text-[#E5A93C] transition-colors tabular-nums leading-tight">
                  {followerCount}
                </p>
                <p className="text-[11.5px] text-[#9A9AA4]">Followers</p>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('following')}
                className="text-left group cursor-pointer"
              >
                <p className="text-lg sm:text-xl font-bold text-[#F4F3EF] group-hover:text-[#E5A93C] transition-colors tabular-nums leading-tight">
                  {followingCount}
                </p>
                <p className="text-[11.5px] text-[#9A9AA4]">Following</p>
              </button>
              <div>
                <p className="text-lg sm:text-xl font-bold text-[#F4F3EF] tabular-nums leading-tight">
                  {publicCount}
                </p>
                <p className="text-[11.5px] text-[#9A9AA4]">Public</p>
              </div>
              <div>
                <p className="text-lg sm:text-xl font-bold text-[#F4F3EF] tabular-nums leading-tight">
                  {conversationCount}
                </p>
                <p className="text-[11.5px] text-[#9A9AA4]">Chats</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setEditingName((v) => !v)}
              aria-label="Edit display name"
              className="w-10 h-10 flex items-center justify-center rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-[#F4F3EF] transition-colors cursor-pointer shrink-0"
            >
              <Pencil className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-[960px] mx-auto px-4 sm:px-6 space-y-6 pt-2">
        {/* Tab Bar: Followers / Following / Follow Creators */}
        <div
          className="flex items-center gap-6 border-b border-white/[0.07] overflow-x-auto"
          role="tablist"
          aria-label="Profile connections"
        >
          {(
            [
              { id: 'followers', label: 'Followers', count: followerCount },
              { id: 'following', label: 'Following', count: followingCount },
              { id: 'creators', label: 'Creators', count: discoverableCreators.length },
            ] as Array<{ id: ProfileTab; label: string; count: number }>
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                className={`relative pb-3 text-[15px] font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                  active ? 'text-[#F4F3EF]' : 'text-[#8C8C96] hover:text-[#D4D4D8]'
                }`}
              >
                <span>{t.label}</span>
                <span className="text-xs font-normal text-[#787882] tabular-nums">{t.count}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#E5A93C] rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>

        {followError && (
          <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-2.5">
            {followError}
          </div>
        )}

        {/* Tab 1: Followers */}
        {activeTab === 'followers' && (
          followsLoading ? (
            <p className="py-12 text-center text-sm text-[#787882]">Loading followers...</p>
          ) : followers.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <Users className="w-8 h-8 text-[#52525B] mx-auto" />
              <p className="text-sm text-[#8C8C96]">No followers yet</p>
              <p className="text-xs text-[#6B6B76]">
                Share characters or post in World so other users can discover and follow you.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] bg-[#121216] border border-white/[0.07] rounded-2xl overflow-hidden">
              {followers.map((item) => {
                const isMutual = followingIds.has(item.followerId);
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <AvatarImage
                        src={item.followerAvatar || ''}
                        alt={item.followerName}
                        name={item.followerName}
                        className="w-10 h-10 rounded-full shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F4F3EF] truncate">
                          {item.followerName}
                        </p>
                        <p className="text-[11px] text-[#787882]">
                          Followed {formatShortDate(item.createdAt)}
                        </p>
                      </div>
                    </div>
                    <FollowButton
                      isFollowing={isMutual}
                      followLabel="Follow back"
                      onToggle={() =>
                        handleToggleFollow(item.followerId, item.followerName, item.followerAvatar)
                      }
                    />
                  </div>
                );
              })}
            </div>
          )
        )}

        {/* Tab 2: Following */}
        {activeTab === 'following' && (
          followsLoading ? (
            <p className="py-12 text-center text-sm text-[#787882]">Loading following...</p>
          ) : following.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <UserPlus className="w-8 h-8 text-[#52525B] mx-auto" />
              <p className="text-sm text-[#8C8C96]">You aren&apos;t following any creators yet</p>
              <button
                type="button"
                onClick={() => setActiveTab('creators')}
                className="px-5 py-2 text-xs font-semibold bg-[#E5A93C] text-[#0B0B0D] rounded-full hover:bg-[#F2B705] transition-colors cursor-pointer"
              >
                Find creators to follow
              </button>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] bg-[#121216] border border-white/[0.07] rounded-2xl overflow-hidden">
              {following.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarImage
                      src={item.targetAvatar || ''}
                      alt={item.targetName}
                      name={item.targetName}
                      className="w-10 h-10 rounded-full shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#F4F3EF] truncate">
                        {item.targetName}
                      </p>
                      <p className="text-[11px] text-[#787882]">
                        Following since {formatShortDate(item.createdAt)}
                      </p>
                    </div>
                  </div>
                  <FollowButton
                    isFollowing={true}
                    onToggle={() =>
                      handleToggleFollow(item.targetId, item.targetName, item.targetAvatar)
                    }
                  />
                </div>
              ))}
            </div>
          )
        )}

        {/* Tab 3: Discover & Follow Any Creator */}
        {activeTab === 'creators' && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-[#7C7C86] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={creatorSearch}
                onChange={(e) => setCreatorSearch(e.target.value)}
                placeholder="Search creators by name or UID..."
                aria-label="Search creators"
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#141418] border border-white/10 rounded-full text-[#F4F3EF] placeholder:text-[#6B6B76] focus:outline-none focus:border-[#E5A93C]"
              />
            </div>

            {followsLoading ? (
              <p className="py-10 text-center text-sm text-[#787882]">Finding creators...</p>
            ) : discoverableCreators.length === 0 ? (
              <div className="py-14 px-6 text-center space-y-2">
                <Users className="w-8 h-8 text-[#52525B] mx-auto" />
                <p className="text-sm text-[#8C8C96]">
                  {creatorSearch.trim()
                    ? 'No creators match your search.'
                    : 'No other creators found yet.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] bg-[#121216] border border-white/[0.07] rounded-2xl overflow-hidden">
                {discoverableCreators.map((creator) => (
                  <div
                    key={creator.uid}
                    className="flex items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <AvatarImage
                        src={creator.avatar || ''}
                        alt={creator.name}
                        name={creator.name}
                        className="w-10 h-10 rounded-full shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F4F3EF] truncate">
                          {creator.name}
                        </p>
                        <p className="text-[11px] text-[#787882] truncate">
                          {creator.source} · {creator.uid.slice(0, 8)}
                        </p>
                      </div>
                    </div>
                    <FollowButton
                      isFollowing={followingIds.has(creator.uid)}
                      onToggle={() =>
                        handleToggleFollow(creator.uid, creator.name, creator.avatar)
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Danger Zone: Delete Account & All Data */}
        <section className="pt-8 border-t border-white/[0.07]">
          <div className="p-5 bg-[#140E0F] border border-rose-500/25 rounded-2xl space-y-3.5 max-w-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[#F4F3EF]">
                  Delete account &amp; all data
                </h2>
                <p className="text-xs text-[#9A9AA4] leading-relaxed mt-1">
                  Permanently remove your login account, profile, characters, saved chats, World posts, follows, and memories.
                </p>
              </div>
            </div>

            {!deleteOpen ? (
              <button
                type="button"
                onClick={() => {
                  setDeleteOpen(true);
                  setDeleteInput('');
                  setDeleteError('');
                  setNeedsReauth(false);
                }}
                className="px-4 py-2 text-xs font-medium text-rose-300 border border-rose-500/40 rounded-full hover:bg-rose-500/15 transition-colors cursor-pointer"
              >
                Delete my account
              </button>
            ) : (
              <div className="space-y-3 pt-2 border-t border-rose-500/20">
                <label htmlFor="confirm-delete-account" className="block text-xs text-rose-200">
                  Type <span className="font-mono font-semibold">DELETE</span> to confirm:
                </label>
                <input
                  id="confirm-delete-account"
                  type="text"
                  value={deleteInput}
                  onChange={(e) => setDeleteInput(e.target.value)}
                  disabled={deletingAccount}
                  placeholder="DELETE"
                  className="w-full max-w-xs px-3.5 py-2 text-sm font-mono bg-[#0B0B0D] border border-rose-500/40 rounded-xl text-[#F4F3EF] focus:outline-none focus:border-rose-400"
                />

                {deleteStatus && <p className="text-xs text-[#E5A93C]">{deleteStatus}</p>}
                {deleteError && <p className="text-xs text-rose-400">{deleteError}</p>}

                <div className="flex flex-wrap items-center gap-3">
                  {needsReauth ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {!isGoogleUser && (
                        <input
                          type="password"
                          value={reauthPassword}
                          onChange={(e) => setReauthPassword(e.target.value)}
                          disabled={deletingAccount}
                          autoComplete="current-password"
                          placeholder="Current password"
                          aria-label="Current password"
                          className="px-3 py-2 text-xs bg-[#0B0B0D] border border-rose-500/40 rounded-xl text-[#F4F3EF]"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => void handleReauthAndDelete()}
                        disabled={deletingAccount || (!isGoogleUser && !reauthPassword)}
                        className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-full hover:bg-rose-500 cursor-pointer disabled:opacity-60"
                      >
                        {deletingAccount ? 'Verifying...' : isGoogleUser ? 'Verify with Google & delete' : 'Verify & delete'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleDeleteAccount()}
                      disabled={deletingAccount || deleteInput.trim().toUpperCase() !== 'DELETE'}
                      className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-full hover:bg-rose-500 cursor-pointer disabled:opacity-40"
                    >
                      {deletingAccount ? 'Deleting...' : 'Permanently delete'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={deletingAccount}
                    onClick={() => {
                      setDeleteOpen(false);
                      setDeleteError('');
                      setNeedsReauth(false);
                    }}
                    className="px-4 py-2 text-xs text-[#D4D4D8] hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Policies & Cookie Preferences */}
        <footer className="pt-2 pb-6 flex flex-wrap items-center justify-center sm:justify-start gap-4 text-xs text-[#8E8E98]">
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="hover:text-[#EED697] transition-colors cursor-pointer"
          >
            Privacy Policy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('cookies')}
            className="hover:text-[#EED697] transition-colors cursor-pointer"
          >
            Cookie Policy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="hover:text-[#EED697] transition-colors cursor-pointer"
          >
            Terms of Use
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenCookieSettings}
            className="hover:text-[#EED697] transition-colors cursor-pointer"
          >
            Cookie settings
          </button>
        </footer>
      </div>
    </main>
  );
}
