import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { confirmTossPayment, consumePendingOrderSource } from '../lib/paymentService';
import { getPaymentFailureGuide, PENDING_ORDER_EXPIRE_HOURS } from '../lib/refundPolicy';
import { OrderReceipt } from '../types';

interface PaymentResultPageProps {
  mode: 'success' | 'fail';
  authReady: boolean;
  hasAuthUser: boolean;
  onPaymentConfirmed: (receipt: OrderReceipt, isDirectOrder: boolean | null) => Promise<void>;
  onNavigate: (path: string) => void;
  onOpenOrders: () => void;
}

export function PaymentResultPage({
  mode,
  authReady,
  hasAuthUser,
  onPaymentConfirmed,
  onNavigate,
  onOpenOrders,
}: PaymentResultPageProps) {
  const ranRef = useRef(false);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(
    mode === 'fail' ? 'error' : 'loading',
  );
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [errorCode, setErrorCode] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [failedOrderId, setFailedOrderId] = useState('');

  useEffect(() => {
    if (mode === 'fail') {
      const params = new URLSearchParams(window.location.search);
      setErrorCode(params.get('code')?.trim().slice(0, 64) || 'PAYMENT_FAILED');
      setErrorMessage(
        params.get('message')?.trim().slice(0, 300) ||
          '결제가 취소되었거나 진행 중 오류가 발생했습니다.',
      );
      setFailedOrderId(params.get('orderId')?.trim().slice(0, 64) || '');
      setStatus('error');
      return;
    }

    if (!authReady || ranRef.current) return;

    const params = new URLSearchParams(window.location.search);
    const paymentKey = params.get('paymentKey')?.trim() || '';
    const orderId = params.get('orderId')?.trim() || '';
    const rawAmount = params.get('amount')?.trim() || '';
    const amount = Number(rawAmount);

    if (!paymentKey || !orderId || !Number.isInteger(amount) || amount <= 0) {
      setErrorCode('INVALID_PARAMS');
      setErrorMessage('결제 승인에 필요한 정보가 올바르지 않습니다.');
      setStatus('error');
      return;
    }

    if (!hasAuthUser) {
      setErrorCode('AUTH_REQUIRED');
      setErrorMessage('로그인 세션을 확인할 수 없습니다. 로그인 후 주문 내역을 확인해 주세요.');
      setStatus('error');
      return;
    }

    ranRef.current = true;

    const runConfirm = async () => {
      try {
        const result = await confirmTossPayment({ paymentKey, orderId, amount });
        const isDirectOrder = consumePendingOrderSource(result.orderNumber);
        setReceipt(result);
        setStatus('success');
        await onPaymentConfirmed(result, isDirectOrder);
      } catch (err) {
        setErrorCode('CONFIRM_ERROR');
        setErrorMessage(
          err instanceof Error ? err.message : '결제 최종 승인 중 오류가 발생했습니다.',
        );
        setFailedOrderId(orderId);
        setStatus('error');
      }
    };

    void runConfirm();
  }, [mode, authReady, hasAuthUser, onPaymentConfirmed]);

  const failureGuide =
    status === 'error' ? getPaymentFailureGuide(errorCode, errorMessage) : null;

  return (
    <section className="max-w-[560px] mx-auto px-4 sm:px-6 py-16 sm:py-24">
      <div className="bg-white border border-[#EAE4DB] p-6 sm:p-8 text-center space-y-5">
        {status === 'loading' && (
          <>
            <Loader2 className="w-10 h-10 text-[#9A4329] animate-spin mx-auto" />
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-[#1C1B19]">결제를 확인하고 있습니다</h1>
              <p className="text-xs text-[#756F67]">
                창을 닫거나 새로고침하지 말고 잠시만 기다려 주세요.
              </p>
            </div>
          </>
        )}

        {status === 'success' && receipt && (
          <>
            <CheckCircle2 className="w-10 h-10 text-[#245C3E] mx-auto" />
            <div className="space-y-1.5">
              <h1 className="text-xl font-semibold text-[#1C1B19]">결제가 완료되었습니다</h1>
              <p className="text-xs text-[#756F67]">주문이 정상적으로 접수되었습니다.</p>
            </div>

            <div className="bg-[#FAF9F6] border border-[#EAE4DB] p-4 text-left space-y-2 text-xs tabular-nums">
              <div className="flex justify-between gap-3">
                <span className="text-[#756F67]">주문번호</span>
                <span className="font-medium text-[#1C1B19]">{receipt.orderNumber}</span>
              </div>
              {receipt.paymentMethod && (
                <div className="flex justify-between gap-3">
                  <span className="text-[#756F67]">결제 수단</span>
                  <span className="font-medium text-[#1C1B19]">{receipt.paymentMethod}</span>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-[#756F67]">결제 금액</span>
                <span className="font-semibold text-[#1C1B19]">
                  {receipt.totalAmount.toLocaleString()}원
                </span>
              </div>
              {receipt.pointsEarned > 0 && (
                <div className="flex justify-between gap-3 text-[#245C3E]">
                  <span>적립 포인트</span>
                  <span className="font-semibold">+{receipt.pointsEarned.toLocaleString()}P</span>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={onOpenOrders}
                className="flex-1 py-2.5 border border-[#1C1B19] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
              >
                주문·환불 내역 보기
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/shop')}
                className="flex-1 py-2.5 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] cursor-pointer"
              >
                쇼핑 계속하기
              </button>
            </div>
          </>
        )}

        {status === 'error' && failureGuide && (
          <>
            <XCircle className="w-10 h-10 text-[#9A4329] mx-auto" />
            <div className="space-y-1.5">
              <h1 className="text-xl font-semibold text-[#1C1B19]">{failureGuide.title}</h1>
              <p className="text-xs text-[#57524C] break-words leading-relaxed">
                {failureGuide.cause}
              </p>
              {failedOrderId && (
                <p className="text-[11px] text-[#756F67] tabular-nums">주문번호: {failedOrderId}</p>
              )}
            </div>

            <div className="bg-[#FAF9F6] border border-[#EAE4DB] p-4 text-left text-xs space-y-2 leading-relaxed">
              <div>
                <p className="font-semibold text-[#1C1B19]">해결 방법 안내</p>
                <p className="text-[#57524C] mt-0.5">{failureGuide.action}</p>
              </div>
              <div className="pt-2 border-t border-[#E5DFD5]">
                <p className="font-semibold text-[#1C1B19]">주문 유지 시간 및 포인트 안내</p>
                <p className="text-[#57524C] mt-0.5">
                  미결제(결제 대기) 및 결제 실패 주문은{' '}
                  <strong>{PENDING_ORDER_EXPIRE_HOURS}시간 유지 후 자동 만료</strong>되며,
                  사용하려던 포인트는 차감되지 않았습니다.
                </p>
              </div>
              <div className="pt-2 border-t border-[#E5DFD5] flex items-center justify-between text-[11px] text-[#756F67]">
                <span>오류 코드: {failureGuide.code}</span>
                <span>고객센터: 070-4833-0000</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('/shop')}
                className="flex-1 py-2.5 border border-[#D4CCC0] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
              >
                장바구니/스토어로 돌아가기
              </button>
              <button
                type="button"
                onClick={onOpenOrders}
                className="flex-1 py-2.5 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] cursor-pointer"
              >
                주문 내역 확인
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
