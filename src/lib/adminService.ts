import {
  AdminMemberRecord,
  ManagedProduct,
  MembershipTier,
  NoticeCategory,
  NoticeRecord,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  Product,
  ProductCategory,
  ProductDetailSections,
  QnaCategory,
  QnaRecord,
} from '../types';
import { formatBadges, parseBadges } from './badgeUtils';
import { compressImageForUpload } from './imageUtils';
import { supabase } from './supabase';

export interface AdminSnapshot {
  schemaReady: boolean;
  orders: OrderRecord[];
  members: AdminMemberRecord[];
  products: ManagedProduct[];
  notices: NoticeRecord[];
  qnaItems: QnaRecord[];
}

function isMissingSchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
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

function formatDateDots(isoString: string | null | undefined): string {
  const date = new Date(toMs(isoString));
  return `${date.getFullYear()}. ${String(date.getMonth() + 1).padStart(2, '0')}. ${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

const VALID_PRODUCT_CATEGORIES: readonly ProductCategory[] = [
  '사료',
  '간식',
  '위생',
  '놀이',
  '의류',
];

function normalizeProductCategory(raw: unknown): ProductCategory {
  const value = String(raw ?? '').trim() as ProductCategory;
  return VALID_PRODUCT_CATEGORIES.includes(value) ? value : '사료';
}

export function sanitizeImageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // For HTTP(S) URLs, validate strictly with URL parser
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      // fall through to error
    }
    throw new Error('이미지 주소는 /로 시작하는 경로 또는 http(s):// URL만 허용됩니다.');
  }

  // Block protocol-relative URLs and non-http(s) schemes (e.g. javascript:, data:)
  // Note: allow single-letter Windows drive letters only if ever rejected cleanly below
  if (trimmed.startsWith('//') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    throw new Error('이미지 주소는 /로 시작하는 경로 또는 http(s):// URL만 허용됩니다.');
  }

  // Normalize Windows backslashes ("public\images\products\snack1.jpg") to URL slashes
  let normalized = trimmed.replace(/\\/g, '/');
  if (normalized.includes('..') || normalized.includes('//')) {
    throw new Error('올바르지 않은 이미지 경로입니다.');
  }

  // Strip leading "./", "/", and optional "public/" so Vite serves it from /images/...
  normalized = normalized.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
  normalized = normalized.replace(/^public\/+/i, '');
  if (!normalized || normalized.includes('..')) {
    throw new Error('올바르지 않은 이미지 경로입니다.');
  }

  return `/${normalized}`;
}

const PRODUCT_IMAGE_BUCKET = 'product-images';
const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_IMAGE_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const BASE_PRODUCT_COLUMNS =
  'id, category, name, option, price, old_price, rating, reviews, badge, description, image, is_active, created_at, updated_at';
const FULL_PRODUCT_COLUMNS = `${BASE_PRODUCT_COLUMNS}, detail_content, detail_images, detail_sections`;

function isMissingDetailColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42703' ||
    msg.includes('detail_content') ||
    msg.includes('detail_images') ||
    msg.includes('detail_sections')
  );
}

function normalizeDetailSections(raw: unknown): ProductDetailSections {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;

  const highlights = Array.isArray(obj.highlights)
    ? obj.highlights
        .map((item) => (typeof item === 'string' ? item.trim().slice(0, 200) : ''))
        .filter(Boolean)
        .slice(0, 20)
    : undefined;

  const ingredients = Array.isArray(obj.ingredients)
    ? obj.ingredients
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const entry = item as Record<string, unknown>;
          const title = String(entry.title ?? '').trim().slice(0, 80);
          const description = String(entry.description ?? '').trim().slice(0, 400);
          return title || description ? { title, description } : null;
        })
        .filter((x): x is { title: string; description: string } => x !== null)
        .slice(0, 12)
    : undefined;

  const specRows = Array.isArray(obj.specRows)
    ? obj.specRows
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const entry = item as Record<string, unknown>;
          const label = String(entry.label ?? '').trim().slice(0, 60);
          const value = String(entry.value ?? '').trim().slice(0, 240);
          return label || value ? { label, value } : null;
        })
        .filter((x): x is { label: string; value: string } => x !== null)
        .slice(0, 20)
    : undefined;

  const feedingGuideTitle =
    typeof obj.feedingGuideTitle === 'string'
      ? obj.feedingGuideTitle.trim().slice(0, 80)
      : undefined;

  const feedingGuide = Array.isArray(obj.feedingGuide)
    ? obj.feedingGuide
        .map((item) => (typeof item === 'string' ? item.trim().slice(0, 200) : ''))
        .filter(Boolean)
        .slice(0, 20)
    : undefined;

  return {
    highlights: highlights && highlights.length > 0 ? highlights : undefined,
    ingredients: ingredients && ingredients.length > 0 ? ingredients : undefined,
    specRows: specRows && specRows.length > 0 ? specRows : undefined,
    feedingGuideTitle: feedingGuideTitle || undefined,
    feedingGuide: feedingGuide && feedingGuide.length > 0 ? feedingGuide : undefined,
  };
}

function normalizeDetailImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    try {
      const safe = sanitizeImageUrl(item);
      if (safe) result.push(safe);
    } catch {
      // skip invalid entries stored in DB
    }
  }
  return result;
}

export async function uploadProductImage(
  file: File,
  folder: 'main' | 'detail' = 'detail',
): Promise<string> {
  const inputMimeType = file.type.toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES[inputMimeType]) {
    throw new Error('JPG, PNG, WEBP, GIF 이미지 파일만 업로드할 수 있습니다.');
  }
  if (file.size <= 0 || file.size > MAX_PRODUCT_IMAGE_BYTES) {
    throw new Error('이미지 파일 크기는 10MB 이하만 업로드할 수 있습니다.');
  }

  const optimizedFile = await compressImageForUpload(file, folder);
  const uploadMimeType = optimizedFile.type.toLowerCase();
  const ext = ALLOWED_IMAGE_MIME_TYPES[uploadMimeType] ?? ALLOWED_IMAGE_MIME_TYPES[inputMimeType];

  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Math.random().toString(36).slice(2)}-${Date.now()}`;
  const storagePath = `${folder}/${Date.now()}-${randomId}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .upload(storagePath, optimizedFile, {
      cacheControl: '31536000',
      contentType: uploadMimeType,
      upsert: false,
    });

  if (uploadError) {
    const msg = (uploadError.message || '').toLowerCase();
    if (msg.includes('bucket') && msg.includes('not found')) {
      throw new Error(
        "Supabase SQL Editor에서 'product-images' 스토리지 버킷 생성 SQL을 먼저 실행해 주세요.",
      );
    }
    throw new Error(uploadError.message || '이미지 업로드에 실패했습니다.');
  }

  const { data } = supabase.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(storagePath);
  if (!data?.publicUrl) {
    throw new Error('업로드된 이미지 주소를 가져오지 못했습니다.');
  }
  return data.publicUrl;
}

function mapProductRow(row: Record<string, unknown>): ManagedProduct {
  return {
    id: Number(row.id),
    category: normalizeProductCategory(row.category),
    name: String(row.name ?? ''),
    option: String(row.option ?? ''),
    price: Number(row.price ?? 0),
    oldPrice:
      row.old_price !== null && row.old_price !== undefined ? Number(row.old_price) : undefined,
    rating: Number(row.rating ?? 5),
    reviews: Number(row.reviews ?? 0),
    badge: String(row.badge ?? ''),
    description: String(row.description ?? ''),
    image: String(row.image ?? ''),
    detailContent: String(row.detail_content ?? ''),
    detailImages: normalizeDetailImages(row.detail_images),
    detailSections: normalizeDetailSections(row.detail_sections),
    isActive: row.is_active !== false,
    createdAtMs: toMs(row.created_at as string | null | undefined),
    updatedAtMs: toMs(row.updated_at as string | null | undefined),
  };
}

function mapNoticeRow(row: Record<string, unknown>): NoticeRecord {
  const createdAt = row.created_at as string | null | undefined;
  return {
    id: Number(row.id),
    category: (row.category as NoticeCategory) || '공지',
    pinned: Boolean(row.pinned),
    title: String(row.title ?? ''),
    content: String(row.content ?? ''),
    views: Number(row.views ?? 0),
    date: formatDateDots(createdAt),
    createdAtMs: toMs(createdAt),
  };
}

function mapQnaRow(row: Record<string, unknown>): QnaRecord {
  const createdAt = row.created_at as string | null | undefined;
  return {
    id: Number(row.id),
    category: (row.category as QnaCategory) || '배송',
    title: String(row.title ?? ''),
    author: String(row.author ?? '고*'),
    status: row.status === 'answered' ? 'answered' : 'pending',
    question: String(row.question ?? ''),
    answer: String(row.answer ?? ''),
    date: formatDateDots(createdAt),
    createdAtMs: toMs(createdAt),
  };
}

const BASE_ORDER_COLUMNS =
  'id, user_id, order_number, items_summary, item_count, subtotal, points_used, points_earned, discount_won, total_amount, status, tracking_number, recipient_name, phone, postcode, address, address_detail, delivery_request, created_at, updated_at';
const FULL_ORDER_COLUMNS = `${BASE_ORDER_COLUMNS}, payment_provider, payment_key, payment_method, paid_at, refunded_amount, request_reason, requested_at, expires_at`;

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
    status: row.status as OrderStatus,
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

// =====================================================================
// 공개 데이터 로더 (테이블 미생성 시 null 반환 → 기본 데이터로 안전하게 폴백)
// =====================================================================

export async function fetchActiveProducts(): Promise<Product[] | null> {
  let { data, error } = await supabase
    .from('products')
    .select(FULL_PRODUCT_COLUMNS)
    .eq('is_active', true)
    .order('id', { ascending: true });

  if (error && isMissingDetailColumnError(error)) {
    const fallback = await supabase
      .from('products')
      .select(BASE_PRODUCT_COLUMNS)
      .eq('is_active', true)
      .order('id', { ascending: true });
    data = fallback.data as typeof data;
    error = fallback.error;
  }

  if (error) {
    if (isMissingSchemaError(error) || error.code === 'MISSING_ENV') {
      return null;
    }
    console.warn('상품 목록 조회 폴백:', error.message);
    return null;
  }

  return (data || []).map((row) => mapProductRow(row as Record<string, unknown>));
}

export async function fetchPublicNotices(): Promise<NoticeRecord[] | null> {
  const { data, error } = await supabase
    .from('support_notices')
    .select('id, category, pinned, title, content, views, created_at')
    .order('pinned', { ascending: false })
    .order('id', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error) || error.code === 'MISSING_ENV') {
      return null;
    }
    console.warn('공지사항 조회 폴백:', error.message);
    return null;
  }

  return (data || []).map((row) => mapNoticeRow(row as Record<string, unknown>));
}

export async function fetchPublicQna(): Promise<QnaRecord[] | null> {
  const { data, error } = await supabase
    .from('support_qna')
    .select('id, category, title, author, status, question, answer, created_at')
    .order('id', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error) || error.code === 'MISSING_ENV') {
      return null;
    }
    console.warn('Q&A 조회 폴백:', error.message);
    return null;
  }

  return (data || []).map((row) => mapQnaRow(row as Record<string, unknown>));
}

export async function submitPublicQna(params: {
  category: QnaCategory;
  title: string;
  author: string;
  question: string;
}): Promise<{ schemaReady: boolean; item?: QnaRecord }> {
  const { data, error } = await supabase.rpc('submit_support_qna', {
    p_category: params.category,
    p_title: params.title.trim().slice(0, 200),
    p_author: params.author.trim().slice(0, 40),
    p_question: params.question.trim().slice(0, 3000),
  });

  if (error) {
    if (isMissingSchemaError(error) || error.code === 'MISSING_ENV') {
      return { schemaReady: false };
    }
    throw new Error(error.message || '문의 등록 중 오류가 발생했습니다.');
  }

  return {
    schemaReady: true,
    item: data ? mapQnaRow(data as Record<string, unknown>) : undefined,
  };
}

// =====================================================================
// 관리자 전용 데이터 조회 및 관리 액션 (모두 DB RLS + is_admin() RPC로 보호)
// =====================================================================

export async function loadAdminDashboardData(): Promise<AdminSnapshot> {
  const [ordersRes, profilesRes, contactsRes, productsRes, noticesRes, qnaRes] =
    await Promise.all([
      supabase
        .from('orders')
        .select(FULL_ORDER_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(200)
        .then(async (res) => {
          if (res.error && isMissingPaymentColumnError(res.error)) {
            return supabase
              .from('orders')
              .select(BASE_ORDER_COLUMNS)
              .order('created_at', { ascending: false })
              .limit(200);
          }
          return res;
        }),
      supabase
        .from('member_profiles')
        .select('id, display_name, username, tier, points, total_spent, role, created_at, updated_at')
        .order('created_at', { ascending: false })
        .limit(200)
        .then(async (res) => {
          if (
            res.error &&
            (res.error.code === '42703' ||
              (res.error.message || '').toLowerCase().includes('username'))
          ) {
            return supabase
              .from('member_profiles')
              .select('id, display_name, tier, points, total_spent, role, created_at, updated_at')
              .order('created_at', { ascending: false })
              .limit(200);
          }
          return res;
        }),
      supabase
        .from('member_contacts')
        .select('user_id, email, phone')
        .limit(200),
      supabase
        .from('products')
        .select(FULL_PRODUCT_COLUMNS)
        .order('id', { ascending: true })
        .then(async (res) => {
          if (res.error && isMissingDetailColumnError(res.error)) {
            return supabase
              .from('products')
              .select(BASE_PRODUCT_COLUMNS)
              .order('id', { ascending: true });
          }
          return res;
        }),
      supabase
        .from('support_notices')
        .select('id, category, pinned, title, content, views, created_at')
        .order('pinned', { ascending: false })
        .order('id', { ascending: false }),
      supabase
        .from('support_qna')
        .select('id, category, title, author, status, question, answer, created_at')
        .order('id', { ascending: false }),
    ]);

  const errors = [
    ordersRes.error,
    profilesRes.error,
    contactsRes.error,
    productsRes.error,
    noticesRes.error,
    qnaRes.error,
  ];

  if (errors.some((err) => isMissingSchemaError(err))) {
    return {
      schemaReady: false,
      orders: [],
      members: [],
      products: [],
      notices: [],
      qnaItems: [],
    };
  }

  const firstError = errors.find(Boolean);
  if (firstError) {
    throw new Error(firstError.message || '관리자 데이터를 불러오지 못했습니다.');
  }

  const contactMap = new Map<string, { email: string; phone: string }>();
  for (const row of contactsRes.data || []) {
    contactMap.set(String(row.user_id), {
      email: String(row.email ?? ''),
      phone: String(row.phone ?? ''),
    });
  }

  const members: AdminMemberRecord[] = ((profilesRes.data || []) as Record<string, unknown>[]).map(
    (row) => {
      const uid = String(row.id);
      const contact = contactMap.get(uid);
      const rawUsername = typeof row.username === 'string' ? row.username.trim() : '';
      return {
        uid,
        displayName: String(row.display_name ?? ''),
        username: rawUsername || undefined,
        email: contact?.email ?? '',
        phone: contact?.phone ?? '',
        tier: row.tier as MembershipTier,
        points: Number(row.points ?? 0),
        totalSpent: Number(row.total_spent ?? 0),
        role: row.role === 'admin' ? 'admin' : 'member',
        createdAtMs: toMs(row.created_at as string | null | undefined),
        updatedAtMs: toMs(row.updated_at as string | null | undefined),
      };
    },
  );

  return {
    schemaReady: true,
    orders: (ordersRes.data || []).map((row) => mapOrderRow(row as Record<string, unknown>)),
    members,
    products: (productsRes.data || []).map((row) => mapProductRow(row as Record<string, unknown>)),
    notices: (noticesRes.data || []).map((row) => mapNoticeRow(row as Record<string, unknown>)),
    qnaItems: (qnaRes.data || []).map((row) => mapQnaRow(row as Record<string, unknown>)),
  };
}

export async function fetchAdminOrderItems(orderId: string): Promise<OrderItemRecord[]> {
  const { data, error } = await supabase
    .from('order_items')
    .select('id, user_id, order_id, product_id, name, option, price, quantity')
    .eq('order_id', orderId)
    .limit(50);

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

export async function updateAdminOrderStatus(
  orderId: string,
  status: OrderStatus,
  trackingNumber: string,
): Promise<void> {
  const { error } = await supabase.rpc('admin_update_order_status', {
    p_order_id: orderId,
    p_status: status,
    p_tracking_number: trackingNumber.trim().slice(0, 80),
  });
  if (error) {
    throw new Error(error.message || '주문 상태 변경에 실패했습니다.');
  }
}

export async function adjustAdminMemberPoints(
  userId: string,
  amount: number,
  label: string,
): Promise<number> {
  const safeAmount = Math.trunc(Number(amount));
  if (!Number.isFinite(safeAmount) || safeAmount === 0) {
    throw new Error('지급/차감할 포인트를 0이 아닌 정수로 입력해 주세요.');
  }
  const { data, error } = await supabase.rpc('admin_adjust_member_points', {
    p_user_id: userId,
    p_amount: safeAmount,
    p_label: label.trim().slice(0, 120),
  });
  if (error) {
    throw new Error(error.message || '적립금 조정에 실패했습니다.');
  }
  return Number(data ?? 0);
}

export async function updateAdminMemberTier(userId: string, tier: MembershipTier): Promise<void> {
  const { error } = await supabase.rpc('admin_update_member_tier', {
    p_user_id: userId,
    p_tier: tier,
  });
  if (error) {
    throw new Error(error.message || '회원 등급 변경에 실패했습니다.');
  }
}

export async function saveAdminProduct(input: {
  id?: number;
  category: ProductCategory;
  name: string;
  option: string;
  price: number;
  oldPrice?: number;
  badge: string;
  description: string;
  image: string;
  detailContent?: string;
  detailImages?: string[];
  detailSections?: ProductDetailSections;
  isActive: boolean;
}): Promise<ManagedProduct> {
  const name = input.name.trim().slice(0, 120);
  if (!name) throw new Error('상품명을 입력해 주세요.');
  const price = Math.max(0, Math.floor(Number(input.price)));
  if (!Number.isFinite(price)) throw new Error('가격을 올바르게 입력해 주세요.');
  const oldPrice =
    input.oldPrice !== undefined && input.oldPrice > 0
      ? Math.floor(Number(input.oldPrice))
      : null;
  const safeImage = sanitizeImageUrl(input.image);
  const safeDetailImages = (input.detailImages || [])
    .map((url) => sanitizeImageUrl(url))
    .filter(Boolean)
    .slice(0, 30);
  const safeDetailSections = normalizeDetailSections(input.detailSections);

  const payload = {
    category: input.category,
    name,
    option: input.option.trim().slice(0, 80),
    price,
    old_price: oldPrice,
    badge: formatBadges(parseBadges(input.badge)),
    description: input.description.trim().slice(0, 1000),
    image: safeImage,
    detail_content: (input.detailContent ?? '').trim().slice(0, 10000),
    detail_images: safeDetailImages,
    detail_sections: safeDetailSections,
    is_active: input.isActive,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await supabase
      .from('products')
      .update(payload)
      .eq('id', input.id)
      .select()
      .single();
    if (error) {
      if (isMissingDetailColumnError(error)) {
        throw new Error(
          'Supabase SQL Editor에서 상세 페이지 컬럼(detail_content, detail_images, detail_sections) 추가 SQL을 먼저 실행해 주세요.',
        );
      }
      throw new Error(error.message || '상품 수정에 실패했습니다.');
    }
    return mapProductRow(data as Record<string, unknown>);
  }

  const { data, error } = await supabase.from('products').insert(payload).select().single();
  if (error) {
    if (isMissingDetailColumnError(error)) {
      throw new Error(
        'Supabase SQL Editor에서 상세 페이지 컬럼(detail_content, detail_images, detail_sections) 추가 SQL을 먼저 실행해 주세요.',
      );
    }
    throw new Error(error.message || '상품 등록에 실패했습니다.');
  }
  return mapProductRow(data as Record<string, unknown>);
}

export async function deleteAdminProduct(id: number): Promise<void> {
  const { error } = await supabase.from('products').delete().eq('id', id);
  if (error) throw new Error(error.message || '상품 삭제에 실패했습니다.');
}

export async function saveAdminNotice(input: {
  id?: number;
  category: NoticeCategory;
  pinned: boolean;
  title: string;
  content: string;
}): Promise<NoticeRecord> {
  const title = input.title.trim().slice(0, 200);
  const content = input.content.trim().slice(0, 4000);
  if (!title || !content) throw new Error('제목과 내용을 모두 입력해 주세요.');

  const payload = {
    category: input.category,
    pinned: input.pinned,
    title,
    content,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await supabase
      .from('support_notices')
      .update(payload)
      .eq('id', input.id)
      .select()
      .single();
    if (error) throw new Error(error.message || '공지사항 수정에 실패했습니다.');
    return mapNoticeRow(data as Record<string, unknown>);
  }

  const { data, error } = await supabase.from('support_notices').insert(payload).select().single();
  if (error) throw new Error(error.message || '공지사항 등록에 실패했습니다.');
  return mapNoticeRow(data as Record<string, unknown>);
}

export async function deleteAdminNotice(id: number): Promise<void> {
  const { error } = await supabase.from('support_notices').delete().eq('id', id);
  if (error) throw new Error(error.message || '공지사항 삭제에 실패했습니다.');
}

export async function answerAdminQna(id: number, answer: string): Promise<QnaRecord> {
  const trimmed = answer.trim().slice(0, 3000);
  const status = trimmed ? 'answered' : 'pending';
  const { data, error } = await supabase
    .from('support_qna')
    .update({
      answer: trimmed,
      status,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message || 'Q&A 답변 저장에 실패했습니다.');
  return mapQnaRow(data as Record<string, unknown>);
}

export async function deleteAdminQna(id: number): Promise<void> {
  const { error } = await supabase.from('support_qna').delete().eq('id', id);
  if (error) throw new Error(error.message || 'Q&A 삭제에 실패했습니다.');
}
export async function expireStalePendingOrders(): Promise<number> {
  const { data, error } = await supabase.rpc('expire_stale_pending_orders');
  if (error) {
    if (isMissingSchemaError(error)) {
      throw new Error(
        '만료 주문 정리 SQL이 DB에 아직 적용되지 않았습니다. Supabase SQL Editor에서 20261226_payment_policy_refund_queue.sql을 실행해 주세요.',
      );
    }
    throw new Error(error.message || '만료 주문 정리에 실패했습니다.');
  }
  return Number(data ?? 0);
}
