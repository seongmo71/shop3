import {
  CartItem,
  MembershipTier,
  OrderItemRecord,
  OrderRecord,
  PointsHistoryEntry,
  ShippingForm,
  UserPrivateContact,
  UserProfile,
} from '../types';
import { isValidUsername, normalizeUsername } from './authUtils';
import { supabase } from './supabase';

export interface MemberSnapshot {
  schemaReady: boolean;
  profile: UserProfile | null;
  contact: UserPrivateContact | null;
  pointsHistory: PointsHistoryEntry[];
  orders: OrderRecord[];
  ordersTotalCount: number;
  wishlistIds: number[];
}

function isMissingSchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

function toMs(isoString: string | null | undefined): number {
  if (!isoString) return Date.now();
  const parsed = Date.parse(isoString);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

const BASE_ORDER_SELECT_COLUMNS =
  'id, user_id, order_number, items_summary, item_count, subtotal, points_used, points_earned, discount_won, total_amount, status, tracking_number, recipient_name, phone, postcode, address, address_detail, delivery_request, created_at, updated_at';

const FULL_ORDER_SELECT_COLUMNS = `${BASE_ORDER_SELECT_COLUMNS}, payment_provider, payment_key, payment_method, paid_at, refunded_amount, request_reason, requested_at, expires_at`;

function isMissingPaymentColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42703' ||
    msg.includes('payment_provider') ||
    msg.includes('payment_key') ||
    msg.includes('payment_method') ||
    msg.includes('paid_at') ||
    msg.includes('refunded_amount') ||
    msg.includes('request_reason') ||
    msg.includes('requested_at') ||
    msg.includes('expires_at')
  );
}

function mapOrderRow(row: Record<string, unknown>): OrderRecord {
  const paidAtRaw = row.paid_at as string | null | undefined;
  return {
    id: String(row.id),
    uid: String(row.user_id),
    orderNumber: String(row.order_number),
    itemsSummary: String(row.items_summary),
    itemCount: Number(row.item_count),
    subtotal: Number(row.subtotal),
    pointsUsed: Number(row.points_used),
    pointsEarned: Number(row.points_earned),
    discountWon: Number(row.discount_won),
    totalAmount: Number(row.total_amount),
    refundedAmount: Number(row.refunded_amount ?? 0),
    status: row.status as OrderRecord['status'],
    requestReason:
      typeof row.request_reason === 'string' && row.request_reason.trim()
        ? row.request_reason.trim()
        : undefined,
    requestedAtMs: row.requested_at ? toMs(row.requested_at as string) : undefined,
    expiresAtMs: row.expires_at ? toMs(row.expires_at as string) : undefined,
    paymentProvider: (row.payment_provider as OrderRecord['paymentProvider']) || undefined,
    paymentKey: typeof row.payment_key === 'string' && row.payment_key ? row.payment_key : undefined,
    paymentMethod:
      typeof row.payment_method === 'string' && row.payment_method ? row.payment_method : undefined,
    paidAtMs: paidAtRaw ? toMs(paidAtRaw) : undefined,
    trackingNumber: String(row.tracking_number ?? ''),
    recipientName: String(row.recipient_name),
    phone: String(row.phone),
    postcode: String(row.postcode ?? ''),
    address: String(row.address),
    addressDetail: String(row.address_detail ?? ''),
    deliveryRequest: String(row.delivery_request ?? ''),
    createdAtMs: toMs(row.created_at as string | null | undefined),
    updatedAtMs: toMs(row.updated_at as string | null | undefined),
  };
}

export async function ensureMemberAccount(fallbackName?: string): Promise<{ schemaReady: boolean }> {
  const { error } = await supabase.rpc('ensure_member_account', {
    p_display_name: fallbackName?.trim() || null,
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      return { schemaReady: false };
    }
    throw new Error(error.message || '회원 계정 초기화 중 오류가 발생했습니다.');
  }

  return { schemaReady: true };
}

export async function checkUsernameAvailable(
  username: string,
): Promise<{ schemaReady: boolean; available: boolean }> {
  const normalized = normalizeUsername(username);
  if (!isValidUsername(normalized)) {
    return { schemaReady: true, available: false };
  }

  const { data, error } = await supabase.rpc('check_username_available', {
    p_username: normalized,
  });

  if (error) {
    if (isMissingSchemaError(error) || error.code === 'MISSING_ENV') {
      return { schemaReady: false, available: false };
    }
    throw new Error(error.message || '아이디 중복 확인 중 오류가 발생했습니다.');
  }

  return { schemaReady: true, available: Boolean(data) };
}

