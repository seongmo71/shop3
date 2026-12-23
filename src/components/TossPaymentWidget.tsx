import { useEffect, useId, useRef, useState } from 'react';
import {
  ANONYMOUS,
  loadTossPayments,
  type TossPaymentsWidgets,
} from '@tosspayments/tosspayments-sdk';
import { getTossClientKey } from '../lib/paymentService';

export interface TossWidgetController {
  isReady: boolean;
  requestPayment: (params: {
    orderId: string;
    orderName: string;
    customerName: string;
    customerEmail?: string;
    customerMobilePhone?: string;
  }) => Promise<void>;
}

interface TossPaymentWidgetProps {
  amount: number;
  customerKey?: string;
  onControllerChange: (controller: TossWidgetController | null) => void;
  onError?: (message: string) => void;
}

function sanitizeKoreanPhone(raw?: string): string | undefined {
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 8 && digits.length <= 15) return digits;
  return undefined;
}

export function TossPaymentWidget({
  amount,
  customerKey,
  onControllerChange,
  onError,
}: TossPaymentWidgetProps) {
  const clientKey = getTossClientKey();
  const rawId = useId().replace(/:/g, '');
  const paymentMethodId = `toss-payment-method-${rawId}`;
  const agreementId = `toss-agreement-${rawId}`;

  const widgetsRef = useRef<TossPaymentsWidgets | null>(null);
  const amountRef = useRef(amount);
  const onControllerChangeRef = useRef(onControllerChange);
  const onErrorRef = useRef(onError);
  const [loading, setLoading] = useState(Boolean(clientKey));
  const [widgetError, setWidgetError] = useState('');

  amountRef.current = amount;
  onControllerChangeRef.current = onControllerChange;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!clientKey) {
      setLoading(false);
      onControllerChangeRef.current(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setWidgetError('');
    onControllerChangeRef.current(null);

    const resolvedCustomerKey =
      customerKey && /^[A-Za-z0-9\-_=.@]{2,50}$/.test(customerKey) ? customerKey : ANONYMOUS;

    const init = async () => {
      try {
        const tossPayments = await loadTossPayments(clientKey);
        if (cancelled) return;

        const widgets = tossPayments.widgets({ customerKey: resolvedCustomerKey });
        widgetsRef.current = widgets;

        await widgets.setAmount({
          currency: 'KRW',
          value: Math.max(0, Math.round(amountRef.current)),
        });
        if (cancelled) return;

        await Promise.all([
          widgets.renderPaymentMethods({
            selector: `#${paymentMethodId}`,
            variantKey: 'DEFAULT',
          }),
          widgets.renderAgreement({
            selector: `#${agreementId}`,
            variantKey: 'AGREEMENT',
          }),
        ]);
        if (cancelled) return;

        const controller: TossWidgetController = {
          isReady: true,
          requestPayment: async (params) => {
            const origin = window.location.origin;
            const safePhone = sanitizeKoreanPhone(params.customerMobilePhone);
            await widgets.requestPayment({
              orderId: params.orderId,
              orderName: params.orderName,
              successUrl: `${origin}/payment/success`,
              failUrl: `${origin}/payment/fail`,
              customerName: params.customerName.trim() || undefined,
              customerEmail: params.customerEmail?.trim() || undefined,
              customerMobilePhone: safePhone,
            });
          },
        };

        onControllerChangeRef.current(controller);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? err.message
            : '결제위젯을 불러오지 못했습니다. 테스트 클라이언트 키를 확인해 주세요.';
        setWidgetError(message);
        setLoading(false);
        onControllerChangeRef.current(null);
        onErrorRef.current?.(message);
      }
    };

    void init();

    return () => {
      cancelled = true;
      widgetsRef.current = null;
      onControllerChangeRef.current(null);
    };
  }, [clientKey, customerKey, paymentMethodId, agreementId]);

  useEffect(() => {
    const widgets = widgetsRef.current;
    if (!widgets || amount <= 0) return;
    void widgets
      .setAmount({
        currency: 'KRW',
        value: Math.round(amount),
      })
      .catch(() => {
        // Ignore transient update errors while modal is unmounting
      });
  }, [amount]);

  if (!clientKey) {
    return (
      <div className="border border-[#E7C2B8] bg-[#FDF4F2] p-3.5 text-xs text-[#7D2E18] space-y-1">
        <p className="font-semibold">토스페이먼츠 테스트 클라이언트 키가 설정되지 않았습니다.</p>
        <p>
          환경 변수 <code>VITE_TOSS_CLIENT_KEY</code>에 테스트 위젯 키(<code>test_gck_...</code>)를 등록해 주세요.
        </p>
      </div>
    );
  }

  return (
    <div className="border border-[#EAE4DB] bg-white p-2 sm:p-3 space-y-2">
      <div className="flex items-center justify-between px-1 pt-1">
        <p className="text-xs font-medium text-[#57524C]">결제 수단 선택</p>
        {clientKey.startsWith('test_') && (
          <span className="px-2 py-0.5 text-[10px] font-medium bg-[#F4F1EA] text-[#756F67] border border-[#D9D2C7]">
            테스트 결제
          </span>
        )}
      </div>

      {loading && (
        <div className="py-8 text-center text-xs text-[#756F67]">결제위젯을 불러오는 중입니다...</div>
      )}

      {widgetError && (
        <div className="p-3 text-xs text-[#9A4329] bg-[#FDF4F2] border border-[#E7C2B8]">
          {widgetError}
        </div>
      )}

      <div id={paymentMethodId} className={loading ? 'hidden' : ''} />
      <div id={agreementId} className={loading ? 'hidden' : ''} />
    </div>
  );
}
