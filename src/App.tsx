import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { ArrowRight, Heart, Menu, Search, ShoppingBag, User as UserIcon, X } from 'lucide-react';
import { AuthView } from './components/AuthView';
import {
  BenefitModal,
  CartDrawer,
  MemberModal,
  PolicyModal,
  PolicyPage,
  PolicyType,
  SearchOverlay,
  ShippingModal,
} from './components/ShopModals';
import { AdminPage } from './components/AdminPage';
import { SupportPage } from './components/SupportPage';
import {
  careGuides,
  categories,
  HERO_IMAGE,
  products as defaultProducts,
  tierMetadata,
} from './data/catalog';
import { fetchActiveProducts } from './lib/adminService';
import { supabase } from './lib/supabase';
import {
  cancelMemberOrder,
  ensureMemberAccount,
  fetchOrdersPage,
  loadMemberState,
  placeOrderAtomic,
  syncOAuthContactPhone,
  toggleMemberWishlist,
  updateMemberDisplayName,
  updateMemberPhone,
} from './lib/memberService';
import {
  CartItem,
  OrderRecord,
  PointsHistoryEntry,
  Product,
  ShippingForm,
  UserPrivateContact,
  UserProfile,
} from './types';

const GUEST_CART_KEY = 'mung-shop-cart:guest';
const getMemberCartKey = (userId: string) => `mung-shop-cart:${userId}`;

function readCartFromStorage(storage: Storage, key: string): CartItem[] {
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

function writeCartToStorage(storage: Storage, key: string, items: CartItem[]): void {
  try {
    if (items.length === 0) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, JSON.stringify(items));
    }
  } catch {
    // ignore storage quota errors
  }
}