export async function loadMemberState(userId: string): Promise<MemberSnapshot> {
  let profileRes = await supabase
    .from('member_profiles')
    .select('id, display_name, username, tier, points, total_spent, welcome_bonus_claimed, role, is_withdrawn, age_14_confirmed_at, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();

  if (
    profileRes.error &&
    (profileRes.error.code === '42703' ||
      (profileRes.error.message || '').toLowerCase().includes('age_14_confirmed_at'))
  ) {
    profileRes = (await supabase
      .from('member_profiles')
      .select('id, display_name, username, tier, points, total_spent, welcome_bonus_claimed, role, is_withdrawn, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()) as typeof profileRes;
  }

  if (
    profileRes.error &&
    (profileRes.error.code === '42703' ||
      (profileRes.error.message || '').toLowerCase().includes('is_withdrawn'))
  ) {
    profileRes = (await supabase
      .from('member_profiles')
      .select('id, display_name, username, tier, points, total_spent, welcome_bonus_claimed, role, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()) as typeof profileRes;
  }

  if (
    profileRes.error &&
    (profileRes.error.code === '42703' ||
      (profileRes.error.message || '').toLowerCase().includes('username') ||
      (profileRes.error.message || '').toLowerCase().includes('role'))
  ) {
    profileRes = (await supabase
      .from('member_profiles')
      .select('id, display_name, tier, points, total_spent, welcome_bonus_claimed, role, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()) as typeof profileRes;
  }

  if (
    profileRes.error &&
    (profileRes.error.code === '42703' ||
      (profileRes.error.message || '').toLowerCase().includes('role'))
  ) {
    profileRes = (await supabase
      .from('member_profiles')
      .select('id, display_name, tier, points, total_spent, welcome_bonus_claimed, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()) as typeof profileRes;
  }

  const [contactRes, historyRes, ordersRes, wishlistRes] = await Promise.all([
    supabase
      .from('member_contacts')
      .select('user_id, email, phone, postcode, address, address_detail, updated_at')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('points_history')
      .select('id, user_id, label, amount, type, order_id, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('orders')
      .select(FULL_ORDER_SELECT_COLUMNS, { count: 'exact' })
      .eq('user_id', userId)
      .not('status', 'in', '(pending_payment,payment_failed)')
      .order('created_at', { ascending: false })
      .limit(30)
      .then(async (res) => {
        if (res.error && isMissingPaymentColumnError(res.error)) {
          return supabase
            .from('orders')
            .select(BASE_ORDER_SELECT_COLUMNS, { count: 'exact' })
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(30);
        }
        return res;
      }),
    supabase
      .from('wishlist_items')
      .select('product_id')
      .eq('user_id', userId)
      .limit(50),
  ]);

  const errors = [profileRes.error, contactRes.error, historyRes.error, ordersRes.error, wishlistRes.error];
  if (errors.some((err) => isMissingSchemaError(err))) {
    return {
      schemaReady: false,
      profile: null,
      contact: null,
      pointsHistory: [],
      orders: [],
      ordersTotalCount: 0,
      wishlistIds: [],
    };
  }

  const firstError = errors.find(Boolean);
  if (firstError) {
    throw new Error(firstError.message || '회원 데이터를 불러오지 못했습니다.');
  }

  const profileData = profileRes.data as Record<string, unknown> | null;
  const profile: UserProfile | null = profileData
    ? {
        uid: String(profileData.id),
        displayName: String(profileData.display_name),
        username:
          typeof profileData.username === 'string' && profileData.username.trim()
            ? profileData.username.trim()
            : undefined,
        tier: profileData.tier as MembershipTier,
        points: Number(profileData.points ?? 0),
        totalSpent: Number(profileData.total_spent ?? 0),
        welcomeBonusClaimed: Boolean(profileData.welcome_bonus_claimed),
        role: profileData.role === 'admin' ? 'admin' : 'member',
        isWithdrawn: Boolean(profileData.is_withdrawn),
        age14ConfirmedAt:
          typeof profileData.age_14_confirmed_at === 'string'
            ? profileData.age_14_confirmed_at
            : null,
        createdAtMs: toMs(profileData.created_at as string | null | undefined),
        updatedAtMs: toMs(profileData.updated_at as string | null | undefined),
      }
    : null;

  const contact: UserPrivateContact | null = contactRes.data
    ? {
        uid: String(contactRes.data.user_id),
        email: String(contactRes.data.email ?? ''),
        phone: String(contactRes.data.phone ?? ''),
        postcode: String(contactRes.data.postcode ?? ''),
        address: String(contactRes.data.address ?? ''),
        addressDetail: String(contactRes.data.address_detail ?? ''),
        updatedAtMs: toMs(contactRes.data.updated_at),
      }
    : null;

  const pointsHistory: PointsHistoryEntry[] = (historyRes.data || []).map((row) => ({
    id: String(row.id),
    uid: String(row.user_id),
    label: String(row.label),
    amount: Number(row.amount),
    type: row.type as PointsHistoryEntry['type'],
    orderId: String(row.order_id ?? ''),
    createdAtMs: toMs(row.created_at),
  }));

  const orders: OrderRecord[] = (ordersRes.data || []).map((row) =>
    mapOrderRow(row as Record<string, unknown>),
  );

  const wishlistIds = (wishlistRes.data || []).map((row) => Number(row.product_id));

  return {
    schemaReady: true,
    profile,
    contact,
    pointsHistory,
    orders,
    ordersTotalCount: typeof ordersRes.count === 'number' ? ordersRes.count : orders.length,
    wishlistIds,
  };
}

export async function fetchOrdersPage(
  userId: string,
  offset: number,
  limit = 5,
): Promise<OrderRecord[]> {
  const safeOffset = Math.max(0, Math.floor(offset));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  let { data, error } = await supabase
    .from('orders')
    .select(FULL_ORDER_SELECT_COLUMNS)
    .eq('user_id', userId)
    .not('status', 'in', '(pending_payment,payment_failed)')
    .order('created_at', { ascending: false })
    .range(safeOffset, safeOffset + safeLimit - 1);

  if (error && isMissingPaymentColumnError(error)) {
    const fallback = await supabase
      .from('orders')
      .select(BASE_ORDER_SELECT_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(safeOffset, safeOffset + safeLimit - 1);
    data = fallback.data as typeof data;
    error = fallback.error;
  }

  if (error) {
    throw new Error(error.message || '추가 주문 내역을 불러오지 못했습니다.');
  }

  return (data || []).map((row) => mapOrderRow(row as Record<string, unknown>));
}

export async function updateMemberDisplayName(displayName: string): Promise<void> {
  const trimmed = displayName.trim().slice(0, 60);
  if (!trimmed) throw new Error('이름을 1자 이상 입력해 주세요.');
  const { error } = await supabase.rpc('update_member_display_name', {
    p_display_name: trimmed,
  });
  if (error) {
    throw new Error(error.message || '회원 이름 변경에 실패했습니다.');
  }
}

export async function updateMemberPhone(userId: string, email: string, phone: string): Promise<void> {
  const cleaned = phone.replace(/[^0-9+\-\s]/g, '').trim().slice(0, 30);
  if (cleaned.length < 8) throw new Error('휴대전화번호를 정확히 입력해 주세요.');
  const { error } = await supabase
    .from('member_contacts')
    .upsert(
      {
        user_id: userId,
        email: email.trim(),
        phone: cleaned,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
  if (error) {
    throw new Error(error.message || '휴대전화번호 저장에 실패했습니다.');
  }
}

export async function syncOAuthContactPhone(
  userId: string,
  email: string,
  rawPhone: string | undefined,
): Promise<string | null> {
  if (!rawPhone) return null;
  const cleaned = rawPhone.replace(/[^0-9+\-\s]/g, '').trim().slice(0, 30);
  if (cleaned.length < 8) return null;
  const { error } = await supabase
    .from('member_contacts')
    .upsert(
      {
        user_id: userId,
        email: email.trim(),
        phone: cleaned,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
  if (error) {
    return null;
  }
  return cleaned;
}

export async function toggleMemberWishlist(
  userId: string,
  productId: number,
  currentlyLiked: boolean,
): Promise<void> {
  if (currentlyLiked) {
    const { error } = await supabase
      .from('wishlist_items')
      .delete()
      .eq('user_id', userId)
      .eq('product_id', productId);
    if (error && !isMissingSchemaError(error)) {
      throw new Error(error.message || '찜 해제에 실패했습니다.');
    }
  } else {
    const { error } = await supabase.from('wishlist_items').insert({
      user_id: userId,
      product_id: productId,
    });
    if (error && !isMissingSchemaError(error)) {
      throw new Error(error.message || '찜 등록에 실패했습니다.');
    }
  }
}

export async function placeOrderAtomic(params: {
  cartItems: CartItem[];
  shippingForm: ShippingForm;
  pointsToUse: number;
}): Promise<{ orderNumber: string; pointsEarned: number; totalAmount: number }> {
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
    name: item.name,
    option: item.option,
    price: item.price,
    quantity: item.quantity,
  }));

  const { data, error } = await supabase.rpc('place_order_with_points', {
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
    if (isMissingSchemaError(error)) {
      throw new Error('Supabase DB 테이블이 아직 생성되지 않았습니다. supabase/schema.sql을 SQL Editor에서 실행해 주세요.');
    }
    throw new Error(error.message || '주문 처리 중 오류가 발생했습니다.');
  }

  const receipt = data as { orderNumber: string; pointsEarned: number; totalAmount: number };
  return {
    orderNumber: String(receipt.orderNumber),
    pointsEarned: Number(receipt.pointsEarned ?? 0),
    totalAmount: Number(receipt.totalAmount ?? 0),
  };
}

export async function cancelMemberOrder(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_member_order', {
    p_order_id: orderId,
  });
  if (error) {
    throw new Error(error.message || '주문 취소에 실패했습니다.');
  }
}

export async function fetchOrderItems(orderId: string): Promise<OrderItemRecord[]> {
  const { data, error } = await supabase
    .from('order_items')
    .select('id, user_id, order_id, product_id, name, option, price, quantity')
    .eq('order_id', orderId)
    .limit(30);

  if (error) {
    throw new Error(error.message || '주문 품목을 불러오지 못했습니다.');
  }

  return (data || []).map((row) => ({
    id: String(row.id),
    uid: String(row.user_id),
    orderId: String(row.order_id),
    productId: Number(row.product_id),
    name: String(row.name),
    option: String(row.option),
    price: Number(row.price),
    quantity: Number(row.quantity),
  }));
}

export const ACTIVE_WITHDRAWAL_BLOCKING_STATUSES: OrderRecord['status'][] = [
  'confirmed',
  'preparing',
  'cancel_requested',
  'shipped',
  'return_requested',
];

export function countActiveOrdersBlockingWithdrawal(orders: OrderRecord[]): number {
  return orders.filter((order) => ACTIVE_WITHDRAWAL_BLOCKING_STATUSES.includes(order.status)).length;
}

export async function checkRejoinAllowed(params: {
  email?: string;
  username?: string;
}): Promise<{ schemaReady: boolean; allowed: boolean; blockedUntil: string | null }> {
  const { data, error } = await supabase.rpc('check_rejoin_allowed', {
    p_email: params.email?.trim() || null,
    p_username: params.username?.trim() || null,
  });

  if (error) {
    if (isMissingSchemaError(error) || error.code === 'MISSING_ENV') {
      return { schemaReady: false, allowed: true, blockedUntil: null };
    }
    throw new Error(error.message || '재가입 제한 확인 중 오류가 발생했습니다.');
  }

  const res = (data || {}) as { allowed?: boolean; blockedUntil?: string | null };
  return {
    schemaReady: true,
    allowed: res.allowed !== false,
    blockedUntil: typeof res.blockedUntil === 'string' ? res.blockedUntil : null,
  };
}

export async function updateMemberContactEmail(newEmail: string): Promise<void> {
  const cleaned = newEmail.trim().toLowerCase();
  if (!cleaned) {
    throw new Error('새 이메일 주소를 입력해 주세요.');
  }
  const { error } = await supabase.rpc('update_member_contact_email', {
    p_email: cleaned,
  });
  if (error) {
    if (isMissingSchemaError(error)) {
      throw new Error('Supabase DB에 최신 계정 보안 SQL이 적용되지 않았습니다. SQL Editor에서 마이그레이션을 실행해 주세요.');
    }
    throw new Error(error.message || '이메일 변경 저장에 실패했습니다.');
  }
}

export async function withdrawMemberAccount(reason = ''): Promise<{
  withdrawn: boolean;
  blockedUntil: string;
  retentionUntil: string;
}> {
  const { data, error } = await supabase.rpc('withdraw_member_account', {
    p_reason: reason.trim().slice(0, 200),
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      throw new Error(
        '회원 탈퇴 처리 SQL이 DB에 아직 적용되지 않았습니다. Supabase SQL Editor에서 최신 마이그레이션 SQL을 실행해 주세요.',
      );
    }
    throw new Error(error.message || '회원 탈퇴 처리 중 오류가 발생했습니다.');
  }

  const res = (data || {}) as {
    withdrawn?: boolean;
    blockedUntil?: string;
    retentionUntil?: string;
  };

  return {
    withdrawn: Boolean(res.withdrawn),
    blockedUntil: String(res.blockedUntil || ''),
    retentionUntil: String(res.retentionUntil || ''),
  };
}

export async function confirmAge14Plus(): Promise<{ schemaReady: boolean; confirmedAt: string }> {
  const { data, error } = await supabase.rpc('confirm_age_14_plus');
  if (error) {
    if (isMissingSchemaError(error) || error.code === '42703') {
      return { schemaReady: false, confirmedAt: new Date().toISOString() };
    }
    throw new Error(error.message || '만 14세 이상 확인 저장에 실패했습니다.');
  }
  return {
    schemaReady: true,
    confirmedAt: typeof data === 'string' ? data : new Date().toISOString(),
  };
}

