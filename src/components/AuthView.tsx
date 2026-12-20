import { FormEvent, useEffect, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { ArrowLeft, Lock, Mail, User as UserIcon } from 'lucide-react';
import { ensureMemberAccount } from '../lib/memberService';
import { supabase } from '../lib/supabase';

interface AuthViewProps {
  mode: 'login' | 'signup';
  currentUser: User | null;
  onNavigate: (path: string) => void;
  onRefreshMember: () => Promise<void> | void;
}

export function AuthView({ mode, currentUser, onNavigate, onRefreshMember }: AuthViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  useEffect(() => {
    setErrorMessage('');
    setInfoMessage('');
  }, [mode]);

  useEffect(() => {
    if (currentUser) {
      onNavigate('/');
    }
  }, [currentUser, onNavigate]);

  const handleEmailAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    setInfoMessage('');

    const trimmedEmail = email.trim();
    const trimmedName = displayName.trim();

    if (!trimmedEmail || !password) {
      setErrorMessage('이메일과 비밀번호를 모두 입력해 주세요.');
      return;
    }

    if (mode === 'signup') {
      if (!trimmedName) {
        setErrorMessage('닉네임(이름)을 입력해 주세요.');
        return;
      }
      if (password.length < 6) {
        setErrorMessage('비밀번호는 최소 6자 이상이어야 합니다.');
        return;
      }
      if (password !== passwordConfirm) {
        setErrorMessage('비밀번호 확인이 일치하지 않습니다.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          throw new Error(
            error.message === 'Invalid login credentials'
              ? '이메일 또는 비밀번호가 올바르지 않습니다.'
              : error.message,
          );
        }

        await ensureMemberAccount();
        await onRefreshMember();
        onNavigate('/');
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: trimmedName,
              name: trimmedName,
            },
          },
        });

        if (error) {
          throw new Error(error.message);
        }

        if (data.session) {
          await ensureMemberAccount(trimmedName);
          await onRefreshMember();
          try {
            sessionStorage.setItem('mung-shop-open-member-account', '1');
          } catch {
            // ignore storage errors
          }
          onNavigate('/');
        } else {
          setInfoMessage(
            '가입 확인 메일을 발송했습니다. 이메일 인증을 완료한 후 로그인해 주세요.',
          );
        }
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : '인증 처리 중 오류가 발생했습니다.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMessage('');
    setInfoMessage('');
    setLoading(true);

    try {
      try {
        sessionStorage.setItem('mung-shop-post-login-path', '/');
      } catch {
        // ignore storage errors
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/`,
        },
      });

      if (error) {
        throw new Error(error.message);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Google 로그인 중 오류가 발생했습니다.',
      );
      setLoading(false);
    }
  };

  const handleNaverLogin = () => {
    setErrorMessage('');
    setInfoMessage('');

    const naverClientId = import.meta.env.VITE_NAVER_CLIENT_ID as string | undefined;
    if (!naverClientId) {
      setErrorMessage(
        '네이버 로그인 설정(VITE_NAVER_CLIENT_ID)이 누락되었습니다. 관리자에게 문의해 주세요.',
      );
      return;
    }

    const state =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

    try {
      sessionStorage.setItem('naver_oauth_state', state);
      sessionStorage.setItem('mung-shop-post-login-path', '/');
    } catch {
      // ignore storage errors
    }

    const redirectUri = `${window.location.origin}/auth/callback`;
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: naverClientId,
      redirect_uri: redirectUri,
      state,
    });

    window.location.href = `https://naver.com{params.toString()}`;
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1C1B19] flex flex-col justify-between">
      <header className="border-b border-[#E5DFD5] bg-[#FAF9F6]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57524C] hover:text-[#1C1B19] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            홈으로 돌아가기
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="멍득템 홈으로 이동"
            className="flex items-center cursor-pointer"
          >
            <img
              src="/images/site/logo3.png"
              alt="멍득템"
              referrerPolicy="no-referrer"
              className="h-8 sm:h-9 w-auto object-contain mix-blend-multiply"
            />
          </button>

          <div className="w-24" aria-hidden="true" />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[420px] bg-white border border-[#EAE4DB] p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5 text-center">
            <p className="text-[11px] tracking-[0.14em] uppercase text-[#756F67]">
              Mung Deuktem Member
            </p>
            <h1
              className="text-2xl font-medium text-[#1C1B19]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {mode === 'login' ? '로그인' : '회원가입'}
            </h1>
            <p className="text-xs text-[#57524C]">
              {mode === 'login'
                ? '가입 즉시 지급되는 3,000P와 멤버십 혜택을 이용해 보세요.'
                : '신규 가입 시 즉시 사용 가능한 3,000 포인트가 적립됩니다.'}
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="p-3 bg-[#FDF4F2] border border-[#E7C2B8] text-xs text-[#9A4329] leading-relaxed"
            >
              {errorMessage}
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="p-3 bg-[#F4F6F1] border border-[#CBD6BE] text-xs text-[#3A5226] leading-relaxed"
            >
              {infoMessage}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleNaverLogin}
              disabled={loading}
              className="w-full h-11 bg-[#03C75A] hover:bg-[#02B351] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span className="font-black text-sm leading-none">N</span>
              <span>네이버로 {mode === 'login' ? '로그인' : '시작하기'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleGoogleLogin()}
              disabled={loading}
              className="w-full h-11 bg-white hover:bg-[#FAF9F6] disabled:opacity-60 text-[#1C1B19] border border-[#D4CCC0] text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>Google로 {mode === 'login' ? '로그인' : '시작하기'}</span>
            </button>
          </div>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[#EAE4DB]" />
            <span className="shrink mx-3 text-[11px] text-[#756F67]">또는 이메일로 계속하기</span>
            <div className="flex-grow border-t border-[#EAE4DB]" />
          </div>

                    <form onSubmit={(e) => void handleEmailAuth(e)} className="space-y-3.5" noValidate>
            {mode === 'signup' && (
              <div className="space-y-1">
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-[#3F3B36]"
                >
                  닉네임 (보호자 이름)
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#756F67] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="예: 멍득이네"
                    autoComplete="name"
                    className="w-full h-10 pl-9 pr-3 text-sm bg-[#FAF9F6] border border-[#D4CCC0] focus:border-[#1C1B19] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#3F3B36]"
              >
                이메일
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#756F67] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  autoComplete="email"
                  className="w-full h-10 pl-9 pr-3 text-sm bg-[#FAF9F6] border border-[#D4CCC0] focus:border-[#1C1B19] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[#3F3B36]"
              >
                비밀번호
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#756F67] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? '6자 이상 입력' : '비밀번호 입력'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full h-10 pl-9 pr-3 text-sm bg-[#FAF9F6] border border-[#D4CCC0] focus:border-[#1C1B19] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {mode === 'signup' && (
              <div className="space-y-1">
                <label
                  htmlFor="auth-password-confirm"
                  className="block text-xs font-medium text-[#3F3B36]"
                >
                  비밀번호 확인
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#756F67] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-password-confirm"
                    type="password"
                    value={passwordConfirm}
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                    placeholder="비밀번호 재입력"
                    autoComplete="new-password"
                    className="w-full h-10 pl-9 pr-3 text-sm bg-[#FAF9F6] border border-[#D4CCC0] focus:border-[#1C1B19] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-[#1C1B19] hover:bg-[#33312E] disabled:opacity-60 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              {loading
                ? '처리 중...'
                : mode === 'login'
                  ? '이메일로 로그인'
                  : '가입하고 3,000P 받기'}
            </button>
          </form>

          <div className="pt-2 border-t border-[#F0ECE6] text-center text-xs text-[#57524C]">
            {mode === 'login' ? (
              <>
                아직 회원이 아니신가요?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/signup')}
                  className="font-semibold text-[#9A4329] underline underline-offset-4 cursor-pointer"
                >
                  회원가입
                </button>
              </>
            ) : (
              <>
                이미 계정이 있으신가요?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="font-semibold text-[#9A4329] underline underline-offset-4 cursor-pointer"
                >
                  로그인
                </button>
              </>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-[#E5DFD5] bg-white py-3 px-4 text-center text-[11px] text-[#756F67]">
        Copyright © 2026 mung-deuktem.shop All rights reserved.
      </footer>
    </div>
  );
}
