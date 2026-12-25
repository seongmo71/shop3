import { FormEvent, useEffect, useRef, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { ArrowLeft, Check, ChevronDown, ChevronUp, MailCheck } from 'lucide-react';
import {
  AGE_14_POLICY_NOTE,
  verifyBirthDateAge14,
  writeLocalAge14Confirmed,
} from '../lib/ageUtils';
import {
  buildInternalAuthEmail,
  formatAuthAccountLabel,
  isValidEmail,
  isValidPhone,
  isValidUsername,
  normalizeUsername,
  resolveSignInAuthEmail,
  sanitizePhone,
} from '../lib/authUtils';
import { createGoogleNoncePair, loadGoogleIdentityScript } from '../lib/googleAuth';
import { checkRejoinAllowed, checkUsernameAvailable, ensureMemberAccount } from '../lib/memberService';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface AuthViewProps {
  mode: 'login' | 'signup' | 'reset';
  currentUser: User | null;
  onNavigate: (path: string) => void;
  onRefreshMember: () => Promise<void>;
}

const POST_LOGIN_PATH_KEY = 'mung-shop-post-login-path';
const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '197175936633-re0upfuvfj4vpv4j2mlkjut9sdvri731.apps.googleusercontent.com';
const NAVER_CLIENT_ID = import.meta.env.VITE_NAVER_CLIENT_ID || 'Mx1o1nTVJQwbeYObvHif';

export function startNaverOAuth(postLoginPath?: string): void {
  if (postLoginPath && postLoginPath.startsWith('/') && !postLoginPath.startsWith('//')) {
    try {
      sessionStorage.setItem(POST_LOGIN_PATH_KEY, postLoginPath);
    } catch {
      // ignore storage errors
    }
  }
  const state = crypto.randomUUID();
  sessionStorage.setItem('naver_oauth_state', state);

  const redirectUri = `${window.location.origin}/auth/callback`;
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: NAVER_CLIENT_ID,
    redirect_uri: redirectUri,
    state,
  });

  const naverHost = ['nid', 'naver', 'com'].join('.');
  window.location.href = `https://${naverHost}/oauth2.0/authorize?${params.toString()}`;
}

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

const SERVICE_TERMS_SUMMARY = `제1조 (목적)
본 약관은 멍 득템(이하 "쇼핑몰")이 제공하는 온라인 쇼핑몰 서비스의 이용 조건과 절차, 회원과 쇼핑몰의 권리·의무 및 책임 사항을 규정합니다.

제2조 (회원가입 자격 및 계정 관리)
개인정보 보호법 제22조의2에 따라 만 14세 이상만 일반·소셜 로그인으로 회원가입을 신청할 수 있으며, 타인 정보 도용이나 부정 이용은 금지됩니다.

제3조 (어뷰징·부정 이용 계정 제재)
어뷰징 또는 불법·부정 이용이 확인된 경우, 쇼핑몰은 즉시 해당 계정을 임시 정지하고 이메일을 통한 소명 절차를 진행한 뒤 최종 조치합니다.

제4조 (회원 탈퇴 및 재가입 제한)
진행 중인 주문·취소·반품 건이 모두 완료된 후 탈퇴할 수 있으며, 탈퇴 시 보유 포인트는 소멸됩니다. 탈퇴 후 동일 이메일 또는 소셜 계정으로 90일간 재가입이 제한됩니다. (소셜 로그인 동일 적용)`;

const PRIVACY_TERMS_SUMMARY = `1. 수집 항목 및 만 14세 미만 아동 보호
- 필수: 아이디(또는 소셜 식별자), 이름, 비밀번호(해시 암호화 저장), 이메일, 휴대전화번호
- 만 14세 이상 여부 확인 시 입력한 생년월일은 연령 검증에만 즉시 사용되며 서버에 저장하지 않습니다.

2. 수집 및 이용 목적
- 회원 식별 및 로그인, 만 14세 이상 가입 자격 확인, 주문·결제·배송 안내, 고객 문의 응대, 적립금 및 멤버십 혜택 관리

3. 보유·이용 기간 및 파기
- 회원 탈퇴 시 개인정보는 지체 없이 익명화·소프트 딜리트 처리하며, 전자상거래법에 따른 계약·결제·재화 공급 기록은 5년간 분리 보관 후 파기합니다.
- 부정 재가입 방지를 위해 탈퇴 계정의 해시값(원문 미보관)을 90일간 보관 후 파기합니다.

4. 처리 위탁 및 소셜 로그인
- 원활한 서비스 운영을 위해 Supabase(인증·DB), 토스페이먼츠(결제), Cloudflare(호스팅·보안)에 업무를 위탁하며, Google·네이버 간편 로그인 이용 시에도 동일 기준이 적용됩니다.`;

function formatBlockedDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function hasRecoveryTokenInUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  return hash.includes('type=recovery') || search.includes('type=recovery');
}

