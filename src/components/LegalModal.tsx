import { useEffect, useState } from 'react';
import { Cookie, FileText, ShieldCheck, X } from 'lucide-react';

export type LegalTab = 'privacy' | 'cookies' | 'terms';

interface LegalModalProps {
  isOpen: boolean;
  initialTab?: LegalTab;
  onClose: () => void;
  onOpenCookieSettings: () => void;
}

export function LegalModal({
  isOpen,
  initialTab = 'privacy',
  onClose,
  onOpenCookieSettings,
}: LegalModalProps) {
  const [tab, setTab] = useState<LegalTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const tabs: Array<{ key: LegalTab; label: string; icon: typeof ShieldCheck }> = [
    { key: 'privacy', label: 'Privacy Policy', icon: ShieldCheck },
    { key: 'cookies', label: 'Cookie Policy', icon: Cookie },
    { key: 'terms', label: 'Terms of Use', icon: FileText },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Privacy, cookies, and terms"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-[#121216] border border-white/12 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div>
            <h2 className="font-display text-2xl font-medium text-[#F4F3EF]">
              Privacy &amp; Policies
            </h2>
            <p className="text-xs text-[#9A9AA4] mt-0.5">Last updated December 2026</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close policy dialog"
            className="p-2 text-[#9A9AA4] hover:text-[#F4F3EF] rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1 px-4 pt-3 pb-2 border-b border-white/[0.07] overflow-x-auto">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                tab === key
                  ? 'bg-[#EED697]/15 text-[#F8E7B9]'
                  : 'text-[#9A9AA4] hover:text-[#F4F3EF] hover:bg-white/[0.05]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 text-sm text-[#D4D4D8] leading-relaxed">
          {tab === 'privacy' && (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">What we collect</h3>
                <p className="text-[#A1A1AA]">
                  When you sign in, Vesper stores your account display name, email address, and profile photo via Firebase Authentication. We also save the characters you create, your private conversations, saved memories, and any posts, likes, comments, or images you choose to share.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">How your data is protected</h3>
                <p className="text-[#A1A1AA]">
                  AI API keys stay strictly on our backend server and are never sent to your browser. Private conversations, memories, and private characters are restricted by database access rules so only your signed-in account can read, edit, or delete them. Requests are protected by security headers, origin checks, and rate limits.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">Public vs. private content</h3>
                <p className="text-[#A1A1AA]">
                  Characters marked <span className="text-[#F4F3EF]">Private</span> are visible only to you. Characters marked <span className="text-[#F4F3EF]">Public</span>, as well as posts and comments shared in the <span className="text-[#F4F3EF]">World</span> feed, are visible to other users. Never post sensitive personal details in public spaces.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">Your control &amp; deletion rights</h3>
                <p className="text-[#A1A1AA]">
                  You can export any chat transcript as a text file from Chat Settings, delete individual or all conversations, edit or delete your characters, and permanently delete your entire account and associated data at any time from your Profile page.
                </p>
              </section>
            </>
          )}

          {tab === 'cookies' && (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">Essential storage (always active)</h3>
                <p className="text-[#A1A1AA]">
                  Required to keep you signed in securely, protect against abusive requests, and remember whether you chose to browse as a guest or dismissed this notice.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">Preference storage (optional)</h3>
                <p className="text-[#A1A1AA]">
                  Used strictly in your browser to remember your favorite saved characters, selected chat backgrounds, text size, dim/blur sliders, and reply preferences. We do not use advertising cookies or sell your browsing data.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">Managing your choice</h3>
                <p className="text-[#A1A1AA]">
                  You can update your cookie and local storage preferences whenever you want, or clear site data from your browser settings at any time.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCookieSettings();
                  }}
                  className="mt-2 px-4 py-2 text-xs font-semibold bg-[#EED697] text-[#1A160E] rounded-full hover:bg-[#F4DFAA] transition-colors cursor-pointer"
                >
                  Manage cookie preferences
                </button>
              </section>
            </>
          )}

          {tab === 'terms' && (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">Using Vesper</h3>
                <p className="text-[#A1A1AA]">
                  You are responsible for the characters you create, the messages you send, and any content or images you upload. Do not upload illegal, harmful, or unauthorized copyrighted media, and do not attempt to disrupt or overload the service.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">AI-generated replies</h3>
                <p className="text-[#A1A1AA]">
                  Characters are generated by AI models and may produce fictional, imperfect, or unexpected responses. Do not rely on AI characters for medical, legal, financial, or emergency advice.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#F4F3EF]">Service reliability</h3>
                <p className="text-[#A1A1AA]">
                  To keep Vesper fast and available for everyone, automated abuse protection and rate limits may temporarily pause requests during heavy bursts.
                </p>
              </section>
            </>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-white/[0.08] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.14] text-[#F4F3EF] rounded-full transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
