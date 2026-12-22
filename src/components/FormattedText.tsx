interface FormattedTextProps {
  text: string;
  actionClassName?: string;
  className?: string;
}

/**
 * Safely renders roleplay/dialogue text so *asterisk actions* appear italicized
 * and visually distinct from spoken dialogue without raw HTML injection.
 */
export function FormattedText({
  text,
  actionClassName = 'italic text-[#A8A8B3]',
  className = '',
}: FormattedTextProps) {
  if (!text) return null;
  const parts = text.split(/(\*[^*\n]+\*)/g);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) {
          return (
            <em key={idx} className={actionClassName}>
              {part.slice(1, -1)}
            </em>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </span>
  );
}
