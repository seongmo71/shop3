import { OrderStatus } from '../types';

export const REFUND_DEADLINE_BUSINESS_DAYS = 3;
export const WITHDRAWAL_PERIOD_DAYS = 7;
export const PENDING_ORDER_EXPIRE_HOURS = 24;
export const DELAY_INTEREST_RATE_PERCENT = 15;

export const ORDER_STATUS_DISPLAY: Record<OrderStatus, string> = {
  pending_payment: '결제 대기',
  payment_failed: '결제 실패',
  confirmed: '결제 완료',
  preparing: '상품준비중',
  cancel_requested: '취소 요청중 (환불 진행 중)',
  shipped: '배송중',
  delivered: '배송 완료',
  return_requested: '교환·반품 신청 (환불 진행 중)',
  cancelled: '주문 취소 (환불 완료)',
};

function startOfDayKst(ms: number): Date {
  const date = new Date(ms);
  // 로컬 시간 기준 일자 경계로 정규화
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addBusinessDays(startMs: number, businessDays: number): number {
  const current = startOfDayKst(startMs);
  let remaining = Math.max(0, Math.floor(businessDays));
  while (remaining > 0) {
    current.setDate(current.getDate() + 1);
    const day = current.getDay();
    if (day !== 0 && day !== 6) {
      remaining -= 1;
    }
  }
  current.setHours(23, 59, 59, 999);
  return current.getTime();
}

export function countBusinessDaysElapsed(startMs: number, nowMs = Date.now()): number {
  const start = startOfDayKst(startMs);
  const end = startOfDayKst(nowMs);
  if (end.getTime() <= start.getTime()) return 0;

  let elapsed = 0;
  const cursor = new Date(start);
  while (cursor.getTime() < end.getTime()) {
    cursor.setDate(cursor.getDate() + 1);
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) {
      elapsed += 1;
    }
  }
  return elapsed;
}

export type RefundDeadlineSeverity = 'overdue' | 'urgent' | 'caution' | 'normal';

export interface RefundDeadlineInfo {
  requestedAtMs: number;
  deadlineMs: number;
  elapsedBusinessDays: number;
  remainingBusinessDays: number;
  severity: RefundDeadlineSeverity;
  badgeLabel: string;
  detailText: string;
  badgeClassName: string;
  priorityRank: number;
}

export function getRefundDeadlineInfo(
  requestedAtMs: number,
  nowMs = Date.now(),
): RefundDeadlineInfo {
  const deadlineMs = addBusinessDays(requestedAtMs, REFUND_DEADLINE_BUSINESS_DAYS);
  const elapsedBusinessDays = countBusinessDaysElapsed(requestedAtMs, nowMs);
  const remainingBusinessDays = REFUND_DEADLINE_BUSINESS_DAYS - elapsedBusinessDays;

  if (remainingBusinessDays < 0) {
    const overdueDays = Math.abs(remainingBusinessDays);
    return {
      requestedAtMs,
      deadlineMs,
      elapsedBusinessDays,
      remainingBusinessDays,
      severity: 'overdue',
      badgeLabel: `지연 경고 (+${overdueDays}영업일 초과)`,
      detailText: `3영업일 기한 초과 — 연 ${DELAY_INTEREST_RATE_PERCENT}% 지연이자 발생 위험`,
      badgeClassName: 'bg-[#9A4329] text-white border-[#9A4329]',
      priorityRank: 0,
    };
  }

  if (remainingBusinessDays === 0) {
    return {
      requestedAtMs,
      deadlineMs,
      elapsedBusinessDays,
      remainingBusinessDays: 1,
      severity: 'urgent',
      badgeLabel: '긴급 (오늘 마감)',
      detailText: `오늘 중 환불 미이행 시 연 ${DELAY_INTEREST_RATE_PERCENT}% 지연이자 위험`,
      badgeClassName: 'bg-[#FDF4F2] text-[#9A4329] border-[#9A4329] font-semibold',
      priorityRank: 1,
    };
  }

  if (remainingBusinessDays === 1) {
    return {
      requestedAtMs,
      deadlineMs,
      elapsedBusinessDays,
      remainingBusinessDays: 1,
      severity: 'urgent',
      badgeLabel: '긴급 (잔여 1영업일)',
      detailText: '환불 기한 1영업일 남음 — 즉시 확인 및 처리 필요',
      badgeClassName: 'bg-[#FDF4F2] text-[#9A4329] border-[#E7A290] font-semibold',
      priorityRank: 1,
    };
  }

  if (remainingBusinessDays === 2) {
    return {
      requestedAtMs,
      deadlineMs,
      elapsedBusinessDays,
      remainingBusinessDays: 2,
      severity: 'caution',
      badgeLabel: '주의 (잔여 2영업일)',
      detailText: '환불 기한 2영업일 남음',
      badgeClassName: 'bg-[#FAF5EB] text-[#8B5E12] border-[#E5D3B3]',
      priorityRank: 2,
    };
  }

  return {
    requestedAtMs,
    deadlineMs,
    elapsedBusinessDays,
    remainingBusinessDays,
    severity: 'normal',
    badgeLabel: `기한 내 (잔여 ${remainingBusinessDays}영업일)`,
    detailText: '청약철회/회수 확인 후 3영업일 이내 환불 대상',
    badgeClassName: 'bg-[#EEF5F0] text-[#245C3E] border-[#C3DEC9]',
    priorityRank: 3,
  };
}

