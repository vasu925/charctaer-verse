import { useEffect, useState } from 'react';

interface AvatarImageProps {
  src?: string;
  alt: string;
  name: string;
  className?: string;
  imgClassName?: string;
}

const FALLBACK_GRADIENTS = [
  'from-[#1E1E24] via-[#2A241E] to-[#121215]',
  'from-[#18202C] via-[#1C2633] to-[#101216]',
  'from-[#241E1C] via-[#2B211E] to-[#121215]',
  'from-[#1C2420] via-[#202824] to-[#121215]',
];

function pickGradient(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return FALLBACK_GRADIENTS[sum % FALLBACK_GRADIENTS.length];
}

export function AvatarImage({
  src,
  alt,
  name,
  className = '',
  imgClassName = 'w-full h-full object-cover object-top',
}: AvatarImageProps) {
  const [failed, setFailed] = useState(false);

  // A new uploaded/generated URL must get a fresh image-load attempt.
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    const initials = name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
    return (
      <div
        className={`bg-gradient-to-br ${pickGradient(name)} flex items-center justify-center select-none ${className}`}
        aria-label={alt}
      >
        <span className="font-display text-2xl text-[#E5A93C]/85 tracking-wide">
          {initials || 'V'}
        </span>
      </div>
    );
  }

  return (
    <div className={`overflow-hidden bg-[#141418] ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={imgClassName}
      />
    </div>
  );
}
