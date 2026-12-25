export interface DaumPostcodeData {
  zonecode: string;
  roadAddress: string;
  jibunAddress: string;
  userSelectedType: 'R' | 'J';
  bname: string;
  buildingName: string;
  apartment: 'Y' | 'N';
}

interface DaumPostcodeInstance {
  embed: (element: HTMLElement, options?: { autoClose?: boolean }) => void;
}

interface DaumPostcodeConstructor {
  new (options: {
    oncomplete: (data: DaumPostcodeData) => void;
    width?: string | number;
    height?: string | number;
    maxSuggestItems?: number;
  }): DaumPostcodeInstance;
}

declare global {
  interface Window {
    kakao?: {
      Postcode?: DaumPostcodeConstructor;
    };
    daum?: {
      Postcode?: DaumPostcodeConstructor;
    };
  }
}

const KAKAO_POSTCODE_SCRIPT_URL =
  'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
const SCRIPT_ID = 'kakao-postcode-sdk';

export function getPostcodeConstructor(): DaumPostcodeConstructor | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.kakao?.Postcode ?? window.daum?.Postcode;
}

let loadPromise: Promise<void> | null = null;

export function loadDaumPostcodeScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('브라우저 환경에서만 주소 검색을 사용할 수 있습니다.'));
  }

  if (getPostcodeConstructor()) {
    return Promise.resolve();
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      if (getPostcodeConstructor()) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          loadPromise = null;
          reject(new Error('주소 검색 모듈을 불러오지 못했습니다.'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = KAKAO_POSTCODE_SCRIPT_URL;
    script.async = true;

    const timeoutId = window.setTimeout(() => {
      loadPromise = null;
      reject(new Error('주소 검색 모듈 응답이 지연되고 있습니다. 잠시 후 다시 시도하거나 직접 입력해 주세요.'));
    }, 10000);

    script.onload = () => {
      window.clearTimeout(timeoutId);
      if (getPostcodeConstructor()) {
        resolve();
      } else {
        loadPromise = null;
        reject(new Error('주소 검색 모듈을 초기화하지 못했습니다.'));
      }
    };

    script.onerror = () => {
      window.clearTimeout(timeoutId);
      loadPromise = null;
      script.remove();
      reject(new Error('주소 검색 모듈을 불러오지 못했습니다. 네트워크 상태를 확인하거나 직접 입력해 주세요.'));
    };

    document.head.appendChild(script);
  });

  return loadPromise;
}

export function formatDaumPostcodeAddress(data: DaumPostcodeData): {
  postcode: string;
  address: string;
} {
  let addr = data.userSelectedType === 'R' ? data.roadAddress : data.jibunAddress;
  let extraAddr = '';

  if (data.userSelectedType === 'R') {
    if (data.bname && /[동|로|가]$/g.test(data.bname)) {
      extraAddr += data.bname;
    }
    if (data.buildingName && data.apartment === 'Y') {
      extraAddr += extraAddr ? `, ${data.buildingName}` : data.buildingName;
    }
    if (extraAddr) {
      addr += ` (${extraAddr})`;
    }
  }

  return {
    postcode: (data.zonecode || '').trim(),
    address: (addr || data.roadAddress || data.jibunAddress || '').trim(),
  };
}