export interface PartialRefundBreakdown {
  refundItemSubtotal: number;
  orderSubtotal: number;
  totalDiscountWon: number;
  proratedDiscountWon: number;
  refundableBeforeShipping: number;
  shippingDeductionWon: number;
  finalRefundAmount: number;
}

/**
 * 묶음 주문 중 일부 상품 환불 시 쿠폰·포인트 할인액 비례 안분 계산 (원 단위 절사)
 * 예: A(30,000) + B(20,000), 할인 5,000원 -> A 환불 시 할인 안분액 = floor(5,000 * 30,000 / 50,000) = 3,000원
 */
export function calculatePartialRefundBreakdown(params: {
  orderSubtotal: number;
  totalDiscountWon: number;
  refundItemSubtotal: number;
  shippingDeductionWon?: number;
  isSellerFault?: boolean;
}): PartialRefundBreakdown {
  const orderSubtotal = Math.max(0, Math.floor(params.orderSubtotal || 0));
  const totalDiscountWon = Math.max(0, Math.floor(params.totalDiscountWon || 0));
  const refundItemSubtotal = Math.min(
    orderSubtotal > 0 ? orderSubtotal : Number.MAX_SAFE_INTEGER,
    Math.max(0, Math.floor(params.refundItemSubtotal || 0)),
  );
  const rawShipping = Math.max(0, Math.floor(params.shippingDeductionWon || 0));
  const shippingDeductionWon = params.isSellerFault ? 0 : rawShipping;

  const proratedDiscountWon =
    orderSubtotal > 0 && totalDiscountWon > 0
      ? Math.floor((totalDiscountWon * refundItemSubtotal) / orderSubtotal)
      : 0;

  const refundableBeforeShipping = Math.max(0, refundItemSubtotal - proratedDiscountWon);
  const finalRefundAmount = Math.max(0, refundableBeforeShipping - shippingDeductionWon);

  return {
    refundItemSubtotal,
    orderSubtotal,
    totalDiscountWon,
    proratedDiscountWon,
    refundableBeforeShipping,
    shippingDeductionWon,
    finalRefundAmount,
  };
}

export interface PaymentFailureGuide {
  code: string;
  title: string;
  cause: string;
  action: string;
  retryable: boolean;
}

