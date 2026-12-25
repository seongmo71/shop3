export const MIN_SIGNUP_AGE = 14;

export const AGE_14_UNDER_BLOCK_MESSAGE =
  '개인정보 보호법 제22조의2에 따라 만 14세 미만 아동은 법정대리인 동의 없이 회원가입할 수 없습니다. 당사는 만 14세 이상만 회원가입이 가능합니다.';

export const AGE_14_POLICY_NOTE =
  '입력하신 생년월일은 만 14세 이상 여부 확인에만 사용되며 서버·데이터베이스에 저장되지 않습니다.';

export interface AgeVerificationResult {
  validDate: boolean;
  isEligible: boolean;
  age: number | null;
  error?: string;
}

export function verifyBirthDateAge14(
  rawYear: string,
  rawMonth: string,
  rawDay: string,
  referenceDate: Date = new Date(),
): AgeVerificationResult {
  const yearStr = rawYear.trim();
  const monthStr = rawMonth.trim();
  const dayStr = rawDay.trim();

  if (!yearStr || !monthStr || !dayStr) {
    return {
      validDate: false,
      isEligible: false,
      age: null,
      error: '생년월일(연·월·일)을 모두 입력해 주세요.',
    };
  }

  if (!/^\d{4}$/.test(yearStr) || !/^\d{1,2}$/.test(monthStr) || !/^\d{1,2}$/.test(dayStr)) {
    return {
      validDate: false,
      isEligible: false,
      age: null,
      error: '생년월일은 숫자로 정확히 입력해 주세요. (예: 1995 / 08 / 15)',
    };
  }

  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const currentYear = referenceDate.getFullYear();

  if (year < 1900 || year > currentYear || month < 1 || month > 12 || day < 1 || day > 31) {
    return {
      validDate: false,
      isEligible: false,
      age: null,
      error: '올바른 생년월일을 입력해 주세요.',
    };
  }

  const candidate = new Date(year, month - 1, day);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return {
      validDate: false,
      isEligible: false,
      age: null,
      error: '존재하지 않는 날짜입니다. 생년월일을 다시 확인해 주세요.',
    };
  }

  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  if (candidate.getTime() > today.getTime()) {
    return {
      validDate: false,
      isEligible: false,
      age: null,
      error: '미래 날짜는 생년월일로 입력할 수 없습니다.',
    };
  }

  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age -= 1;
  }

  if (age < MIN_SIGNUP_AGE) {
    return {
      validDate: true,
      isEligible: false,
      age,
      error: AGE_14_UNDER_BLOCK_MESSAGE,
    };
  }

  return {
    validDate: true,
    isEligible: true,
    age,
  };
}

const AGE_14_LOCAL_STORAGE_PREFIX = 'mung-shop-age14-confirmed:';

export function readLocalAge14Confirmed(userId: string): boolean {
  try {
    return Boolean(window.localStorage.getItem(`${AGE_14_LOCAL_STORAGE_PREFIX}${userId}`));
  } catch {
    return false;
  }
}

export function writeLocalAge14Confirmed(userId: string): void {
  try {
    window.localStorage.setItem(
      `${AGE_14_LOCAL_STORAGE_PREFIX}${userId}`,
      new Date().toISOString(),
    );
  } catch {
    // ignore storage errors
  }
}
