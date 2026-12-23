import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';

interface CancelBody {
  orderId?: unknown;
  cancelReason?: unknown;
}

function normalizeSecret(value: string | undefined): string {
  return (value ?? '').trim().replace(/^['"]|['"]$/g, '').trim();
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

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return jsonResponse(req, 500, { error: '서버 환경 변수가 설정되지 않았습니다.' });
  }

  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse(req, 401, { error: '로그인이 필요합니다.' });
  }

  let body: CancelBody;
  try {
    body = (await req.json()) as CancelBody;
  } catch {
    return jsonResponse(req, 400, { error: '올바르지 않은 요청 형식입니다.' });
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const cancelReason =
    typeof body.cancelReason === 'string' && body.cancelReason.trim()
      ? body.cancelReason.trim().slice(0, 200)
      : '고객 요청 취소';

  if (!orderId || !/^[0-9a-f-]{36}$/i.test(orderId)) {
    return jsonResponse(req, 400, { error: '올바르지 않은 주문 ID입니다.' });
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

  const [{ data: order, error: orderError }, { data: callerProfile }] = await Promise.all([
    adminClient
      .from('orders')
      .select('id, user_id, order_number, total_amount, status, payment_provider, payment_key')
      .eq('id', orderId)
      .maybeSingle(),
    adminClient
      .from('member_profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle(),
  ]);

  if (orderError || !order) {
    return jsonResponse(req, 404, { error: '주문을 찾을 수 없습니다.' });
  }

  const isAdmin = callerProfile?.role === 'admin';
  const isOwner = order.user_id === user.id;

  if (!isAdmin && !isOwner) {
    return jsonResponse(req, 403, { error: '이 주문을 취소할 권한이 없습니다.' });
  }

  if (order.status === 'cancelled') {
    return jsonResponse(req, 200, { orderId: order.id, alreadyCancelled: true });
  }

  if (!isAdmin && order.status !== 'confirmed') {
    return jsonResponse(req, 409, { error: '출고 준비/배송 시작 이후에는 고객센터로 문의해 주세요.' });
  }

  if (order.payment_provider === 'toss' && order.payment_key) {
    if (!tossSecretKey) {
      return jsonResponse(req, 500, { error: 'TOSS_SECRET_KEY가 설정되지 않았습니다.' });
    }

    const basicAuth = btoa(`${tossSecretKey}:`);
    let tossResp: Response;
    try {
      tossResp = await fetch(
        `https://api.tosspayments.com/v1/payments/${encodeURIComponent(String(order.payment_key))}/cancel`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basicAuth}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': `cancel-${order.order_number}`,
          },
          body: JSON.stringify({ cancelReason }),
        },
      );
    } catch {
      return jsonResponse(req, 502, { error: '토스페이먼츠 취소 서버와 통신하지 못했습니다.' });
    }

    if (!tossResp.ok) {
      const tossErr = (await tossResp.json().catch(() => ({}))) as {
        code?: string;
        message?: string;
      };
      // 이미 취소된 결제는 DB 상태 정리를 이어서 진행
      if (tossErr.code !== 'ALREADY_CANCELED_PAYMENT') {
        return jsonResponse(req, 400, {
          error: tossErr.message || '결제 취소에 실패했습니다.',
          code: tossErr.code || 'CANCEL_FAILED',
        });
      }
    }
  }

  const { data: cancelResult, error: cancelError } = await adminClient.rpc(
    'cancel_paid_order_atomic',
    {
      p_order_id: order.id,
      p_cancel_reason: cancelReason,
    },
  );

  if (cancelError) {
    return jsonResponse(req, 500, {
      error: cancelError.message || '주문 취소 반영 중 오류가 발생했습니다.',
    });
  }

  return jsonResponse(req, 200, (cancelResult ?? {}) as Record<string, unknown>);
});
