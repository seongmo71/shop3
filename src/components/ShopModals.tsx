import { FormEvent, useEffect, useRef, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { ChevronDown, ChevronUp, Minus, Plus, Search, X } from 'lucide-react';
import { tierMetadata, WON_PER_POINT } from '../data/catalog';
import { formatAuthAccountLabel, isInternalAuthEmail, isValidEmail } from '../lib/authUtils';
import {
  countActiveOrdersBlockingWithdrawal,
  fetchOrderItems,
  updateMemberContactEmail,
} from '../lib/memberService';
import { isTossPaymentsConfigured } from '../lib/paymentService';
import {
  formatDaumPostcodeAddress,
  getPostcodeConstructor,
  loadDaumPostcodeScript,
} from '../lib/postcodeService';
import {
  DELAY_INTEREST_RATE_PERCENT,
  getRefundDeadlineInfo,
  ORDER_STATUS_DISPLAY,
  PENDING_ORDER_EXPIRE_HOURS,
  REFUND_DEADLINE_BUSINESS_DAYS,
  WITHDRAWAL_PERIOD_DAYS,
} from '../lib/refundPolicy';
import { supabase } from '../lib/supabase';
import {
  CartItem,
  OrderItemRecord,
  OrderReceipt,
  OrderRecord,
  PointsHistoryEntry,
  ShippingForm,
  UserPrivateContact,
  UserProfile,
} from '../types';
import { TossPaymentWidget, type TossWidgetController } from './TossPaymentWidget';

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export function BenefitModal({
  open,
  onClose,
  onOpenMemberModal,
}: {
  open: boolean;
  onClose: () => void;
  onOpenMemberModal: () => void;
}) {
  const [couponNotice, setCouponNotice] = useState('');

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="benefit-modal-title">
      <button type="button" onClick={onClose} aria-label="혜택 팝업 닫기" className="fixed inset-0 bg-black/45 cursor-pointer" />
      <div className="relative z-10 w-full max-w-lg bg-white border border-[#E5DFD5] p-6 sm:p-8 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EAE4DB]">
          <div>
            <h2 id="benefit-modal-title" className="text-lg font-semibold text-[#1C1B19]">
              멍득템 회원 등급 &amp; 혜택
            </h2>
            <p className="text-xs text-[#756F67] mt-1">가입 즉시 3,000P 적립 및 첫 결제 5% 적립</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-2 text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="py-5 space-y-5">
          <div className="bg-[#FAF9F6] border border-[#EAE4DB] p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-[11px] tracking-[0.12em] uppercase text-[#9A4329]">New Member Welcome</p>
              <p className="text-base font-semibold mt-1">첫 결제 구매금액 5% 적립</p>
              <p className="text-xs text-[#57524C] mt-0.5">주문 시 포인트 1P = {WON_PER_POINT}원으로 즉시 사용</p>
              {couponNotice && <p className="text-xs text-[#9A4329] mt-2">{couponNotice}</p>}
            </div>
            <button
              type="button"
              onClick={() => setCouponNotice('회원가입 즉시 3,000P 및 첫 결제 5% 적립이 자동 적용됩니다.')}
              className="px-3.5 py-2 bg-[#1C1B19] text-white text-xs font-medium whitespace-nowrap shrink-0 hover:bg-[#33312E] cursor-pointer"
            >
              혜택 확인
            </button>
          </div>

          <div>
            <h3 className="text-xs tracking-[0.1em] uppercase text-[#756F67] mb-3">멤버십 등급 체계</h3>
            <div className="space-y-2.5">
              {(['pooch_club', 'gold_dog', 'vip'] as const).map((key) => {
                const info = tierMetadata[key];
                return (
                  <div key={key} className="border border-[#EAE4DB] p-3.5">
                    <div className="flex items-center justify-between text-sm font-medium">
                      <span>{info.label}</span>
                      <span className="text-xs text-[#756F67]">{info.badge}</span>
                    </div>
                    <p className="text-xs text-[#57524C] mt-1">{info.perk}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-[#EAE4DB] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onOpenMemberModal}
            className="px-4 py-2.5 border border-[#D4CCC0] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
          >
            내 적립금·주문 확인
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 bg-[#9A4329] text-white text-xs font-medium hover:bg-[#823620] cursor-pointer"
          >
            확인 완료
          </button>
        </div>
      </div>
    </div>
  );
}

export function MemberModal({
  open,
  initialTab,
  onClose,
  authUser,
  profile,
  contact,
  pointsHistory,
  orders,
  ordersTotalCount,
  schemaReady,
  onRefreshMember,
  onLoadMoreOrders,
  onFetchOrderItems,
  onUpdateName,
  onUpdatePhone,
  onCancelOrder,
  onRequestOrderAction,
  onLogout,
  onWithdrawAccount,
  onGoLogin,
}: {
  open: boolean;
  initialTab?: 'points' | 'orders' | 'account';
  onClose: () => void;
  authUser: User | null;
  profile: UserProfile | null;
  contact: UserPrivateContact | null;
  pointsHistory: PointsHistoryEntry[];
  orders: OrderRecord[];
  ordersTotalCount?: number;
  schemaReady: boolean;
  onRefreshMember: () => Promise<void>;
  onLoadMoreOrders?: (offset: number, limit?: number) => Promise<void>;
  onFetchOrderItems?: (orderId: string) => Promise<OrderItemRecord[]>;
  onUpdateName: (name: string) => Promise<void>;
  onUpdatePhone?: (phone: string) => Promise<void>;
  onCancelOrder: (orderId: string) => Promise<void>;
  onRequestOrderAction?: (
    orderId: string,
    action: 'cancel_request' | 'return_request',
    reason: string,
  ) => Promise<void>;
  onLogout: () => Promise<void>;
  onWithdrawAccount?: (reason: string) => Promise<void>;
  onGoLogin: () => void;
}) {
  const ORDER_PAGE_SIZE = 5;
  const [tab, setTab] = useState<'points' | 'orders' | 'account'>(initialTab || 'points');
  const [nameInput, setNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameMsg, setNameMsg] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneMsg, setPhoneMsg] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [orderItemsMap, setOrderItemsMap] = useState<Record<string, OrderItemRecord[]>>({});
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [requestFormState, setRequestFormState] = useState<{
    orderId: string;
    action: 'cancel_request' | 'return_request';
    reason: string;
  } | null>(null);
  const [submittingRequestId, setSubmittingRequestId] = useState<string | null>(null);
  const [orderActionError, setOrderActionError] = useState<{ orderId: string; message: string } | null>(null);
  const [recheckingSchema, setRecheckingSchema] = useState(false);
  const [visibleOrderCount, setVisibleOrderCount] = useState(ORDER_PAGE_SIZE);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);

  // 이메일·비밀번호 변경 (현재 비밀번호 재인증)
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const [emailMsg, setEmailMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [newPasswordConfirmInput, setNewPasswordConfirmInput] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ text: string; isError: boolean } | null>(null);

  // 회원 탈퇴
  const [showWithdrawForm, setShowWithdrawForm] = useState(false);
  const [withdrawAgreed, setWithdrawAgreed] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');

  useEffect(() => {
    if (profile) {
      setNameInput(profile.displayName);
    }
  }, [profile]);

  useEffect(() => {
    const metaPhone = typeof authUser?.user_metadata?.phone === 'string' ? authUser.user_metadata.phone : '';
    setPhoneInput(contact?.phone || metaPhone || '');
  }, [contact?.phone, authUser?.user_metadata?.phone]);

  useEffect(() => {
    if (open) {
      setVisibleOrderCount(ORDER_PAGE_SIZE);
      setExpandedOrderId(null);
      setRequestFormState(null);
      setOrderActionError(null);
      setShowEmailForm(false);
      setNewEmailInput('');
      setEmailCurrentPassword('');
      setEmailMsg(null);
      setShowPasswordForm(false);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setNewPasswordConfirmInput('');
      setPasswordMsg(null);
      setShowWithdrawForm(false);
      setWithdrawAgreed(false);
      setWithdrawReason('');
      setWithdrawError('');
      if (initialTab) {
        setTab(initialTab);
      }
    }
  }, [open, authUser?.id, initialTab]);

  if (!open) return null;

  const isMemberReady = Boolean(authUser && schemaReady && profile);
  const totalOrderCount = Math.max(orders.length, ordersTotalCount ?? orders.length);
  const visibleOrders = orders.slice(0, visibleOrderCount);
  const remainingOrderCount = Math.max(0, totalOrderCount - visibleOrders.length);

  const handleLoadMoreOrders = async () => {
    const nextCount = visibleOrderCount + ORDER_PAGE_SIZE;
    if (nextCount > orders.length && orders.length < totalOrderCount && onLoadMoreOrders) {
      setLoadingMoreOrders(true);
      try {
        await onLoadMoreOrders(orders.length, ORDER_PAGE_SIZE);
        setVisibleOrderCount(nextCount);
      } catch (error) {
        console.error(error);
      } finally {
        setLoadingMoreOrders(false);
      }
      return;
    }
    setVisibleOrderCount(nextCount);
  };

  const handleToggleOrderItems = async (orderId: string) => {
    if (expandedOrderId === orderId) {
      setExpandedOrderId(null);
      return;
    }
    setExpandedOrderId(orderId);
    if (authUser && !orderItemsMap[orderId]) {
      const items = onFetchOrderItems
        ? await onFetchOrderItems(orderId)
        : await fetchOrderItems(orderId);
      setOrderItemsMap((prev) => ({ ...prev, [orderId]: items }));
    }
  };

  const handleSaveName = async (event: FormEvent) => {
    event.preventDefault();
    setSavingName(true);
    setNameMsg('');
    try {
      await onUpdateName(nameInput);
      setNameMsg('회원 이름이 업데이트되었습니다.');
    } catch (error) {
      setNameMsg(error instanceof Error ? error.message : '이름 변경에 실패했습니다.');
    } finally {
      setSavingName(false);
    }
  };

  const handleSavePhone = async (event: FormEvent) => {
    event.preventDefault();
    if (!onUpdatePhone) return;
    setSavingPhone(true);
    setPhoneMsg('');
    try {
      await onUpdatePhone(phoneInput);
      setPhoneMsg('휴대전화번호가 저장되었습니다.');
    } catch (error) {
      setPhoneMsg(error instanceof Error ? error.message : '휴대전화번호 저장에 실패했습니다.');
    } finally {
      setSavingPhone(false);
    }
  };

  const isNaverAccount = authUser?.user_metadata?.login_provider === 'naver';
  const isGoogleAccount = authUser?.app_metadata?.provider === 'google';
  const isSocialAccount = isNaverAccount || isGoogleAccount;
  const isSyntheticEmailAccount = Boolean(authUser?.email && isInternalAuthEmail(authUser.email));
  const activeBlockingOrderCount = countActiveOrdersBlockingWithdrawal(orders);
  const currentDisplayEmail =
    contact?.email && !isInternalAuthEmail(contact.email)
      ? contact.email
      : authUser?.email && !isInternalAuthEmail(authUser.email)
        ? authUser.email
        : typeof authUser?.user_metadata?.contact_email === 'string'
          ? authUser.user_metadata.contact_email
          : '';

  const verifyCurrentPassword = async (password: string): Promise<void> => {
    if (!authUser?.email) {
      throw new Error('현재 계정의 로그인 정보를 확인할 수 없습니다.');
    }
    if (!password) {
      throw new Error('본인 확인을 위해 현재 비밀번호를 입력해 주세요.');
    }
    const { error } = await supabase.auth.signInWithPassword({
      email: authUser.email,
      password,
    });
    if (error) {
      throw new Error('현재 비밀번호가 일치하지 않습니다.');
    }
  };

  const handleSaveEmail = async (event: FormEvent) => {
    event.preventDefault();
    setEmailMsg(null);
    const cleaned = newEmailInput.trim().toLowerCase();
    if (!isValidEmail(cleaned)) {
      setEmailMsg({ text: '올바른 새 이메일 주소를 입력해 주세요.', isError: true });
      return;
    }
    if (isInternalAuthEmail(cleaned)) {
      setEmailMsg({ text: '사용할 수 없는 이메일 도메인입니다.', isError: true });
      return;
    }
    if (cleaned === currentDisplayEmail.trim().toLowerCase()) {
      setEmailMsg({ text: '현재 등록된 이메일 주소와 동일합니다.', isError: true });
      return;
    }

    setSavingEmail(true);
    try {
      await verifyCurrentPassword(emailCurrentPassword);

      if (isSyntheticEmailAccount) {
        await updateMemberContactEmail(cleaned);
        await supabase.auth.updateUser({
          data: { contact_email: cleaned },
        });
        await onRefreshMember();
        setEmailMsg({
          text: '연락용 이메일 주소가 변경되었습니다.',
          isError: false,
        });
      } else {
        const { error } = await supabase.auth.updateUser({ email: cleaned });
        if (error) {
          throw new Error(error.message || '이메일 변경 요청에 실패했습니다.');
        }
        setEmailMsg({
          text: '새 이메일 주소로 확인 메일을 발송했습니다. 메일의 확인 링크를 누르면 변경이 완료됩니다.',
          isError: false,
        });
      }
      setNewEmailInput('');
      setEmailCurrentPassword('');
    } catch (error) {
      setEmailMsg({
        text: error instanceof Error ? error.message : '이메일 변경에 실패했습니다.',
        isError: true,
      });
    } finally {
      setSavingEmail(false);
    }
  };

  const handleSavePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordMsg(null);
    if (newPasswordInput.length < 8) {
      setPasswordMsg({ text: '새 비밀번호는 8자 이상 입력해 주세요.', isError: true });
      return;
    }
    if (newPasswordInput !== newPasswordConfirmInput) {
      setPasswordMsg({ text: '새 비밀번호와 확인 입력이 일치하지 않습니다.', isError: true });
      return;
    }
    if (newPasswordInput === currentPasswordInput) {
      setPasswordMsg({ text: '현재 비밀번호와 다른 새 비밀번호를 입력해 주세요.', isError: true });
      return;
    }

    setSavingPassword(true);
    try {
      await verifyCurrentPassword(currentPasswordInput);
      const { error } = await supabase.auth.updateUser({
        password: newPasswordInput,
      });
      if (error) {
        throw new Error(error.message || '비밀번호 변경에 실패했습니다.');
      }
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setNewPasswordConfirmInput('');
      setPasswordMsg({
        text: '비밀번호가 안전하게 변경되었습니다.',
        isError: false,
      });
    } catch (error) {
      setPasswordMsg({
        text: error instanceof Error ? error.message : '비밀번호 변경에 실패했습니다.',
        isError: true,
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleWithdrawSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setWithdrawError('');
    if (!onWithdrawAccount) return;
    if (activeBlockingOrderCount > 0) {
      setWithdrawError(
        `진행 중인 주문 또는 취소·반품 건(${activeBlockingOrderCount}건)이 있어 탈퇴할 수 없습니다. 모든 처리가 완료된 후 다시 시도해 주세요.`,
      );
      return;
    }
    if (!withdrawAgreed) {
      setWithdrawError('탈퇴 안내 및 90일 재가입 제한 정책 확인에 체크해 주세요.');
      return;
    }

    setWithdrawing(true);
    try {
      await onWithdrawAccount(withdrawReason);
    } catch (error) {
      setWithdrawError(error instanceof Error ? error.message : '회원 탈퇴 처리 중 오류가 발생했습니다.');
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="member-modal-title">
      <button type="button" onClick={onClose} aria-label="회원 창 닫기" className="fixed inset-0 bg-black/45 cursor-pointer" />
      <div
        className={`relative z-10 w-full max-w-xl bg-white border border-[#E5DFD5] p-6 sm:p-8 flex flex-col ${
          isMemberReady ? 'h-[620px] max-h-[88vh] overflow-hidden' : 'max-h-[90vh] overflow-y-auto'
        }`}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EAE4DB] shrink-0">
          <div>
            <h2 id="member-modal-title" className="text-lg font-semibold text-[#1C1B19]">
              {profile
                ? `${profile.displayName}님의 멤버십`
                : authUser
                  ? `${
                      (authUser.user_metadata?.full_name as string | undefined) ||
                      (authUser.user_metadata?.name as string | undefined) ||
                      formatAuthAccountLabel(authUser)
                    }님의 계정`
                  : '회원 계정 및 포인트'}
            </h2>
            <p className="text-xs text-[#756F67] mt-1">
              {profile
                ? `${tierMetadata[profile.tier].label}${profile.username ? ` · 아이디 ${profile.username}` : ''} · 1P = ${WON_PER_POINT}원으로 결제 시 사용 가능`
                : authUser
                  ? `${formatAuthAccountLabel(authUser)} 로그인됨 · Supabase 테이블 생성 후 3,000P가 표시됩니다.`
                  : '로그인 후 포인트 적립 및 주문 내역을 확인할 수 있습니다.'}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="닫기" className="p-2 text-[#57524C] hover:text-[#1C1B19] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {!authUser ? (
          <div className="py-8 text-center space-y-4">
            <p className="text-sm text-[#57524C]">
              회원가입 시 3,000P가 즉시 적립되며 주문 내역이 Supabase DB에 안전하게 저장됩니다.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoLogin();
              }}
              className="px-6 py-3 bg-[#1C1B19] text-white text-sm font-medium hover:bg-[#33312E] cursor-pointer"
            >
              로그인 / 회원가입하기
            </button>
          </div>
        ) : !schemaReady || !profile ? (
          <div className="py-6 space-y-4">
            <div className="border border-[#E5DFD5] bg-[#FAF9F6] p-4 text-xs text-[#1C1B19] leading-relaxed space-y-2">
              <p className="font-semibold text-[#9A4329]">Supabase 데이터베이스 테이블 생성이 필요합니다</p>
              <p className="text-[#57524C]">
                현재 Supabase 인증 로그인은 완료되었지만, 연결된 Supabase 프로젝트에 회원·포인트·주문 테이블(
                <code>member_profiles</code> 등)이 아직 생성되지 않았습니다.
              </p>
              <p className="text-[#57524C]">
                Supabase Dashboard &gt; <strong>SQL Editor</strong>에서 <code>supabase/schema.sql</code>을 실행한 뒤 아래
                버튼을 누르면 이름과 3,000P가 바로 반영됩니다.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={recheckingSchema}
                onClick={async () => {
                  setRecheckingSchema(true);
                  try {
                    await onRefreshMember();
                  } finally {
                    setRecheckingSchema(false);
                  }
                }}
                className="px-4 py-2 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] disabled:opacity-50 cursor-pointer"
              >
                {recheckingSchema ? '확인 중...' : '연동 다시 확인'}
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="px-4 py-2 border border-[#D4CCC0] text-xs font-medium text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
              >
                로그아웃
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Pinned Tab Navigation */}
            <div className="flex items-center border-b border-[#EAE4DB] shrink-0 overflow-x-auto">
              {(
                [
                  { id: 'points', label: '적립금 내역' },
                  { id: 'orders', label: `주문 내역 (${totalOrderCount})` },
                  { id: 'account', label: '회원 정보' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`py-2.5 px-2.5 sm:px-4 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === item.id ? 'border-[#1C1B19] text-[#1C1B19]' : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={onLogout}
                className="ml-auto py-2.5 px-2.5 sm:px-4 text-xs sm:text-sm font-medium border-b-2 border-transparent text-[#9A4329] hover:text-[#732F1C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                로그아웃
              </button>
            </div>

            {/* Scrollable Tab Body (Fixed height across all tabs) */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            {/* Points Tab */}
            {tab === 'points' && (
              <div className="py-4 space-y-4">
                <div>
                  <p className="text-sm text-[#57524C]">사용 가능 포인트</p>
                  <p className="text-2xl font-semibold tabular-nums text-[#1C1B19]">{profile.points.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-sm text-[#57524C]">누적 결제 금액</p>
                  <p className="text-lg font-medium text-[#1C1B19]">{profile.totalSpent.toLocaleString()}원</p>
                </div>
                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-2">최근 적립 및 사용 내역</p>
                  {pointsHistory.length === 0 ? (
                    <p className="text-xs text-[#57524C]/60">포인트 내역이 없습니다.</p>
                  ) : (
                    <ul className="space-y-2">
                      {pointsHistory.map((entry) => (
                        <li key={entry.id} className="flex items-center justify-between text-xs">
                          <span>{entry.label}</span>
                          <span>{formatDate(entry.createdAtMs)}</span>
                          <span
                            className={`font-semibold tabular-nums whitespace-nowrap ${
                              entry.amount > 0 ? 'text-[#2F4B26]' : 'text-[#9A4329]'
            }`}
                          >
                            {entry.amount > 0 ? '+' : ''}
                            {entry.amount.toLocaleString()}P
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {/* Orders Tab */}
            {tab === 'orders' && (
              <div className="py-4 space-y-4">
                {orders.length === 0 ? (
                  <p className="text-xs text-[#57524C]/60 text-center py-8">아직 주문 내역이 없습니다.</p>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-xs text-[#756F67] tabular-nums">
                      <span>최신순으로 {ORDER_PAGE_SIZE}건씩 표시</span>
                      <span>
                        {visibleOrders.length} / {totalOrderCount}건
                      </span>
                    </div>
                    <ul className="space-y-3">
                    {visibleOrders.map((order) => {
                      const isExpanded = expandedOrderId === order.id;
                      const items = orderItemsMap[order.id] || [];
                      const refundedAmount = Math.max(0, order.refundedAmount ?? 0);
                      const remainingRefundable = Math.max(0, order.totalAmount - refundedAmount);
                      const isPartiallyRefunded =
                        refundedAmount > 0 && refundedAmount < order.totalAmount;
                      const isRequestOpen = requestFormState?.orderId === order.id;
                      const isPendingRefund =
                        order.status === 'cancel_requested' || order.status === 'return_requested';
                      const deadlineInfo = isPendingRefund
                        ? getRefundDeadlineInfo(order.requestedAtMs ?? order.updatedAtMs)
                        : null;
                      const statusMeta =
                        order.status === 'cancelled'
                          ? { label: ORDER_STATUS_DISPLAY.cancelled, className: 'text-[#756F67]' }
                          : order.status === 'preparing'
                            ? { label: ORDER_STATUS_DISPLAY.preparing, className: 'text-[#8B5E12]' }
                            : order.status === 'cancel_requested'
                              ? { label: ORDER_STATUS_DISPLAY.cancel_requested, className: 'text-[#9A4329]' }
                              : order.status === 'shipped'
                                ? { label: ORDER_STATUS_DISPLAY.shipped, className: 'text-[#28517A]' }
                                : order.status === 'delivered'
                                  ? { label: ORDER_STATUS_DISPLAY.delivered, className: 'text-[#245C3E]' }
                                  : order.status === 'return_requested'
                                    ? { label: ORDER_STATUS_DISPLAY.return_requested, className: 'text-[#9A4329]' }
                                    : { label: ORDER_STATUS_DISPLAY.confirmed, className: 'text-[#2F4B26]' };
                      return (
                        <li key={order.id} className="border border-[#EAE4DB] bg-[#FAF9F6]">
                          <div className="p-4">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="text-sm font-medium">
                                  주문번호 <span className="text-[#1C1B19]">{order.orderNumber}</span>
                                </p>
                                <p className="text-xs text-[#756F67]">{formatDate(order.createdAtMs)}</p>
                              </div>
                              <div className="text-right space-y-0.5 shrink-0">
                                <span className={`text-xs font-semibold ${statusMeta.className}`}>
                                  {statusMeta.label}
                                </span>
                                {deadlineInfo && (
                                  <p className="text-[10px] text-[#756F67]">
                                    처리 기한: {formatDate(deadlineInfo.deadlineMs)}
                                  </p>
                                )}
                                {isPartiallyRefunded && (
                                  <p className="text-[11px] text-[#9A4329] tabular-nums">
                                    부분 환불 {refundedAmount.toLocaleString()}원
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="mt-3 text-xs text-[#57524C] space-y-0.5">
                              <p>{order.itemsSummary}</p>
                              <p>{order.recipientName} · {order.address} {order.addressDetail}</p>
                              <p>
                                결제 수단:{' '}
                                {order.paymentMethod ||
                                  (order.paymentProvider === 'points_only' ? '포인트 전액 결제' : '일반 결제')}
                              </p>
                              {order.trackingNumber && <p>운송장 번호: {order.trackingNumber}</p>}
                              {order.requestReason && (
                                <p className="text-[#9A4329]">요청 사유: {order.requestReason}</p>
                              )}
                            </div>

                            <div className="mt-2.5 bg-white border border-[#EAE4DB] px-3 py-2 text-xs tabular-nums flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[#756F67]">
                                {isPartiallyRefunded
                                  ? `원 결제 ${order.totalAmount.toLocaleString()}원 · 환불 ${refundedAmount.toLocaleString()}원`
                                  : order.status === 'cancelled'
                                    ? `환불 완료 ${order.totalAmount.toLocaleString()}원`
                                    : '결제 금액'}
                              </span>
                              <span className="font-semibold text-[#1C1B19]">
                                {isPartiallyRefunded
                                  ? `잔여 ${remainingRefundable.toLocaleString()}원`
                                  : `${order.totalAmount.toLocaleString()}원`}
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleOrderItems(order.id)}
                                className="inline-flex items-center gap-1 text-xs text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                              >
                                상세 품목 {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>

                              {order.status === 'confirmed' && (
                                <button
                                  type="button"
                                  disabled={cancellingId === order.id}
                                  onClick={async () => {
                                    setOrderActionError(null);
                                    setCancellingId(order.id);
                                    try {
                                      await onCancelOrder(order.id);
                                    } catch (error) {
                                      setOrderActionError({
                                        orderId: order.id,
                                        message:
                                          error instanceof Error
                                            ? error.message
                                            : '주문 취소에 실패했습니다.',
                                      });
                                    } finally {
                                      setCancellingId(null);
                                    }
                                  }}
                                  className={`px-3 py-1.5 border border-[#E7C2B8] bg-white text-xs font-medium text-[#9A4329] hover:bg-[#FDF4F2] ${
                                    cancellingId === order.id ? 'opacity-50' : ''
                                  } cursor-pointer`}
                                >
                                  {cancellingId === order.id ? '취소 처리 중...' : '주문 취소'}
                                </button>
                              )}

                              {order.status === 'preparing' && onRequestOrderAction && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOrderActionError(null);
                                    setRequestFormState(
                                      isRequestOpen && requestFormState?.action === 'cancel_request'
                                        ? null
                                        : { orderId: order.id, action: 'cancel_request', reason: '' },
                                    );
                                  }}
                                  className="px-3 py-1.5 border border-[#D4CCC0] bg-white text-xs font-medium text-[#1C1B19] hover:bg-[#EFECE5] cursor-pointer"
                                >
                                  취소 요청
                                </button>
                              )}

                              {(order.status === 'shipped' || order.status === 'delivered') &&
                                onRequestOrderAction && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOrderActionError(null);
                                      setRequestFormState(
                                        isRequestOpen && requestFormState?.action === 'return_request'
                                          ? null
                                          : { orderId: order.id, action: 'return_request', reason: '' },
                                      );
                                    }}
                                    className="px-3 py-1.5 border border-[#D4CCC0] bg-white text-xs font-medium text-[#1C1B19] hover:bg-[#EFECE5] cursor-pointer"
                                  >
                                    교환/반품 신청
                                  </button>
                                )}
                            </div>

                            {orderActionError?.orderId === order.id && (
                              <p className="mt-2 text-xs text-[#9A4329] bg-[#FDF4F2] border border-[#E7C2B8] p-2">
                                {orderActionError.message}
                              </p>
                            )}

                            {order.status === 'cancel_requested' && (
                              <p className="mt-2 text-[11px] text-[#756F67] bg-white border border-[#EAE4DB] px-3 py-2 leading-relaxed">
                                취소 요청이 접수되었습니다. 영업일 기준 {REFUND_DEADLINE_BUSINESS_DAYS}일 이내 결제 취소 및 환불이 진행됩니다.
                              </p>
                            )}

                            {order.status === 'return_requested' && (
                              <p className="mt-2 text-[11px] text-[#756F67] bg-white border border-[#EAE4DB] px-3 py-2 leading-relaxed">
                                교환/반품 신청이 접수되었습니다. 상품 회수 및 검수 확인 후 영업일 기준 {REFUND_DEADLINE_BUSINESS_DAYS}일 이내 환불 처리됩니다. (단순 변심 부분 환불 시 할인액은 상품가 비율 안분·원 단위 절사)
                              </p>
                            )}

                            {isRequestOpen && requestFormState && onRequestOrderAction && (
                              <form
                                className="mt-3 pt-3 border-t border-[#E5DFD5] space-y-2"
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  setOrderActionError(null);
                                  setSubmittingRequestId(order.id);
                                  try {
                                    await onRequestOrderAction(
                                      order.id,
                                      requestFormState.action,
                                      requestFormState.reason,
                                    );
                                    setRequestFormState(null);
                                  } catch (error) {
                                    setOrderActionError({
                                      orderId: order.id,
                                      message:
                                        error instanceof Error
                                          ? error.message
                                          : '요청 접수에 실패했습니다.',
                                    });
                                  } finally {
                                    setSubmittingRequestId(null);
                                  }
                                }}
                              >
                                <p className="text-[11px] text-[#57524C]">
                                  {requestFormState.action === 'cancel_request'
                                    ? '상품 준비 중 단계로, 관리자 확인 후 결제 취소가 진행됩니다.'
                                    : '배송중/배송 완료 단계로, 회수 및 검수 후 환불이 진행됩니다.'}
                                </p>
                                <input
                                  type="text"
                                  maxLength={300}
                                  value={requestFormState.reason}
                                  onChange={(e) =>
                                    setRequestFormState({
                                      ...requestFormState,
                                      reason: e.target.value,
                                    })
                                  }
                                  placeholder={
                                    requestFormState.action === 'cancel_request'
                                      ? '취소 사유를 입력해 주세요 (예: 옵션 변경, 단순 변심)'
                                      : '교환/반품 사유를 입력해 주세요 (예: 상품 파손, 오배송, 단순 변심)'
                                  }
                                  className="w-full px-3 py-2 border border-[#D9D2C7] bg-white text-xs outline-none focus:border-[#1C1B19]"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setRequestFormState(null)}
                                    className="px-3 py-1.5 border border-[#D4CCC0] bg-white text-xs text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                                  >
                                    닫기
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={submittingRequestId === order.id}
                                    className="px-3 py-1.5 bg-[#9A4329] text-white text-xs font-medium hover:bg-[#823620] disabled:opacity-50 cursor-pointer"
                                  >
                                    {submittingRequestId === order.id
                                      ? '접수 중...'
                                      : requestFormState.action === 'cancel_request'
                                        ? '취소 요청 접수'
                                        : '교환/반품 신청 접수'}
                                  </button>
                                </div>
                              </form>
                            )}

                            {isExpanded && (
                              <div className="mt-2 pt-2 border-t border-[#E5DFD5]">
                                {items.map((item) => (
                                  <div key={item.id} className="flex justify-between text-xs py-1">
                                    <span>
                                      {item.name} ({item.option}) × {item.quantity}
                                    </span>
                                    <span className="tabular-nums">
                                      {(item.price * item.quantity).toLocaleString()}원
                                    </span>
                                  </div>
                                ))}
                                {order.pointsUsed > 0 && (
                                  <div className="flex justify-between text-xs py-1 text-[#9A4329]">
                                    <span>포인트 사용</span>
                                    <span>-{order.discountWon.toLocaleString()}원 ({order.pointsUsed.toLocaleString()}P)</span>
                                  </div>
                                )}
                                {order.pointsEarned > 0 && (
                                  <div className="flex justify-between text-xs py-1 text-[#2F4B26]">
                                    <span>적립 포인트</span>
                                    <span>+{order.pointsEarned.toLocaleString()}P</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                    </ul>
                    {remainingOrderCount > 0 && (
                      <button
                        type="button"
                        disabled={loadingMoreOrders}
                        onClick={handleLoadMoreOrders}
                        className="w-full py-2.5 border border-[#D4CCC0] bg-white text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] transition-colors disabled:opacity-50 tabular-nums cursor-pointer"
                      >
                        {loadingMoreOrders
                          ? '불러오는 중...'
                          : `더 보기 (${Math.min(ORDER_PAGE_SIZE, remainingOrderCount)}건 더 / 남은 ${remainingOrderCount}건)`}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Account Tab */}
            {tab === 'account' && (
              <div className="py-4 space-y-4">
                {authUser.user_metadata?.login_provider === 'naver' && (
                  <div className="border border-[#B7E4C7] bg-[#F2FBF5] px-3.5 py-2.5 text-xs text-[#1B5E34] leading-relaxed">
                    <strong>네이버 로그인 연동 완료</strong> — 제공된 이름, 이메일 주소, 휴대전화번호가 자동으로 입력되었습니다. 별도 비밀번호 설정 없이 바로 이용하실 수 있습니다.
                  </div>
                )}

                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-1.5">회원 이름</p>
                  <form onSubmit={handleSaveName} className="flex gap-2 items-start">
                    <input
                      id="member-display-name"
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      maxLength={60}
                      className="flex-1 px-3 py-2 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingName}
                      className="px-4 py-2 border border-[#D4CCC0] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] disabled:opacity-50 cursor-pointer"
                    >
                      {savingName ? '저장 중' : '저장'}
                    </button>
                  </form>
                  {nameMsg && <p className="text-xs text-[#9A4329] mt-1">{nameMsg}</p>}
                </div>

                <div className="border-t border-[#EAE4DB] pt-4 space-y-3">
                  {profile?.username && (
                    <div>
                      <p className="text-xs uppercase text-[#756F67] mb-1.5">아이디</p>
                      <input
                        type="text"
                        readOnly
                        value={profile.username}
                        className="w-full px-3 py-2 border border-[#E5DFD5] text-sm bg-[#F4F1EA] text-[#57524C] outline-none"
                      />
                    </div>
                  )}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <p className="text-xs uppercase text-[#756F67]">이메일 주소</p>
                      {!isSocialAccount && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowEmailForm((prev) => !prev);
                            setEmailMsg(null);
                          }}
                          className="text-[11px] font-medium text-[#9A4329] hover:underline cursor-pointer"
                        >
                          {showEmailForm ? '닫기' : '이메일 변경'}
                        </button>
                      )}
                    </div>
                    <input
                      type="email"
                      readOnly
                      value={currentDisplayEmail}
                      className="w-full px-3 py-2 border border-[#E5DFD5] text-sm bg-[#F4F1EA] text-[#57524C] outline-none"
                    />
                    {showEmailForm && !isSocialAccount && (
                      <form
                        onSubmit={handleSaveEmail}
                        className="mt-2.5 p-3.5 bg-[#FAF9F6] border border-[#E5DFD5] space-y-2.5"
                      >
                        <p className="text-[11px] text-[#57524C] leading-relaxed">
                          이메일 변경을 위해 현재 비밀번호를 다시 입력해 본인 확인을 진행합니다.
                          {isSyntheticEmailAccount
                            ? ''
                            : ' 변경 후 새 이메일 소유 확인 인증 메일이 발송됩니다.'}
                        </p>
                        <input
                          type="email"
                          value={newEmailInput}
                          onChange={(e) => setNewEmailInput(e.target.value)}
                          placeholder="새 이메일 주소 입력"
                          autoComplete="email"
                          className="w-full px-3 py-2 border border-[#D9D2C7] text-xs bg-white focus:border-[#1C1B19] outline-none"
                        />
                        <input
                          type="password"
                          value={emailCurrentPassword}
                          onChange={(e) => setEmailCurrentPassword(e.target.value)}
                          placeholder="현재 비밀번호 입력 (본인 확인)"
                          autoComplete="current-password"
                          className="w-full px-3 py-2 border border-[#D9D2C7] text-xs bg-white focus:border-[#1C1B19] outline-none"
                        />
                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={savingEmail}
                            className="px-3.5 py-2 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] disabled:opacity-50 cursor-pointer"
                          >
                            {savingEmail ? '확인 중...' : '이메일 변경 요청'}
                          </button>
                        </div>
                        {emailMsg && (
                          <p
                            className={`text-[11px] leading-relaxed ${
                              emailMsg.isError ? 'text-[#9A4329]' : 'text-[#2F4B26]'
                            }`}
                          >
                            {emailMsg.text}
                          </p>
                        )}
                      </form>
                    )}
                  </div>
                </div>

                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-1.5">휴대전화번호</p>
                  {onUpdatePhone ? (
                    <form onSubmit={handleSavePhone} className="flex gap-2 items-start">
                      <input
                        id="member-phone"
                        type="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="010-1234-5678"
                        maxLength={30}
                        className="flex-1 px-3 py-2 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                      />
                      <button
                        type="submit"
                        disabled={savingPhone}
                        className="px-4 py-2 border border-[#D4CCC0] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] disabled:opacity-50 cursor-pointer"
                      >
                        {savingPhone ? '저장 중' : '저장'}
                      </button>
                    </form>
                  ) : (
                    <p className="text-sm text-[#57524C]">
                      {contact?.phone || (authUser.user_metadata?.phone as string | undefined) || '미등록 (첫 주문 시 자동 저장)'}
                    </p>
                  )}
                  {phoneMsg && <p className="text-xs text-[#9A4329] mt-1">{phoneMsg}</p>}
                </div>

                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-1.5">기본 배송지</p>
                  {contact?.address ? (
                    <p className="text-sm text-[#57524C]">
                      {contact.postcode ? `[${contact.postcode}] ` : ''}
                      {contact.address} {contact.addressDetail}
                    </p>
                  ) : (
                    <p className="text-sm text-[#57524C]">미등록</p>
                  )}
                </div>

                <div className="border-t border-[#EAE4DB] pt-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs uppercase text-[#756F67]">로그인 방식 · 비밀번호</p>
                    {!isSocialAccount && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowPasswordForm((prev) => !prev);
                          setPasswordMsg(null);
                        }}
                        className="text-[11px] font-medium text-[#9A4329] hover:underline cursor-pointer"
                      >
                        {showPasswordForm ? '닫기' : '비밀번호 변경'}
                      </button>
                    )}
                  </div>
                  <p className="text-sm text-[#57524C]">
                    {isNaverAccount
                      ? '네이버 간편 로그인 (이메일·비밀번호는 네이버에서 관리)'
                      : isGoogleAccount
                        ? 'Google 간편 로그인 (이메일·비밀번호는 Google에서 관리)'
                        : '일반 회원 로그인'}
                  </p>
                  {showPasswordForm && !isSocialAccount && (
                    <form
                      onSubmit={handleSavePassword}
                      className="p-3.5 bg-[#FAF9F6] border border-[#E5DFD5] space-y-2.5"
                    >
                      <p className="text-[11px] text-[#57524C]">
                        본인 확인을 위해 현재 비밀번호를 다시 입력한 뒤 새 비밀번호를 설정해 주세요.
                      </p>
                      <input
                        type="password"
                        value={currentPasswordInput}
                        onChange={(e) => setCurrentPasswordInput(e.target.value)}
                        placeholder="현재 비밀번호 입력"
                        autoComplete="current-password"
                        className="w-full px-3 py-2 border border-[#D9D2C7] text-xs bg-white focus:border-[#1C1B19] outline-none"
                      />
                      <input
                        type="password"
                        value={newPasswordInput}
                        onChange={(e) => setNewPasswordInput(e.target.value)}
                        placeholder="새 비밀번호 (8자 이상)"
                        autoComplete="new-password"
                        className="w-full px-3 py-2 border border-[#D9D2C7] text-xs bg-white focus:border-[#1C1B19] outline-none"
                      />
                      <input
                        type="password"
                        value={newPasswordConfirmInput}
                        onChange={(e) => setNewPasswordConfirmInput(e.target.value)}
                        placeholder="새 비밀번호 확인"
                        autoComplete="new-password"
                        className="w-full px-3 py-2 border border-[#D9D2C7] text-xs bg-white focus:border-[#1C1B19] outline-none"
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={savingPassword}
                          className="px-3.5 py-2 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] disabled:opacity-50 cursor-pointer"
                        >
                          {savingPassword ? '변경 중...' : '비밀번호 변경'}
                        </button>
                      </div>
                      {passwordMsg && (
                        <p
                          className={`text-[11px] leading-relaxed ${
                            passwordMsg.isError ? 'text-[#9A4329]' : 'text-[#2F4B26]'
                          }`}
                        >
                          {passwordMsg.text}
                        </p>
                      )}
                    </form>
                  )}
                </div>

                {/* 회원 탈퇴 (일반·소셜 로그인 공통 적용) */}
                {onWithdrawAccount && (
                  <div className="border-t border-[#EAE4DB] pt-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[#756F67]">회원 탈퇴</p>
                      <button
                        type="button"
                        onClick={() => {
                          setShowWithdrawForm((prev) => !prev);
                          setWithdrawError('');
                        }}
                        className="text-[11px] text-[#756F67] hover:text-[#9A4329] underline underline-offset-4 cursor-pointer"
                      >
                        {showWithdrawForm ? '취소' : '회원 탈퇴 신청'}
                      </button>
                    </div>

                    {showWithdrawForm && (
                      <form
                        onSubmit={handleWithdrawSubmit}
                        className="p-4 bg-[#FDF8F6] border border-[#E7C2B8] space-y-3"
                      >
                        <div className="text-[11px] text-[#57524C] leading-relaxed space-y-1">
                          <p className="font-semibold text-[#9A4329]">탈퇴 전 유의사항</p>
                          <p>• <strong>진행 중인 주문·취소·반품 건</strong>이 있는 경우 탈퇴가 차단되며, 모든 처리 완료 후 탈퇴할 수 있습니다.</p>
                          <p>• 탈퇴 즉시 보유 포인트는 소멸되며 복구되지 않습니다.</p>
                          <p>• 개인정보는 즉시 익명화·소프트 딜리트 처리되며, 전자상거래법상 거래·결제 기록은 <strong>5년간 분리 보관 후 파기</strong>됩니다.</p>
                          <p>• 탈퇴 후 동일 이메일 또는 소셜 계정으로 <strong>90일간 재가입이 제한</strong>됩니다.</p>
                          {isSocialAccount && (
                            <p>• 소셜 간편 로그인 계정도 동일 기준이 적용되며, 탈퇴 후 Google/네이버 계정 설정에서도 연결을 해제하실 수 있습니다.</p>
                          )}
                        </div>

                        {activeBlockingOrderCount > 0 && (
                          <div className="p-2.5 bg-white border border-[#9A4329] text-[11px] text-[#9A4329] font-medium">
                            현재 진행 중인 주문 또는 취소·반품 건이 {activeBlockingOrderCount}건 있습니다. 처리가 모두 완료된 후 탈퇴해 주세요.
                          </div>
                        )}

                        <input
                          type="text"
                          value={withdrawReason}
                          onChange={(e) => setWithdrawReason(e.target.value)}
                          placeholder="탈퇴 사유 (선택 입력)"
                          maxLength={120}
                          disabled={activeBlockingOrderCount > 0}
                          className="w-full px-3 py-2 border border-[#D9D2C7] text-xs bg-white focus:border-[#1C1B19] outline-none disabled:bg-[#F4F1EA]"
                        />

                        <label className="flex items-start gap-2 text-[11px] text-[#3F3B36] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={withdrawAgreed}
                            onChange={(e) => setWithdrawAgreed(e.target.checked)}
                            disabled={activeBlockingOrderCount > 0}
                            className="mt-0.5 w-3.5 h-3.5 accent-[#9A4329]"
                          />
                          <span>위 탈퇴 유의사항 및 90일 재가입 제한, 거래 기록 5년 분리 보관 정책을 모두 확인했으며 회원 탈퇴에 동의합니다.</span>
                        </label>

                        {withdrawError && (
                          <p role="alert" className="text-[11px] text-[#9A4329]">
                            {withdrawError}
                          </p>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={withdrawing || activeBlockingOrderCount > 0}
                            className="px-4 py-2 bg-[#9A4329] text-white text-xs font-medium hover:bg-[#823620] disabled:opacity-45 cursor-pointer"
                          >
                            {withdrawing ? '처리 중...' : '회원 탈퇴'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function CartDrawer({
  open,
  cartItems,
  cartCount,
  cartTotal,
  profile,
  isAuthenticatedMember,
  pointsToUse,
  setPointsToUse,
  onChangeQuantity,
  onRemoveItem,
  onClose,
  onProceedToOrder,
  onNavigate,
}: {
  open: boolean;
  cartItems: CartItem[];
  cartCount: number;
  cartTotal: number;
  profile: UserProfile | null;
  isAuthenticatedMember: boolean;
  pointsToUse: number;
  setPointsToUse: (value: number) => void;
  onChangeQuantity: (id: number, delta: number) => void;
  onRemoveItem: (id: number) => void;
  onClose: () => void;
  onProceedToOrder: () => void;
  onNavigate: (path: string) => void;
}) {
  if (!open) return null;
  const availablePoints = profile?.points ?? 0;
  const maxUsablePoints = Math.min(availablePoints, Math.floor(cartTotal / WON_PER_POINT));
  const usedPoints = Math.min(Math.max(0, Number(pointsToUse) || 0), maxUsablePoints);
  const discountedTotal = Math.max(0, cartTotal - usedPoints * WON_PER_POINT);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="cart-drawer-title">
      <button type="button" onClick={onClose} aria-label="장바구니 닫기" className="fixed inset-0 bg-black/45 cursor-pointer" />
      <div className="relative z-10 w-full max-w-md bg-white border border-[#E5DFD5] p-6 sm:p-8 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EAE4DB]">
          <h2 id="cart-drawer-title" className="text-lg font-semibold text-[#1C1B19]">
            장바구니 {cartCount}
          </h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="p-2 text-[#57524C] hover:text-[#1C1B19] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {cartItems.length === 0 ? (
          <div className="py-8 text-center space-y-4">
            <p className="text-sm text-[#57524C]">장바구니에 담긴 상품이 없습니다.</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate('/shop');
              }}
              className="px-5 py-2.5 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] cursor-pointer"
            >
              상품 둘러보기
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {cartItems.map((item) => (
              <div key={item.id} className="flex items-center gap-3 p-3 border border-[#EAE4DB] bg-[#FAF9F6]">
                <div className="flex-1">
                  <p className="text-sm font-medium">{item.name}</p>
                  <p className="text-xs text-[#57524C]">{item.option}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveItem(item.id)}
                  className="text-xs text-[#75524C] hover:text-[#1C1B19] cursor-pointer"
                >
                  삭제
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(item.id, -1)}
                    aria-label="수량 감소"
                    className="p-1.5 text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="w-6 text-center text-sm tabular-nums">{item.quantity}</span>
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(item.id, 1)}
                    aria-label="수량 증가"
                    className="p-1.5 text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
                <div className="tabular-nums font-medium">
                  {(item.price * item.quantity).toLocaleString()}원
                </div>
              </div>
            ))}

            <div className="border-t border-[#EAE4DB] pt-3 space-y-3">
              <div className="flex justify-between text-sm">
                <span>상품 합계</span>
                <span className="font-medium">{cartTotal.toLocaleString()}원</span>
              </div>

              <div>
                <p className="text-xs text-[#756F67] mb-1">포인트 사용 (1P = {WON_PER_POINT}원)</p>
                <div className="flex items-center gap-2">
                  {isAuthenticatedMember ? (
                    <>
                      <span className="text-xs text-[#57524C]">{availablePoints.toLocaleString()}P 보유</span>
                      <input
                        type="number"
                        min="0"
                        max={maxUsablePoints}
                        value={usedPoints}
                        disabled={maxUsablePoints === 0}
                        onChange={(e) =>
                          setPointsToUse(Math.min(Math.max(0, Number(e.target.value) || 0), maxUsablePoints))
                        }
                        aria-label="사용 포인트"
                        className="w-16 px-2 py-1 border border-[#D9D2C7] text-sm tabular-nums disabled:bg-[#F5F3EE]"
                      />
                      <button
                        type="button"
                        disabled={maxUsablePoints === 0}
                        onClick={() => setPointsToUse(maxUsablePoints)}
                        className="px-2 py-1 text-xs border border-[#D9D2C7] hover:bg-[#FAF9F6] disabled:opacity-45 cursor-pointer"
                      >
                        전액 사용
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-[#57524C]">로그인 필요</span>
                  )}
                </div>
              </div>

              {usedPoints > 0 && (
                <div className="flex justify-between text-xs text-[#9A4329]">
                  <span>포인트 할인</span>
                  <span>-{(usedPoints * WON_PER_POINT).toLocaleString()}원</span>
                </div>
              )}

              <div className="flex justify-between text-sm font-medium">
                <span>결제 예정</span>
                <span>{discountedTotal.toLocaleString()}원</span>
              </div>
            </div>
          </div>
        )}

        {isAuthenticatedMember ? (
          <div className="border-t border-[#EAE4DB] pt-4">
            <button
              type="button"
              onClick={() => {
                onProceedToOrder();
                onClose();
              }}
              className="w-full py-3 border border-[#1C1B19] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
            >
              주문하기
            </button>
          </div>
        ) : (
          <div className="border-t border-[#EAE4DB] pt-4">
            <button
              type="button"
              onClick={() => {
                onProceedToOrder();
                onClose();
              }}
              className="w-full py-3 border border-[#1C1B19] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
            >
              로그인 후 주문하기
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ShippingModal({
  open,
  submitting,
  orderReceipt,
  orderError,
  orderItems,
  profile,
  memberEmail,
  pointsToUse,
  setPointsToUse,
  onChangeOrderItemQuantity,
  shippingForm,
  setShippingForm,
  onSubmitOrder,
  onClose,
}: {
  open: boolean;
  submitting: boolean;
  orderReceipt: OrderReceipt | null;
  orderError: string;
  orderItems: CartItem[];
  profile: UserProfile | null;
  memberEmail?: string;
  pointsToUse: number;
  setPointsToUse: (value: number) => void;
  onChangeOrderItemQuantity: (id: number, delta: number) => void;
  shippingForm: ShippingForm;
  setShippingForm: (next: ShippingForm) => void;
  onSubmitOrder: (tossController: TossWidgetController | null) => Promise<void>;
  onClose: () => void;
}) {
  const [addressGuide, setAddressGuide] = useState('');
  const [postcodeOpen, setPostcodeOpen] = useState(false);
  const [postcodeLoading, setPostcodeLoading] = useState(false);
  const postcodeContainerRef = useRef<HTMLDivElement | null>(null);
  const addressDetailInputRef = useRef<HTMLInputElement | null>(null);
  const shippingFormRef = useRef(shippingForm);
  shippingFormRef.current = shippingForm;
  const [tossController, setTossController] = useState<TossWidgetController | null>(null);
  const [widgetError, setWidgetError] = useState('');
  const [agreedRefundPolicy, setAgreedRefundPolicy] = useState(false);

  useEffect(() => {
    if (!open) {
      setAgreedRefundPolicy(false);
      setPostcodeOpen(false);
      setPostcodeLoading(false);
      setAddressGuide('');
    }
  }, [open]);

  useEffect(() => {
    if (!open || !postcodeOpen) return;
    let cancelled = false;
    const container = postcodeContainerRef.current;
    if (!container) return;

    const mountPostcode = async () => {
      setPostcodeLoading(true);
      setAddressGuide('');
      container.innerHTML = '';
      try {
        await loadDaumPostcodeScript();
        const PostcodeCtor = getPostcodeConstructor();
        if (cancelled || !PostcodeCtor || !postcodeContainerRef.current) return;

        new PostcodeCtor({
          width: '100%',
          height: '100%',
          maxSuggestItems: 5,
          oncomplete: (data) => {
            const { postcode, address } = formatDaumPostcodeAddress(data);
            setShippingForm({
              ...shippingFormRef.current,
              postcode,
              address,
            });
            setPostcodeOpen(false);
            setAddressGuide('');
            window.setTimeout(() => {
              addressDetailInputRef.current?.focus();
            }, 60);
          },
        }).embed(postcodeContainerRef.current, { autoClose: false });
      } catch (err) {
        if (!cancelled) {
          setPostcodeOpen(false);
          setAddressGuide(
            err instanceof Error
              ? err.message
              : '주소 검색 모듈을 불러오지 못했습니다. 도로명 주소와 우편번호를 직접 입력해 주세요.',
          );
        }
      } finally {
        if (!cancelled) {
          setPostcodeLoading(false);
        }
      }
    };

    void mountPostcode();

    return () => {
      cancelled = true;
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [open, postcodeOpen, setShippingForm]);

  if (!open) return null;

  const orderSubtotal = orderItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const availablePoints = profile?.points ?? 0;
  const maxUsablePoints = Math.min(availablePoints, Math.floor(orderSubtotal / WON_PER_POINT));
  const usedPoints = Math.min(Math.max(0, Number(pointsToUse) || 0), maxUsablePoints);
  const discountedTotal = Math.max(0, orderSubtotal - usedPoints * WON_PER_POINT);
  const tossConfigured = isTossPaymentsConfigured();
  const needsTossWidget = discountedTotal > 0;
  const submitDisabled =
    submitting ||
    !agreedRefundPolicy ||
    (needsTossWidget && (!tossConfigured || !tossController?.isReady));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="shipping-modal-title">
      <button type="button" onClick={onClose} aria-label="주문 창 닫기" className="fixed inset-0 bg-black/45 cursor-pointer" />
      <div
        className={`relative z-10 w-full ${
          orderReceipt
            ? 'max-w-md max-h-[90vh] overflow-y-auto'
            : 'max-w-5xl max-h-[90vh] overflow-y-auto lg:h-[85vh] lg:overflow-hidden flex flex-col'
        } bg-white border border-[#E5DFD5] p-6 sm:p-8`}
      >
        <div className="flex items-center justify-between gap-3 mb-5 pb-3 border-b border-[#EAE4DB] shrink-0">
          <h2 id="shipping-modal-title" className="text-lg font-semibold text-[#1C1B19]">
            {orderReceipt ? '주문 완료' : '주문 및 결제'}
          </h2>
          <button
            type="button"
            onClick={() => {
              setWidgetError('');
              onClose();
            }}
            aria-label="닫기"
            className="p-1.5 text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {orderReceipt ? (
          <div className="space-y-4">
            <div className="border border-[#EAE4DB] bg-[#FAF9F6] p-4 space-y-1">
              <p className="text-xs text-[#756F67]">Order Confirmed</p>
              <p className="text-sm text-[#1C1B19]">
                주문번호 <span className="font-medium text-[#1C1B19]">{orderReceipt.orderNumber}</span>
              </p>
              <p className="text-sm tabular-nums">
                결제 금액 <span className="font-medium">{orderReceipt.totalAmount.toLocaleString()}원</span> - 주문이 정상 접수되었습니다.
              </p>
              {orderReceipt.paymentMethod && (
                <p className="text-xs text-[#57524C]">결제 수단: {orderReceipt.paymentMethod}</p>
              )}
              {orderReceipt.pointsEarned > 0 && (
                <p className="text-xs text-[#2F4B26] tabular-nums">
                  +{orderReceipt.pointsEarned.toLocaleString()}P 적립 완료
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 border border-[#1C1B19] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
            >
              쇼핑 계속하기
            </button>
          </div>
        ) : (
          <form
            className="flex flex-col flex-1 min-h-0 space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await onSubmitOrder(tossController);
            }}
          >
            {(orderError || (needsTossWidget && widgetError)) && (
              <p className="text-xs text-[#9A4329] bg-[#FDF4F2] border border-[#E7C2B8] p-2.5 shrink-0">
                {orderError || widgetError}
              </p>
            )}

            <div className="grid lg:grid-cols-12 gap-6 flex-1 min-h-0 items-stretch">
              {/* 왼쪽: 주문 상품 / 포인트 / 배송 정보 (독립 스크롤) */}
              <div className="lg:col-span-6 lg:h-full lg:overflow-y-auto lg:pr-2 space-y-4">
                <p className="text-sm font-semibold text-[#1C1B19]">주문 및 배송 정보</p>

                {orderItems.length > 0 && (
                  <div className="border border-[#EAE4DB] bg-[#FAF9F6] p-3.5 space-y-3">
                    <p className="text-xs font-medium text-[#756F67]">주문 상품 및 수량 선택</p>
                    <div className="space-y-2.5">
                      {orderItems.map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-[#1C1B19] truncate">{item.name}</p>
                            <p className="text-xs text-[#57524C] tabular-nums">
                              {item.option} · {item.price.toLocaleString()}원
                            </p>
                          </div>
                          <div className="flex items-center gap-1 border border-[#D9D2C7] bg-white shrink-0">
                            <button
                              type="button"
                              onClick={() => onChangeOrderItemQuantity(item.id, -1)}
                              aria-label={`${item.name} 수량 감소`}
                              className="p-1.5 text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-6 text-center text-xs font-medium tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onChangeOrderItemQuantity(item.id, 1)}
                              aria-label={`${item.name} 수량 증가`}
                              className="p-1.5 text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {profile && (
                      <div className="border-t border-[#E5DFD5] pt-2.5 space-y-1.5">
                        <p className="text-[11px] text-[#756F67]">
                          포인트 사용 (보유 {availablePoints.toLocaleString()}P · 1P = {WON_PER_POINT}원)
                        </p>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={maxUsablePoints}
                            value={usedPoints}
                            disabled={maxUsablePoints === 0}
                            onChange={(e) =>
                              setPointsToUse(
                                Math.min(Math.max(0, Number(e.target.value) || 0), maxUsablePoints),
                              )
                            }
                            aria-label="주문 창 사용 포인트"
                            className="w-20 px-2 py-1 border border-[#D9D2C7] bg-white text-xs tabular-nums disabled:bg-[#F5F3EE]"
                          />
                          <button
                            type="button"
                            disabled={maxUsablePoints === 0}
                            onClick={() => setPointsToUse(maxUsablePoints)}
                            className="px-2 py-1 text-[11px] border border-[#D9D2C7] bg-white hover:bg-[#FAF9F6] disabled:opacity-45 cursor-pointer"
                          >
                            전액 사용
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-1.5">주문자 이름 *</p>
                  <input
                    id="ship-name"
                    name="recipientName"
                    type="text"
                    required
                    value={shippingForm.recipientName}
                    onChange={(e) => setShippingForm({ ...shippingForm, recipientName: e.target.value })}
                    placeholder="받는 분 성함"
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                  />
                </div>

                {memberEmail && (
                  <div>
                    <p className="text-xs uppercase text-[#756F67] mb-1.5">주문자 이메일</p>
                    <input
                      id="ship-email"
                      type="email"
                      readOnly
                      value={memberEmail}
                      className="w-full px-3 py-2.5 border border-[#E5DFD5] text-sm bg-[#F4F1EA] text-[#57524C] outline-none"
                    />
                  </div>
                )}

                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-1.5">연락처 *</p>
                  <input
                    id="ship-phone"
                    name="phone"
                    type="tel"
                    required
                    value={shippingForm.phone}
                    onChange={(e) => setShippingForm({ ...shippingForm, phone: e.target.value })}
                    placeholder="010-1234-5678"
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                  />
                </div>

                <div className="flex gap-2 items-start">
                  <div className="flex-1">
                    <p className="text-xs uppercase text-[#756F67] mb-1.5">우편번호</p>
                    <input
                      id="ship-postcode"
                      name="postcode"
                      type="text"
                      value={shippingForm.postcode}
                      onChange={(e) => setShippingForm({ ...shippingForm, postcode: e.target.value })}
                      placeholder="예: 12345"
                      className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                    />
                  </div>
                  <div className="pt-6">
                    <button
                      type="button"
                      onClick={() => {
                        setAddressGuide('');
                        setPostcodeOpen((prev) => !prev);
                      }}
                      className="px-3.5 py-2 border border-[#1C1B19] bg-white text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] whitespace-nowrap cursor-pointer"
                    >
                      {postcodeOpen ? '검색 닫기' : '주소찾기'}
                    </button>
                  </div>
                </div>

                {postcodeOpen && (
                  <div className="border border-[#1C1B19] bg-white">
                    <div className="flex items-center justify-between px-3 py-2 bg-[#FAF9F6] border-b border-[#EAE4DB] text-xs">
                      <span className="font-medium text-[#1C1B19]">
                        우편번호·도로명 주소 검색
                      </span>
                      <button
                        type="button"
                        onClick={() => setPostcodeOpen(false)}
                        className="text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                      >
                        닫기
                      </button>
                    </div>
                    {postcodeLoading && (
                      <p className="px-3 py-4 text-center text-xs text-[#756F67]">
                        주소 검색 화면을 불러오는 중입니다...
                      </p>
                    )}
                    <div
                      ref={postcodeContainerRef}
                      className="w-full h-[380px] overflow-hidden"
                    />
                  </div>
                )}

                {addressGuide && (
                  <p className="text-xs text-[#9A4329] leading-relaxed">{addressGuide}</p>
                )}

                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-1.5">주소 *</p>
                  <input
                    id="ship-address"
                    name="address"
                    type="text"
                    required
                    value={shippingForm.address}
                    onChange={(e) => setShippingForm({ ...shippingForm, address: e.target.value })}
                    placeholder="도로명 주소 (주소찾기 버튼 또는 직접 입력)"
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                  />
                </div>

                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-1.5">상세 주소</p>
                  <input
                    ref={addressDetailInputRef}
                    name="addressDetail"
                    type="text"
                    value={shippingForm.addressDetail}
                    onChange={(e) => setShippingForm({ ...shippingForm, addressDetail: e.target.value })}
                    placeholder="동·호수 등"
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                  />
                </div>

                <div>
                  <p className="text-xs uppercase text-[#756F67] mb-1.5">배송 요청사항</p>
                  <input
                    id="ship-request"
                    name="request"
                    type="text"
                    value={shippingForm.request}
                    onChange={(e) => setShippingForm({ ...shippingForm, request: e.target.value })}
                    placeholder="예: 문 앞에 놓아주세요"
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                  />
                </div>
              </div>

              {/* 오른쪽: 결제 수단 정보 및 최종 결제 버튼 (독립 스크롤) */}
              <div className="lg:col-span-6 lg:h-full flex flex-col min-h-0 bg-[#FAF9F6] border border-[#EAE4DB] p-4 sm:p-5 gap-4">
                <div className="space-y-3 shrink-0">
                  <p className="text-sm font-semibold text-[#1C1B19]">결제 수단 정보</p>

                  <div className="bg-white border border-[#EAE4DB] p-3.5 space-y-1.5 text-xs tabular-nums">
                    <div className="flex justify-between text-[#57524C]">
                      <span>상품 합계</span>
                      <span>{orderSubtotal.toLocaleString()}원</span>
                    </div>
                    {usedPoints > 0 && (
                      <div className="flex justify-between text-[#9A4329]">
                        <span>포인트 할인 ({usedPoints.toLocaleString()}P)</span>
                        <span>-{(usedPoints * WON_PER_POINT).toLocaleString()}원</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-semibold text-[#1C1B19] pt-2 border-t border-[#EAE4DB]">
                      <span>결제 예정 금액</span>
                      <span>{discountedTotal.toLocaleString()}원</span>
                    </div>
                  </div>
                </div>

                <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
                  {needsTossWidget ? (
                    <TossPaymentWidget
                      amount={discountedTotal}
                      customerKey={profile?.uid}
                      onControllerChange={setTossController}
                      onError={(msg) => setWidgetError(msg)}
                    />
                  ) : (
                    <div className="bg-white border border-[#C3DEC9] p-4 text-xs text-[#245C3E] space-y-1">
                      <p className="font-semibold">포인트 전액 결제</p>
                      <p>결제할 추가 금액이 없어 별도 결제 수단 선택 없이 바로 주문이 확정됩니다.</p>
                    </div>
                  )}
                </div>

                <div className="bg-white border border-[#E5DFD5] p-3 text-[11px] text-[#57524C] leading-relaxed space-y-1.5 shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1C1B19]">청약철회 및 환불 규정 안내</span>
                    <a
                      href="/refund"
                      className="text-[11px] text-[#9A4329] underline underline-offset-2 hover:text-[#823620]"
                    >
                      전체 보기
                    </a>
                  </div>
                  <p>
                    • 수령 후 <strong>{WITHDRAWAL_PERIOD_DAYS}일 이내</strong> 청약철회 가능 · 철회/회수 확인 후{' '}
                    <strong>{REFUND_DEADLINE_BUSINESS_DAYS}영업일 이내 환불</strong> (미이행 시 연 {DELAY_INTEREST_RATE_PERCENT}% 지연이자)
                  </p>
                  <p>
                    • 단순 변심 부분 환불로 무료배송 미달 시 초도·반품비 고객 부담 / 할인액은 상품가 비율 비례 안분(원 단위 절사)
                  </p>
                  <p>
                    • 미결제·결제 실패 주문은 <strong>{PENDING_ORDER_EXPIRE_HOURS}시간 유지 후 자동 만료</strong>되며, 주문 취소·반품은 마이페이지에서 언제든 신청 가능합니다.
                  </p>
                  <label className="flex items-start gap-2 pt-1.5 border-t border-[#F0ECE6] text-[#1C1B19] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreedRefundPolicy}
                      onChange={(e) => setAgreedRefundPolicy(e.target.checked)}
                      className="mt-0.5 w-3.5 h-3.5 accent-[#9A4329]"
                    />
                    <span>[필수] 위 청약철회·환불 규정 및 결제 조건을 확인했습니다.</span>
                  </label>
                </div>

                <div className="flex gap-2 pt-3 border-t border-[#E5DFD5] shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setWidgetError('');
                      onClose();
                    }}
                    className="px-4 py-2.5 bg-white border border-[#D4CCC0] text-xs font-medium text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={submitDisabled}
                    className="flex-1 py-2.5 bg-[#1C1B19] text-xs font-medium text-white hover:bg-[#33312E] disabled:opacity-50 cursor-pointer"
                  >
                    {submitting
                      ? '결제 요청 중...'
                      : discountedTotal === 0
                      ? '전액 포인트 결제 (0원)'
                      : `${discountedTotal.toLocaleString()}원 결제하기`}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export function SearchOverlay({
  open,
  query,
  setQuery,
  onClose,
  onSubmitSearch,
}: {
  open: boolean;
  query: string;
  setQuery: (q: string) => void;
  onClose: () => void;
  onSubmitSearch: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="search-overlay-title">
      <button type="button" onClick={onClose} aria-label="검색 닫기" className="fixed inset-0 bg-black/45 cursor-pointer" />
      <div className="relative z-10 w-full max-w-lg bg-white border border-[#E5DFD5] p-6 sm:p-8">
        <h2 id="search-overlay-title" className="text-lg font-semibold text-[#1C1B19] mb-4">
          Product Search
        </h2>
        <form onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch();
        }} className="space-y-4">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="상품명 또는 카테고리를 검색하세요"
            className="w-full bg-transparent text-xl sm:text-2xl outline-none placeholder:text-[#A39C93]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
              }}
              className="px-4 py-2 border border-[#D4CCC0] text-xs font-medium text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-[#1C1B19] text-xs font-medium text-white hover:bg-[#33312E] cursor-pointer"
            >
              검색 결과 보기
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export type PolicyType = 'refund' | 'terms' | 'privacy';

const POLICY_TABS: { id: PolicyType; label: string }[] = [
  { id: 'refund', label: '교환/환불 정책' },
  { id: 'terms', label: '이용약관' },
  { id: 'privacy', label: '개인정보처리방침' },
];

const POLICY_CONTENT: Record<
  PolicyType,
  { title: string; subtitle: string; effectiveDate: string; sections: { heading: string; body: string }[] }
> = {
  refund: {
    title: '교환/환불 정책',
    subtitle: '멍득템 교환·반품 및 환불 기준 안내',
    effectiveDate: '시행일: 2026년 1월 1일 (개정 반영)',
    sections: [
      {
        heading: '1. 청약철회 및 교환·반품 가능 기간',
        body: '전자상거래법에 따라 상품 수령일로부터 7일 이내 미개봉·미훼손 상태에서 청약철회(교환·반품)가 가능합니다. 상품 하자 또는 오배송 등 당사 귀책 사유가 있는 경우 수령일로부터 30일 이내에 접수하실 수 있습니다.',
      },
      {
        heading: '2. 배송비 및 부분 환불 기준',
        body: '단순 변심에 의한 교환·반품 시 왕복 배송비는 고객 부담입니다. 묶음 주문 중 일부 상품만 단순 변심으로 부분 환불하여 무료배송 조건에 미달하는 경우 초도 배송비와 반품 배송비는 고객 부담으로 정산됩니다. 제품 불량·파손·오배송 등 당사 귀책 사유인 경우 배송비는 전액 당사가 부담합니다.',
      },
      {
        heading: '3. 쿠폰·포인트 할인액 안분 계산',
        body: '묶음 주문 중 일부 상품만 환불하는 경우 쿠폰·포인트 할인액은 상품가 비율에 따라 비례 안분(원 단위 절사)하여 차감·환불액을 산정합니다.',
      },
      {
        heading: '4. 교환·반품 불가 사유',
        body: '포장을 개봉하여 상품 가치가 훼손된 경우, 반려견이 섭취하거나 사용한 흔적이 있는 경우, 소비기한이 임박한 특가 상품으로 사전 고지된 경우에는 교환·반품이 제한될 수 있습니다.',
      },
      {
        heading: '5. 환불 처리 기한 및 지연이자 안내',
        body: '반품 상품 입고·검수 완료 후 또는 결제 취소 확정 후 영업일 기준 3일 이내 결제 수단으로 환불되며, 환불이 지연될 경우 법정 기준(연 15%)에 따른 지연이자가 지급됩니다. 사용하신 적립금은 환불 완료 시 동일하게 복구됩니다.',
      },
      {
        heading: '6. 접수 및 반품 주소지',
        body: '경기도 남양주시 다산순환로 20 다산현대프리미어캠퍼스몰 6층 AA-06-019 (고객센터: support@mung-deuktem.co.kr / 070-4833-0000)',
      },
    ],
  },
  terms: {
    title: '이용약관',
    subtitle: '멍득템 서비스 이용 기본 약관',
    effectiveDate: '시행일: 2026년 1월 1일 (개정 반영)',
    sections: [
      {
        heading: '제1조 (목적)',
        body: '본 약관은 멍 득템(이하 "회사")이 운영하는 온라인 스토어(mung-deuktem.shop)에서 제공하는 전자상거래 관련 서비스의 이용 조건 및 절차, 회사와 이용자의 권리·의무를 규정함을 목적으로 합니다.',
      },
      {
        heading: '제2조 (회원가입 자격 및 소셜 로그인 동일 적용)',
        body: '개인정보 보호법 제22조의2에 따라 만 14세 이상인 이용자만 일반 회원 또는 소셜 간편 로그인(Google·네이버)으로 회원가입을 신청할 수 있습니다. 당사는 별도의 법정대리인 본인인증 절차를 운영하지 않으므로 만 14세 미만 아동의 가입은 제한됩니다. 소셜 로그인을 이용하는 경우에도 본 약관, 연령 제한, 회원 탈퇴 절차 및 재가입 제한 정책은 동일하게 적용됩니다.',
      },
      {
        heading: '제3조 (어뷰징 및 부정 이용 계정 제재)',
        body: '타인 정보 도용, 허위 주문·결제 조작, 쿠폰·적립금 부정 수급 등 어뷰징 또는 불법·부정 이용이 확인된 경우, 회사는 즉시 해당 계정을 임시 정지할 수 있습니다. 임시 정지 후 회원에게 이메일로 사유를 통지하고 소명 절차를 진행한 뒤 정지 해제 또는 영구 이용 제한 등의 최종 조치를 취합니다.',
      },
      {
        heading: '제4조 (주문·결제 및 이중 결제 방지)',
        body: '구매 신청 및 결제 승인 검증이 완료된 시점에 주문 계약이 성립됩니다. 결제 실패 또는 미결제 상태의 주문은 24시간 유지 후 자동 만료되며, 중복 결제를 방지하기 위해 1개 주문당 1건의 결제만 성립하도록 잠금 처리합니다. 재고 부족 등 공급이 어려운 경우 지체 없이 안내하고 환불 조치합니다.',
      },
      {
        heading: '제5조 (회원 탈퇴, 적립금 소멸 및 재가입 제한)',
        body: '회원은 마이페이지에서 언제든지 탈퇴를 신청할 수 있으나, 진행 중인 주문 또는 취소·반품 건이 있는 경우 모든 처리가 완료된 후 탈퇴할 수 있습니다. 탈퇴 즉시 보유 포인트는 소멸되며 복구되지 않습니다. 탈퇴 후 동일 이메일 또는 소셜 계정으로 90일간 재가입이 제한됩니다.',
      },
      {
        heading: '제6조 (적립금 및 멤버십 운영)',
        body: '적립금은 회사가 안내하는 기준에 따라 적립·사용할 수 있으며 현금으로 환급되지 않습니다. 주문 취소 또는 환불 시 사용한 적립금은 복구되며, 해당 주문으로 적립된 포인트는 회수됩니다.',
      },
      {
        heading: '제7조 (분쟁 해결 및 고객센터)',
        body: '서비스 이용 중 발생한 문의, 소명 요청 또는 불편 사항은 고객센터(support@mung-deuktem.co.kr / 070-4833-0000)로 접수하실 수 있으며, 회사는 신속하고 성실하게 처리합니다.',
      },
    ],
  },
  privacy: {
    title: '개인정보처리방침',
    subtitle: '회원 및 주문 정보 보호 안내',
    effectiveDate: '시행일: 2026년 1월 1일 (개정 반영)',
    sections: [
      {
        heading: '1. 수집하는 개인정보 항목 및 아동 보호 원칙',
        body: '회원가입(일반·소셜 로그인 공통) 및 주문·배송 처리를 위해 아이디(또는 소셜 계정 식별자), 이름, 비밀번호(해시 암호화 저장), 이메일 주소, 휴대전화번호, 배송지 주소, 결제 및 주문 내역 정보를 최소한으로 수집합니다. 개인정보 보호법 제22조의2에 따라 만 14세 미만 아동의 회원가입을 받지 않으며, 만 14세 이상 확인 시 입력하는 생년월일은 연령 검증에만 즉시 사용되고 서버·데이터베이스에 저장되지 않습니다(확인 완료 시각만 기록).',
      },
      {
        heading: '2. 개인정보 수집 및 이용 목적',
        body: '수집된 개인정보는 회원 식별 및 로그인·비밀번호 재설정(30분 유효 1회성 링크), 멤버십·적립금 관리, 상품 주문·결제·배송 및 CS 응대, 부정 이용 방지 및 법령상 의무 이행 목적으로만 사용됩니다.',
      },
      {
        heading: '3. 탈퇴 시 익명화·분리 보관 및 이용 기간',
        body: '회원 탈퇴 시 개인정보는 지체 없이 익명화 및 소프트 딜리트 처리하고 연락처·배송지·찜 목록을 파기합니다. 다만 전자상거래 등에서의 소비자보호에 관한 법률 및 세법에 따라 계약·청약철회 기록, 대금결제 및 재화 공급 기록은 5년간 분리 보관 후 파기하며, 소비자 불만·분쟁 처리 기록은 3년간 보관합니다. 또한 부정 재가입 방지를 위해 탈퇴 계정의 단방향 해시값(원문 미보관)을 90일간 보관 후 파기합니다.',
      },
      {
        heading: '4. 개인정보 처리 위탁 및 제3자 제공',
        body: '회사는 안정적인 서비스 제공을 위해 Supabase(회원 인증·데이터베이스 보관), 토스페이먼츠(전자결제 승인·취소), Cloudflare(웹 호스팅·보안 전송)에 업무를 위탁하고 있습니다. Google·네이버 간편 로그인 이용 시에도 본 방침과 회원 탈퇴 기준이 동일하게 적용됩니다.',
      },
      {
        heading: '5. 개인정보의 안전성 확보 조치',
        body: '회사는 비밀번호 해시 암호화, 민감 정보 변경 시 현재 비밀번호 재입력 본인 확인, 접근 권한 제한(RLS), 단방향 해시 기반 재가입 제한, 보안 접속(HTTPS) 등 필요한 관리적·기술적 조치를 시행합니다.',
      },
      {
        heading: '6. 개인정보 보호 책임자 및 문의',
        body: '상호: 멍 득템 · 대표자: 정동일 · 개인정보 열람·정정·삭제 요청 및 관련 문의는 개인정보 보호 담당 고객센터(support@mung-deuktem.co.kr / 070-4833-0000)로 연락해 주세요.',
      },
    ],
  },
};

export function PolicyModal({
  policy,
  onSelectPolicy,
  onClose,
}: {
  policy: PolicyType | null;
  onSelectPolicy?: (policy: PolicyType) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!policy) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [policy, onClose]);

  if (!policy) return null;
  const content = POLICY_CONTENT[policy];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="policy-modal-title"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="정책 창 닫기"
        className="fixed inset-0 bg-black/45 cursor-pointer"
      />
      <div className="relative z-10 w-full max-w-lg h-[560px] max-h-[85vh] bg-white border border-[#E5DFD5] p-6 sm:p-8 flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EAE4DB] shrink-0">
          <div>
            <h2 id="policy-modal-title" className="text-lg font-semibold text-[#1C1B19]">
              {content.title}
            </h2>
            <p className="text-xs text-[#756F67] mt-1">{content.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-2 text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {onSelectPolicy && (
          <div className="flex items-center gap-4 pt-3 border-b border-[#F0ECE6] shrink-0">
            {POLICY_TABS.map((tab) => {
              const active = tab.id === policy;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectPolicy(tab.id)}
                  className={`pb-2.5 text-xs transition-colors border-b-2 -mb-[1px] cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#1C1B19] text-[#1C1B19] font-semibold'
                      : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex-1 min-h-0 py-5 space-y-4 overflow-y-auto text-xs text-[#57524C] leading-relaxed">
          {content.sections.map((section) => (
            <div key={section.heading} className="space-y-1">
              <h3 className="text-[13px] font-semibold text-[#1C1B19]">{section.heading}</h3>
              <p>{section.body}</p>
            </div>
          ))}
        </div>

        <div className="pt-4 border-t border-[#EAE4DB] flex items-center justify-between gap-4 shrink-0">
          <span className="text-[11px] text-[#756F67]">{content.effectiveDate}</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] cursor-pointer"
          >
            확인
          </button>
        </div>
      </div>
    </div>
  );
}

export function PolicyPage({
  policy,
  onNavigate,
}: {
  policy: PolicyType;
  onNavigate: (path: string) => void;
}) {
  const content = POLICY_CONTENT[policy];
  const pathByPolicy: Record<PolicyType, string> = {
    refund: '/refund',
    terms: '/terms',
    privacy: '/privacy',
  };

  return (
    <section className="max-w-[900px] mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="border-b border-[#EAE4DB] pb-6">
        <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Mung-Deuktem Policy</p>
        <h1
          className="text-3xl font-medium mt-1 text-[#1C1B19]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {content.title}
        </h1>
        <p className="text-sm text-[#57524C] mt-2">{content.subtitle}</p>
      </div>

      <div className="flex items-center gap-4 border-b border-[#EAE4DB] overflow-x-auto">
        {POLICY_TABS.map((tab) => {
          const active = tab.id === policy;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onNavigate(pathByPolicy[tab.id])}
              className={`pb-3 text-sm transition-colors border-b-2 -mb-[1px] whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-[#1C1B19] text-[#1C1B19] font-semibold'
                  : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="bg-white border border-[#EAE4DB] p-6 sm:p-10 space-y-6 text-sm text-[#57524C] leading-7">
        {content.sections.map((section) => (
          <div key={section.heading} className="space-y-1.5">
            <h2 className="text-base font-semibold text-[#1C1B19]">{section.heading}</h2>
            <p>{section.body}</p>
          </div>
        ))}

        <div className="pt-6 border-t border-[#F0ECE6] flex flex-wrap items-center justify-between gap-4 text-xs text-[#756F67]">
          <span>{content.effectiveDate} · 상호: 멍 득템 · 고객센터: support@mung-deuktem.co.kr</span>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-4 py-2 bg-[#1C1B19] text-white font-medium hover:bg-[#33312E] cursor-pointer"
          >
            스토어 홈으로
          </button>
        </div>
      </div>
    </section>
  );
}