function ProductImage({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#EFECE5] text-[#756F67] p-6 text-center ${className}`}
      >
        <ShoppingBag className="w-7 h-7 mb-2 opacity-60" />
        <span className="text-xs font-medium">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function ProductCard({
  product,
  isLiked,
  onToggleLike,
  onOrderProduct,
  onAddToCart,
  onOpenProduct,
}: {
  product: Product;
  isLiked: boolean;
  onToggleLike: (id: number) => void;
  onOrderProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onOpenProduct: (id: number) => void;
}) {
  return (
    <article
      role="link"
      tabIndex={0}
      onClick={() => onOpenProduct(product.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpenProduct(product.id);
        }
      }}
      className="group cursor-pointer flex flex-col border border-[#EAE4DB] bg-white transition-transform duration-200 hover:-translate-y-0.5"
    >
      <div className="relative aspect-[4/3] bg-[#F4F1EA] overflow-hidden">
        <ProductImage
          src={product.image}
          alt={product.name}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onToggleLike(product.id);
          }}
          aria-label={isLiked ? '찜 해제' : '찜하기'}
          className="absolute top-3 right-3 w-10 h-10 bg-white/90 flex items-center justify-center text-[#1C1B19] hover:bg-white transition-colors cursor-pointer"
        >
          <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#9A4329] text-[#9A4329]' : ''}`} />
        </button>
      </div>

      <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
        <div>
          <div className="flex items-center justify-between gap-2 text-xs text-[#756F67] mb-1.5">
            <span>
              {product.category} · {product.option}
            </span>
            <span className="font-medium text-[#9A4329]">{product.badge}</span>
          </div>
          <h3 className="text-base font-semibold text-[#1C1B19] leading-snug">{product.name}</h3>
          <p className="text-xs text-[#756F67] mt-1 tabular-nums">
            ★ {product.rating} · 리뷰 {product.reviews}
          </p>
        </div>

        <div className="pt-3 border-t border-[#F0ECE6] space-y-3">
          <div className="flex items-baseline gap-2 tabular-nums">
            <strong className="text-[15px] font-semibold text-[#1C1B19]">
              {product.price.toLocaleString()}원
            </strong>
            {product.oldPrice && (
              <del className="text-xs text-[#9B948B]">{product.oldPrice.toLocaleString()}원</del>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOrderProduct(product);
              }}
              className="py-2 bg-[#9A4329] text-white text-xs font-medium hover:bg-[#823620] transition-colors whitespace-nowrap cursor-pointer"
            >
              주문
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onAddToCart(product);
              }}
              className="py-2 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] transition-colors whitespace-nowrap cursor-pointer"
            >
              장바구니 담기
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function App() {
  const [route, setRoute] = useState(() => `${window.location.pathname}${window.location.search}`);
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [schemaReady, setSchemaReady] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [contact, setContact] = useState<UserPrivateContact | null>(null);
  const [pointsHistory, setPointsHistory] = useState<PointsHistoryEntry[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersTotalCount, setOrdersTotalCount] = useState(0);
  const [products, setProducts] = useState<Product[]>(defaultProducts);
  const [guestLikes, setGuestLikes] = useState<number[]>([]);
  const [memberLikes, setMemberLikes] = useState<number[]>([]);

  const [cartItems, setCartItems] = useState<CartItem[]>(() =>
    readCartFromStorage(sessionStorage, GUEST_CART_KEY),
  );
  //메뉴추가1
  const prevCartUserIdRef = useRef<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [filter, setFilter] = useState<'전체' | '사료' | '간식' | '위생' |'놀이' |'의류'>('전체');
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [benefitOpen, setBenefitOpen] = useState(false);
  const [policyModal, setPolicyModal] = useState<PolicyType | null>(null);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [memberModalInitialTab, setMemberModalInitialTab] = useState<'points' | 'orders' | 'account' | undefined>(undefined);
  const [shippingOpen, setShippingOpen] = useState(false);
  const [directOrderItem, setDirectOrderItem] = useState<CartItem | null>(null);
  const [selectedGuideId, setSelectedGuideId] = useState<string>(careGuides[0].id);
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderReceipt, setOrderReceipt] = useState<{
    orderNumber: string;
    pointsEarned: number;
    totalAmount: number;
  } | null>(null);
  const [orderError, setOrderError] = useState('');
  const [pointsToUse, setPointsToUse] = useState(0);
  const [promoVisible, setPromoVisible] = useState(true);
  const [toastMessage, setToastMessage] = useState('');

  const [shippingForm, setShippingForm] = useState<ShippingForm>({
    recipientName: '',
    phone: '',
    postcode: '',
    address: '',
    addressDetail: '',
    request: '',
  });

  useEffect(() => {
    const onPopState = () => {
      setRoute(`${window.location.pathname}${window.location.search}`);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const queryParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const rawError =
      queryParams.get('error_description') ||
      hashParams.get('error_description') ||
      queryParams.get('error') ||
      hashParams.get('error');
    if (!rawError) return;

    const cleanMessage = rawError.replace(/\+/g, ' ').slice(0, 180);
    setToastMessage(`로그인 오류: ${cleanMessage}`);
    window.setTimeout(() => {
      setToastMessage((current) => (current === `로그인 오류: ${cleanMessage}` ? '' : current));
    }, 6000);

    queryParams.delete('error');
    queryParams.delete('error_description');
    queryParams.delete('error_code');
    const nextSearch = queryParams.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
    window.history.replaceState({}, '', nextUrl);
    setRoute(nextUrl);
  }, []);

  const refreshCatalogProducts = useCallback(async () => {
    const remoteProducts = await fetchActiveProducts();
    if (remoteProducts && remoteProducts.length > 0) {
      setProducts(remoteProducts);
    }
  }, []);

  useEffect(() => {
    void refreshCatalogProducts();
  }, [refreshCatalogProducts]);

  const refreshMemberData = useCallback(async (userArg?: User | null) => {
    let user = userArg;
    if (user === undefined) {
      const { data } = await supabase.auth.getSession();
      user = data.session?.user ?? null;
      setAuthUser(user);
    }

    if (!user) {
      setSchemaReady(true);
      setProfile(null);
      setContact(null);
      setPointsHistory([]);
      setOrders([]);
      setOrdersTotalCount(0);
      setMemberLikes([]);
      return;
    }

    try {
      const fallbackName =
        (user.user_metadata?.full_name as string | undefined) ||
        (user.user_metadata?.name as string | undefined);
      const { schemaReady: readyAfterEnsure } = await ensureMemberAccount(fallbackName);
      if (!readyAfterEnsure) {
        setSchemaReady(false);
        setProfile(null);
        setContact(null);
        setPointsHistory([]);
        setOrders([]);
        setOrdersTotalCount(0);
        setMemberLikes([]);
        return;
      }

      const snapshot = await loadMemberState(user.id);
      const metaPhone =
        typeof user.user_metadata?.phone === 'string' ? user.user_metadata.phone.trim() : '';
      let resolvedContact = snapshot.contact;
      if (snapshot.schemaReady && metaPhone && (!resolvedContact || !resolvedContact.phone)) {
        const syncedPhone = await syncOAuthContactPhone(
          user.id,
          resolvedContact?.email || user.email || '',
          metaPhone,
        );
        if (syncedPhone && resolvedContact) {
          resolvedContact = { ...resolvedContact, phone: syncedPhone };
        }
      }
      setSchemaReady(snapshot.schemaReady);
      setProfile(snapshot.profile);
      setContact(resolvedContact);
      setPointsHistory(snapshot.pointsHistory);
      setOrders(snapshot.orders);
      setOrdersTotalCount(snapshot.ordersTotalCount);
      setMemberLikes(snapshot.wishlistIds);
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const user = session?.user ?? null;
      setAuthUser(user);
      setAuthReady(true);
      void refreshMemberData(user);
    });

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const user = data.session?.user ?? null;
      setAuthUser(user);
      setAuthReady(true);
      if (user) {
        void refreshMemberData(user);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [refreshMemberData]);

  useEffect(() => {
    if (!authUser) return;
    let navigated = false;
    try {
      const saved = sessionStorage.getItem('mung-shop-post-login-path');
      if (saved && saved.startsWith('/') && !saved.startsWith('//')) {
        sessionStorage.removeItem('mung-shop-post-login-path');
        if (window.location.pathname !== saved || window.location.href.endsWith('#')) {
          window.history.replaceState({}, '', saved);
          setRoute(saved);
          navigated = true;
        }
      }
    } catch {
      // ignore storage errors
    }

    if (!navigated && window.location.href.endsWith('#')) {
      const cleanUrl = `${window.location.pathname}${window.location.search}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    try {
      if (sessionStorage.getItem('mung-shop-open-member-account') === '1') {
        sessionStorage.removeItem('mung-shop-open-member-account');
        setMemberModalInitialTab('account');
        setMemberModalOpen(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [authUser]);

  useEffect(() => {
    if (profile || contact || authUser) {
      const metaName =
        (authUser?.user_metadata?.full_name as string | undefined) ||
        (authUser?.user_metadata?.name as string | undefined) ||
        '';
      const metaPhone =
        typeof authUser?.user_metadata?.phone === 'string' ? authUser.user_metadata.phone : '';
      setShippingForm((prev) => ({
        recipientName: prev.recipientName || profile?.displayName || metaName,
        phone: prev.phone || contact?.phone || metaPhone,
        postcode: prev.postcode || contact?.postcode || '',
        address: prev.address || contact?.address || '',
        addressDetail: prev.addressDetail || contact?.addressDetail || '',
        request: prev.request,
      }));
    }
  }, [profile, contact, authUser]);

  useEffect(() => {
    if (!authReady) return;
    const nextUserId = authUser?.id ?? null;
    const prevUserId = prevCartUserIdRef.current;
    if (nextUserId === prevUserId) return;
    prevCartUserIdRef.current = nextUserId;

    if (nextUserId) {
      setCartItems(readCartFromStorage(localStorage, getMemberCartKey(nextUserId)));
    } else {
      sessionStorage.removeItem(GUEST_CART_KEY);
      setCartItems([]);
    }
  }, [authReady, authUser]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((current) => (current === msg ? '' : current));
    }, 2400);
  };

  const navigate = (path: string) => {
    setMenuOpen(false);
    const [targetPath, targetHash] = path.split('#');
    const cleanPath = targetPath || '/';
    if (`${window.location.pathname}${window.location.search}` !== cleanPath) {
      window.history.pushState({}, '', cleanPath);
      setRoute(cleanPath);
    }
    if (targetHash) {
      window.setTimeout(() => {
        document.getElementById(targetHash)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const urlObj = useMemo(() => new URL(route, 'https://mung-deuktem.local'), [route]);
  const pathname = urlObj.pathname;
  const searchParams = urlObj.searchParams;

  const isAuthenticatedMember = Boolean(authReady && authUser && schemaReady && profile);
  const likedIds = isAuthenticatedMember ? memberLikes : guestLikes;

  const persistCart = (next: CartItem[]) => {
    setCartItems(next);
    if (authUser?.id) {
      writeCartToStorage(localStorage, getMemberCartKey(authUser.id), next);
    } else {
      writeCartToStorage(sessionStorage, GUEST_CART_KEY, next);
    }
  };

  const addToCart = (product: Product) => {
    const existing = cartItems.find((item) => item.id === product.id);
    const next = existing
      ? cartItems.map((item) =>
          item.id === product.id ? { ...item, quantity: Math.min(99, item.quantity + 1) } : item,
        )
      : [...cartItems, { ...product, quantity: 1 }];
    persistCart(next);
    showToast(`${product.name} 1개를 장바구니에 담았습니다.`);
  };

  const handleOrderProduct = (product: Product) => {
    setCartOpen(false);
    if (!authUser) {
      navigate('/login');
      return;
    }
    if (!schemaReady || !profile) {
      setMemberModalOpen(true);
      return;
    }
    setDirectOrderItem({ ...product, quantity: 1 });
    setPointsToUse(0);
    setOrderReceipt(null);
    setOrderError('');
    setShippingOpen(true);
  };

  const handleChangeOrderItemQuantity = (id: number, delta: number) => {
    if (directOrderItem && directOrderItem.id === id) {
      setDirectOrderItem({
        ...directOrderItem,
        quantity: Math.min(99, Math.max(1, directOrderItem.quantity + delta)),
      });
      return;
    }
    changeCartQuantity(id, delta);
  };

  const changeCartQuantity = (id: number, delta: number) => {
    const next = cartItems.map((item) =>
      item.id === id ? { ...item, quantity: Math.min(99, Math.max(1, item.quantity + delta)) } : item,
    );
    persistCart(next);
  };

  const removeFromCart = (id: number) => {
    persistCart(cartItems.filter((item) => item.id !== id));
  };

  const toggleLike = async (productId: number) => {
    const currentlyLiked = likedIds.includes(productId);
    if (isAuthenticatedMember && authUser) {
      setMemberLikes((prev) =>
        currentlyLiked ? prev.filter((id) => id !== productId) : [...prev, productId],
      );
      try {
        await toggleMemberWishlist(authUser.id, productId, currentlyLiked);
      } catch (error) {
        setMemberLikes((prev) =>
          currentlyLiked ? [...prev, productId] : prev.filter((id) => id !== productId),
        );
        console.error(error);
      }
    } else {
      setGuestLikes((prev) =>
        currentlyLiked ? prev.filter((id) => id !== productId) : [...prev, productId],
      );
    }
  };

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

  const visibleProducts = useMemo(() => {
    return products.filter((product) => {
      // 관리자 페이지 '배지문구'에 '추천'이 포함된 상품만 홈 화면 추천 제품에 노출
      const isRecommended = product.badge.trim().includes('추천');
      const categoryMatch = filter === '전체' || product.category === filter;
      const searchMatch =
        !query || `${product.name} ${product.category}`.toLowerCase().includes(query.toLowerCase());
      return isRecommended && categoryMatch && searchMatch;
    });
  }, [products, filter, query]);

  const handleProceedToOrder = () => {
    setCartOpen(false);
    if (!authUser) {
      navigate('/login');
      return;
    }
    if (!schemaReady || !profile) {
      setMemberModalOpen(true);
      return;
    }
    setDirectOrderItem(null);
    setOrderReceipt(null);
    setOrderError('');
    setShippingOpen(true);
  };

  const activeOrderItems = directOrderItem ? [directOrderItem] : cartItems;

  const handleSubmitOrder = async () => {
    if (!authUser || !profile) {
      setOrderError('로그인 후 주문을 진행해 주세요.');
      return;
    }
    if (activeOrderItems.length === 0) {
      setOrderError('주문할 상품이 없습니다.');
      return;
    }
    const isDirectOrder = Boolean(directOrderItem);
    setOrderSubmitting(true);
    setOrderError('');
    try {
      const receipt = await placeOrderAtomic({
        cartItems: activeOrderItems,
        shippingForm,
        pointsToUse,
      });
      setOrderReceipt(receipt);
      setPointsToUse(0);
      if (isDirectOrder) {
        setDirectOrderItem(null);
      } else {
        persistCart([]);
      }
      await refreshMemberData(authUser);
    } catch (error) {
      setOrderError(error instanceof Error ? error.message : '주문 처리 중 오류가 발생했습니다.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setAuthUser(null);
    setProfile(null);
    setContact(null);
    setPointsHistory([]);
    setOrders([]);
    setOrdersTotalCount(0);
    setMemberLikes([]);
    setSchemaReady(true);
    sessionStorage.removeItem('mung-shop-cart');
    sessionStorage.removeItem(GUEST_CART_KEY);
    setCartItems([]);
    setDirectOrderItem(null);
    setPointsToUse(0);
    setMemberModalOpen(false);
    setCartOpen(false);
    navigate('/');
  };

  const handleLoadMoreOrders = useCallback(
    async (offset: number, limit = 5) => {
      if (!authUser) return;
      const more = await fetchOrdersPage(authUser.id, offset, limit);
      if (more.length === 0) return;
      setOrders((prev) => {
        const existingIds = new Set(prev.map((order) => order.id));
        const uniqueNext = more.filter((order) => !existingIds.has(order.id));
        return [...prev, ...uniqueNext];
      });
    },
    [authUser],
  );

  // ▼▼▼ 바로 이 자리에 추가하세요 (약 428번째 줄) ▼▼▼
  if (pathname === '/auth/callback') {
    return (
      <NaverCallbackHandler
        onComplete={async () => {
          await refreshMemberData();
          navigate('/');
        }}
        onError={(errMsg) => {
          showToast(errMsg);
          navigate('/login');
        }}
      />
    );
  }
  // ▲▲▲ 여기까지 추가 ▲▲▲

  if (pathname === '/login' || pathname === '/signup') {
    return (
      <AuthView
        mode={pathname === '/signup' ? 'signup' : 'login'}
        currentUser={authUser}
        onNavigate={navigate}
        onRefreshMember={() => refreshMemberData()}
      />
    );
  }

  const productMatch = pathname.match(/^\/product\/(\d+)$/);

  return (
    <div className="relative min-h-screen flex flex-col bg-[#FAF9F6]/40text-[#1C1B19]" id="top">
      {/* 화면 전체에 딱 1개만 고정되는 배경 이미지 */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none select-none overflow-hidden bg-[#FAF9F6]"
      >
        <img
          src="/images/site/mung.png"
          alt=""
          referrerPolicy="no-referrer"
          style={{
            width: '100vw',
            height: '100vh',
            objectFit: 'cover',
            objectPosition: 'center',
            opacity: 0.45,
            filter: 'blur(3px)',
          }}
          className="scale-105"
        />
       </div>

      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#FAF9F6]/95 backdrop-blur-sm border-b border-[#E5DFD5]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label="멍득템 홈으로 이동"
            className="flex items-center shrink-0 cursor-pointer"
          >
            <img
              src="/images/site/logo3.png"
              alt="멍득템"
              referrerPolicy="no-referrer"
              className="h-9 sm:h-10 w-auto object-contain mix-blend-multiply"
            />
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#57524C]">
            <button
              type="button"
              onClick={() => navigate('/')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/' ? 'text-[#1C1B19] underline underline-offset-8' : ''
              }`}
            >
              홈
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/shop' ? 'text-[#1C1B19] underline underline-offset-8' : ''
              }`}
            >
              스토어
            </button>
            <button
              type="button"
              onClick={() => navigate('/benefit')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/benefit' ? 'text-[#1C1B19] underline underline-offset-8' : ''
              }`}
            >
              멤버십 혜택
            </button>
            <button
              type="button"
              onClick={() => navigate('/guide')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/guide' ? 'text-[#1C1B19] underline underline-offset-8' : ''
              }`}
            >
              케어 가이드
            </button>
            <button
              type="button"
              onClick={() => navigate('/support')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/support' ? 'text-[#1C1B19] underline underline-offset-8' : ''
              }`}
            >
              고객센터
            </button>
            {profile?.role === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className={`hover:text-[#9A4329] whitespace-nowrap shrink-0 cursor-pointer ${
                  pathname === '/admin' ? 'text-[#9A4329] underline underline-offset-8' : 'text-[#9A4329]'
                }`}
              >
                관리자
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="검색 열기"
              className="w-10 h-10 flex items-center justify-center text-[#1C1B19] hover:bg-[#EFECE5] transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>

            {isAuthenticatedMember && profile ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMemberModalInitialTab(undefined);
                    setMemberModalOpen(true);
                  }}
                  className="px-2.5 sm:px-3 h-10 flex items-center gap-1.5 text-xs font-medium text-[#1C1B19] hover:bg-[#EFECE5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserIcon className="w-4 h-4" />
                  <span className="hidden sm:inline">마이페이지</span>
                  <span className="max-w-[72px] truncate sm:hidden">{profile.displayName}</span>
                  <span className="text-[#9A4329] tabular-nums hidden md:inline">
                    {profile.points.toLocaleString()}P
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="hidden sm:inline-flex items-center px-2.5 h-10 text-xs font-medium text-[#57524C] border border-[#D4CCC0] hover:bg-white hover:text-[#1C1B19] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  로그아웃
                </button>
              </div>
            ) : authUser ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMemberModalInitialTab('account');
                    setMemberModalOpen(true);
                  }}
                  className="px-2.5 h-10 flex items-center gap-1.5 text-xs font-medium text-[#1C1B19] border border-[#E7C2B8] bg-[#FDF4F2] hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserIcon className="w-4 h-4 text-[#9A4329]" />
                  <span>마이페이지</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="hidden sm:inline-flex items-center px-2.5 h-10 text-xs font-medium text-[#57524C] border border-[#D4CCC0] hover:bg-white hover:text-[#1C1B19] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  로그아웃
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="px-3.5 h-10 text-xs font-medium text-[#1C1B19] border border-[#D4CCC0] hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                로그인
              </button>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`장바구니 ${cartCount}개`}
              className="px-3 h-10 bg-[#1C1B19] text-white text-xs font-medium flex items-center gap-1.5 hover:bg-[#33312E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="tabular-nums">{cartCount}</span>
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="모바일 메뉴 열기"
              className="md:hidden w-10 h-10 flex items-center justify-center text-[#1C1B19] cursor-pointer"
            >
              {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="md:hidden border-t border-[#EAE4DB] bg-white px-4 py-3 flex flex-col gap-1">
            {[
              { label: '홈', path: '/' },
              { label: '스토어', path: '/shop' },
              { label: '멤버십 혜택', path: '/benefit' },
              { label: '케어 가이드', path: '/guide' },
              { label: '고객센터', path: '/support' },
              ...(profile?.role === 'admin' ? [{ label: '관리자', path: '/admin' }] : []),
            ].map((navItem) => (
              <button
                key={navItem.path}
                type="button"
                onClick={() => navigate(navItem.path)}
                className="text-left py-2.5 px-2 text-sm font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
              >
                {navItem.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="flex-1">
        {productMatch ? (
          (() => {
            const product = products.find((item) => item.id === Number(productMatch[1]));
            if (!product) {
              return (
                <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-20 text-center space-y-4">
                  <p className="text-sm text-[#57524C]">요청하신 상품을 찾을 수 없습니다.</p>
                  <button
                    type="button"
                    onClick={() => navigate('/shop')}
                    className="px-5 py-2.5 bg-[#1C1B19] text-white text-xs font-medium cursor-pointer"
                  >
                    스토어로 돌아가기
                  </button>
                </section>
              );
            }

            return (
              <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-16">
                <button
                  type="button"
                  onClick={() => navigate('/shop')}
                  className="text-xs text-[#57524C] hover:text-[#1C1B19] mb-8 inline-block cursor-pointer"
                >
                  ← 스토어 전체 보기
                </button>
                <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-start">
                  <div className="lg:col-span-7 aspect-[4/3] bg-[#F4F1EA] border border-[#EAE4DB] overflow-hidden">
                    <ProductImage
                      src={product.image}
                      alt={product.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="lg:col-span-5 bg-white border border-[#EAE4DB] p-6 sm:p-8 space-y-5">
                    <div>
                      <p className="text-xs text-[#756F67]">
                        {product.category} · {product.option} · {product.badge}
                      </p>
                      <h1 className="text-2xl sm:text-3xl font-semibold mt-2 leading-tight">{product.name}</h1>
                      <p className="text-xs text-[#756F67] mt-2 tabular-nums">
                        ★ {product.rating} · 리뷰 {product.reviews}개
                      </p>
                    </div>

                    <div className="flex items-baseline gap-2.5 pt-2 border-t border-[#F0ECE6] tabular-nums">
                      <strong className="text-2xl font-semibold">{product.price.toLocaleString()}원</strong>
                      {product.oldPrice && (
                        <del className="text-sm text-[#9B948B]">{product.oldPrice.toLocaleString()}원</del>
                      )}
                    </div>

                    <p className="text-sm text-[#57524C] leading-relaxed">{product.description}</p>

                    <div className="pt-2 flex gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggleLike(product.id)}
                        aria-label="찜하기"
                        className="w-12 h-12 border border-[#D4CCC0] flex items-center justify-center hover:bg-[#FAF9F6] shrink-0 cursor-pointer"
                      >
                        <Heart
                          className={`w-4 h-4 ${
                            likedIds.includes(product.id) ? 'fill-[#9A4329] text-[#9A4329]' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOrderProduct(product)}
                        className="flex-1 h-12 bg-[#9A4329] text-white text-sm font-medium hover:bg-[#823620] transition-colors cursor-pointer"
                      >
                        주문
                      </button>
                      <button
                        type="button"
                        onClick={() => addToCart(product)}
                        className="flex-1 h-12 bg-[#1C1B19] text-white text-sm font-medium hover:bg-[#33312E] transition-colors cursor-pointer"
                      >
                        장바구니 담기
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            );
          })()
        ) : pathname === '/shop' ? (
          (() => {
            const catParam = searchParams.get('category');
            const qParam = searchParams.get('q') || '';
            const shopList = products.filter((product) => {
              const catOk = !catParam || product.category === catParam;
              const qOk =
                !qParam || `${product.name} ${product.category}`.toLowerCase().includes(qParam.toLowerCase());
              return catOk && qOk;
            });

                        return (
              <>
                {/* 스토어 상단 히어로 섹션 추가 */}
                <section className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
                  <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                    <div className="lg:col-span-5 flex flex-col justify-center space-y-6">
                      <div className="space-y-4">
                        <p className="text-xs tracking-[0.14em] uppercase text-[#756F67]">
                          CURATED DAILY ESSENTIALS
                        </p>
                        <h1
                          className="text-4xl sm:text-5xl font-medium leading-[1.15] tracking-tight text-[#1C1B19]"
                          style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
                        >
                           진심을 담은
                          <br />
                          <em className="italic font-normal text-[#9A4329]">건강한 선택의 기준.</em>
                        </h1>
                        <p className="text-sm sm:text-base text-[#57524C] leading-relaxed max-w-md">
                          기분 좋은 산책 후의 보상부터 균형 잡힌 주식까지, 까다로운 입맛도 반하게 할 멍득템만의 엄선된 라인업입니다.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <button
                          type="button"
                          onClick={() => navigate('/shop')}
                          className="px-6 py-3 bg-[#1C1B19] text-white text-xs font-medium inline-flex items-center gap-2 hover:bg-[#33312E] transition-colors cursor-pointer"
                        >
                          스토어 둘러보기 <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('/guide')}
                          className="text-xs font-medium text-[#1C1B19] underline underline-offset-4 hover:text-[#9A4329] cursor-pointer"
                        >
                          케어 가이드 보기
                        </button>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 스토어 상품 목록 섹션 메뉴추가2*/}
                <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-10">
                  <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#EAE4DB] pb-6">
                    <div>
                      <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Store Catalog</p>
                      <h1
                        className="text-3xl font-medium mt-1"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {catParam ? `${catParam} 컬렉션` : qParam ? `"${qParam}" 검색 결과` : '전체 상품'}
                      </h1>
                    </div>
                    <div className="flex items-center gap-1 p-1 bg-[#EFECE5]">
                      {(['전체', '사료', '간식', '위생', '놀이','의류'] as const).map((tabName) => {
                        const active =
                          (!catParam && tabName === '전체') || catParam === tabName;
                        return (
                          <button
                            key={tabName}
                            type="button"
                            onClick={() =>
                              navigate(tabName === '전체' ? '/shop' : `/shop?category=${encodeURIComponent(tabName)}`)
                            }
                            className={`px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                              active ? 'bg-white text-[#1C1B19]' : 'text-[#57524C] hover:text-[#1C1B19]'
                            }`}
                          >
                            {tabName}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {shopList.length === 0 ? (
                    <p className="text-sm text-[#756F67] py-16 text-center border border-[#EAE4DB] bg-white">
                      조건에 맞는 상품이 없습니다.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                      {shopList.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          isLiked={likedIds.includes(product.id)}
                          onToggleLike={toggleLike}
                          onOrderProduct={handleOrderProduct}
                          onAddToCart={addToCart}
                          onOpenProduct={(id) => navigate(`/product/${id}`)}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </>
            );

          })()
        ) : pathname === '/benefit' ? (
          <>
            {/* 멤버십 혜택 상단 히어로 섹션 추가 */}
            <section className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
              <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                <div className="lg:col-span-5 flex flex-col justify-center space-y-6">
                  <div className="space-y-4">
                    <p className="text-xs tracking-[0.14em] uppercase text-[#756F67]">
                      MEMBERSHIP & REWARDS
                    </p>
                    <h1
                      className="text-4xl sm:text-5xl font-medium leading-[1.15] tracking-tight text-[#1C1B19]"
                      style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
                    >
                      함께하는 시간
                      <br />
                      <em className="italic font-normal text-[#9A4329]">커지는 기분 좋은 혜택.</em>
                    </h1>
                    <p className="text-sm sm:text-base text-[#57524C] leading-relaxed max-w-md">
                       반려인과 아이의 꾸준한 일상에 감사를 담아 준비했습니다.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => navigate('/shop')}
                      className="px-6 py-3 bg-[#1C1B19] text-white text-xs font-medium inline-flex items-center gap-2 hover:bg-[#33312E] transition-colors cursor-pointer"
                    >
                      스토어 둘러보기 <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/guide')}
                      className="text-xs font-medium text-[#1C1B19] underline underline-offset-4 hover:text-[#9A4329] cursor-pointer"
                    >
                      케어 가이드 보기
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* 기존 멤버십 혜택 본문 섹션 */}
            <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-12">
              <div className="border-b border-[#EAE4DB] pb-6">
                <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Member Benefits</p>
                <h1 className="text-3xl font-medium mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                  멍득템 멤버십 혜택
                </h1>
              </div>

              <div className="grid md:grid-cols-3 gap-6">
                {(['pooch_club', 'gold_dog', 'vip'] as const).map((tierKey, index) => {
                  const info = tierMetadata[tierKey];
                  return (
                    <article key={tierKey} className="bg-white border border-[#EAE4DB] p-6 space-y-2">
                      <p className="text-xs text-[#756F67] tabular-nums">
                        0{index + 1} · {info.badge}
                      </p>
                      <h2 className="text-lg font-semibold">{info.label}</h2>
                      <p className="text-sm text-[#57524C] leading-relaxed">{info.perk}</p>
                    </article>
                  );
                })}
              </div>

              <div className="space-y-6">
                <h2 className="text-xl font-semibold">추천 특가 상품</h2>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {products.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      isLiked={likedIds.includes(product.id)}
                      onToggleLike={toggleLike}
                      onOrderProduct={handleOrderProduct}
                      onAddToCart={addToCart}
                      onOpenProduct={(id) => navigate(`/product/${id}`)}
                    />
                  ))}
                </div>
              </div>
            </section>
          </>
        ) : pathname === '/guide' ? (
          (() => {
            const activeGuide =
              careGuides.find((guide) => guide.id === selectedGuideId) ?? careGuides[0];
            const otherGuides = careGuides.filter((guide) => guide.id !== activeGuide.id);

            return (
               <>
                {/* 케어가이드 상단 히어로 섹션 추가 */}
                <section className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
                  <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                    <div className="lg:col-span-5 flex flex-col justify-center space-y-6">
                      <div className="space-y-4">
                        <p className="text-xs tracking-[0.14em] uppercase text-[#756F67]">
                          DAILY CARE JOURNAL
                        </p>
                        <h1
                          className="text-4xl sm:text-5xl font-medium leading-[1.15] tracking-tight text-[#1C1B19]"
                          style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
                        >
                          건강한 내일을 위한
                          <br />
                          <em className="italic font-normal text-[#9A4329]">다정한 기록과 조언.</em>
                        </h1>
                        <p className="text-sm sm:text-base text-[#57524C] leading-relaxed max-w-md">
                          올바른 사료 급여법부터 계절별 산책 케어까지, 보호자의 작은 관심이 아이의 평생 건강을 지킬 수 있도록 꼭 필요한 실전 가이드를 담았습니다.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <button
                          type="button"
                          onClick={() => navigate('/shop')}
                          className="px-6 py-3 bg-[#1C1B19] text-white text-xs font-medium inline-flex items-center gap-2 hover:bg-[#33312E] transition-colors cursor-pointer"
                        >
                          스토어 둘러보기 <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('/guide')}
                          className="text-xs font-medium text-[#1C1B19] underline underline-offset-4 hover:text-[#9A4329] cursor-pointer"
                        >
                          케어 가이드 보기
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-10">
                <div className="border-b border-[#EAE4DB] pb-6">
                  <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Care Journal</p>
                  <h1 className="text-3xl font-medium mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                    반려견 케어 가이드
                  </h1>
                  <p className="text-sm text-[#57524C] mt-2">
                    건강한 영양 급여부터 계절별 산책 팁까지, 오른쪽 카드를 선택하면 왼쪽에서 자세한 가이드를 확인할 수 있습니다.
                  </p>
                </div>

                <div className="grid lg:grid-cols-12 gap-6 items-stretch">
                  {/* Top-Left: Large Selected Image */}
                  <div className="lg:col-span-7 lg:h-[460px] aspect-[16/10] lg:aspect-auto bg-[#F4F1EA] border border-[#EAE4DB] overflow-hidden order-1">
                    <ProductImage
                      src={activeGuide.image}
                      alt={activeGuide.title}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  {/* Top-Right: 4 Separate Cards Matching Left Image Height */}
                  <div className="lg:col-span-5 lg:h-[460px] grid grid-rows-4 gap-3 order-3 lg:order-2">
                    {otherGuides.map((guide) => (
                      <button
                        key={guide.id}
                        type="button"
                        onClick={() => {
                          setSelectedGuideId(guide.id);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="w-full h-full min-h-[96px] text-left bg-white border border-[#EAE4DB] p-2.5 flex gap-3.5 items-center hover:border-[#9A4329] transition-colors cursor-pointer group overflow-hidden"
                      >
                        <div className="w-24 sm:w-28 h-full bg-[#F4F1EA] shrink-0 overflow-hidden">
                          <ProductImage
                            src={guide.image}
                            alt={guide.title}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        </div>
                        <div className="min-w-0 flex-1 flex flex-col justify-center gap-1 pr-1">
                          <p className="text-[11px] text-[#756F67] tabular-nums truncate">
                            {guide.tag} · {guide.date}
                          </p>
                          <h3 className="text-sm font-semibold text-[#1C1B19] leading-snug truncate group-hover:text-[#9A4329] transition-colors">
                            {guide.title}
                          </h3>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9A4329]">
                            자세히 보기 <ArrowRight className="w-3 h-3" />
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Bottom: Full-Width Detailed Guide Content Spanning Both Columns */}
                  <article
                    key={activeGuide.id}
                    className="lg:col-span-12 bg-white border border-[#EAE4DB] p-6 sm:p-8 lg:p-10 space-y-6 order-2 lg:order-3"
                  >
                    <div className="space-y-2 border-b border-[#F0ECE6] pb-5">
                      <p className="text-xs text-[#9A4329] font-medium tabular-nums">
                        {activeGuide.tag} · {activeGuide.date}
                      </p>
                      <h2
                        className="text-2xl sm:text-3xl font-medium leading-snug text-[#1C1B19]"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {activeGuide.title}
                      </h2>
                      <p className="text-sm sm:text-base font-medium text-[#3F3B36] leading-relaxed">
                        {activeGuide.summary}
                      </p>
                    </div>

                    <div className="grid lg:grid-cols-12 gap-8 items-start">
                      <div className="lg:col-span-7 space-y-4 text-sm text-[#57524C] leading-7">
                        {activeGuide.details.map((paragraph, idx) => (
                          <p key={idx}>{paragraph}</p>
                        ))}
                      </div>

                      <div className="lg:col-span-5 space-y-4">
                        <div className="bg-[#FAF9F6] border border-[#EAE4DB] p-5 space-y-3">
                          <h3 className="text-xs font-semibold tracking-[0.06em] uppercase text-[#1C1B19]">
                            핵심 체크포인트
                          </h3>
                          <ul className="space-y-2.5 text-sm text-[#3F3B36]">
                            {activeGuide.checklist.map((point, idx) => (
                              <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                                <span className="text-xs font-semibold text-[#9A4329] tabular-nums mt-0.5 shrink-0">
                                  0{idx + 1}
                                </span>
                                <span>{point}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="border-l-2 border-[#9A4329] pl-4 py-1">
                          <p className="text-xs font-semibold text-[#9A4329] mb-1">오늘의 실천 팁</p>
                          <p className="text-sm text-[#3F3B36] leading-relaxed">{activeGuide.tip}</p>
                        </div>
                      </div>
                    </div>
                  </article>
                </div>
              </section>
              </>
            );
          })()
        ) : pathname === '/support' ? (
          <SupportPage memberName={profile?.displayName} />
        ) : pathname === '/admin' ? (
          <AdminPage
            authReady={authReady}
            authUser={authUser}
            profile={profile}
            onNavigate={navigate}
            onRefreshMember={() => refreshMemberData()}
            onProductsChanged={refreshCatalogProducts}
            showToast={showToast}
          />
        ) : pathname === '/privacy' ? (
          <PolicyPage policy="privacy" onNavigate={navigate} />
        ) : pathname === '/terms' ? (
          <PolicyPage policy="terms" onNavigate={navigate} />
        ) : pathname === '/refund' ? (
          <PolicyPage policy="refund" onNavigate={navigate} />
        ) : (
          <>
            {/* 0 & 1. Full-Width Subtle Background Banner (mung.jpg) + Storefront Hero */}
            <section className="relative w-full overflow-hidden bg-[#FAF9F6]">
              {/* /images/site/mung.jpg 은은한 전체 배경 */}
              <img
                src="/images/site/mung.jpg"
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                style={{ opacity: 1, filter: 'blur(2px)' }}
                className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none scale-105"
              />
              {/* 상하단 배경색(#FAF9F6)과 자연스럽게 어우러지는 은은한 오버레이 */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-b from-[#FAF9F6]/60 via-[#FAF9F6]/40 to-[#FAF9F6]/85 pointer-events-none"
              />
            </section>
             
          
            {/* 1. Storefront Hero */}
            <section className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
              <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                <div className="lg:col-span-5 flex flex-col justify-center space-y-6">
                  <div className="space-y-4">
                    <p className="text-xs tracking-[0.14em] uppercase text-[#756F67]">
                      Daily Pet Wellness
                    </p>
                    <h1
                      className="text-4xl sm:text-5xl font-medium leading-[1.15] tracking-tight text-[#1C1B19]"
                      style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
                    >
                      반려인의 일상을
                      <br />
                      <em className="italic font-normal text-[#9A4329]">더 따뜻하게.</em>
                    </h1>
                    <p className="text-sm sm:text-base text-[#57524C] leading-relaxed max-w-md">
                      매일 함께하는 시간에 어울리는 그레인 프리 사료와 부드러운 데일리 트릿을 엄선했습니다.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => navigate('/shop')}
                      className="px-6 py-3 bg-[#1C1B19] text-white text-xs font-medium inline-flex items-center gap-2 hover:bg-[#33312E] transition-colors cursor-pointer"
                    >
                      스토어 둘러보기 <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/guide')}
                      className="text-xs font-medium text-[#1C1B19] underline underline-offset-4 hover:text-[#9A4329] cursor-pointer"
                    >
                      케어 가이드 보기
                    </button>
                  </div>
                </div>

                  {/* 오른쪽 강아지 사진 임시 숨김 (주석 처리)
                <div className="lg:col-span-7 aspect-[16/10] lg:aspect-auto lg:min-h-[420px] bg-[#EFECE5] border border-[#EAE4DB] overflow-hidden">
                  <ProductImage
                    src={HERO_IMAGE}
                    alt="아침 산책길을 걷는 웰시코기와 푸들"
                    className="w-full h-full object-cover"
                  />
                </div>
                */}
              </div>
            </section>


            {/* 2. Curated Products + Category Filter */}
            <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12" id="products">
              <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                <div>
                  <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Curated Collection</p>
                  <h2 className="text-2xl sm:text-3xl font-medium mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                    멍득템 추천 제품
                  </h2>
                </div>
                <div className="flex items-center gap-1 p-1 bg-[#EFECE5]">
                  {(['전체', '사료', '간식'] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setFilter(item)}
                      className={`px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        filter === item ? 'bg-white text-[#1C1B19]' : 'text-[#57524C] hover:text-[#1C1B19]'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {visibleProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    isLiked={likedIds.includes(product.id)}
                    onToggleLike={toggleLike}
                    onOrderProduct={handleOrderProduct}
                    onAddToCart={addToCart}
                    onOpenProduct={(id) => navigate(`/product/${id}`)}
                  />
                ))}

                {categories.length > 0 && filter === '전체' && !query && (
                  <article
                    onClick={() => navigate('/guide')}
                    role="link"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate('/guide');
                      }
                    }}
                    className="group cursor-pointer flex flex-col border border-[#EAE4DB] bg-white transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <div className="aspect-[4/3] bg-[#F4F1EA] overflow-hidden">
                      <ProductImage
                        src={careGuides[0].image}
                        alt={careGuides[0].title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div>
                        <p className="text-xs text-[#756F67] mb-1.5 tabular-nums">
                          케어 가이드 · {careGuides[0].date}
                        </p>
                        <h3 className="text-base font-semibold text-[#1C1B19]">{careGuides[0].title}</h3>
                        <p className="text-xs text-[#57524C] mt-1.5 leading-relaxed">
                          {careGuides[0].summary}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A4329]">
                        가이드 읽기 <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </article>
                )}
              </div>
            </section>

            {/* 3. Member Benefits Strip */}
            <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 border-t border-[#EAE4DB]">
              <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                <div>
                  <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Membership</p>
                  <h2 className="text-2xl font-medium mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                    회원 전용 적립과 혜택
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(isAuthenticatedMember ? '/benefit' : '/signup')}
                  className="text-xs font-medium text-[#1C1B19] underline underline-offset-4 hover:text-[#9A4329] cursor-pointer"
                >
                  {isAuthenticatedMember ? '멤버십 상세 보기' : '가입하고 3,000P 받기'}
                </button>
              </div>
              <div className="grid md:grid-cols-3 gap-6">
                <article className="bg-white border border-[#EAE4DB] p-6 space-y-1.5">
                  <p className="text-xs text-[#756F67] tabular-nums">01 · 가입 즉시 적립</p>
                  <h3 className="text-base font-semibold">웰컴 3,000 포인트</h3>
                  <p className="text-xs text-[#57524C] leading-relaxed">
                    Google 또는 이메일 인증 가입 시 30,000원 상당의 3,000P가 즉시 지급됩니다.
                  </p>
                </article>
                <article className="bg-white border border-[#EAE4DB] p-6 space-y-1.5">
                  <p className="text-xs text-[#756F67] tabular-nums">02 · 첫 주문 리워드</p>
                  <h3 className="text-base font-semibold">결제 금액 5% 적립</h3>
                  <p className="text-xs text-[#57524C] leading-relaxed">
                    첫 결제 시 실결제 금액의 5%가 포인트로 자동 적립됩니다.
                  </p>
                </article>
                <article className="bg-white border border-[#EAE4DB] p-6 space-y-1.5">
                  <p className="text-xs text-[#756F67] tabular-nums">03 · 누적 등급 우대</p>
                  <h3 className="text-base font-semibold">골드로그 · VIP 승급</h3>
                  <p className="text-xs text-[#57524C] leading-relaxed">
                    누적 주문 금액에 따라 회원 등급이 자동 산정되어 추가 혜택이 제공됩니다.
                  </p>
                </article>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-[#E5DFD5] bg-white mt-8" id="customer-center">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 md:grid-cols-[25%_50%_25%] gap-4 md:gap-0 items-center">
          <div className="min-w-0 md:pr-6">
            <button
              type="button"
              onClick={() => navigate('/')}
              aria-label="멍득템 홈으로 이동"
              className="flex items-center cursor-pointer"
            >
              <img
                src="/images/site/logo3.png"
                alt="멍득템"
                referrerPolicy="no-referrer"
                className="h-7 w-auto object-contain mix-blend-multiply"
              />
            </button>
            <p className="text-[11px] text-[#756F67] mt-1">반려견의 건강한 하루를 위한 큐레이션 스토어</p>
          </div>
          <div className="min-w-0 md:px-6 md:text-center text-[11px] text-[#57524C] space-y-0.5 leading-snug">
            <p>상호: 멍 득템 | 대표자명: 정동일</p>
            <p>사업자등록번호: 123-45-67890 | 통신판매업신고번호: 제 1234-경기-5678 호</p>
            <p>경기도 남양주시 다산순환로 20 다산현대프리미어캠퍼스몰 6층 AA-06-019</p>
            <p>고객센터: support@mung-deuktem.co.kr | 070-4833-6890</p>
          </div>
          <div className="min-w-0 md:pl-6 flex flex-col items-start md:items-end gap-1 text-[11px] text-[#57524C]">
            <button
              type="button"
              onClick={() => setPolicyModal('refund')}
              className="hover:text-[#1C1B19] cursor-pointer"
            >
              교환/환불 정책
            </button>
            <button
              type="button"
              onClick={() => setPolicyModal('terms')}
              className="hover:text-[#1C1B19] cursor-pointer"
            >
              이용약관
            </button>
            <button
              type="button"
              onClick={() => setPolicyModal('privacy')}
              className="hover:text-[#1C1B19] cursor-pointer"
            >
              개인정보처리방침
            </button>
          </div>
        </div>
        <div className="border-t border-[#F0ECE6] py-2.5 px-4 text-center text-[11px] text-[#756F67]">
          Copyright © 2026 mung-deuktem.shop All rights reserved.
        </div>
      </footer>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 bg-[#1C1B19] text-white text-xs px-4 py-2.5 shadow-md"
        >
          {toastMessage}
        </div>
      )}

      <SearchOverlay
        open={searchOpen}
        query={query}
        setQuery={setQuery}
        onClose={() => setSearchOpen(false)}
        onSubmitSearch={() => {
          setSearchOpen(false);
          navigate(query.trim() ? `/shop?q=${encodeURIComponent(query.trim())}` : '/shop');
        }}
      />

      <CartDrawer
        open={cartOpen}
        cartItems={cartItems}
        cartCount={cartCount}
        cartTotal={cartTotal}
        profile={profile}
        isAuthenticatedMember={isAuthenticatedMember}
        pointsToUse={pointsToUse}
        setPointsToUse={setPointsToUse}
        onChangeQuantity={changeCartQuantity}
        onRemoveItem={removeFromCart}
        onClose={() => setCartOpen(false)}
        onProceedToOrder={handleProceedToOrder}
        onNavigate={navigate}
      />

      <BenefitModal
        open={benefitOpen}
        onClose={() => setBenefitOpen(false)}
        onOpenMemberModal={() => {
          setBenefitOpen(false);
          setMemberModalOpen(true);
        }}
      />

      <MemberModal
        open={memberModalOpen}
        initialTab={memberModalInitialTab}
        onClose={() => {
          setMemberModalOpen(false);
          setMemberModalInitialTab(undefined);
        }}
        authUser={authUser}
        profile={profile}
        contact={contact}
        pointsHistory={pointsHistory}
        orders={orders}
        ordersTotalCount={ordersTotalCount}
        schemaReady={schemaReady}
        onRefreshMember={() => refreshMemberData()}
        onLoadMoreOrders={handleLoadMoreOrders}
        onUpdateName={async (newName) => {
          await updateMemberDisplayName(newName);
          await refreshMemberData(authUser);
        }}
        onUpdatePhone={async (newPhone) => {
          if (!authUser) throw new Error('로그인이 필요합니다.');
          await updateMemberPhone(authUser.id, contact?.email || authUser.email || '', newPhone);
          await refreshMemberData(authUser);
        }}
        onCancelOrder={async (orderId) => {
          await cancelMemberOrder(orderId);
          await refreshMemberData(authUser);
        }}
        onLogout={handleLogout}
        onGoLogin={() => navigate('/login')}
      />

      <ShippingModal
        open={shippingOpen}
        submitting={orderSubmitting}
        orderReceipt={orderReceipt}
        orderError={orderError}
        orderItems={activeOrderItems}
        profile={profile}
        memberEmail={contact?.email || authUser?.email || ''}
        pointsToUse={pointsToUse}
        setPointsToUse={setPointsToUse}
        onChangeOrderItemQuantity={handleChangeOrderItemQuantity}
        shippingForm={shippingForm}
        setShippingForm={setShippingForm}
        onSubmitOrder={handleSubmitOrder}
        onClose={() => {
          setShippingOpen(false);
          setDirectOrderItem(null);
          setOrderReceipt(null);
          setOrderError('');
        }}
      />
      <PolicyModal
        policy={policyModal}
        onSelectPolicy={setPolicyModal}
        onClose={() => setPolicyModal(null)}
      />
    </div>
  );
}
function NaverCallbackHandler({
  onComplete,
  onError,
}: {
  onComplete: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    const processCallback = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const code = params.get('code');
        const state = params.get('state');
        const savedState = sessionStorage.getItem('naver_oauth_state');
        sessionStorage.removeItem('naver_oauth_state');

        if (!code || !state) {
          throw new Error('네이버 인증 코드가 전달되지 않았습니다.');
        }
        if (savedState && savedState !== state) {
          throw new Error('보안 상태값(state)이 일치하지 않습니다.');
        }

        const { data, error } = await supabase.functions.invoke('naver-auth', {
          body: { code, state },
        });

        if (error || !data?.hashed_token) {
          throw new Error(data?.error || error?.message || '네이버 토큰 교환에 실패했습니다.');
        }

        const { data: verifyData, error: verifyError } = await supabase.auth.verifyOtp({
          token_hash: data.hashed_token,
          type: 'magiclink',
        });

        if (verifyError) {
          throw new Error(verifyError.message);
        }

        const displayName = data.user?.name || data.user?.nickname;
        await ensureMemberAccount(displayName);

        if (data.user?.mobile && verifyData.user) {
          await syncOAuthContactPhone(
            verifyData.user.id,
            verifyData.user.email || '',
            data.user.mobile,
          );
        }

        await onComplete();
      } catch (err) {
        onError(err instanceof Error ? err.message : '네이버 로그인 처리 중 오류가 발생했습니다.');
      }
    };

    void processCallback();
  }, [onComplete, onError]);

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center p-6 text-center">
      <p className="text-sm font-medium text-[#1C1B19]">네이버 계정으로 로그인 중입니다...</p>
      <p className="text-xs text-[#756F67] mt-1">잠시만 기다려 주세요.</p>
    </div>
  );
}