const TOSS_FAILURE_GUIDE_MAP: Record<string, Omit<PaymentFailureGuide, 'code'>> = {
  EXCEED_MAX_PAYMENT_AMOUNT: {
    title: '결제 한도 초과',
    cause: '카드 일일 또는 회당 결제 한도를 초과했습니다.',
    action: '카드사 앱에서 일시 한도를 조정하거나 다른 결제 수단(계좌이체·다른 카드)으로 다시 시도해 주세요.',
    retryable: true,
  },
  EXCEED_MAX_DAILY_PAYMENT_COUNT: {
    title: '일일 결제 횟수 초과',
    cause: '해당 카드의 하루 결제 가능 횟수를 초과했습니다.',
    action: '다른 결제 수단을 이용하시거나 다음 날 다시 결제를 진행해 주세요.',
    retryable: true,
  },
  EXCEED_MAX_CARD_INSTALLMENT_PLAN: {
    title: '할부 개월 수 초과',
    cause: '선택하신 카드에서 지원하지 않는 할부 개월 수입니다.',
    action: '할부 개월 수를 줄이거나 일시불로 다시 결제해 주세요.',
    retryable: true,
  },
  INSUFFICIENT_BALANCE: {
    title: '잔액 부족',
    cause: '체크카드 또는 연결 계좌의 잔액이 부족합니다.',
    action: '계좌 잔액을 확인·충전하신 뒤 다시 시도하거나 다른 결제 수단을 선택해 주세요.',
    retryable: true,
  },
  REJECT_CARD_COMPANY: {
    title: '카드사 승인 거절',
    cause: '카드사 정책, 잔액 부족 또는 한도 초과로 승인이 거절되었습니다.',
    action: '카드사 고객센터에서 거절 사유를 확인하시거나 다른 카드·결제 수단으로 다시 시도해 주세요.',
    retryable: true,
  },
  REJECT_CARD_PAYMENT: {
    title: '카드 한도/잔액 초과 또는 승인 거절',
    cause: '한도 초과, 잔액 부족 또는 부정 사용 방지 제한으로 결제가 승인되지 않았습니다.',
    action: '카드 한도 및 잔액을 확인하신 뒤 다시 결제를 진행해 주세요.',
    retryable: true,
  },
  INVALID_STOPPED_CARD: {
    title: '정지된 카드',
    cause: '분실 신고 또는 일시 정지된 카드입니다.',
    action: '다른 정상 카드를 사용하시거나 카드사에 정지 해제를 요청해 주세요.',
    retryable: true,
  },
  INVALID_CARD_EXPIRATION: {
    title: '카드 유효기간 오류',
    cause: '입력하신 카드의 유효기간이 올바르지 않거나 만료되었습니다.',
    action: '카드 앞면의 유효기간(MM/YY)을 다시 확인하고 입력해 주세요.',
    retryable: true,
  },
  INVALID_CARD_NUMBER: {
    title: '카드 번호 오류',
    cause: '입력하신 카드 번호가 올바르지 않습니다.',
    action: '카드 번호를 다시 확인하신 뒤 정확히 입력해 주세요.',
    retryable: true,
  },
  INVALID_PASSWORD: {
    title: '결제 비밀번호 오류',
    cause: '카드 또는 간편결제 비밀번호가 일치하지 않습니다.',
    action: '비밀번호를 다시 확인하거나 비밀번호 재설정 후 재시도해 주세요.',
    retryable: true,
  },
  INVALID_REJECT_CARD: {
    title: '사용 불가 카드',
    cause: '온라인 결제에 사용할 수 없는 카드입니다.',
    action: '다른 결제 수단으로 다시 시도해 주세요.',
    retryable: true,
  },
  INVALID_CVV: {
    title: '보안 코드(CVC) 오류',
    cause: '카드 뒷면의 보안 코드 3자리가 올바르지 않습니다.',
    action: '보안 코드를 정확히 확인한 뒤 다시 시도해 주세요.',
    retryable: true,
  },
  FDS_ERROR: {
    title: '이상 거래 감지(보안 차단)',
    cause: '카드사 보안 시스템에서 일시적으로 결제를 차단했습니다.',
    action: '카드사 본인 확인 후 다시 시도하거나 다른 결제 수단을 이용해 주세요.',
    retryable: true,
  },
  PAY_PROCESS_CANCELED: {
    title: '결제가 취소되었습니다',
    cause: '고객님께서 결제 창을 닫았거나 결제를 취소하셨습니다.',
    action: '주문을 원하시면 장바구니에서 다시 결제를 진행해 주세요.',
    retryable: true,
  },
  USER_CANCEL: {
    title: '결제가 취소되었습니다',
    cause: '고객님께서 결제 진행 중 취소하셨습니다.',
    action: '사용하려던 포인트는 차감되지 않았습니다. 언제든 다시 결제하실 수 있습니다.',
    retryable: true,
  },
  BELOW_MINIMUM_AMOUNT: {
    title: '최소 결제 금액 미달',
    cause: '선택한 결제 수단의 최소 결제 가능 금액보다 주문 금액이 적습니다.',
    action: '포인트 사용량을 조정하거나 다른 결제 수단을 선택해 주세요.',
    retryable: true,
  },
  ALREADY_PROCESSED_PAYMENT: {
    title: '이미 처리된 결제',
    cause: '중복 요청을 방지하기 위해 추가 승인이 차단되었습니다.',
    action: '마이페이지 주문 내역에서 결제 완료 여부를 먼저 확인해 주세요.',
    retryable: false,
  },
  DUPLICATED_ORDER_ID: {
    title: '중복 주문번호 감지',
    cause: '이미 생성된 주문번호로 결제가 중복 요청되었습니다.',
    action: '장바구니에서 새 주문으로 다시 결제를 진행해 주세요.',
    retryable: true,
  },
  PROVIDER_ERROR: {
    title: '결제사 일시 오류',
    cause: '카드사 또는 결제대행사 시스템의 일시적인 지연이 발생했습니다.',
    action: '잠시 후 다시 시도하시거나 다른 결제 수단을 선택해 주세요.',
    retryable: true,
  },
  NOT_AVAILABLE_PAYMENT: {
    title: '결제 수단 이용 불가',
    cause: '현재 해당 결제 수단이 점검 중이거나 일시 제한되었습니다.',
    action: '잠시 후 다시 시도하거나 다른 결제 수단을 이용해 주세요.',
    retryable: true,
  },
  CONFIRM_ERROR: {
    title: '결제 승인 검증 실패',
    cause: '서버에서 주문 금액 또는 승인 정보를 검증하는 중 문제가 발생했습니다.',
    action: '실제 결제 금액이 청구되지 않았는지 확인 후 다시 시도하시거나 고객센터로 문의해 주세요.',
    retryable: true,
  },
  AUTH_REQUIRED: {
    title: '로그인 세션 확인 필요',
    cause: '결제 승인 중 로그인 세션이 만료되었거나 확인되지 않았습니다.',
    action: '다시 로그인하신 뒤 마이페이지 주문 내역을 확인해 주세요.',
    retryable: false,
  },
};

