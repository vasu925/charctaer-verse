import { useEffect, useMemo, useState } from 'react';
import { Heart, Lock, MessageSquare, Mic, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { Character } from '../types';
import { AvatarImage } from './AvatarImage';

interface DiscoverViewProps {
  characters: Character[];
  currentUserId: string | null;
  memoryCount: number;
  conversationCount: number;
  onStartChat: (character: Character, openVoice?: boolean) => void;
  onCreateNew: () => void;
  onEditCharacter: (character: Character) => void;
  onDeleteCharacter: (character: Character) => void;
}

type PrimaryTab = 'explore' | 'featured' | 'mine';

const FAV_STORAGE_KEY = 'vesper_favorite_characters';

function loadFavoriteIds(): string[] {
  try {
    const raw = window.localStorage.getItem(FAV_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function DiscoverView({
  characters,
  currentUserId,
  onStartChat,
  onCreateNew,
  onEditCharacter,
  onDeleteCharacter,
}: DiscoverViewProps) {
  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>('explore');
  const [traitFilter, setTraitFilter] = useState<string>('For you');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteIds());

  useEffect(() => {
    try {
      window.localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(favoriteIds));
    } catch {
      // Ignore storage errors
    }
  }, [favoriteIds]);

  const toggleFavorite = (id: string) => {
    setFavoriteIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [id, ...prev]
    );
  };

  // Collect clean, unique personality/trait filter labels directly from available characters
  const traitOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const c of characters) {
      const val = (c.category || '').trim();
      if (!val || seen.has(val.toLowerCase())) continue;
      seen.add(val.toLowerCase());
      list.push(val);
      if (list.length >= 6) break;
    }
    return ['For you', 'Saved', ...list];
  }, [characters]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = characters.filter((c) => {
      if (primaryTab === 'mine') {
        if (!currentUserId || c.ownerId !== currentUserId) return false;
      } else if (primaryTab === 'featured') {
        if (!c.isPublic) return false;
      }

      if (traitFilter === 'Saved') {
        if (!favoriteIds.includes(c.id)) return false;
      } else if (
        traitFilter !== 'For you' &&
        (c.category || '').toLowerCase() !== traitFilter.toLowerCase()
      ) {
        return false;
      }

      if (q) {
        const hay = `${c.name} ${c.tagline} ${c.category} ${c.personality} ${c.intro || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Featured prioritizes characters with rich intros / custom portraits first
    if (primaryTab === 'featured') {
      return [...list].sort((a, b) => {
        const scoreA = (a.intro ? 2 : 0) + (a.isBuiltIn ? 1 : 0);
        const scoreB = (b.intro ? 2 : 0) + (b.isBuiltIn ? 1 : 0);
        return scoreB - scoreA;
      });
    }
    return list;
  }, [characters, primaryTab, traitFilter, searchQuery, currentUserId, favoriteIds]);

  return (
    <main className="max-w-[1360px] mx-auto px-3 sm:px-6 pt-3 sm:pt-5 pb-20 sm:pb-14">
      {/* Top tab header matching reference Explore screen */}
      <div className="flex items-center justify-between gap-4 px-1">
        <div className="flex items-center gap-6" role="tablist" aria-label="Discover sections">
          {(
            [
              { id: 'explore', label: 'Explore' },
              { id: 'featured', label: 'Featured' },
              { id: 'mine', label: 'Mine' },
            ] as Array<{ id: PrimaryTab; label: string }>
          ).map((tab) => {
            const active = primaryTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setPrimaryTab(tab.id);
                  setTraitFilter('For you');
                }}
                className={`relative pb-2 text-[19px] sm:text-[21px] font-semibold tracking-tight transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-[#F4F3EF]' : 'text-[#8C8C96] hover:text-[#D4D4D8]'
                }`}
              >
                {tab.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-0 h-[2.5px] bg-[#E5A93C] rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setSearchQuery('');
            }}
            aria-label={searchOpen ? 'Close search' : 'Search characters'}
            className="w-10 h-10 flex items-center justify-center rounded-full text-[#D4D4D8] hover:text-[#F4F3EF] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            {searchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            aria-label="Create character"
            title="Create character"
            className="w-10 h-10 sm:w-auto sm:px-3.5 sm:gap-1.5 flex items-center justify-center rounded-full text-[#0B0B0D] bg-[#E5A93C] hover:bg-[#F2B705] transition-colors cursor-pointer text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline whitespace-nowrap">Create</span>
          </button>
        </div>
      </div>

      {/* Expandable search bar */}
      {searchOpen && (
        <div className="mt-3 px-1">
          <div className="relative">
            <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search characters, personalities, or intros..."
              aria-label="Search characters"
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#16161B] border border-white/10 rounded-full text-[#F4F3EF] placeholder:text-[#6E6E78] focus:outline-none focus:border-[#E5A93C]"
            />
          </div>
        </div>
      )}

      {/* Clean single-line secondary filter strip */}
      <div className="mt-3 mb-4 px-1 flex items-center gap-5 overflow-x-auto no-scrollbar">
        {traitOptions.map((opt) => {
          const active = traitFilter === opt;
          return (
            <button
              key={opt}
              type="button"
              onClick={() => setTraitFilter(opt)}
              className={`text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
                active
                  ? 'text-[#F4F3EF] font-semibold'
                  : 'text-[#8C8C96] hover:text-[#D4D4D8] font-medium'
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>

      {/* Full-bleed portrait masonry-style card grid */}
      {filtered.length === 0 ? (
        <div className="my-10 mx-1 py-16 px-6 text-center bg-[#141418] border border-white/[0.07] rounded-2xl space-y-3">
          <h2 className="text-lg font-semibold text-[#F4F3EF]">
            {primaryTab === 'mine' ? 'No custom characters yet' : 'No matching characters'}
          </h2>
          <p className="text-sm text-[#8C8C96] max-w-sm mx-auto">
            {primaryTab === 'mine'
              ? 'Design your own character with a custom portrait, chat background, voice, and personality.'
              : 'Try clearing your search or choosing another filter.'}
          </p>
          {primaryTab === 'mine' && (
            <button
              type="button"
              onClick={onCreateNew}
              className="mt-2 px-5 py-2.5 text-xs font-semibold bg-[#E5A93C] text-[#0B0B0D] rounded-full hover:bg-[#F2B705] transition-colors cursor-pointer"
            >
              Create character
            </button>
          )}
        </div>
      ) : (
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {filtered.map((character, idx) => {
            const isOwner = Boolean(currentUserId && character.ownerId === currentUserId);
            const aspectClass = idx % 5 === 1 ? 'aspect-[3/4.2]' : 'aspect-[3/4]';
            const traitLabel = (character.category || character.voiceName || 'Companion').trim();
            const previewCopy = (character.intro || character.tagline || character.background || '').trim();

            return (
              <article
                key={character.id}
                className={`group relative ${aspectClass} rounded-2xl overflow-hidden bg-[#151519] select-none`}
              >
                <button
                  type="button"
                  onClick={() => onStartChat(character, false)}
                  className="block w-full h-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E5A93C]"
                >
                  <AvatarImage
                    src={character.avatarUrl}
                    alt={`${character.name}, ${character.tagline}`}
                    name={character.name}
                    className="w-full h-full"
                    imgClassName="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
                  />

                  {/* Deep bottom scrim for crisp WCAG text legibility over any portrait */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[58%] bg-gradient-to-t from-black/92 via-black/58 to-transparent"
                  />

                  {/* Subtle top scrim only when private/owner actions appear */}
                  {(!character.isPublic || isOwner) && (
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/55 to-transparent"
                    />
                  )}

                  {/* Bottom overlaid info matching Screenshot 2 */}
                  <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3.5 flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-4 h-4 rounded-full overflow-hidden border border-white/30 shrink-0 bg-[#1E1E24]">
                        <AvatarImage
                          src={character.avatarUrl}
                          alt=""
                          name={character.name}
                          className="w-full h-full"
                        />
                      </span>
                      <h2 className="text-[13px] sm:text-[15px] font-semibold text-white truncate leading-tight">
                        {character.name}
                      </h2>
                    </div>

                    <p className="text-[11px] sm:text-[12px] text-[#E4E4E7]/90 leading-[1.35] line-clamp-2 sm:line-clamp-3">
                      {previewCopy}
                    </p>

                    <div className="pt-0.5 flex items-center justify-between gap-2 text-[10.5px] sm:text-[11px] text-[#C4C4CC]">
                      <span className="truncate">
                        @{traitLabel.replace(/\s+/g, '')}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0 text-[#D4D4D8]">
                        <MessageSquare className="w-3 h-3" />
                        <span>{character.voiceName}</span>
                      </span>
                    </div>
                  </div>
                </button>

                {/* Top-left quiet Private marker */}
                {!character.isPublic && (
                  <span
                    title="Private (only visible to you)"
                    className="absolute top-2 left-2 p-1.5 rounded-full bg-black/55 backdrop-blur-sm text-[#E4E4E7] pointer-events-none"
                  >
                    <Lock className="w-3 h-3" />
                  </span>
                )}

                {/* Top-right functional icon buttons */}
                <div className="absolute top-2 right-2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(character.id);
                    }}
                    aria-label={favoriteIds.includes(character.id) ? `Remove ${character.name} from Saved` : `Save ${character.name}`}
                    title={favoriteIds.includes(character.id) ? 'Saved' : 'Save favorite'}
                    className={`w-7 h-7 flex items-center justify-center rounded-full backdrop-blur-sm transition-colors cursor-pointer ${
                      favoriteIds.includes(character.id)
                        ? 'bg-black/65 text-[#E5A93C]'
                        : 'bg-black/50 hover:bg-black/75 text-white/90 hover:text-[#E5A93C] opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${favoriteIds.includes(character.id) ? 'fill-current' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartChat(character, true);
                    }}
                    aria-label={`Voice chat with ${character.name}`}
                    title="Voice chat"
                    className="w-7 h-7 flex items-center justify-center rounded-full bg-black/50 hover:bg-black/75 backdrop-blur-sm text-white/90 hover:text-[#E5A93C] transition-colors opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" />
                  </button>
                  {isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditCharacter(character);
                        }}
                        aria-label={`Edit ${character.name}`}
                        title="Edit"
                        className="w-7 h-7 flex items-center justify-center rounded-full bg-black/50 hover:bg-black/75 backdrop-blur-sm text-white/90 transition-colors sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCharacter(character);
                        }}
                        aria-label={`Delete ${character.name}`}
                        title="Delete"
                        className="w-7 h-7 flex items-center justify-center rounded-full bg-black/50 hover:bg-rose-600/85 backdrop-blur-sm text-white/90 transition-colors sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
