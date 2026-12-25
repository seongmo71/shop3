import { FormEvent, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import {
  AGE_14_POLICY_NOTE,
  verifyBirthDateAge14,
} from '../lib/ageUtils';

interface Age14GateModalProps {
  open: boolean;
  displayName?: string;
  onConfirm: () => Promise<void>;
  onDecline: () => Promise<void>;
}

export function Age14GateModal({
  open,
  displayName,
  onConfirm,
  onDecline,
}: Age14GateModalProps) {
  const [agreeAge14, setAgreeAge14] = useState(false);
  const [birthYear, setBirthYear] = useState('');
  const [birthMonth, setBirthMonth] = useState('');
  const [birthDay, setBirthDay] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const hasFullDate =
    birthYear.trim().length === 4 &&
    birthMonth.trim().length >= 1 &&
    birthDay.trim().length >= 1;
  const liveCheck = hasFullDate
    ? verifyBirthDateAge14(birthYear, birthMonth, birthDay)
    : null;
  const isUnder14 = Boolean(liveCheck && liveCheck.validDate && !liveCheck.isEligible);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');

    if (!agreeAge14) {
      setError('[필수] 만 14세 이상 확인 항목에 체크해 주세요.');
      return;
    }

    const check = verifyBirthDateAge14(birthYear, birthMonth, birthDay);
    if (!check.validDate || !check.isEligible) {
      setError(check.error || '만 14세 이상 여부를 확인할 수 없습니다.');
      return;
    }

    setSubmitting(true);
    try {
      await onConfirm();
      setAgreeAge14(false);
      setBirthYear('');
      setBirthMonth('');
      setBirthDay('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '확인 처리 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeclineClick = async () => {
    setSubmitting(true);
    try {
      await onDecline();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="age14-gate-title"
    >
      <div className="w-full max-w-md bg-[#FAF9F6] border border-[#D9D2C7] shadow-2xl p-6 sm:p-7 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 bg-[#FDF4F2] border border-[#E7C2B8] text-[#9A4329] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-[11px] tracking-[0.12em] uppercase text-[#9A4329] font-semibold">
              개인정보 보호법 제22조의2
            </p>
            <h2
              id="age14-gate-title"
              className="text-xl font-medium text-[#1C1B19]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              만 14세 이상 확인이 필요합니다
            </h2>
            <p className="text-xs text-[#57524C] leading-relaxed">
              {displayName ? `${displayName}님, ` : ''}
              멍득템은 법정대리인 동의 절차를 별도 운영하지 않아{' '}
              <strong>만 14세 이상</strong>만 회원가입 및 서비스 이용이 가능합니다.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="border border-[#E5DFD5] bg-white p-3.5">
            <label className="flex items-start gap-2.5 text-xs text-[#1C1B19] cursor-pointer">
              <input
                type="checkbox"
                checked={agreeAge14}
                onChange={(e) => {
                  setAgreeAge14(e.target.checked);
                  if (error) setError('');
                }}
                className="w-4 h-4 mt-0.5 accent-[#9A4329] shrink-0"
              />
              <span className="leading-relaxed">
                <strong className="text-[#9A4329]">[필수]</strong> 본인은 만 14세 이상입니다.
              </span>
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#57524C]">
              생년월일 확인 <span className="text-[#9A4329]">*</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={birthYear}
                onChange={(e) => {
                  setBirthYear(e.target.value.replace(/\D/g, '').slice(0, 4));
                  if (error) setError('');
                }}
                placeholder="YYYY"
                aria-label="출생 연도 4자리"
                className="px-3 py-2.5 border border-[#D9D2C7] text-sm bg-white focus:border-[#1C1B19] outline-none tabular-nums"
              />
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                value={birthMonth}
                onChange={(e) => {
                  setBirthMonth(e.target.value.replace(/\D/g, '').slice(0, 2));
                  if (error) setError('');
                }}
                placeholder="MM"
                aria-label="출생 월"
                className="px-3 py-2.5 border border-[#D9D2C7] text-sm bg-white focus:border-[#1C1B19] outline-none tabular-nums"
              />
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                value={birthDay}
                onChange={(e) => {
                  setBirthDay(e.target.value.replace(/\D/g, '').slice(0, 2));
                  if (error) setError('');
                }}
                placeholder="DD"
                aria-label="출생 일"
                className="px-3 py-2.5 border border-[#D9D2C7] text-sm bg-white focus:border-[#1C1B19] outline-none tabular-nums"
              />
            </div>
            <p className="text-[11px] text-[#756F67] leading-relaxed">{AGE_14_POLICY_NOTE}</p>
          </div>

          {(error || isUnder14) && (
            <p
              role="alert"
              className="text-xs leading-relaxed p-3 border bg-[#FDF4F2] border-[#E7C2B8] text-[#9A4329]"
            >
              {error || liveCheck?.error}
            </p>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              disabled={submitting || isUnder14}
              className="w-full py-3 px-4 bg-[#9A4329] text-white text-sm font-medium hover:bg-[#823620] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? '확인 중...' : '만 14세 이상 확인 및 계속하기'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleDeclineClick()}
              className="w-full py-2.5 px-4 border border-[#D9D2C7] bg-white text-xs text-[#57524C] hover:text-[#1C1B19] hover:border-[#1C1B19] transition-colors disabled:opacity-50 cursor-pointer"
            >
              만 14세 미만입니다 (로그아웃)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
