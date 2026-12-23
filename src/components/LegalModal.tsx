import { useEffect, useState } from 'react';
import { Cookie, FileText, ShieldCheck, X } from 'lucide-react';

export type LegalTab = 'privacy' | 'cookies' | 'terms';

interface LegalModalProps {
  isOpen: boolean;
  initialTab?: LegalTab;
  onClose: () => void;
  onOpenCookieSettings: () => void;
}

const CONTACT_EMAIL = 'vvasu7932@gmail.com';
const LAST_UPDATED = '23 December 2026';

export function LegalModal({ isOpen, initialTab = 'privacy', onClose, onOpenCookieSettings }: LegalModalProps) {
  const [tab, setTab] = useState<LegalTab>(initialTab);

  useEffect(() => setTab(initialTab), [initialTab, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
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
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Privacy, cookies, and terms">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-[#121216] border border-white/12 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div>
            <h2 className="font-display text-2xl font-medium text-[#F4F3EF]">Privacy &amp; Policies</h2>
            <p className="text-xs text-[#9A9AA4] mt-0.5">Last updated {LAST_UPDATED}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close policy dialog" className="p-2 text-[#9A9AA4] hover:text-[#F4F3EF] rounded-lg hover:bg-white/[0.06]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label="Legal documents" className="flex items-center gap-1 px-4 pt-3 pb-2 border-b border-white/[0.07] overflow-x-auto">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button key={key} type="button" onClick={() => setTab(key)} aria-current={tab === key ? 'page' : undefined}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap ${tab === key ? 'bg-[#EED697]/15 text-[#F8E7B9]' : 'text-[#9A9AA4] hover:text-[#F4F3EF] hover:bg-white/[0.05]'}`}>
              <Icon className="w-3.5 h-3.5" /><span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 text-sm text-[#D4D4D8] leading-relaxed">
          {tab === 'privacy' && <>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">1. Who operates this service</h3>
              <p className="text-[#A1A1AA]">Character Verse is operated by an individual developer. For privacy questions or requests, contact <a className="text-[#EED697] underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">2. Information processed</h3>
              <p className="text-[#A1A1AA]">Depending on how you use the service, this may include your account name, email address and profile image; characters and settings you create; chat messages and saved memories; posts, likes and comments you publish; images you upload; and technical information needed to operate and protect the service, such as request, device, browser and security-log data. Do not submit information you do not want processed.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">3. How information is used</h3>
              <p className="text-[#A1A1AA]">Information is used to provide sign-in, save and display your content, generate AI responses and voice output, extract requested or enabled conversation memories, maintain the service, prevent abuse, troubleshoot failures and respond to support requests.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">4. Service providers and AI processing</h3>
              <p className="text-[#A1A1AA]">The service uses Firebase Authentication and Cloud Firestore for account and application data, Google AI/Gemini for AI features, Groq for the alternate AI model when selected or used as a fallback, and Vercel for hosting and delivery. Relevant prompts, conversation context, character instructions and memory context may be sent to the selected AI provider to generate a response. Uploaded images may be processed and stored to provide image features. These providers process information under their own terms and privacy policies. Review their policies before using those features. Data may be processed in countries other than your own.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">5. Public and private content</h3>
              <p className="text-[#A1A1AA]">Private characters, conversations and memories are intended to be accessible only to the account that owns them, subject to the operation of the service and its providers. Characters you mark public and material you publish to the World feed can be seen by other users. Do not put secrets or sensitive personal information in public content.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">6. Security and retention</h3>
              <p className="text-[#A1A1AA]">The application uses Firebase access rules, authentication checks on protected API routes, request limits and security-related HTTP headers. No internet service can guarantee absolute security. We retain information while needed to provide the service, maintain security, comply with applicable obligations or resolve disputes. Provider backups and logs may persist for periods controlled by those providers.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">7. Your choices and requests</h3>
              <p className="text-[#A1A1AA]">You can manage content using the controls provided in the app, including available conversation and account deletion features. You may contact us to request access, correction or deletion, or ask a privacy question. We may need to verify your request. Deletion from the app may not immediately remove copies held in provider backups, security logs or records we must retain.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">8. Children and international users</h3>
              <p className="text-[#A1A1AA]">The service is not directed to children under 13 and is not intended for anyone who cannot legally consent to its use under applicable local law. If you believe a child has provided personal information, contact us. The service is offered worldwide; privacy rights and legal requirements vary by location.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">9. Changes and contact</h3>
              <p className="text-[#A1A1AA]">This notice may be updated as the service changes. Material changes will be reflected here with a revised date. Contact: <a className="text-[#EED697] underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
            </section>
          </>}

          {tab === 'cookies' && <>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">Browser storage and cookies</h3>
              <p className="text-[#A1A1AA]">Character Verse uses browser storage, including local storage and session storage, for items such as your cookie-consent choice and guest-session state. Firebase Authentication may also use browser persistence to keep you signed in. These technologies are not all technically cookies, but this policy refers to them together as cookies and similar storage.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">Essential storage</h3>
              <p className="text-[#A1A1AA]">Essential storage supports authentication, session continuity, security and remembering your consent choice. It is needed for core functionality.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">Preferences and optional storage</h3>
              <p className="text-[#A1A1AA]">The consent panel lets you record whether you accept optional preference storage. The application may store settings locally to support your experience. You can clear site data through your browser settings. Blocking storage may affect sign-in or saved preferences.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">Analytics and advertising</h3>
              <p className="text-[#A1A1AA]">We do not intentionally use this consent panel to authorize advertising cookies. Hosting and security providers may process technical request data to deliver and protect the service. This policy will be updated if additional analytics or advertising technologies are introduced.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">Change your choice</h3>
              <p className="text-[#A1A1AA]">You can reopen the cookie settings from the consent notice when it is shown, or clear the relevant site data in your browser. For help, email <a className="text-[#EED697] underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
              <button type="button" onClick={() => { onClose(); onOpenCookieSettings(); }} className="mt-2 px-4 py-2 text-xs font-semibold bg-[#EED697] text-[#1A160E] rounded-full hover:bg-[#F4DFAA]">Manage cookie preferences</button>
            </section>
          </>}

          {tab === 'terms' && <>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">1. Scope and eligibility</h3>
              <p className="text-[#A1A1AA]">These terms apply when you access Character Verse. You must be legally able to use the service where you live and meet any applicable age requirements. The service is not directed to children under 13.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">2. Your account and content</h3>
              <p className="text-[#A1A1AA]">Keep your sign-in credentials secure and use only accounts you are authorized to access. You are responsible for content you submit, create, upload or publish, and for choosing whether a character or post is public. You must have the rights and permissions needed to submit that content.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">3. Prohibited use</h3>
              <p className="text-[#A1A1AA]">Do not use the service for unlawful, abusive, fraudulent or harmful activity; violate another person's rights; upload malicious files; attempt unauthorized access; interfere with the service; or evade reasonable usage and security limits.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">4. AI-generated content</h3>
              <p className="text-[#A1A1AA]">AI output can be inaccurate, incomplete, fictional or unsuitable. You are responsible for reviewing it. Do not rely on it as medical, legal, financial, emergency or other professional advice. AI features may be unavailable, changed or rate-limited.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">5. Availability and changes</h3>
              <p className="text-[#A1A1AA]">We may update, suspend or discontinue features to maintain or improve the service, address security issues or comply with law. We do not promise uninterrupted availability or permanent storage of content. Use available export and deletion controls where appropriate.</p>
            </section>
            <section className="space-y-1.5">
              <h3 className="font-semibold text-[#F4F3EF]">6. Contact</h3>
              <p className="text-[#A1A1AA]">Questions about these terms can be sent to <a className="text-[#EED697] underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Mandatory rights under applicable law are not limited by these terms.</p>
            </section>
          </>}
        </div>

        <div className="px-6 py-3.5 border-t border-white/[0.08] flex items-center justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.14] text-[#F4F3EF] rounded-full">Done</button>
        </div>
      </div>
    </div>
  );
}
