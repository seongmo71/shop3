import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { ArrowLeft, MailCheck } from 'lucide-react';
import { ensureMemberAccount } from '../lib/memberService';
import { isTrustedOAuthOrigin } from '../lib/oauthOrigin';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface AuthViewProps {
  mode: 'login' | 'signup';
  currentUser: User | null;
  onNavigate: (path: string) => void;
  onRefreshMember: () => Promise<void>;
}

const POST_LOGIN_PATH_KEY = 'mung-shop-post-login-path';
const FIXED_LOGIN_REDIRECT_URL = 'https://mung-deuktem.shop/';

function consumePostLoginPath(): string {
  try {
    const saved = sessionStorage.getItem(POST_LOGIN_PATH_KEY);
    if (saved) {
      sessionStorage.removeItem(POST_LOGIN_PATH_KEY);
      if (saved.startsWith('/') && !saved.startsWith('//')) {
        return saved;
      }
    }
  } catch {
    // ignore storage errors
  }
  return '/';
}

export function AuthView({ mode, currentUser, onNavigate, onRefreshMember }: AuthViewProps) {
  const isSignup = mode === 'signup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [socialError, setSocialError] = useState('');
  const [readyNaverUrl, setReadyNaverUrl] = useState('');
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const completeNaverExchange = useCallback(async () => {
    try {
      const exchangeRes = await fetch('/api/auth/naver/exchange', {
        method: 'POST',
        credentials: 'include',
      });
      const exchangeData = (await exchangeRes.json()) as {
        tokenHash?: string;
        displayName?: string;
        phone?: string;
        error?: string;
      };
      if (!exchangeRes.ok || !exchangeData.tokenHash) {
        throw new Error(exchangeData.error || '네이버 로그인 세션을 확인하지 못했습니다.');
      }

      const { data: verifyData, error } = await supabase.auth.verifyOtp({
        token_hash: exchangeData.tokenHash,
        type: 'magiclink',
      });
      if (error) {
        throw new Error(error.message || 'Supabase 세션 연결에 실패했습니다.');
      }

      try {
        sessionStorage.setItem('mung-shop-open-member-account', '1');
      } catch {
        // ignore storage errors
      }

      await ensureMemberAccount(exchangeData.displayName);
      if (exchangeData.phone && verifyData.user) {
        const { syncOAuthContactPhone } = await import('../lib/memberService');
        await syncOAuthContactPhone(
          verifyData.user.id,
          verifyData.user.email || '',
          exchangeData.phone,
        );
      }
      await onRefreshMember();
      onNavigate(consumePostLoginPath());
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : '네이버 로그인 완료 처리 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  }, [onNavigate, onRefreshMember]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        void completeNaverExchange();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setBusy(false);
        const errText =
          typeof event.data?.error === 'string' && event.data.error
            ? event.data.error
            : '네이버 로그인에 실패했습니다.';
        setIsError(true);
        setMessage(errText);
        setSocialError(errText);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [completeNaverExchange, stopPolling]);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setMessage('');
    setIsError(false);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: FIXED_LOGIN_REDIRECT_URL,
        },
      });
      if (error) {
        setIsError(true);
        const msg = error.message.toLowerCase();
        if (error.code === 'MISSING_ENV') {
          setMessage(error.message);
        } else if (msg.includes('provider is not enabled') || msg.includes('unsupported provider')) {
          setMessage(
            'Google 소셜 로그인은 Supabase Dashboard > Authentication > Providers에서 Google을 활성화하면 사용할 수 있습니다. 이메일 로그인/회원가입을 바로 이용해 보세요.',
          );
        } else {
          setMessage(error.message || 'Google 로그인을 시작하지 못했습니다.');
        }
      }
    } catch {
      setIsError(true);
      setMessage('Google 로그인 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const openNaverPopup = useCallback(
    (naverUrl: string): boolean => {
      const popup = window.open(naverUrl, 'naver_oauth_popup', 'width=560,height=680');
      if (!popup) {
        return false;
      }

      setReadyNaverUrl('');
      setSocialError('');
      setBusy(true);
      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        try {
          const statusRes = await fetch('/api/auth/naver/status', { credentials: 'include' });
          if (statusRes.ok) {
            const statusData = (await statusRes.json()) as { pending?: boolean };
            if (statusData.pending) {
              await completeNaverExchange();
              return;
            }
          }
        } catch {
          // ignore transient status errors when popup is manually closed
        }
        setBusy(false);
      }, 500);
      return true;
    },
    [completeNaverExchange, stopPolling],
  );

  const handleNaverSignIn = async () => {
    setBusy(true);
    setMessage('');
    setSocialError('');
    setReadyNaverUrl('');
    setIsError(false);

    try {
      const response = await fetch('/api/auth/naver/url', {
        credentials: 'include',
        cache: 'no-store',
      });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          '현재 배포 환경에서는 네이버 로그인 서버(/api/auth/naver/url)가 연결되지 않았습니다. 개발/서버 환경에서 이용해 주세요.',
        );
      }
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        throw new Error(data.error || '네이버 로그인 주소를 불러오지 못했습니다.');
      }

      const parsedUrl = new URL(data.url);
      if (parsedUrl.origin !== 'https://nid.naver.com') {
        throw new Error('올바르지 않은 네이버 인증 주소입니다.');
      }

      const safeUrl = parsedUrl.toString();
      const opened = openNaverPopup(safeUrl);
      if (!opened) {
        setBusy(false);
        setReadyNaverUrl(safeUrl);
        setIsError(true);
        setSocialError('브라우저가 팝업을 차단했습니다. 아래 버튼으로 네이버 로그인 창을 직접 열어 주세요.');
      }
    } catch (err) {
      setBusy(false);
      const errMsg = err instanceof Error ? err.message : '네이버 로그인을 시작하지 못했습니다.';
      setIsError(true);
      setSocialError(errMsg);
    }
  };

  const handleEmailSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    setIsError(false);

    const normalizedEmail = email.trim();
    if (!normalizedEmail || !password) {
      setIsError(true);
      setMessage('이메일과 비밀번호를 입력해 주세요.');
      return;
    }
    if (isSignup && name.trim().length < 2) {
      setIsError(true);
      setMessage('이름을 2자 이상 입력해 주세요.');
      return;
    }
    if (password.length < 6) {
      setIsError(true);
      setMessage('비밀번호는 6자 이상이어야 합니다.');
      return;
    }

    setBusy(true);
    try {
      if (isSignup) {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: {
              full_name: name.trim(),
              name: name.trim(),
            },
            emailRedirectTo: FIXED_LOGIN_REDIRECT_URL,
          },
        });
        if (error) {
          setIsError(true);
          const msg = error.message.toLowerCase();
          if (error.code === 'MISSING_ENV') {
            setMessage(error.message);
          } else if (msg.includes('already registered')) {
            setMessage('이미 가입된 이메일입니다. 로그인 탭에서 로그인해 주세요.');
          } else if (msg.includes('rate limit')) {
            setMessage('이메일 발송 한도를 초과했습니다. 잠시 후 다시 시도하거나 Supabase에서 이메일 인증을 잠시 꺼 주세요.');
          } else if (msg.includes('database error saving new user')) {
            setMessage('DB 가입 처리 중 오류가 발생했습니다. Supabase SQL Editor에서 supabase/schema.sql을 다시 실행해 주세요.');
          } else {
            setMessage(error.message || '회원가입에 실패했습니다.');
          }
          return;
        }

        if (data.session) {
          await ensureMemberAccount(name.trim());
          await onRefreshMember();
          onNavigate(consumePostLoginPath());
        } else {
          setMessage(
            '인증 메일을 발송했습니다. 메일함의 확인 링크를 클릭한 뒤 로그인해 주세요.',
          );
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (error) {
          setIsError(true);
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setMessage('이메일 인증이 필요합니다. 메일함의 인증 링크를 먼저 클릭해 주세요.');
          } else if (error.message.toLowerCase().includes('invalid login credentials')) {
            setMessage('이메일 또는 비밀번호가 올바르지 않습니다.');
          } else {
            setMessage(error.message || '로그인에 실패했습니다.');
          }
          return;
        }

        if (data.user) {
          await ensureMemberAccount();
          await onRefreshMember();
          onNavigate(consumePostLoginPath());
        }
      }
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : '인증 처리 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#1C1B19] flex flex-col justify-center py-12 px-4 sm:px-6">
      <div className="max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm text-[#57524C] hover:text-[#1C1B19] mb-8 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          스토어로 돌아가기
        </button>

        <div className="bg-white border border-[#E5DFD5] p-8 sm:p-10">
          <p className="text-xs tracking-[0.14em] uppercase text-[#756F67] mb-2">
            멍득템 멤버십 · Supabase Auth
          </p>
          <h1
            className="text-3xl font-medium tracking-tight mb-2"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {isSignup ? '회원가입' : '로그인'}
          </h1>
          <p className="text-sm text-[#57524C] mb-6 leading-relaxed">
            가입 즉시 3,000P가 적립되며, 첫 결제 금액의 5%가 포인트로 적립됩니다.
          </p>

          {!isSupabaseConfigured && (
            <div className="border border-[#E7C2B8] bg-[#FDF4F2] p-4 mb-6 text-xs text-[#9A4329] leading-relaxed space-y-1">
              <p className="font-semibold">Supabase 연결 설정이 확인되지 않습니다.</p>
              <p>
                AI Studio <strong>Settings → Secrets</strong>에{' '}
                <code className="font-mono">VITE_SUPABASE_URL</code>과{' '}
                <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code>(또는{' '}
                <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>)를 등록한 뒤 서버를
                재시작해 주세요.
              </p>
            </div>
          )}

          {currentUser && (
            <div className="border border-[#D4DEC9] bg-[#F5F7F2] p-4 mb-6 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#2F4B26]">
                <MailCheck className="w-4 h-4 shrink-0" />
                <span>{currentUser.email} 계정으로 로그인됨</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="text-xs font-medium underline underline-offset-4 text-[#1C1B19] cursor-pointer"
              >
                홈으로
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 border-b border-[#EAE4DB] mb-5">
            <button
              type="button"
              onClick={() => {
                setMessage('');
                onNavigate('/login');
              }}
              className={`py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                !isSignup
                  ? 'border-[#1C1B19] text-[#1C1B19]'
                  : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
              }`}
            >
              이메일 로그인
            </button>
            <button
              type="button"
              onClick={() => {
                setMessage('');
                onNavigate('/signup');
              }}
              className={`py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                isSignup
                  ? 'border-[#1C1B19] text-[#1C1B19]'
                  : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
              }`}
            >
              이메일 회원가입
            </button>
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {isSignup && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-[#57524C] mb-1.5">
                  이름
                </label>
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="보호자 성함"
                  className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                />
              </div>
            )}
            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#57524C] mb-1.5">
                이메일
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#57524C] mb-1.5">
                비밀번호
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="6자 이상 입력"
                className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
              />
            </div>

            {message && (
              <p
                role="status"
                className={`text-xs leading-relaxed p-3 border ${
                  isError
                    ? 'bg-[#FDF4F2] border-[#E7C2B8] text-[#9A4329]'
                    : 'bg-[#F5F7F2] border-[#D4DEC9] text-[#2F4B26]'
                }`}
              >
                {message}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 px-4 bg-[#9A4329] text-white text-sm font-medium hover:bg-[#823620] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {busy ? '처리 중...' : isSignup ? '이메일로 회원가입' : '이메일로 로그인'}
            </button>
          </form>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-[#EAE4DB]" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-[#756F67]">또는 소셜 로그인</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="w-full py-3 px-4 border border-[#1C1B19] bg-white text-[#1C1B19] text-sm font-medium hover:bg-[#FAF9F6] transition-colors flex items-center justify-center gap-2.5 disabled:opacity-50 cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              Google 계정으로 계속하기
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleNaverSignIn}
              className="w-full py-3 px-4 bg-[#03C75A] text-white text-sm font-medium hover:bg-[#02b350] transition-colors flex items-center justify-center gap-2.5 disabled:opacity-50 cursor-pointer"
            >
              <span className="font-extrabold text-[15px] leading-none" aria-hidden="true">
                N
              </span>
              네이버 계정으로 계속하기
            </button>
          </div>
          {readyNaverUrl && (
            <button
              type="button"
              onClick={() => {
                if (!openNaverPopup(readyNaverUrl)) {
                  setSocialError('브라우저 설정에서 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.');
                }
              }}
              className="mt-2.5 w-full py-2.5 px-4 border border-[#03C75A] bg-[#F2FBF5] text-[#02873D] text-xs font-semibold hover:bg-[#E5F7EC] transition-colors cursor-pointer"
            >
              네이버 로그인 창 직접 열기
            </button>
          )}
          {socialError && (
            <p
              role="alert"
              className="mt-3 text-xs leading-relaxed p-3 border bg-[#FDF4F2] border-[#E7C2B8] text-[#9A4329]"
            >
              {socialError}
            </p>
          )}
          <p className="mt-2.5 text-[11px] text-[#756F67] text-center leading-relaxed">
            네이버 로그인은 팝업 창으로 진행됩니다. 팝업 차단 해제 후 이용해 주세요.
          </p>

          <div className="mt-6 pt-5 border-t border-[#EAE4DB] text-center">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="text-xs text-[#756F67] hover:text-[#1C1B19] underline underline-offset-4 cursor-pointer"
            >
              비회원으로 둘러보기
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
