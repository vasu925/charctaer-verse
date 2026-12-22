import { useState } from 'react';
import { UserCheck, UserPlus } from 'lucide-react';

interface FollowButtonProps {
  isFollowing: boolean;
  onToggle: () => Promise<void>;
  size?: 'xs' | 'sm';
  followLabel?: string;
}

export function FollowButton({
  isFollowing,
  onToggle,
  size = 'sm',
  followLabel = 'Follow',
}: FollowButtonProps) {
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onToggle();
    } finally {
      setBusy(false);
    }
  };

  const sizeClass =
    size === 'xs'
      ? 'px-2.5 py-1 text-[11px] gap-1'
      : 'px-3.5 py-1.5 text-xs gap-1.5';

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void handleClick()}
      className={`rounded-full font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${sizeClass} ${
        isFollowing
          ? 'bg-white/[0.08] border border-white/15 text-[#E4E4E7] hover:bg-rose-500/15 hover:border-rose-500/35 hover:text-rose-200'
          : 'bg-[#E5A93C] text-[#0B0B0D] hover:bg-[#F2B705]'
      }`}
    >
      {isFollowing ? (
        <>
          <UserCheck className="w-3.5 h-3.5" />
          <span>Following</span>
        </>
      ) : (
        <>
          <UserPlus className="w-3.5 h-3.5" />
          <span>{followLabel}</span>
        </>
      )}
    </button>
  );
}