export function AuthView({ mode, currentUser, onNavigate, onRefreshMember }: AuthViewProps) {
  const isSignup = mode === 'signup';
  const isReset = mode === 'reset';

  // 로그인 입력 상태
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // 회원가입 약관 동의 상태
  const [agreeAge14, setAgreeAge14] = useState(false);
  const [agreeService, setAgreeService] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [agreeMarketing, setAgreeMarketing] = useState(false);
  const [showServiceTerms, setShowServiceTerms] = useState(false);
  const [showPrivacyTerms, setShowPrivacyTerms] = useState(false);

  // 회원가입 입력 상태
  const [username, setUsername] = useState('');
  const [usernameCheckStatus, setUsernameCheckStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [usernameCheckMessage, setUsernameCheckMessage] = useState('');
  const [name, setName] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [birthMonth, setBirthMonth] = useState('');
  const [birthDay, setBirthDay] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupPasswordConfirm, setSignupPasswordConfirm] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [phone, setPhone] = useState('');

  // 비밀번호 재설정 상태
  const [resetEmail, setResetEmail] = useState('');
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [isRecoveryMode, setIsRecoveryMode] = useState<boolean>(() => hasRecoveryTokenInUrl());
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [resetComplete, setResetComplete] = useState(false);

  // 공통 UI 상태
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [socialError, setSocialError] = useState('');
  const [googleBtnState, setGoogleBtnState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [googleInitKey, setGoogleInitKey] = useState(0);
  const googleButtonRef = useRef<HTMLDivElement | null>(null);
  const callbacksRef = useRef({ onNavigate, onRefreshMember });
  callbacksRef.current = { onNavigate, onRefreshMember };

  useEffect(() => {
    if (!isReset) return;
    if (hasRecoveryTokenInUrl()) {
      setIsRecoveryMode(true);
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
        setMessage('');
        setIsError(false);
      }
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [isReset]);

  const hasFullBirthDate =
    birthYear.trim().length === 4 &&
    birthMonth.trim().length >= 1 &&
    birthDay.trim().length >= 1;
  const liveAgeCheck = hasFullBirthDate
    ? verifyBirthDateAge14(birthYear, birthMonth, birthDay)
    : null;
  const isUnder14Blocked = Boolean(liveAgeCheck && liveAgeCheck.validDate && !liveAgeCheck.isEligible);

  const allAgreed = agreeAge14 && agreeService && agreePrivacy && agreeMarketing;

  const handleToggleAllTerms = (checked: boolean) => {
    setAgreeAge14(checked);
    setAgreeService(checked);
    setAgreePrivacy(checked);
    setAgreeMarketing(checked);
  };

  const handleUsernameChange = (value: string) => {
    setUsername(value);
    if (usernameCheckStatus !== 'idle') {
      setUsernameCheckStatus('idle');
      setUsernameCheckMessage('');
    }
  };

  const handleCheckUsername = async () => {
    const normalized = normalizeUsername(username);
    setUsername(normalized);
    if (!isValidUsername(normalized)) {
      setUsernameCheckStatus('invalid');
      setUsernameCheckMessage('영문 소문자, 숫자, 밑줄(_)만 사용해 4~20자로 입력해 주세요.');
      return;
    }

    setUsernameCheckStatus('checking');
    setUsernameCheckMessage('');
    try {
      const result = await checkUsernameAvailable(normalized);
      if (!result.schemaReady) {
        setUsernameCheckStatus('idle');
        setIsError(true);
        setMessage(
          '아이디 중복 확인 기능이 DB에 아직 적용되지 않았습니다. Supabase SQL Editor에서 최신 스키마 SQL을 실행해 주세요.',
        );
        return;
      }
      if (result.available) {
        setUsernameCheckStatus('available');
        setUsernameCheckMessage('사용 가능한 아이디입니다.');
      } else {
        setUsernameCheckStatus('taken');
        setUsernameCheckMessage('이미 사용 중인 아이디입니다. 다른 아이디를 입력해 주세요.');
      }
    } catch (err) {
      setUsernameCheckStatus('idle');
      setIsError(true);
      setMessage(err instanceof Error ? err.message : '아이디 중복 확인 중 오류가 발생했습니다.');
    }
  };

  useEffect(() => {
    let cancelled = false;
    const container = googleButtonRef.current;
    if (!container) return;

    const setupGoogleButton = async () => {
      if (!GOOGLE_CLIENT_ID) {
        setGoogleBtnState('error');
        return;
      }

      setGoogleBtnState('loading');
      try {
        await loadGoogleIdentityScript();
        if (cancelled) return;

        const { rawNonce, hashedNonce } = await createGoogleNoncePair();
        if (cancelled) return;

        const gsi = window.google?.accounts?.id;
        if (!gsi) {
          throw new Error('Google 로그인 모듈을 초기화하지 못했습니다.');
        }

        gsi.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: hashedNonce,
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: async (response) => {
            if (cancelled) return;
            if (!response?.credential) {
              setSocialError('Google 인증 정보를 받지 못했습니다. 다시 시도해 주세요.');
              setGoogleInitKey((k) => k + 1);
              return;
            }

            setBusy(true);
            setSocialError('');
            setMessage('');
            setIsError(false);

            try {
              const { data, error } = await supabase.auth.signInWithIdToken({
                provider: 'google',
                token: response.credential,
                nonce: rawNonce,
              });

              if (error) {
                const msg = error.message.toLowerCase();
                if (error.code === 'MISSING_ENV') {
                  setSocialError(error.message);
                } else if (
                  msg.includes('provider is not enabled') ||
                  msg.includes('unsupported provider')
                ) {
                  setSocialError(
                    'Google 로그인은 Supabase Dashboard > Authentication > Sign In / Providers에서 Google을 활성화하면 사용할 수 있습니다.',
                  );
                } else if (msg.includes('audience') || msg.includes('client id')) {
                  setSocialError(
                    'Supabase Google 설정의 Client ID가 현재 Google OAuth Client ID와 일치하는지 확인해 주세요.',
                  );
                } else if (msg.includes('nonce')) {
                  setSocialError('보안 검증(nonce)이 만료되었습니다. 버튼을 다시 눌러 주세요.');
                } else {
                  setSocialError(error.message || 'Google 로그인에 실패했습니다.');
                }
                setGoogleInitKey((k) => k + 1);
                return;
              }

              const metaName =
                (data.user?.user_metadata?.full_name as string | undefined)?.trim() ||
                (data.user?.user_metadata?.name as string | undefined)?.trim() ||
                undefined;
              try {
                await ensureMemberAccount(metaName);
              } catch (ensureErr) {
                await supabase.auth.signOut();
                throw ensureErr;
              }
              await callbacksRef.current.onRefreshMember();
              callbacksRef.current.onNavigate(consumePostLoginPath());
            } catch (err) {
              setSocialError(
                err instanceof Error ? err.message : 'Google 로그인 처리 중 오류가 발생했습니다.',
              );
              setGoogleInitKey((k) => k + 1);
            } finally {
              if (!cancelled) setBusy(false);
            }
          },
        });

        container.innerHTML = '';
        const measuredWidth = container.parentElement?.clientWidth || container.clientWidth || 360;
        const safeWidth = Math.min(400, Math.max(240, Math.floor(measuredWidth)));

        gsi.renderButton(container, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width: safeWidth,
          locale: 'ko',
        });

        if (!cancelled) {
          setGoogleBtnState('ready');
        }
      } catch {
        if (!cancelled) {
          setGoogleBtnState('error');
        }
      }
    };

    void setupGoogleButton();

    return () => {
      cancelled = true;
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [googleInitKey, mode]);

  const handleGoogleFallbackClick = () => {
    setSocialError('');
    setGoogleInitKey((k) => k + 1);
  };

  const handleNaverSignIn = () => {
    setSocialError('');
    setMessage('');
    setIsError(false);
    startNaverOAuth();
  };

  const handleLoginSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    setIsError(false);

    const trimmedId = loginId.trim();
    if (!trimmedId || !loginPassword) {
      setIsError(true);
      setMessage('아이디(또는 이메일)와 비밀번호를 입력해 주세요.');
      return;
    }

    const isEmailInput = trimmedId.includes('@');
    if (!isEmailInput && !isValidUsername(trimmedId)) {
      setIsError(true);
      setMessage('아이디는 영문 소문자, 숫자, 밑줄(_) 4~20자 형식으로 입력해 주세요.');
      return;
    }

    setBusy(true);
    try {
      const authEmail = resolveSignInAuthEmail(trimmedId);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: loginPassword,
      });

      if (error) {
        setIsError(true);
        const msg = error.message.toLowerCase();
        if (msg.includes('email not confirmed')) {
          setMessage('이메일 인증이 필요합니다. Supabase 인증 설정 또는 메일함을 확인해 주세요.');
        } else if (msg.includes('invalid login credentials')) {
          setMessage('아이디(또는 이메일)나 비밀번호가 올바르지 않습니다.');
        } else if (error.code === 'MISSING_ENV') {
          setMessage(error.message);
        } else {
          setMessage(error.message || '로그인에 실패했습니다.');
        }
        return;
      }

      if (data.user) {
        try {
          await ensureMemberAccount();
        } catch (ensureErr) {
          await supabase.auth.signOut();
          setIsError(true);
          setMessage(ensureErr instanceof Error ? ensureErr.message : '이용이 제한된 계정입니다.');
          return;
        }
        await onRefreshMember();
        onNavigate(consumePostLoginPath());
      }
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : '로그인 처리 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignupSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    setIsError(false);

    if (!agreeAge14) {
      setIsError(true);
      setMessage('[필수] 만 14세 이상 확인 항목에 동의해 주세요.');
      return;
    }

    const ageCheck = verifyBirthDateAge14(birthYear, birthMonth, birthDay);
    if (!ageCheck.validDate || !ageCheck.isEligible) {
      setIsError(true);
      setMessage(ageCheck.error || '만 14세 이상만 회원가입할 수 있습니다.');
      return;
    }

    if (!agreeService || !agreePrivacy) {
      setIsError(true);
      setMessage('필수 회원약관(이용약관 및 개인정보 수집·이용)에 모두 동의해 주세요.');
      return;
    }

    const normalizedId = normalizeUsername(username);
    if (!isValidUsername(normalizedId)) {
      setIsError(true);
      setMessage('아이디는 영문 소문자, 숫자, 밑줄(_)만 사용해 4~20자로 입력해 주세요.');
      return;
    }

    if (usernameCheckStatus !== 'available') {
      setIsError(true);
      setMessage('아이디 중복 확인을 먼저 완료해 주세요.');
      return;
    }

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setIsError(true);
      setMessage('이름을 2자 이상 입력해 주세요.');
      return;
    }

    if (signupPassword.length < 8) {
      setIsError(true);
      setMessage('비밀번호는 8자 이상 입력해 주세요.');
      return;
    }

    if (signupPassword !== signupPasswordConfirm) {
      setIsError(true);
      setMessage('비밀번호와 비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    const trimmedEmail = contactEmail.trim();
    if (!isValidEmail(trimmedEmail)) {
      setIsError(true);
      setMessage('올바른 연락용 이메일 주소를 입력해 주세요.');
      return;
    }

    const cleanPhone = sanitizePhone(phone);
    if (!isValidPhone(cleanPhone)) {
      setIsError(true);
      setMessage('올바른 휴대전화번호(예: 010-1234-5678)를 입력해 주세요.');
      return;
    }

    setBusy(true);
    try {
      const checkAgain = await checkUsernameAvailable(normalizedId);
      if (checkAgain.schemaReady && !checkAgain.available) {
        setUsernameCheckStatus('taken');
        setUsernameCheckMessage('이미 사용 중인 아이디입니다. 다른 아이디를 입력해 주세요.');
        setIsError(true);
        setMessage('이미 사용 중인 아이디입니다.');
        return;
      }

      const rejoinCheck = await checkRejoinAllowed({
        email: trimmedEmail,
        username: normalizedId,
      });
      if (rejoinCheck.schemaReady && !rejoinCheck.allowed) {
        const formattedDate = formatBlockedDate(rejoinCheck.blockedUntil);
        setIsError(true);
        setMessage(
          `탈퇴 후 90일간 동일 이메일 또는 아이디로 재가입할 수 없습니다.${
            formattedDate ? ` (해제 예정일: ${formattedDate})` : ''
          }`,
        );
        return;
      }

      const internalAuthEmail = buildInternalAuthEmail(normalizedId);
      const { data, error } = await supabase.auth.signUp({
        email: internalAuthEmail,
        password: signupPassword,
        options: {
          data: {
            username: normalizedId,
            full_name: trimmedName,
            name: trimmedName,
            contact_email: trimmedEmail,
            phone: cleanPhone,
            terms_agreed_at: new Date().toISOString(),
            age_14_confirmed_at: new Date().toISOString(),
            marketing_agreed: agreeMarketing,
          },
        },
      });

      if (error) {
        setIsError(true);
        const msg = error.message.toLowerCase();
        if (error.code === 'MISSING_ENV') {
          setMessage(error.message);
        } else if (msg.includes('already registered')) {
          setUsernameCheckStatus('taken');
          setUsernameCheckMessage('이미 사용 중인 아이디입니다.');
          setMessage('이미 가입된 아이디입니다. 다른 아이디를 사용하거나 로그인해 주세요.');
        } else if (msg.includes('database error saving new user')) {
          setMessage(
            'DB 가입 처리 중 오류가 발생했습니다. Supabase SQL Editor에서 최신 supabase/schema.sql을 실행해 주세요.',
          );
        } else {
          setMessage(error.message || '회원가입에 실패했습니다.');
        }
        return;
      }

      if (data.session) {
        writeLocalAge14Confirmed(data.session.user.id);
        await ensureMemberAccount(trimmedName);
        await onRefreshMember();
        onNavigate(consumePostLoginPath());
      } else {
        setIsError(true);
        setMessage(
          '아이디 즉시 가입을 완료하려면 Supabase Dashboard > Authentication > Providers > Email에서 "Confirm email" 옵션을 꺼 주세요.',
        );
      }
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : '회원가입 처리 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetRequestSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    setIsError(false);

    const trimmedEmail = resetEmail.trim().toLowerCase();
    if (!isValidEmail(trimmedEmail)) {
      setIsError(true);
      setMessage('가입하신 이메일 주소를 정확히 입력해 주세요.');
      return;
    }

    setBusy(true);
    try {
      const redirectTo = `${window.location.origin}/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo,
      });

      if (error) {
        if (error.code === 'MISSING_ENV') {
          setIsError(true);
          setMessage(error.message);
          return;
        }
        // 계정 존재 여부를 노출하지 않도록 rate limit 외 일반 오류는 중립 안내로 처리
        if (error.message.toLowerCase().includes('rate limit') || error.status === 429) {
          setIsError(true);
          setMessage('잠시 후 다시 요청해 주세요. 보안을 위해 재설정 메일 발송 횟수가 제한됩니다.');
          return;
        }
      }

      setResetEmailSent(true);
      setIsError(false);
      setMessage(
        '입력하신 이메일 주소가 등록된 경우 비밀번호 재설정 링크를 발송했습니다. 링크는 발송 후 30분간 1회만 사용할 수 있습니다.',
      );
    } catch {
      setResetEmailSent(true);
      setIsError(false);
      setMessage(
        '입력하신 이메일 주소가 등록된 경우 비밀번호 재설정 링크를 발송했습니다. 링크는 발송 후 30분간 1회만 사용할 수 있습니다.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordUpdateSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    setIsError(false);

    if (newPassword.length < 8) {
      setIsError(true);
      setMessage('새 비밀번호는 8자 이상 입력해 주세요.');
      return;
    }

    if (newPassword !== newPasswordConfirm) {
      setIsError(true);
      setMessage('새 비밀번호와 비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        setIsError(true);
        const msg = error.message.toLowerCase();
        if (msg.includes('expired') || msg.includes('invalid') || msg.includes('auth session missing')) {
          setMessage(
            '재설정 링크가 만료되었거나 이미 사용되었습니다. 아래에서 새 재설정 링크를 다시 요청해 주세요.',
          );
          setIsRecoveryMode(false);
        } else {
          setMessage(error.message || '비밀번호 변경에 실패했습니다.');
        }
        return;
      }

      setResetComplete(true);
      setIsError(false);
      setNewPassword('');
      setNewPasswordConfirm('');
      await supabase.auth.signOut();
      setMessage('비밀번호가 성공적으로 변경되었습니다. 새 비밀번호로 다시 로그인해 주세요.');
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : '비밀번호 변경 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const socialLoginBlock = (
    <>
      <div className={`relative ${isSignup ? 'my-5' : 'my-6'}`}>
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-[#EAE4DB]" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-white px-3 text-[#756F67]">또는 소셜 로그인</span>
        </div>
      </div>

      {isSignup && (
        <p className="mb-3 text-[11px] text-[#57524C] bg-[#FAF9F6] border border-[#EAE4DB] px-3 py-2 leading-relaxed">
          Google·네이버 간편 로그인 가입 시에도 <strong>만 14세 이상 확인</strong>이 필수로 진행됩니다.
        </p>
      )}

      <div className="space-y-2.5">
        <div className="w-full">
          <div
            ref={googleButtonRef}
            className={`w-full flex justify-center min-h-[40px] ${
              busy ? 'opacity-50 pointer-events-none' : ''
            } ${googleBtnState === 'ready' ? '' : 'hidden'}`}
          />
          {googleBtnState !== 'ready' && (
            <button
              type="button"
              disabled={busy || googleBtnState === 'loading'}
              onClick={handleGoogleFallbackClick}
              className="w-full py-3 px-4 border border-[#1C1B19] bg-white text-[#1C1B19] text-sm font-medium hover:bg-[#FAF9F6] transition-colors flex items-center justify-center gap-2.5 disabled:opacity-50 cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              {googleBtnState === 'loading'
                ? 'Google 로그인 준비 중...'
                : 'Google 계정으로 계속하기 (다시 시도)'}
            </button>
          )}
        </div>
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

      {socialError && (
        <p
          role="alert"
          className="mt-3 text-xs leading-relaxed p-3 border bg-[#FDF4F2] border-[#E7C2B8] text-[#9A4329]"
        >
          {socialError}
        </p>
      )}
    </>
  );

  const guestBrowseBlock = (
    <div className={`${isSignup ? 'mt-5 pt-4' : 'mt-6 pt-5'} border-t border-[#EAE4DB] text-center`}>
      <button
        type="button"
        onClick={() => onNavigate('/')}
        className="text-xs text-[#756F67] hover:text-[#1C1B19] underline underline-offset-4 cursor-pointer"
      >
        비회원으로 둘러보기
      </button>
    </div>
  );

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#1C1B19] flex flex-col justify-center py-12 px-4 sm:px-6">
      <div className={`${isSignup ? 'max-w-5xl' : 'max-w-md'} w-full mx-auto`}>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm text-[#57524C] hover:text-[#1C1B19] mb-8 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          스토어로 돌아가기
        </button>

        <div className="bg-white border border-[#E5DFD5] p-7 sm:p-10">
          <p className="text-xs tracking-[0.14em] uppercase text-[#756F67] mb-2">
            멍득템 멤버십
          </p>
          <h1
            className="text-3xl font-medium tracking-tight mb-2"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {isReset ? '비밀번호 재설정' : isSignup ? '회원가입' : '로그인'}
          </h1>
          <p className="text-sm text-[#57524C] mb-6 leading-relaxed">
            {isReset
              ? isRecoveryMode
                ? '새 비밀번호(8자 이상)를 설정해 주세요. 변경 완료 후 기존 재설정 링크는 즉시 무효화됩니다.'
                : '가입하신 이메일 주소를 입력하시면 30분간 유효한 1회성 재설정 링크를 보내드립니다.'
              : isSignup
                ? '약관 동의 후 아이디·이름·비밀번호·연락처를 입력해 가입하시면 즉시 3,000P가 적립됩니다.'
                : '가입하신 아이디와 비밀번호로 로그인하세요. 기존 이메일 계정도 함께 이용할 수 있습니다.'}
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
              <div className="flex items-center gap-2 text-xs text-[#2F4B26] min-w-0">
                <MailCheck className="w-4 h-4 shrink-0" />
                <span className="truncate">{formatAuthAccountLabel(currentUser)} 계정으로 로그인됨</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="text-xs font-medium underline underline-offset-4 text-[#1C1B19] shrink-0 cursor-pointer"
              >
                홈으로
              </button>
            </div>
          )}

          {!isReset && (
            <div className="grid grid-cols-2 border-b border-[#EAE4DB] mb-6">
              <button
                type="button"
                onClick={() => {
                  setMessage('');
                  setIsError(false);
                  onNavigate('/login');
                }}
                className={`py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                  !isSignup
                    ? 'border-[#1C1B19] text-[#1C1B19]'
                    : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
                }`}
              >
                아이디 로그인
              </button>
              <button
                type="button"
                onClick={() => {
                  setMessage('');
                  setIsError(false);
                  onNavigate('/signup');
                }}
                className={`py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                  isSignup
                    ? 'border-[#1C1B19] text-[#1C1B19]'
                    : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
                }`}
              >
                회원가입
              </button>
            </div>
          )}

          {isReset ? (
            resetComplete ? (
              <div className="space-y-4">
                <p
                  role="status"
                  className="text-xs leading-relaxed p-4 border bg-[#F5F7F2] border-[#D4DEC9] text-[#2F4B26]"
                >
                  {message || '비밀번호가 성공적으로 변경되었습니다.'}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="w-full py-3 px-4 bg-[#9A4329] text-white text-sm font-medium hover:bg-[#823620] transition-colors cursor-pointer"
                >
                  로그인 화면으로 이동
                </button>
              </div>
            ) : isRecoveryMode ? (
              <form onSubmit={handlePasswordUpdateSubmit} className="space-y-4">
                <div>
                  <label htmlFor="reset-new-password" className="block text-xs font-medium text-[#57524C] mb-1.5">
                    새 비밀번호
                  </label>
                  <input
                    id="reset-new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="8자 이상 입력"
                    className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="reset-new-password-confirm" className="block text-xs font-medium text-[#57524C] mb-1.5">
                    새 비밀번호 확인
                  </label>
                  <input
                    id="reset-new-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={newPasswordConfirm}
                    onChange={(e) => setNewPasswordConfirm(e.target.value)}
                    placeholder="새 비밀번호 재입력"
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
                  {busy ? '변경 중...' : '새 비밀번호 저장'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetRequestSubmit} className="space-y-4">
                <div>
                  <label htmlFor="reset-email" className="block text-xs font-medium text-[#57524C] mb-1.5">
                    가입 이메일 주소
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    autoComplete="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                  />
                </div>

                <div className="border border-[#EAE4DB] bg-[#FAF9F6] p-3 text-[11px] text-[#57524C] leading-relaxed space-y-1">
                  <p>• 재설정 링크 유효시간은 <strong>30분</strong>이며, <strong>1회 사용</strong> 또는 재발급 시 이전 링크는 자동 무효화됩니다.</p>
                  <p>• Google·네이버 간편 로그인 계정은 해당 서비스에서 비밀번호를 관리합니다.</p>
                  <p>• 아이디 전용 가입 계정은 고객센터(support@mung-deuktem.co.kr)로 문의해 주세요.</p>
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
                  {busy ? '발송 중...' : resetEmailSent ? '재설정 링크 다시 보내기' : '재설정 링크 보내기'}
                </button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMessage('');
                      setIsError(false);
                      onNavigate('/login');
                    }}
                    className="text-xs text-[#756F67] hover:text-[#1C1B19] underline underline-offset-4 cursor-pointer"
                  >
                    로그인으로 돌아가기
                  </button>
                </div>
              </form>
            )
          ) : isSignup ? (
            <form onSubmit={handleSignupSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-8 items-stretch">
              {/* 좌측: 1. 회원약관 동의 */}
              <div className="lg:col-span-5 flex flex-col h-full gap-3">
                <p className="text-xs font-semibold tracking-[0.08em] uppercase text-[#756F67]">
                  01. 약관 동의
                </p>
                <div className="flex-1 border border-[#EAE4DB] bg-[#FAF9F6] p-4 sm:p-5 flex flex-col gap-3.5">
                  <label className="flex items-center gap-2.5 text-sm font-semibold text-[#1C1B19] pb-2.5 border-b border-[#EAE4DB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allAgreed}
                      onChange={(e) => handleToggleAllTerms(e.target.checked)}
                      className="w-4 h-4 accent-[#9A4329]"
                    />
                    <span>회원약관 전체 동의</span>
                  </label>

                  <div className="space-y-2.5 text-xs">
                    <label className="flex items-start gap-2 text-[#1C1B19] bg-white border border-[#E5DFD5] p-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={agreeAge14}
                        onChange={(e) => setAgreeAge14(e.target.checked)}
                        className="w-3.5 h-3.5 mt-0.5 accent-[#9A4329] shrink-0"
                      />
                      <span className="leading-relaxed">
                        <strong className="text-[#9A4329]">[필수]</strong> 만 14세 이상입니다.{' '}
                        <span className="text-[#756F67] block text-[11px]">
                          개인정보 보호법 제22조의2에 따라 만 14세 미만 아동은 회원가입이 제한됩니다.
                        </span>
                      </span>
                    </label>
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-[#3F3B36] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={agreeService}
                            onChange={(e) => setAgreeService(e.target.checked)}
                            className="w-3.5 h-3.5 accent-[#9A4329]"
                          />
                          <span>
                            <strong className="text-[#9A4329]">[필수]</strong> 이용약관 동의
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowServiceTerms((prev) => !prev)}
                          className="text-[11px] text-[#756F67] hover:text-[#1C1B19] inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          보기 {showServiceTerms ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      </div>
                      {showServiceTerms && (
                        <div className="mt-2 p-3 bg-white border border-[#EAE4DB] text-[11px] text-[#57524C] leading-relaxed whitespace-pre-line max-h-52 overflow-y-auto">
                          {SERVICE_TERMS_SUMMARY}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-[#3F3B36] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={agreePrivacy}
                            onChange={(e) => setAgreePrivacy(e.target.checked)}
                            className="w-3.5 h-3.5 accent-[#9A4329]"
                          />
                          <span>
                            <strong className="text-[#9A4329]">[필수]</strong> 개인정보 수집·이용 동의
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowPrivacyTerms((prev) => !prev)}
                          className="text-[11px] text-[#756F67] hover:text-[#1C1B19] inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          보기 {showPrivacyTerms ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      </div>
                      {showPrivacyTerms && (
                        <div className="mt-2 p-3 bg-white border border-[#EAE4DB] text-[11px] text-[#57524C] leading-relaxed whitespace-pre-line max-h-52 overflow-y-auto">
                          {PRIVACY_TERMS_SUMMARY}
                        </div>
                      )}
                    </div>

                    <label className="flex items-center gap-2 text-[#57524C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={agreeMarketing}
                        onChange={(e) => setAgreeMarketing(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#9A4329]"
                      />
                      <span>[선택] 혜택·이벤트 안내 수신 동의</span>
                    </label>
                  </div>
                </div>

                <div className="mt-auto">
                  {socialLoginBlock}
                  {guestBrowseBlock}
                </div>
              </div>

              {/* 우측: 2. 회원 정보 입력 */}
              <div className="lg:col-span-7 flex flex-col h-full gap-5 lg:border-l lg:border-[#EAE4DB] lg:pl-8">
                <p className="text-xs font-semibold tracking-[0.08em] uppercase text-[#756F67]">
                  02. 회원 정보 입력
                </p>

              {/* 2. 아이디 */}
              <div className="space-y-1.5">
                <label htmlFor="signup-username" className="block text-xs font-medium text-[#57524C]">
                  아이디 <span className="text-[#9A4329]">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="signup-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => handleUsernameChange(e.target.value)}
                    placeholder="영문 소문자·숫자·밑줄 4~20자"
                    className="flex-1 px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                  />
                  <button
                    type="button"
                    disabled={usernameCheckStatus === 'checking'}
                    onClick={() => void handleCheckUsername()}
                    className="px-3.5 py-2.5 border border-[#1C1B19] bg-white text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {usernameCheckStatus === 'checking' ? '확인 중...' : '중복 확인'}
                  </button>
                </div>
                {usernameCheckMessage && (
                  <p
                    className={`text-[11px] flex items-center gap-1 ${
                      usernameCheckStatus === 'available' ? 'text-[#245C3E]' : 'text-[#9A4329]'
                    }`}
                  >
                    {usernameCheckStatus === 'available' && <Check className="w-3.5 h-3.5" />}
                    {usernameCheckMessage}
                  </p>
                )}
              </div>

              {/* 3. 이름 */}
              <div className="space-y-1.5">
                <label htmlFor="signup-name" className="block text-xs font-medium text-[#57524C]">
                  이름 <span className="text-[#9A4329]">*</span>
                </label>
                <input
                  id="signup-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="보호자 성함"
                  className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                />
              </div>

              {/* 3-1. 생년월일 (만 14세 이상 확인용 · DB 미저장) */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#57524C]">
                  생년월일 (만 14세 이상 확인) <span className="text-[#9A4329]">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    id="signup-birth-year"
                    name="birth-year"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={birthYear}
                    onChange={(e) => setBirthYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="출생 연도 (YYYY)"
                    aria-label="출생 연도 4자리"
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors tabular-nums"
                  />
                  <input
                    id="signup-birth-month"
                    name="birth-month"
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    value={birthMonth}
                    onChange={(e) => setBirthMonth(e.target.value.replace(/\D/g, '').slice(0, 2))}
                    placeholder="월 (MM)"
                    aria-label="출생 월"
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors tabular-nums"
                  />
                  <input
                    id="signup-birth-day"
                    name="birth-day"
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    value={birthDay}
                    onChange={(e) => setBirthDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
                    placeholder="일 (DD)"
                    aria-label="출생 일"
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors tabular-nums"
                  />
                </div>
                <p className="text-[11px] text-[#756F67] leading-relaxed">{AGE_14_POLICY_NOTE}</p>
                {isUnder14Blocked && (
                  <p
                    role="alert"
                    className="text-[11px] leading-relaxed p-2.5 border bg-[#FDF4F2] border-[#E7C2B8] text-[#9A4329]"
                  >
                    {liveAgeCheck?.error}
                  </p>
                )}
              </div>

              {/* 4. 비밀번호 & 확인 */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="signup-password" className="block text-xs font-medium text-[#57524C]">
                    비밀번호 <span className="text-[#9A4329]">*</span>
                  </label>
                  <input
                    id="signup-password"
                    name="new-password"
                    type="password"
                    autoComplete="new-password"
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                    placeholder="8자 이상 입력"
                    className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="signup-password-confirm"
                    className="block text-xs font-medium text-[#57524C]"
                  >
                    비밀번호 확인 <span className="text-[#9A4329]">*</span>
                  </label>
                  <input
                    id="signup-password-confirm"
                    name="password-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={signupPasswordConfirm}
                    onChange={(e) => setSignupPasswordConfirm(e.target.value)}
                    placeholder="비밀번호 재입력"
                    className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                  />
                </div>
              </div>

              {/* 5. 연락처 (이메일, 전화번호) */}
              <div className="pt-1 border-t border-[#EAE4DB] space-y-3">
                <p className="text-xs font-semibold text-[#1C1B19] pt-2">연락처 정보</p>
                <div className="space-y-1.5">
                  <label htmlFor="signup-email" className="block text-xs font-medium text-[#57524C]">
                    이메일 <span className="text-[#9A4329]">*</span>
                  </label>
                  <input
                    id="signup-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="signup-phone" className="block text-xs font-medium text-[#57524C]">
                    전화번호 <span className="text-[#9A4329]">*</span>
                  </label>
                  <input
                    id="signup-phone"
                    name="tel"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="010-1234-5678"
                    className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors tabular-nums"
                  />
                </div>
              </div>

              <div className="mt-auto space-y-3 pt-1">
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
                  disabled={busy || isUnder14Blocked}
                  className="w-full py-3 px-4 bg-[#9A4329] text-white text-sm font-medium hover:bg-[#823620] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {busy ? '가입 처리 중...' : '회원가입 완료'}
                </button>
              </div>
              </div>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-id" className="block text-xs font-medium text-[#57524C] mb-1.5">
                  아이디 (또는 기존 이메일)
                </label>
                <input
                  id="login-id"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="예: hong_dog 또는 name@example.com"
                  className="w-full px-3.5 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none transition-colors"
                />
              </div>
              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-[#57524C] mb-1.5"
                >
                  비밀번호
                </label>
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="비밀번호 입력"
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
                {busy ? '로그인 중...' : '로그인'}
              </button>

              <div className="text-right">
                <button
                  type="button"
                  onClick={() => {
                    setMessage('');
                    setIsError(false);
                    onNavigate('/reset-password');
                  }}
                  className="text-xs text-[#756F67] hover:text-[#1C1B19] underline underline-offset-4 cursor-pointer"
                >
                  비밀번호를 잊으셨나요?
                </button>
              </div>
            </form>
          )}

          {!isReset && !isSignup && socialLoginBlock}

          {!isSignup && guestBrowseBlock}
        </div>
      </div>
    </main>
  );
}
