import { FormEvent, useMemo, useState } from 'react';
import { Brain, Plus, Search, Trash2 } from 'lucide-react';
import { Character, MemoryCategory, MemoryImportance, MemoryItem } from '../types';
import { MEMORY_CATEGORIES } from '../lib/validation';
import { addMemory, deleteMemory, updateMemory } from '../lib/firebase';

interface MemoriesViewProps {
  userId: string | null;
  memories: MemoryItem[];
  characters: Character[];
  onRefresh: () => void;
  onRequireAuth: (reason: string) => void;
}

export function MemoriesView({
  userId,
  memories,
  characters,
  onRefresh,
  onRequireAuth,
}: MemoriesViewProps) {
  const [selectedChar, setSelectedChar] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [newFact, setNewFact] = useState('');
  const [newCharId, setNewCharId] = useState(characters[0]?.id || '');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('fact');
  const [newImportance, setNewImportance] = useState<MemoryImportance>('high');
  const [error, setError] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memories.filter((m) => {
      const matchesChar = selectedChar === 'all' || m.characterId === selectedChar;
      const matchesQuery =
        !q ||
        m.fact.toLowerCase().includes(q) ||
        m.characterName.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q);
      return matchesChar && matchesQuery;
    });
  }, [memories, selectedChar, searchQuery]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!userId) {
      onRequireAuth('Sign in to save long-term memories.');
      return;
    }
    const char = characters.find((c) => c.id === newCharId) || characters[0];
    if (!char || newFact.trim().length < 3) return;
    setError('');
    try {
      await addMemory(userId, char.id, char.name, newFact.trim(), newCategory, newImportance);
      setNewFact('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add memory.');
    }
  };

  const handleToggleImportance = async (mem: MemoryItem) => {
    try {
      await updateMemory(mem.id, {
        fact: mem.fact,
        category: mem.category,
        importance: mem.importance === 'high' ? 'normal' : 'high',
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update memory.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteMemory(id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete memory.');
    }
  };

  return (
    <main className="max-w-[1060px] mx-auto px-6 py-12 pb-24">
      <div className="pb-8 border-b border-white/[0.08] mb-8">
        <p className="text-xs text-[#E5A93C] mb-2">Long-term memory</p>
        <h1 className="font-display text-4xl font-medium tracking-tight text-[#F4F3EF]">
          What characters remember
        </h1>
        <p className="text-sm text-[#A1A1AA] mt-2 max-w-2xl">
          Important facts, goals, and preferences extracted from your conversations are stored here and woven back into future chats.
        </p>
      </div>

      {!userId ? (
        <div className="p-12 text-center bg-[#121215] border border-white/[0.08] rounded-2xl space-y-4">
          <Brain className="w-8 h-8 text-[#E5A93C] mx-auto" />
          <h2 className="font-display text-2xl text-[#F4F3EF]">Sign in to manage memories</h2>
          <p className="text-sm text-[#A1A1AA] max-w-md mx-auto">
            Your characters remember details privately across sessions once you sign in.
          </p>
          <button
            type="button"
            onClick={() => onRequireAuth('Sign in to view and manage long-term memories.')}
            className="px-5 py-2.5 text-sm font-semibold bg-[#E5A93C] text-[#09090B] rounded-lg hover:bg-[#F2B705] transition-colors cursor-pointer"
          >
            Sign in
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Manual add memory form */}
          <form
            onSubmit={handleAdd}
            className="p-5 bg-[#121215] border border-white/[0.08] rounded-2xl space-y-4"
          >
            <h2 className="text-sm font-semibold text-[#F4F3EF]">Add a memory manually</h2>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <input
                type="text"
                required
                minLength={3}
                maxLength={280}
                value={newFact}
                onChange={(e) => setNewFact(e.target.value)}
                placeholder="e.g., User is training for a half marathon in autumn"
                className="md:col-span-6 px-3.5 py-2.5 text-sm bg-[#09090B] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
              />
              <select
                value={newCharId}
                onChange={(e) => setNewCharId(e.target.value)}
                aria-label="Character"
                className="md:col-span-2 px-3 py-2.5 text-xs bg-[#09090B] border border-white/10 rounded-lg text-[#D4D4D8] focus:outline-none focus:border-[#E5A93C]"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                aria-label="Category"
                className="md:col-span-2 px-3 py-2.5 text-xs bg-[#09090B] border border-white/10 rounded-lg text-[#D4D4D8] focus:outline-none focus:border-[#E5A93C]"
              >
                {MEMORY_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat[0].toUpperCase() + cat.slice(1)}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="md:col-span-2 px-4 py-2.5 text-xs font-semibold bg-[#E5A93C] text-[#09090B] rounded-lg hover:bg-[#F2B705] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Save
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#A1A1AA] cursor-pointer">
              <input
                type="checkbox"
                checked={newImportance === 'high'}
                onChange={(e) => setNewImportance(e.target.checked ? 'high' : 'normal')}
                className="accent-[#E5A93C]"
              />
              Mark as key detail
            </label>
          </form>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          {/* Filter bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <select
              value={selectedChar}
              onChange={(e) => setSelectedChar(e.target.value)}
              aria-label="Filter by character"
              className="px-3.5 py-2.5 text-xs bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] focus:outline-none focus:border-[#E5A93C] w-full sm:w-56"
            >
              <option value="all">All characters</option>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search memories..."
                className="w-full pl-10 pr-4 py-2 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#71717A] border border-white/[0.08] rounded-2xl bg-[#121215]/60">
              No memories match your filter yet. Chat with a character and share something personal to build memory automatically.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
              {filtered.map((mem) => (
                <div
                  key={mem.id}
                  className="py-4 flex items-start justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm text-[#F4F3EF] leading-relaxed">{mem.fact}</p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                      <span>{mem.characterName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{mem.category}</span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => void handleToggleImportance(mem)}
                        className="hover:text-[#E5A93C] transition-colors cursor-pointer"
                      >
                        {mem.importance === 'high' ? 'Key detail' : 'Standard'}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(mem.id)}
                    aria-label="Delete memory"
                    className="p-2 text-[#71717A] hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
