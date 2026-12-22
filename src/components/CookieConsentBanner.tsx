import { useState } from 'react';
import { Cookie, Settings2, X } from 'lucide-react';
import { LegalTab } from './LegalModal';

export interface CookieConsentChoice {
  essential: true;
  preferences: boolean;
  updatedAt: number;
}

const STORAGE_KEY = 'vesper_cookie_consent_v1';

export function loadCookieConsent(): CookieConsentChoice | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentChoice>;
    if (typeof parsed.preferences === 'boolean') {
      return {
        essential: true,
        preferences: parsed.preferences,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCookieConsent(preferences: boolean): CookieConsentChoice {
  const choice: CookieConsentChoice = {
    essential: true,
    preferences,
    updatedAt: Date.now(),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
  } catch {
    // Ignore storage errors
  }
  return choice;
}

interface CookieConsentBannerProps {
  visible: boolean;
  initialPreferences: boolean;
  onSave: (preferences: boolean) => void;
  onOpenLegal: (tab: LegalTab) => void;
  onDismiss?: () => void;
}

export function CookieConsentBanner({
  visible,
  initialPreferences,
  onSave,
  onOpenLegal,
  onDismiss,
}: CookieConsentBannerProps) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [preferencesAllowed, setPreferencesAllowed] = useState(initialPreferences);

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Cookie and privacy notice"
      className="fixed bottom-16 sm:bottom-4 inset-x-3 sm:left-auto sm:right-4 sm:max-w-md z-40"
    >
      <div className="bg-[#141418]/96 backdrop-blur-md border border-white/12 rounded-2xl p-4 shadow-2xl space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Cookie className="w-4 h-4 text-[#E5A93C] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#F4F3EF]">Cookies &amp; Privacy</p>
              <p className="text-[11.5px] text-[#A1A1AA] leading-relaxed">
                We use essential storage to keep your sign-in secure, and optional storage to remember your favorites and chat settings.{' '}
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="text-[#EED697] hover:underline cursor-pointer"
                >
                  Privacy Policy
                </button>
                {' · '}
                <button
                  type="button"
                  onClick={() => onOpenLegal('cookies')}
                  className="text-[#EED697] hover:underline cursor-pointer"
                >
                  Cookies
                </button>
              </p>
            </div>
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close cookie settings"
              className="p-1 text-[#7C7C86] hover:text-[#F4F3EF] rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {customizeOpen && (
          <div className="pt-2.5 border-t border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#F4F3EF]">Essential</p>
                <p className="text-[11px] text-[#8E8E98]">Sign-in, security &amp; consent choice</p>
              </div>
              <span className="text-[11px] font-medium text-[#EED697]">Always on</span>
            </div>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-medium text-[#F4F3EF]">Preferences</p>
                <p className="text-[11px] text-[#8E8E98]">Saved favorites &amp; chat appearance</p>
              </div>
              <input
                type="checkbox"
                checked={preferencesAllowed}
                onChange={(e) => setPreferencesAllowed(e.target.checked)}
                className="w-4 h-4 accent-[#E5A93C] rounded cursor-pointer"
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setCustomizeOpen((v) => !v)}
            className="mr-auto px-2.5 py-1.5 text-[11.5px] font-medium text-[#B5B5C0] hover:text-[#F4F3EF] inline-flex items-center gap-1 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>{customizeOpen ? 'Hide' : 'Customize'}</span>
          </button>

          {customizeOpen ? (
            <button
              type="button"
              onClick={() => onSave(preferencesAllowed)}
              className="px-3.5 py-1.5 text-[11.5px] font-semibold bg-[#E5A93C] text-[#0B0B0D] rounded-full hover:bg-[#F2B705] transition-colors cursor-pointer"
            >
              Save choice
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onSave(false)}
                className="px-3 py-1.5 text-[11.5px] font-medium bg-white/[0.07] text-[#E4E4E7] hover:bg-white/[0.13] rounded-full transition-colors cursor-pointer"
              >
                Essential only
              </button>
              <button
                type="button"
                onClick={() => onSave(true)}
                className="px-3.5 py-1.5 text-[11.5px] font-semibold bg-[#E5A93C] text-[#0B0B0D] rounded-full hover:bg-[#F2B705] transition-colors cursor-pointer"
              >
                Accept all
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
