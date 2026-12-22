import { User } from 'firebase/auth';
import { AppView } from '../types';

interface HeaderProps {
  activeView: AppView;
  activeChatsTab: 'chats' | 'world';
  onNavigate: (view: AppView, opts?: { chatsTab?: 'chats' | 'world' }) => void;
  user: User | null;
  onOpenAuth: () => void;
}

export function Header({
  activeView,
  activeChatsTab,
  onNavigate,
  user,
  onOpenAuth,
}: HeaderProps) {
  const navItems: Array<{
    key: string;
    label: string;
    isActive: boolean;
    onClick: () => void;
  }> = [
    {
      key: 'discover',
      label: 'Explore',
      isActive: activeView === 'discover',
      onClick: () => onNavigate('discover'),
    },
    {
      key: 'chats',
      label: 'Message',
      isActive: activeView === 'chats' && activeChatsTab === 'chats',
      onClick: () => onNavigate('chats', { chatsTab: 'chats' }),
    },
    {
      key: 'world',
      label: 'World',
      isActive: activeView === 'chats' && activeChatsTab === 'world',
      onClick: () => onNavigate('chats', { chatsTab: 'world' }),
    },
    {
      key: 'memories',
      label: 'Memories',
      isActive: activeView === 'memories',
      onClick: () => onNavigate('memories'),
    },
    {
      key: 'studio',
      label: 'Create',
      isActive: activeView === 'studio',
      onClick: () => onNavigate('studio'),
    },
  ];

  return (
    <header className="hidden sm:block sticky top-0 z-40 h-14 bg-[#0B0B0D]/92 backdrop-blur-md border-b border-white/[0.07]">
      <div className="max-w-[1360px] mx-auto h-full px-6 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onNavigate('discover')}
          className="font-display text-xl font-medium tracking-tight text-[#F4F3EF] hover:text-[#E5A93C] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93C] rounded-sm"
        >
          Vesper
        </button>

        <nav className="flex items-center gap-7" aria-label="Primary">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93C] rounded-sm ${
                item.isActive ? 'text-[#F4F3EF]' : 'text-[#9A9AA4] hover:text-[#F4F3EF]'
              }`}
            >
              {item.label}
              {item.isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-[#E5A93C] rounded-full"
                />
              )}
            </button>
          ))}
        </nav>

        <div className="shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              title={`Open profile for ${user.displayName || user.email || 'Member'}`}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer max-w-[180px] truncate ${
                activeView === 'profile'
                  ? 'bg-[#E5A93C]/15 border-[#E5A93C] text-[#F4F3EF]'
                  : 'text-[#F4F3EF] bg-[#16161B] border-white/10 hover:bg-[#22222A]'
              }`}
            >
              {(user.displayName || user.email || 'Profile').split(/[\s@]/)[0]}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-1.5 text-xs font-semibold text-[#0B0B0D] bg-[#E5A93C] rounded-full hover:bg-[#F2B705] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
