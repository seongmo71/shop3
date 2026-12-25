import { Product } from '../types';

const SITE_ORIGIN = 'https://mung-deuktem.shop';
const SITE_NAME = '멍득템';
const DEFAULT_TITLE = '멍득템 | 반려견 프리미엄 사료·간식·케어 스토어';
const DEFAULT_DESCRIPTION =
  '연어·고구마 그레인 프리 사료부터 부드러운 덴탈 트릿, 산책·위생 용품까지 엄선한 반려견 전문 스토어 멍득템. 신규 가입 시 즉시 사용 가능한 3,000P를 드립니다.';
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/images/site/og_banner.jpg`;
const DEFAULT_OG_ALT = '멍득템 매장 내부와 쇼핑백을 멘 반려견';
const PRODUCT_JSON_LD_ID = 'mung-product-jsonld';

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  let tag = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function toAbsoluteUrl(rawUrl: string | undefined, fallback: string): string {
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${SITE_ORIGIN}${normalized}`;
}

function syncProductJsonLd(product: Product | null, canonicalUrl: string): void {
  const existing = document.getElementById(PRODUCT_JSON_LD_ID);
  if (!product) {
    if (existing) existing.remove();
    return;
  }

  const imageUrl = toAbsoluteUrl(product.image, DEFAULT_OG_IMAGE);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    image: [imageUrl],
    description: product.description || `${product.category} ${product.option}`.trim() || DEFAULT_DESCRIPTION,
    category: product.category,
    sku: `MUNG-${product.id}`,
    brand: {
      '@type': 'Brand',
      name: SITE_NAME,
    },
    offers: {
      '@type': 'Offer',
      url: canonicalUrl,
      priceCurrency: 'KRW',
      price: String(product.price),
      availability: 'https://schema.org/InStock',
    },
  };

  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = PRODUCT_JSON_LD_ID;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(jsonLd);
}

export function applyRouteSeo(params: {
  pathname: string;
  category?: string | null;
  product?: Product | null;
}): void {
  const { pathname, category, product } = params;
  const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');

  let title = DEFAULT_TITLE;
  let description = DEFAULT_DESCRIPTION;
  let ogImage = DEFAULT_OG_IMAGE;
  let ogImageAlt = DEFAULT_OG_ALT;
  let ogType = 'website';
  let robots = 'index, follow';
  let canonicalUrl = `${SITE_ORIGIN}${normalizedPath}`;
  let structuredProduct: Product | null = null;

  if (product && /^\/product\/\d+$/.test(normalizedPath)) {
    title = `${product.name} | ${SITE_NAME}`;
    const descBase =
      product.description?.trim() ||
      `${product.category} · ${product.option}`.trim() ||
      DEFAULT_DESCRIPTION;
    description = descBase.slice(0, 155);
    ogImage = toAbsoluteUrl(product.image, DEFAULT_OG_IMAGE);
    ogImageAlt = product.name;
    ogType = 'product';
    structuredProduct = product;
  } else if (normalizedPath === '/shop') {
    const cleanCategory = category?.trim();
    if (cleanCategory) {
      title = `${cleanCategory} 전체 상품 | ${SITE_NAME}`;
      description = `멍득템에서 엄선한 반려견 ${cleanCategory} 상품을 한눈에 비교하고 합리적인 가격으로 만나보세요.`;
      canonicalUrl = `${SITE_ORIGIN}/shop?category=${encodeURIComponent(cleanCategory)}`;
    } else {
      title = `전체 상품 스토어 | ${SITE_NAME}`;
      description =
        '사료, 간식, 위생, 놀이, 의류까지 반려견을 위한 멍득템 전체 상품을 카테고리별로 살펴보세요.';
    }
  } else if (normalizedPath === '/benefit') {
    title = `멤버십 혜택 및 적립금 | ${SITE_NAME}`;
    description =
      '신규 가입 3,000P 즉시 적립과 등급별 무료배송·추가 적립 혜택을 멍득템 멤버십에서 확인하세요.';
  } else if (normalizedPath === '/guide') {
    title = `반려견 케어 가이드 | ${SITE_NAME}`;
    description =
      '영양 급여 기준, 실내 노즈워크, 계절별 산책 팁 등 반려견과 건강하게 생활하는 케어 가이드를 확인하세요.';
  } else if (normalizedPath === '/support') {
    title = `고객센터 · 공지 · Q&A | ${SITE_NAME}`;
    description =
      '멍득템 공지사항, 자주 묻는 질문(FAQ), 배송·상품 1:1 문의를 빠르고 편리하게 확인하세요.';
  } else if (normalizedPath === '/terms') {
    title = `이용약관 | ${SITE_NAME}`;
    description = '멍득템 온라인 스토어 서비스 이용약관 안내 페이지입니다.';
  } else if (normalizedPath === '/privacy') {
    title = `개인정보처리방침 | ${SITE_NAME}`;
    description = '멍득템 온라인 스토어 개인정보처리방침 안내 페이지입니다.';
  } else if (normalizedPath === '/refund') {
    title = `교환 및 환불 정책 | ${SITE_NAME}`;
    description = '멍득템 주문 취소, 교환, 반품 및 환불 절차 안내 페이지입니다.';
  } else if (
    normalizedPath === '/admin' ||
    normalizedPath === '/login' ||
    normalizedPath === '/signup' ||
    normalizedPath === '/reset-password' ||
    normalizedPath === '/auth/callback' ||
    normalizedPath === '/payment/success' ||
    normalizedPath === '/payment/fail'
  ) {
    robots = 'noindex, nofollow';
    if (normalizedPath === '/admin') title = `관리자 콘솔 | ${SITE_NAME}`;
    else if (normalizedPath === '/signup') title = `회원가입 | ${SITE_NAME}`;
    else if (normalizedPath === '/reset-password') title = `비밀번호 재설정 | ${SITE_NAME}`;
    else if (normalizedPath === '/payment/success') title = `결제 확인 | ${SITE_NAME}`;
    else if (normalizedPath === '/payment/fail') title = `결제 실패 | ${SITE_NAME}`;
    else title = `로그인 | ${SITE_NAME}`;
  }

  document.title = title;
  upsertMetaTag('name', 'description', description);
  upsertMetaTag('name', 'robots', robots);
  upsertCanonical(canonicalUrl);
  upsertMetaTag('property', 'og:type', ogType);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:title', title);
  upsertMetaTag('property', 'og:description', description);
  upsertMetaTag('property', 'og:image', ogImage);
  upsertMetaTag('property', 'og:image:alt', ogImageAlt);
  upsertMetaTag('name', 'twitter:title', title);
  upsertMetaTag('name', 'twitter:description', description);
  upsertMetaTag('name', 'twitter:image', ogImage);
  upsertMetaTag('name', 'twitter:image:alt', ogImageAlt);
  syncProductJsonLd(structuredProduct, canonicalUrl);
}
