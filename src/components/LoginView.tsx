import { FormEvent, useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { BUILT_IN_CHARACTERS } from '../data/characters';
import { loginWithEmail, registerWithEmail, signInWithGoogle } from '../lib/firebase';
import { AvatarImage } from './AvatarImage';
import { LegalTab } from './LegalModal';

interface LoginViewProps {
  reason?: string;
  canGoBack?: boolean;
  onSuccess: () => void;
  onContinueAsGuest: () => void;
  onOpenLegal?: (tab: LegalTab) => void;
}

const SHOWCASE_CHARACTERS = BUILT_IN_CHARACTERS.slice(0, 4);

export function LoginView({
  reason,
  canGoBack = false,
  onSuccess,
  onContinueAsGuest,
  onOpenLegal,
}: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const formatAuthError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('unauthorized-domain')) {
      return 'Google sign-in is not enabled for this address. In Firebase Console, open Authentication → Settings → Authorized domains and add localhost (and your deployed domain), then reload this page.';
    }
    if (msg.includes('operation-not-allowed')) {
      return 'Email/password sign-in is not enabled yet. Use Continue with Google right now.';
    }
    if (msg.includes('popup-closed-by-user')) {
      return 'Sign-in window was closed before completing.';
    }
    if (msg.includes('popup-blocked')) {
      return 'Your browser blocked the sign-in window. Please allow pop-ups and try again.';
    }
    if (
      msg.includes('invalid-credential') ||
      msg.includes('wrong-password') ||
      msg.includes('user-not-found')
    ) {
      return 'Incorrect email or password. Please check and try again.';
    }
    if (msg.includes('email-already-in-use')) {
      return 'An account with this email already exists. Try signing in instead.';
    }
    if (msg.includes('weak-password')) {
      return 'Please choose a password with at least 6 characters.';
    }
    if (msg.includes('too-many-requests')) {
      return 'Too many attempts. Please wait a moment and try again.';
    }
    return msg.replace(/^Firebase:\s*/i, '').slice(0, 180);
  };

  const handleGoogle = async () => {
    setBusy(true);
    setError('');
    try {
      await signInWithGoogle();
      onSuccess();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'register') {
        await registerWithEmail(displayName, email, password);
      } else {
        await loginWithEmail(email, password);
      }
      onSuccess();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0B0D] text-[#F4F3EF] relative flex flex-col lg:grid lg:grid-cols-[1.08fr_0.92fr] overflow-hidden">
      {/* Subtle atmospheric mobile portrait backdrop */}
      <div className="lg:hidden absolute inset-0 pointer-events-none overflow-hidden">
        <div className="grid grid-cols-2 h-full opacity-25 scale-105 blur-[2px]">
          {SHOWCASE_CHARACTERS.map((char) => (
            <AvatarImage
              key={char.id}
              src={char.avatarUrl}
              alt=""
              name={char.name}
              className="w-full h-full"
            />
          ))}
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-[#0B0B0D]/80 via-[#0B0B0D]/88 to-[#0B0B0D]" />
      </div>

      {/* Left visual showcase panel (Desktop) */}
      <div className="hidden lg:flex relative overflow-hidden bg-[#0E0E12] border-r border-white/[0.07]">
        <div className="grid grid-cols-2 gap-3 p-6 w-full h-full">
          {SHOWCASE_CHARACTERS.map((char, i) => (
            <div
              key={char.id}
              className={`relative rounded-2xl overflow-hidden bg-[#141418] ${
                i === 0 ? 'translate-y-2' : i === 1 ? '-translate-y-2' : i === 2 ? 'translate-y-1' : '-translate-y-1'
              }`}
            >
              <AvatarImage
                src={char.avatarUrl}
                alt={char.name}
                name={char.name}
                className="w-full h-full"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
              <div className="absolute bottom-3.5 left-3.5 right-3.5">
                <p className="font-display text-lg font-medium text-[#F4F3EF] leading-tight">
                  {char.name}
                </p>
                <p className="text-xs text-white/70 truncate mt-0.5">{char.tagline}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Soft edge fade + editorial brand overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/25 to-[#0B0B0D]/40 pointer-events-none" />
        <div className="absolute top-8 left-8">
          <span className="font-display text-2xl font-medium tracking-tight text-[#F4F3EF]">
            Vesper
          </span>
        </div>
        <div className="absolute bottom-8 left-8 right-10">
          <h2 className="font-display text-4xl font-medium tracking-tight text-[#F4F3EF] leading-[1.12]">
            Characters that talk, remember, and feel alive.
          </h2>
          <p className="mt-3 text-sm text-[#B5B5C0] max-w-md leading-relaxed">
            Pick up your saved conversations, create private or public personas, and share moments in World.
          </p>
        </div>
      </div>

      {/* Right authentication panel */}
      <div className="relative z-10 flex-1 flex flex-col justify-between px-5 py-6 sm:px-10 sm:py-8 lg:px-14">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {canGoBack && (
              <button
                type="button"
                onClick={onContinueAsGuest}
                aria-label="Back to Explore"
                className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-[#D4D4D8] hover:text-[#F4F3EF] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <span className="lg:hidden font-display text-2xl font-medium tracking-tight text-[#F4F3EF]">
              Vesper
            </span>
          </div>

          <button
            type="button"
            onClick={onContinueAsGuest}
            className="text-xs font-medium text-[#B5B5C0] hover:text-[#EED697] transition-colors cursor-pointer"
          >
            {canGoBack ? 'Back to app' : 'Continue as guest'}
          </button>
        </div>

        <div className="w-full max-w-[400px] mx-auto my-auto py-8">
          <div className="mb-7">
            <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-tight text-[#F4F3EF]">
              {mode === 'login' ? 'Welcome back' : 'Create account'}
            </h1>
            <p className="text-sm text-[#A1A1AA] mt-2 leading-relaxed">
              {reason ||
                (mode === 'login'
                  ? 'Sign in to access your characters, saved chats, and memories.'
                  : 'Set up your account to save characters, chats, and posts in World.')}
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy}
            className="w-full py-3 px-4 bg-[#F4F3EF] text-[#0B0B0D] text-sm font-semibold rounded-xl hover:bg-white transition-colors disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2.5 shadow-sm"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            Continue with Google
          </button>

          <div className="my-6 flex items-center gap-3 text-xs text-[#7C7C86]">
            <div className="h-px flex-1 bg-white/[0.08]" />
            <span>or use email</span>
            <div className="h-px flex-1 bg-white/[0.08]" />
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#16161B] border border-white/[0.07] rounded-xl mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#0B0B0D] text-[#F4F3EF] shadow-sm'
                  : 'text-[#9A9AA4] hover:text-[#F4F3EF]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#0B0B0D] text-[#F4F3EF] shadow-sm'
                  : 'text-[#9A9AA4] hover:text-[#F4F3EF]'
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="login-name" className="block text-xs text-[#B5B5C0] mb-1.5">
                  Display name
                </label>
                <input
                  id="login-name"
                  type="text"
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How should characters call you?"
                  className="w-full px-3.5 py-3 text-sm bg-[#141418]/90 border border-white/10 rounded-xl text-[#F4F3EF] placeholder:text-[#5C5C66] focus:outline-none focus:border-[#E5A93C] transition-colors"
                />
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="block text-xs text-[#B5B5C0] mb-1.5">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                maxLength={160}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-3 text-sm bg-[#141418]/90 border border-white/10 rounded-xl text-[#F4F3EF] placeholder:text-[#5C5C66] focus:outline-none focus:border-[#E5A93C] transition-colors"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs text-[#B5B5C0] mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-3.5 pr-10 py-3 text-sm bg-[#141418]/90 border border-white/10 rounded-xl text-[#F4F3EF] placeholder:text-[#5C5C66] focus:outline-none focus:border-[#E5A93C] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#7C7C86] hover:text-[#F4F3EF] transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5 leading-relaxed"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 px-4 bg-[#E5A93C] text-[#0B0B0D] text-sm font-semibold rounded-xl hover:bg-[#F2B705] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busy
                ? 'Working...'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-[#7C7C86]">
            Want to look around first?{' '}
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="text-[#EED697] font-medium hover:underline cursor-pointer"
            >
              Browse as guest
            </button>
          </p>
        </div>

        <div className="text-center space-y-1.5 text-[11px] text-[#5C5C66]">
          <p>
            Your conversations, custom characters, and memories stay private to your account unless you make a character public.
          </p>
          {onOpenLegal && (
            <div className="flex items-center justify-center gap-3 text-[#8E8E98]">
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
                Cookies
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="hover:text-[#EED697] transition-colors cursor-pointer"
              >
                Terms
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
