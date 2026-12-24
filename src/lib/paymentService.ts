import { CartItem, OrderReceipt, OrderStatus, PendingOrderResult, ShippingForm } from '../types';
import { supabase } from './supabase';

const PENDING_ORDER_SOURCE_KEY = 'mung-shop-pending-order-source';

function normalizeEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

function normalizeSupabaseUrl(value: unknown): string {
  return normalizeEnvValue(value)
    .replace(/\/(rest|auth|realtime|storage|functions)\/v\d+\/?$/i, '')
    .replace(/\/+$/, '');
}

export function getTossClientKey(): string {
  return normalizeEnvValue(import.meta.env.VITE_TOSS_CLIENT_KEY);
}

export function isTossPaymentsConfigured(): boolean {
  return Boolean(getTossClientKey());
}

export function savePendingOrderSource(orderNumber: string, isDirectOrder: boolean): void {
  try {
    sessionStorage.setItem(
      PENDING_ORDER_SOURCE_KEY,
      JSON.stringify({ orderNumber, isDirectOrder }),
    );
  } catch {
    // ignore storage errors
  }
}

export function consumePendingOrderSource(orderNumber: string): boolean | null {
  try {
    const raw = sessionStorage.getItem(PENDING_ORDER_SOURCE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { orderNumber?: string; isDirectOrder?: boolean };
    if (parsed.orderNumber === orderNumber) {
      sessionStorage.removeItem(PENDING_ORDER_SOURCE_KEY);
      return Boolean(parsed.isDirectOrder);
    }
    return null;
  } catch {
    return null;
  }
}

async function callSupabaseEdgeFunction<T>(
  functionName: 'toss-confirm' | 'toss-cancel',
  body: Record<string, unknown>,
): Promise<T> {
  const supabaseUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
  const supabaseKey =
    normalizeEnvValue(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) ||
    normalizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

  if (!/^https?:\/\/.+/.test(supabaseUrl) || !supabaseKey) {
    throw new Error('Supabase 환경 변수가 설정되지 않았습니다.');
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  const accessToken = session?.access_token;
  if (!accessToken) {
    throw new Error('로그인이 필요합니다. 다시 로그인해 주세요.');
  }

  const resp = await fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: supabaseKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
  } & T;

  if (!resp.ok) {
    throw new Error(payload.error || payload.message || '결제 서버 처리 중 오류가 발생했습니다.');
  }

  return payload;
}

export async function createPendingOrder(params: {
  cartItems: CartItem[];
  shippingForm: ShippingForm;
  pointsToUse: number;
}): Promise<PendingOrderResult> {
  const { cartItems, shippingForm, pointsToUse } = params;

  const recipientName = shippingForm.recipientName.trim().slice(0, 60);
  const phone = shippingForm.phone.trim().slice(0, 30);
  const postcode = shippingForm.postcode.trim().slice(0, 20);
  const address = shippingForm.address.trim().slice(0, 200);
  const addressDetail = shippingForm.addressDetail.trim().slice(0, 120);
  const deliveryRequest = shippingForm.request.trim().slice(0, 200);

  if (!recipientName || phone.length < 6 || address.length < 2) {
    throw new Error('수령인 이름, 연락처(6자 이상), 주소를 정확히 입력해 주세요.');
  }
  if (cartItems.length === 0) {
    throw new Error('장바구니에 담긴 상품이 없습니다.');
  }

  const itemsPayload = cartItems.map((item) => ({
    id: item.id,
    quantity: item.quantity,
  }));

  const { data, error } = await supabase.rpc('create_pending_order', {
    p_items: itemsPayload,
    p_points_to_use: Math.max(0, Math.floor(Number(pointsToUse) || 0)),
    p_recipient_name: recipientName,
    p_phone: phone,
    p_postcode: postcode,
    p_address: address,
    p_address_detail: addressDetail,
    p_delivery_request: deliveryRequest,
  });

  if (error) {
    const code = error.code || '';
    const msg = (error.message || '').toLowerCase();
    if (
      code === 'PGRST202' ||
      code === '42883' ||
      msg.includes('could not find the function') ||
      msg.includes('does not exist')
    ) {
      throw new Error(
        '토스 결제 DB 마이그레이션이 아직 실행되지 않았습니다. Supabase SQL Editor에서 supabase/migrations/20261224_toss_payments.sql을 실행해 주세요.',
      );
    }
    throw new Error(error.message || '주문 생성 중 오류가 발생했습니다.');
  }

  const result = data as Record<string, unknown>;
  return {
    requiresPayment: Boolean(result.requiresPayment),
    orderId: String(result.orderId),
    orderNumber: String(result.orderNumber),
    orderName: String(result.orderName || '멍득템 상품 주문'),
    amount: Number(result.amount ?? 0),
    totalAmount: Number(result.totalAmount ?? 0),
    pointsUsed: Number(result.pointsUsed ?? 0),
    pointsEarned: Number(result.pointsEarned ?? 0),
  };
}

export async function confirmTossPayment(params: {
  paymentKey: string;
  orderId: string;
  amount: number;
}): Promise<OrderReceipt> {
  const payload = await callSupabaseEdgeFunction<{
    orderNumber: string;
    pointsEarned?: number;
    totalAmount?: number;
    paymentMethod?: string;
    alreadyConfirmed?: boolean;
  }>('toss-confirm', {
    paymentKey: params.paymentKey,
    orderId: params.orderId,
    amount: params.amount,
  });

  return {
    orderNumber: String(payload.orderNumber),
    pointsEarned: Number(payload.pointsEarned ?? 0),
    totalAmount: Number(payload.totalAmount ?? 0),
    paymentMethod: typeof payload.paymentMethod === 'string' ? payload.paymentMethod : undefined,
    alreadyConfirmed: Boolean(payload.alreadyConfirmed),
  };
}

export interface CancelOrderPaymentResult {
  orderId?: string;
  status?: OrderStatus;
  refundedAmount?: number;
  partial?: boolean;
}

export async function cancelOrderWithPayment(
  orderId: string,
  cancelReason = '고객 요청 취소',
  cancelAmount?: number,
): Promise<CancelOrderPaymentResult> {
  const body: Record<string, unknown> = {
    orderId,
    cancelReason: cancelReason.trim().slice(0, 200) || '고객 요청 취소',
  };
  if (typeof cancelAmount === 'number' && Number.isFinite(cancelAmount) && cancelAmount > 0) {
    body.cancelAmount = Math.trunc(cancelAmount);
  }
  const payload = await callSupabaseEdgeFunction<CancelOrderPaymentResult>('toss-cancel', body);
  return {
    orderId: typeof payload.orderId === 'string' ? payload.orderId : orderId,
    status: typeof payload.status === 'string' ? (payload.status as OrderStatus) : undefined,
    refundedAmount:
      typeof payload.refundedAmount === 'number' && Number.isFinite(payload.refundedAmount)
        ? payload.refundedAmount
        : undefined,
    partial: Boolean(payload.partial),
  };
}

export async function requestOrderAction(
  orderId: string,
  action: 'cancel_request' | 'return_request',
  reason: string,
): Promise<{ status: OrderStatus; requestReason: string }> {
  const cleanedReason =
    reason.trim().slice(0, 300) || (action === 'cancel_request' ? '고객 취소 요청' : '고객 교환/반품 신청');
  const { data, error } = await supabase.rpc('request_order_action', {
    p_order_id: orderId,
    p_action: action,
    p_reason: cleanedReason,
  });

  if (error) {
    const code = error.code || '';
    const msg = (error.message || '').toLowerCase();
    if (
      code === 'PGRST202' ||
      code === '42883' ||
      msg.includes('could not find the function') ||
      msg.includes('does not exist')
    ) {
      throw new Error(
        '주문 취소/반품 요청 DB 마이그레이션이 아직 실행되지 않았습니다. Supabase SQL Editor에서 supabase/migrations/20261224_order_lifecycle_refunds.sql을 실행해 주세요.',
      );
    }
    throw new Error(error.message || '요청 처리 중 오류가 발생했습니다.');
  }

  const result = (data ?? {}) as Record<string, unknown>;
  const fallbackStatus: OrderStatus =
    action === 'cancel_request' ? 'cancel_requested' : 'return_requested';
  return {
    status:
      typeof result.status === 'string' ? (result.status as OrderStatus) : fallbackStatus,
    requestReason:
      typeof result.requestReason === 'string' ? result.requestReason : cleanedReason,
  };
}