export function getPaymentFailureGuide(
  rawCode: string,
  fallbackMessage?: string,
): PaymentFailureGuide {
  const normalized = (rawCode || 'PAYMENT_FAILED').trim().toUpperCase();
  const matched = TOSS_FAILURE_GUIDE_MAP[normalized];
  if (matched) {
    return {
      code: normalized,
      ...matched,
    };
  }

  const lowerMsg = (fallbackMessage || '').toLowerCase();
  if (lowerMsg.includes('한도')) {
    return { code: normalized, ...TOSS_FAILURE_GUIDE_MAP.EXCEED_MAX_PAYMENT_AMOUNT };
  }
  if (lowerMsg.includes('잔액')) {
    return { code: normalized, ...TOSS_FAILURE_GUIDE_MAP.INSUFFICIENT_BALANCE };
  }
  if (lowerMsg.includes('유효기간')) {
    return { code: normalized, ...TOSS_FAILURE_GUIDE_MAP.INVALID_CARD_EXPIRATION };
  }
  if (lowerMsg.includes('취소')) {
    return { code: normalized, ...TOSS_FAILURE_GUIDE_MAP.PAY_PROCESS_CANCELED };
  }
  if (lowerMsg.includes('비밀번호')) {
    return { code: normalized, ...TOSS_FAILURE_GUIDE_MAP.INVALID_PASSWORD };
  }

  return {
    code: normalized,
    title: '결제 승인에 실패했습니다',
    cause: fallbackMessage?.trim() || '결제 진행 중 일시적인 오류 또는 인증 실패가 발생했습니다.',
    action: '카드 정보·한도·네트워크 상태를 확인한 뒤 다시 시도하시거나 다른 결제 수단을 선택해 주세요.',
    retryable: true,
  };
}

export function formatRemainingExpireText(expiresAtMs: number | undefined, createdAtMs: number): string {
  const effectiveExpires = expiresAtMs ?? createdAtMs + PENDING_ORDER_EXPIRE_HOURS * 60 * 60 * 1000;
  const diffMs = effectiveExpires - Date.now();
  if (diffMs <= 0) return '24시간 만료됨 (정리 대상)';
  const hours = Math.floor(diffMs / (60 * 60 * 1000));
  const minutes = Math.floor((diffMs % (60 * 60 * 1000)) / (60 * 1000));
  if (hours <= 0) return `만료까지 ${minutes}분`;
  return `만료까지 ${hours}시간 ${minutes}분`;
}
