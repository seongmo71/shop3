import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';

const TOSS_CONFIRM_URL = 'https://api.tosspayments.com/v1/payments/confirm';

interface ConfirmBody {
  paymentKey?: unknown;
  orderId?: unknown;
  amount?: unknown;
}

function normalizeSecret(value: string | undefined): string {
  return (value ?? '').trim().replace(/^['"]|['"]$/g, '').trim();
}

async function attemptCompensatingCancel(params: {
  basicAuth: string;
  paymentKey: string;
  orderNumber: string;
  reason: string;
  suffix: string;
}): Promise<boolean> {
  if (!params.paymentKey) return false;
  try {
    const resp = await fetch(
      `https://api.tosspayments.com/v1/payments/${encodeURIComponent(params.paymentKey)}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${params.basicAuth}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `auto-cancel-${params.orderNumber}-${params.suffix}`,
        },
        body: JSON.stringify({ cancelReason: params.reason.slice(0, 200) }),
      },
    );
    if (resp.ok) return true;
    const errBody = (await resp.json().catch(() => ({}))) as { code?: string };
    return errBody.code === 'ALREADY_CANCELED_PAYMENT';
  } catch {
    return false;
  }
}

async function markOrderFailed(
  adminClient: ReturnType<typeof createClient>,
  orderId: string,
  reason: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const { error } = await adminClient
    .from('orders')
    .update({
      status: 'payment_failed',
      request_reason: reason.slice(0, 300),
      updated_at: nowIso,
    })
    .eq('id', orderId);

  if (error) {
    await adminClient
      .from('orders')
      .update({ status: 'payment_failed', updated_at: nowIso })
      .eq('id', orderId);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { error: '허용되지 않은 요청 방식입니다.' });
  }

  const supabaseUrl = normalizeSecret(Deno.env.get('SUPABASE_URL'));
  const supabaseAnonKey = normalizeSecret(Deno.env.get('SUPABASE_ANON_KEY'));
  const supabaseServiceKey = normalizeSecret(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  const tossSecretKey = normalizeSecret(Deno.env.get('TOSS_SECRET_KEY'));

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey || !tossSecretKey) {
    return jsonResponse(req, 500, {
      error: '서버 결제 환경 변수(TOSS_SECRET_KEY 등)가 설정되지 않았습니다.',
    });
  }

  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse(req, 401, { error: '로그인이 필요합니다.' });
  }

  let body: ConfirmBody;
  try {
    body = (await req.json()) as ConfirmBody;
  } catch {
    return jsonResponse(req, 400, { error: '올바르지 않은 요청 형식입니다.' });
  }

  const paymentKey = typeof body.paymentKey === 'string' ? body.paymentKey.trim() : '';
  const orderNumber = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const amount = Number(body.amount);

  if (
    !paymentKey ||
    paymentKey.length > 200 ||
    !orderNumber ||
    !/^[A-Za-z0-9_-]{6,64}$/.test(orderNumber) ||
    !Number.isInteger(amount) ||
    amount <= 0
  ) {
    return jsonResponse(req, 400, { error: '결제 확인 정보가 올바르지 않습니다.' });
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    return jsonResponse(req, 401, { error: '인증 세션이 만료되었습니다. 다시 로그인해 주세요.' });
  }

  const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: order, error: orderError } = await adminClient
    .from('orders')
    .select('id, user_id, order_number, total_amount, points_earned, status, payment_key, payment_method')
    .eq('order_number', orderNumber)
    .maybeSingle();

  if (orderError || !order) {
    return jsonResponse(req, 404, { error: '주문 정보를 찾을 수 없습니다.' });
  }

  if (order.user_id !== user.id) {
    return jsonResponse(req, 403, { error: '본인 주문만 결제 승인할 수 있습니다.' });
  }

  // 새로고침 등 중복 요청에 대한 멱등 응답
  if (order.status === 'confirmed' && order.payment_key === paymentKey) {
    return jsonResponse(req, 200, {
      orderNumber: String(order.order_number),
      pointsEarned: Number(order.points_earned ?? 0),
      totalAmount: Number(order.total_amount ?? 0),
      paymentMethod: String(order.payment_method ?? ''),
      alreadyConfirmed: true,
    });
  }

  if (order.status !== 'pending_payment') {
    return jsonResponse(req, 409, { error: '결제 승인 가능한 주문 상태가 아닙니다.' });
  }

  // 금액 위변조 방지 검증
  if (Number(order.total_amount) !== amount) {
    await adminClient
      .from('orders')
      .update({ status: 'payment_failed', updated_at: new Date().toISOString() })
      .eq('id', order.id);
    return jsonResponse(req, 400, { error: '결제 금액이 주문 금액과 일치하지 않습니다.' });
  }

  const basicAuth = btoa(`${tossSecretKey}:`);

  let tossResp: Response;
  try {
    tossResp = await fetch(TOSS_CONFIRM_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `confirm-${orderNumber}`,
      },
      body: JSON.stringify({
        paymentKey,
        orderId: orderNumber,
        amount,
      }),
    });
  } catch {
    return jsonResponse(req, 502, { error: '토스페이먼츠 승인 서버와 통신하지 못했습니다.' });
  }

  const tossPayload = (await tossResp.json().catch(() => ({}))) as {
    code?: string;
    message?: string;
    orderId?: string;
    totalAmount?: number;
    method?: string;
    paymentKey?: string;
  };

  if (!tossResp.ok) {
    await adminClient
      .from('orders')
      .update({ status: 'payment_failed', updated_at: new Date().toISOString() })
      .eq('id', order.id);

    return jsonResponse(req, 400, {
      error: tossPayload.message || '결제 승인에 실패했습니다.',
      code: tossPayload.code || 'CONFIRM_FAILED',
    });
  }

  const approvedPaymentKey = String(tossPayload.paymentKey || paymentKey);

  if (
    tossPayload.orderId !== orderNumber ||
    Number(tossPayload.totalAmount) !== Number(order.total_amount)
  ) {
    const cancelled = await attemptCompensatingCancel({
      basicAuth,
      paymentKey: approvedPaymentKey,
      orderNumber,
      reason: '승인 응답 주문 정보 또는 금액 불일치로 인한 자동 보상 취소',
      suffix: 'mismatch',
    });
    await markOrderFailed(
      adminClient,
      String(order.id),
      cancelled
        ? '승인 금액·주문번호 불일치로 자동 취소됨'
        : '승인 금액·주문번호 불일치(관리자 수동 취소 확인 필요)',
    );
    return jsonResponse(req, 400, {
      error: cancelled
        ? '승인 응답의 주문 정보 또는 금액이 일치하지 않아 결제가 자동 취소되었습니다.'
        : '승인 응답의 주문 정보 또는 금액이 일치하지 않습니다. 고객센터로 결제 취소 여부를 확인해 주세요.',
      autoCancelled: cancelled,
    });
  }

  const { data: confirmResult, error: confirmError } = await adminClient.rpc('confirm_paid_order', {
    p_order_number: orderNumber,
    p_payment_key: approvedPaymentKey,
    p_payment_method: String(tossPayload.method || '토스페이먼츠'),
    p_paid_amount: Number(tossPayload.totalAmount),
  });

  if (confirmError) {
    const cancelled = await attemptCompensatingCancel({
      basicAuth,
      paymentKey: approvedPaymentKey,
      orderNumber,
      reason: '주문 DB 확정 오류로 인한 자동 보상 취소',
      suffix: 'dbfail',
    });
    await markOrderFailed(
      adminClient,
      String(order.id),
      cancelled
        ? `DB 확정 오류로 자동 취소됨: ${confirmError.message || 'unknown'}`
        : `DB 확정 오류(관리자 수동 취소 확인 필요): ${confirmError.message || 'unknown'}`,
    );
    return jsonResponse(req, 500, {
      error: cancelled
        ? '주문 확정 처리 중 오류가 발생해 결제가 자동 취소되었습니다. 잠시 후 다시 시도해 주세요.'
        : '주문 확정 처리 중 오류가 발생했습니다. 결제 확인을 위해 고객센터로 문의해 주세요.',
      autoCancelled: cancelled,
    });
  }

  return jsonResponse(req, 200, (confirmResult ?? {}) as Record<string, unknown>);
});
