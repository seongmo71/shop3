import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function normalizeEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

function normalizeSupabaseUrl(value: unknown): string {
  const cleaned = normalizeEnvValue(value);
  if (!cleaned) return '';
  return cleaned
    .replace(/\/(rest|auth|realtime|storage|functions)\/v\d+\/?$/i, '')
    .replace(/\/+$/, '');
}

const supabaseUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
const supabasePublishableKey =
  normalizeEnvValue(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) ||
  normalizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

const hasValidUrl = /^https?:\/\/.+/.test(supabaseUrl);

export const isSupabaseConfigured = Boolean(hasValidUrl && supabasePublishableKey);

const MISSING_ENV_MESSAGE =
  'Supabase 환경 변수(VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY 또는 VITE_SUPABASE_ANON_KEY)가 설정되지 않았습니다.';

function createOfflineSupabaseStub(): SupabaseClient {
  console.warn(`[AI Studio] ${MISSING_ENV_MESSAGE} 스토어프런트 모드로 실행합니다.`);

  const missingEnvError = {
    name: 'AuthError',
    message: MISSING_ENV_MESSAGE,
    code: 'MISSING_ENV',
    status: 503,
  };

  const queryBuilder: Record<string, unknown> = {};
  const chainable = new Proxy(queryBuilder, {
    get(_target, prop) {
      if (prop === 'then') {
        return (resolve: (value: { data: null; error: typeof missingEnvError }) => unknown) =>
          Promise.resolve(resolve({ data: null, error: missingEnvError }));
      }
      return () => chainable;
    },
  });

  return {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: {
          subscription: {
            unsubscribe: () => {},
          },
        },
      }),
      signOut: async () => ({ error: null }),
      signInWithOAuth: async () => ({ data: { provider: 'google', url: null }, error: missingEnvError }),
      signInWithIdToken: async () => ({ data: { user: null, session: null }, error: missingEnvError }),
      signUp: async () => ({ data: { user: null, session: null }, error: missingEnvError }),
      signInWithPassword: async () => ({ data: { user: null, session: null }, error: missingEnvError }),
    },
    rpc: async () => ({ data: null, error: missingEnvError }),
    from: () => chainable,
  } as unknown as SupabaseClient;
}

function getTabStorageKey(): string {
  const defaultKey = 'mung-shop-auth';
  if (typeof window === 'undefined') return defaultKey;
  const tabIdKey = 'mung-shop-auth-tab-id';
  let tabId = window.sessionStorage.getItem(tabIdKey);
  if (!tabId) {
    tabId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    window.sessionStorage.setItem(tabIdKey, tabId);
  }
  return `${defaultKey}-${tabId}`;
}

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
        storageKey: getTabStorageKey(),
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : createOfflineSupabaseStub();
