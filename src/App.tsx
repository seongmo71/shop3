import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { ArrowRight, Menu, Search, ShoppingBag, User as UserIcon, X } from 'lucide-react';
import { Age14GateModal } from './components/Age14GateModal';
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
import { PaymentResultPage } from './components/PaymentResultPage';
import { ProductDetail } from './components/ProductDetail';
import { type TossWidgetController } from './components/TossPaymentWidget';
import { SupportPage } from './components/SupportPage';
import {
  careGuides,
  products as defaultProducts,
  tierMetadata,
} from './data/catalog';
import { readLocalAge14Confirmed, writeLocalAge14Confirmed } from './lib/ageUtils';
import { fetchActiveProducts } from './lib/adminService';
import { isInternalAuthEmail } from './lib/authUtils';
import { getBadgeStyleClass, hasRecommendedBadge, parseBadges } from './lib/badgeUtils';
import {
  cancelOrderWithPayment,
  createPendingOrder,
  requestOrderAction,
  savePendingOrderSource,
} from './lib/paymentService';
import { applyRouteSeo } from './lib/seo';
import { supabase } from './lib/supabase';
import {
  cancelMemberOrder,
  confirmAge14Plus,
  ensureMemberAccount,
  fetchOrdersPage,
  loadMemberState,
  syncOAuthContactPhone,
  toggleMemberWishlist,
  updateMemberDisplayName,
  updateMemberPhone,
  withdrawMemberAccount,
} from './lib/memberService';
import {
  CartItem,
  OrderReceipt,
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

function ProductImage({
  src,
  alt,
  className = '',
  loading = 'lazy',
}: {
  src: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}) {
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
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function ProductCard({
  product,
  onOrderProduct,
  onAddToCart,
  onOpenProduct,
  compact = false,
}: {
  product: Product;
  onOrderProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onOpenProduct: (id: number) => void;
  compact?: boolean;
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
      <div className={`relative bg-[#F4F1EA] overflow-hidden ${compact ? 'aspect-square' : 'aspect-[4/3]'}`}>
        <ProductImage
          src={product.image}
          alt={product.name}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>

      <div className={`flex-1 flex flex-col justify-between ${compact ? 'p-3 space-y-2.5' : 'p-5 space-y-4'}`}>
        <div>
          <div className={`text-[#756F67] ${compact ? 'text-[11px] mb-1 space-y-1' : 'text-xs mb-1.5 space-y-1.5'}`}>
            <p className="truncate">
              {product.category}
              {!compact && product.option ? ` · ${product.option}` : ''}
            </p>
            {parseBadges(product.badge).length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {parseBadges(product.badge).map((badge) => (
                  <span
                    key={badge}
                    className={`inline-block border font-medium leading-tight whitespace-nowrap ${
                      compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-1.5 py-0.5 text-[11px]'
                    } ${getBadgeStyleClass(badge)}`}
                  >
                    {badge}
                  </span>
                ))}
              </div>
            )}
          </div>
          <h3 className={`font-semibold text-[#1C1B19] leading-snug ${compact ? 'text-[13px] line-clamp-2' : 'text-base'}`}>
            {product.name}
          </h3>
          {compact && product.option && (
            <p className="text-[11px] text-[#756F67] mt-0.5 truncate">{product.option}</p>
          )}
        </div>

        <div className={`border-t border-[#F0ECE6] ${compact ? 'pt-2 space-y-2' : 'pt-3 space-y-3'}`}>
          <div className="flex items-baseline gap-1.5 tabular-nums flex-wrap">
            <strong className={`font-semibold text-[#1C1B19] ${compact ? 'text-[13px]' : 'text-[15px]'}`}>
              {product.price.toLocaleString()}원
            </strong>
            {product.oldPrice && (
              <del className={`text-[#9B948B] ${compact ? 'text-[11px]' : 'text-xs'}`}>
                {product.oldPrice.toLocaleString()}원
              </del>
            )}
          </div>
          <div className={`grid grid-cols-2 ${compact ? 'gap-1.5' : 'gap-2'}`}>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOrderProduct(product);
              }}
              className={`bg-[#9A4329] text-white font-medium hover:bg-[#823620] transition-colors whitespace-nowrap cursor-pointer ${
                compact ? 'py-1.5 text-[11px]' : 'py-2 text-xs'
              }`}
            >
              주문
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onAddToCart(product);
              }}
              className={`bg-[#1C1B19] text-white font-medium hover:bg-[#33312E] transition-colors whitespace-nowrap cursor-pointer ${
                compact ? 'py-1.5 text-[11px]' : 'py-2 text-xs'
              }`}
            >
              {compact ? '담기' : '장바구니 담기'}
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
  const [loadedProfileUid, setLoadedProfileUid] = useState<string | null>(null);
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
  const [orderReceipt, setOrderReceipt] = useState<OrderReceipt | null>(null);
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
    if (remoteProducts !== null) {
      setProducts(remoteProducts);
    }
  }, []);

  useEffect(() => {
    void refreshCatalogProducts();
  }, [refreshCatalogProducts]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshCatalogProducts();
      }
    };
    window.addEventListener('visibilitychange', onVisibilityChange);
    return () => window.removeEventListener('visibilitychange', onVisibilityChange);
  }, [refreshCatalogProducts]);

  const refreshMemberData = useCallback(async (userArg?: User | null) => {
    let user = userArg;
    if (user === undefined) {
      const { data } = await supabase.auth.getSession();
      user = data.session?.user ?? null;
      setAuthUser(user);
    }

    if (!user) {
      setLoadedProfileUid(null);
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
      if (snapshot.profile?.isWithdrawn) {
        await supabase.auth.signOut();
        setAuthUser(null);
        setProfile(null);
        setContact(null);
        setPointsHistory([]);
        setOrders([]);
        setOrdersTotalCount(0);
        setMemberLikes([]);
        const msg = '탈퇴 처리된 계정입니다. 탈퇴 후 90일간 동일 계정으로 재가입 및 이용이 제한됩니다.';
        setToastMessage(msg);
        window.setTimeout(() => {
          setToastMessage((current) => (current === msg ? '' : current));
        }, 3200);
        return;
      }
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
      const errMsg = error instanceof Error ? error.message : '';
      if (errMsg.includes('탈퇴') || errMsg.includes('90일')) {
        await supabase.auth.signOut();
        setAuthUser(null);
        setProfile(null);
        setContact(null);
        setPointsHistory([]);
        setOrders([]);
        setOrdersTotalCount(0);
        setMemberLikes([]);
        setToastMessage(errMsg);
        window.setTimeout(() => {
          setToastMessage((current) => (current === errMsg ? '' : current));
        }, 3200);
      } else {
        console.error(error);
      }
    } finally {
      setLoadedProfileUid(user.id);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const user = session?.user ?? null;
      setAuthUser(user);
      setAuthReady(true);
      if (event === 'PASSWORD_RECOVERY') {
        if (window.location.pathname !== '/reset-password') {
          window.history.pushState({}, '', '/reset-password');
        }
        setRoute('/reset-password');
        return;
      }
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
  const prevCatalogPathRef = useRef(pathname);

  useEffect(() => {
    if (prevCatalogPathRef.current === pathname) return;
    prevCatalogPathRef.current = pathname;
    if (pathname === '/' || pathname === '/shop' || pathname === '/benefit') {
      void refreshCatalogProducts();
    }
  }, [pathname, refreshCatalogProducts]);

  useEffect(() => {
    const match = pathname.match(/^\/product\/(\d+)$/);
    const matchedProduct = match
      ? products.find((item) => item.id === Number(match[1])) ?? null
      : null;
    applyRouteSeo({
      pathname,
      category: searchParams.get('category'),
      product: matchedProduct,
    });
  }, [pathname, searchParams, products]);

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

  const addToCart = (product: Product, quantity = 1) => {
    const safeQty = Math.min(99, Math.max(1, Math.trunc(quantity)));
    const existing = cartItems.find((item) => item.id === product.id);
    const next = existing
      ? cartItems.map((item) =>
          item.id === product.id ? { ...item, quantity: Math.min(99, item.quantity + safeQty) } : item,
        )
      : [...cartItems, { ...product, quantity: safeQty }];
    persistCart(next);
    showToast(`${product.name} ${safeQty}개를 장바구니에 담았습니다.`);
  };

  const handleOrderProduct = (product: Product, quantity = 1) => {
    const safeQty = Math.min(99, Math.max(1, Math.trunc(quantity)));
    setCartOpen(false);
    if (!authUser) {
      navigate('/login');
      return;
    }
    if (!schemaReady || !profile) {
      setMemberModalOpen(true);
      return;
    }
    setDirectOrderItem({ ...product, quantity: safeQty });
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
      // 관리자 페이지 '배지문구'에 '추천'이 포함된 상품만 추천 제품에 노출
      return hasRecommendedBadge(product.badge);
    });
  }, [products]);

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

  const handleSubmitOrder = async (tossController: TossWidgetController | null) => {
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
      const pending = await createPendingOrder({
        cartItems: activeOrderItems,
        shippingForm,
        pointsToUse,
      });

      if (!pending.requiresPayment) {
        setOrderReceipt({
          orderNumber: pending.orderNumber,
          pointsEarned: pending.pointsEarned,
          totalAmount: pending.totalAmount,
          paymentMethod: '포인트 전액 결제',
        });
        setPointsToUse(0);
        if (isDirectOrder) {
          setDirectOrderItem(null);
        } else {
          persistCart([]);
        }
        await refreshMemberData(authUser);
        return;
      }

      if (!tossController?.isReady) {
        throw new Error('결제위젯이 아직 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.');
      }

      savePendingOrderSource(pending.orderNumber, isDirectOrder);

      const rawEmail = contact?.email || authUser.email || '';
      const safeEmail = rawEmail && !isInternalAuthEmail(rawEmail) ? rawEmail : undefined;

      await tossController.requestPayment({
        orderId: pending.orderNumber,
        orderName: pending.orderName,
        customerName: shippingForm.recipientName.trim() || profile.displayName,
        customerEmail: safeEmail,
        customerMobilePhone: shippingForm.phone,
      });
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (code === 'USER_CANCEL') {
        setOrderError('결제가 취소되었습니다. 포인트는 차감되지 않았습니다.');
      } else {
        setOrderError(error instanceof Error ? error.message : '결제 요청 중 오류가 발생했습니다.');
      }
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handlePaymentConfirmed = useCallback(
    async (_receipt: OrderReceipt, isDirectOrder: boolean | null) => {
      setPointsToUse(0);
      setDirectOrderItem(null);
      if (isDirectOrder === false) {
        persistCart([]);
      }
      await refreshMemberData();
    },
    [persistCart, refreshMemberData],
  );

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setAuthUser(null);
    setLoadedProfileUid(null);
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

  if (pathname === '/auth/callback') {
    return (
      <NaverCallbackHandler
        onComplete={async () => {
          await refreshMemberData();
          let nextPath = '/';
          try {
            const saved = sessionStorage.getItem('mung-shop-post-login-path');
            if (saved && saved.startsWith('/') && !saved.startsWith('//')) {
              sessionStorage.removeItem('mung-shop-post-login-path');
              nextPath = saved;
            }
          } catch {
            // ignore storage errors
          }
          navigate(nextPath);
        }}
        onError={(errMsg) => {
          showToast(errMsg);
          navigate('/login');
        }}
      />
    );
  }

  if (pathname === '/login' || pathname === '/signup' || pathname === '/reset-password') {
    return (
      <AuthView
        mode={
          pathname === '/signup'
            ? 'signup'
            : pathname === '/reset-password'
              ? 'reset'
              : 'login'
        }
        currentUser={authUser}
        onNavigate={navigate}
        onRefreshMember={() => refreshMemberData()}
      />
    );
  }

  const productMatch = pathname.match(/^\/product\/(\d+)$/);

  return (
    <div className="relative min-h-screen flex flex-col bg-[#FAF9F6]/40 text-[#1C1B19]" id="top">
      {/* 화면 전체에 딱 1개만 고정되는 배경 이미지 */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none select-none overflow-hidden bg-[#FAF9F6]"
      >
        <img
          src="/images/site/mung.webp"
          alt=""
          decoding="async"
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

      {/* Top Announcement Promo Bar */}
      {promoVisible && (
        <div className="bg-[#1C1B19] text-[#FAF9F6] text-[11px] sm:text-xs">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-8 flex items-center justify-center relative gap-2.5">
            <p className="truncate pr-6">
              신규 가입 즉시 <strong>3,000P</strong> 적립 · 첫 결제 금액 <strong>5%</strong> 추가 적립
            </p>
            <button
              type="button"
              onClick={() => setBenefitOpen(true)}
              className="underline underline-offset-2 text-[#E5DFD5] hover:text-white shrink-0 whitespace-nowrap cursor-pointer"
            >
              혜택 보기
            </button>
            <button
              type="button"
              onClick={() => setPromoVisible(false)}
              aria-label="안내 바 닫기"
              className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-[#CFC8BC] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#FAF9F6]/95 backdrop-blur-sm border-b border-[#E5DFD5]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-6">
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
              className="h-7 sm:h-8 w-auto object-contain mix-blend-multiply"
            />
          </button>

          <nav className="hidden md:flex items-center gap-5 text-[13px] font-medium text-[#57524C]">
            <button
              type="button"
              onClick={() => navigate('/')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/' ? 'text-[#1C1B19] underline underline-offset-4' : ''
              }`}
            >
              홈
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/shop' ? 'text-[#1C1B19] underline underline-offset-4' : ''
              }`}
            >
              스토어
            </button>
            <button
              type="button"
              onClick={() => navigate('/benefit')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/benefit' ? 'text-[#1C1B19] underline underline-offset-4' : ''
              }`}
            >
              멤버십 혜택
            </button>
            <button
              type="button"
              onClick={() => navigate('/guide')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/guide' ? 'text-[#1C1B19] underline underline-offset-4' : ''
              }`}
            >
              케어 가이드
            </button>
            <button
              type="button"
              onClick={() => navigate('/support')}
              className={`hover:text-[#1C1B19] whitespace-nowrap shrink-0 cursor-pointer ${
                pathname === '/support' ? 'text-[#1C1B19] underline underline-offset-4' : ''
              }`}
            >
              고객센터
            </button>
            {profile?.role === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className={`hover:text-[#9A4329] whitespace-nowrap shrink-0 cursor-pointer ${
                  pathname === '/admin' ? 'text-[#9A4329] underline underline-offset-4' : 'text-[#9A4329]'
                }`}
              >
                관리자
              </button>
            )}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="검색 열기"
              className="w-8 h-8 flex items-center justify-center text-[#1C1B19] hover:bg-[#EFECE5] transition-colors cursor-pointer"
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
                  className="px-2 sm:px-2.5 h-8 flex items-center gap-1.5 text-xs font-medium text-[#1C1B19] hover:bg-[#EFECE5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">마이페이지</span>
                  <span className="max-w-[72px] truncate sm:hidden">{profile.displayName}</span>
                  <span className="text-[#9A4329] tabular-nums hidden md:inline">
                    {profile.points.toLocaleString()}P
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="hidden sm:inline-flex items-center px-2.5 h-8 text-xs font-medium text-[#57524C] border border-[#D4CCC0] hover:bg-white hover:text-[#1C1B19] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                  className="px-2.5 h-8 flex items-center gap-1.5 text-xs font-medium text-[#1C1B19] border border-[#E7C2B8] bg-[#FDF4F2] hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserIcon className="w-3.5 h-3.5 text-[#9A4329]" />
                  <span>마이페이지</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="hidden sm:inline-flex items-center px-2.5 h-8 text-xs font-medium text-[#57524C] border border-[#D4CCC0] hover:bg-white hover:text-[#1C1B19] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  로그아웃
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="px-3 h-8 text-xs font-medium text-[#1C1B19] border border-[#D4CCC0] hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  로그인
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/signup')}
                  className="hidden sm:inline-flex items-center px-3 h-8 text-xs font-medium bg-[#9A4329] text-white hover:bg-[#823620] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  회원가입
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`장바구니 ${cartCount}개`}
              className="px-2.5 h-8 bg-[#1C1B19] text-white text-xs font-medium flex items-center gap-1.5 hover:bg-[#33312E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="tabular-nums">{cartCount}</span>
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="모바일 메뉴 열기"
              className="md:hidden w-8 h-8 flex items-center justify-center text-[#1C1B19] cursor-pointer"
            >
              {menuOpen ? <X className="w-4.5 h-4.5" /> : <Menu className="w-4.5 h-4.5" />}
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
            {!authUser && (
              <div className="mt-2 pt-2 border-t border-[#EAE4DB] grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="py-2.5 text-center text-xs font-medium text-[#1C1B19] border border-[#D4CCC0] hover:bg-[#FAF9F6] cursor-pointer"
                >
                  로그인
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/signup')}
                  className="py-2.5 text-center text-xs font-medium bg-[#9A4329] text-white hover:bg-[#823620] cursor-pointer"
                >
                  회원가입
                </button>
              </div>
            )}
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
              <ProductDetail
                product={product}
                isLiked={likedIds.includes(product.id)}
                onToggleLike={(id) => void toggleLike(id)}
                onOrderProduct={handleOrderProduct}
                onAddToCart={addToCart}
                onBack={() => navigate('/shop')}
                authUser={authUser}
                profile={profile}
                showToast={showToast}
                onGoLogin={() => {
                  try {
                    sessionStorage.setItem('mung-shop-post-login-path', pathname);
                  } catch {
                    // ignore storage errors
                  }
                  navigate('/login');
                }}
              />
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
                    <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFECE5]">
                      {(['전체', '사료', '간식', '위생', '놀이', '의류'] as const).map((tabName) => {
                        const active =
                          (!catParam && tabName === '전체') || catParam === tabName;
                        return (
                          <button
                            key={tabName}
                            type="button"
                            onClick={() =>
                              navigate(tabName === '전체' ? '/shop' : `/shop?category=${encodeURIComponent(tabName)}`)
                            }
                            className={`px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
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
                      선택한 카테고리에 등록된 상품이 없습니다.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                      {shopList.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          compact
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
                       반려인과 아이의 꾸준한 일상에 감사를 담아 등급별 추가 활인과 무료 배송 혜택을 드립니다.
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
                {visibleProducts.length === 0 ? (
                  <p className="text-sm text-[#756F67] py-12 text-center border border-[#EAE4DB] bg-white">
                    현재 등록된 추천 상품이 없습니다.
                  </p>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {visibleProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        onOrderProduct={handleOrderProduct}
                        onAddToCart={addToCart}
                        onOpenProduct={(id) => navigate(`/product/${id}`)}
                      />
                    ))}
                  </div>
                )}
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
                          올바른 사료 급여법, 계절별 산책 케어까지, 보호자의 작은 관심이 아이의 평생 건강을 지킬 수 있도록 꼭 필요한 실전 가이드를 담았습니다.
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
              <section
                id="care-guide-section"
                className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-10 scroll-mt-14"
              >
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
                          document
                            .getElementById('care-guide-section')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
            profileReady={!authUser || loadedProfileUid === authUser.id}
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
        ) : pathname === '/payment/success' ? (
          <PaymentResultPage
            mode="success"
            authReady={authReady}
            hasAuthUser={Boolean(authUser)}
            onPaymentConfirmed={handlePaymentConfirmed}
            onNavigate={navigate}
            onOpenOrders={() => {
              navigate('/');
              setMemberModalInitialTab('orders');
              setMemberModalOpen(true);
            }}
          />
        ) : pathname === '/payment/fail' ? (
          <PaymentResultPage
            mode="fail"
            authReady={authReady}
            hasAuthUser={Boolean(authUser)}
            onPaymentConfirmed={handlePaymentConfirmed}
            onNavigate={navigate}
            onOpenOrders={() => {
              navigate('/');
              setMemberModalInitialTab('orders');
              setMemberModalOpen(true);
            }}
          />
        ) : pathname === '/refund' ? (
          <PolicyPage policy="refund" onNavigate={navigate} />
        ) : (
          <>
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
              </div>
            </section>

            {/* 2. Recommended Products */}
            <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-12" id="products">
              <div className="border-b border-[#EAE4DB] pb-6 mb-8">
                <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Curated Collection</p>
                <h2 className="text-2xl sm:text-3xl font-medium mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                  멍득템 추천 제품
                </h2>
              </div>

              {visibleProducts.length === 0 ? (
                <p className="text-sm text-[#756F67] py-12 text-center border border-[#EAE4DB] bg-white">
                  배지에 &apos;추천&apos;이 포함된 상품이 아직 없습니다.
                </p>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {visibleProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onOrderProduct={handleOrderProduct}
                      onAddToCart={addToCart}
                      onOpenProduct={(id) => navigate(`/product/${id}`)}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* 3. Care Guides */}
            <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-12" id="care-guides">
              <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                <div>
                  <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Care Journal</p>
                  <h2 className="text-2xl sm:text-3xl font-medium mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                    반려견 케어 가이드
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/guide')}
                  className="text-xs font-medium text-[#1C1B19] underline underline-offset-4 hover:text-[#9A4329] cursor-pointer"
                >
                  전체 가이드 보기
                </button>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {careGuides.slice(0, 3).map((guide) => (
                  <article
                    key={guide.id}
                    onClick={() => {
                      setSelectedGuideId(guide.id);
                      navigate('/guide');
                    }}
                    role="link"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedGuideId(guide.id);
                        navigate('/guide');
                      }
                    }}
                    className="group cursor-pointer flex flex-col border border-[#EAE4DB] bg-white transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <div className="aspect-[4/3] bg-[#F4F1EA] overflow-hidden">
                      <ProductImage
                        src={guide.image}
                        alt={guide.title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div>
                        <p className="text-xs text-[#756F67] mb-1.5 tabular-nums">
                          {guide.tag} · {guide.date}
                        </p>
                        <h3 className="text-base font-semibold text-[#1C1B19]">{guide.title}</h3>
                        <p className="text-xs text-[#57524C] mt-1.5 leading-relaxed">
                          {guide.summary}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A4329]">
                        가이드 읽기 <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </article>
                ))}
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
            <p>고객센터: support@mung-deuktem.co.kr | 070-4833-0000</p>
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
        <div
          className={`border-t border-[#F0ECE6] pt-2.5 px-4 text-center text-[11px] text-[#756F67] ${
            productMatch
              ? 'pb-[calc(5.25rem+env(safe-area-inset-bottom))]'
              : 'pb-[calc(0.625rem+env(safe-area-inset-bottom))]'
          }`}
        >
          Copyright © 2026 mung-deuktem.shop All rights reserved.
        </div>
      </footer>

      {toastMessage && (
        <div
          role="status"
          className={`fixed left-1/2 -translate-x-1/2 z-50 bg-[#1C1B19] text-white text-xs px-4 py-2.5 shadow-md max-w-[calc(100vw-2rem)] break-words text-center pointer-events-none ${
            productMatch
              ? 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))]'
              : 'bottom-[calc(1.25rem+env(safe-area-inset-bottom))]'
          }`}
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
          const target = orders.find((row) => row.id === orderId);
          if (target?.paymentProvider === 'toss' && target.paymentKey) {
            await cancelOrderWithPayment(orderId, '고객 요청 취소');
          } else {
            await cancelMemberOrder(orderId);
          }
          await refreshMemberData(authUser);
          showToast('주문이 취소되었으며 환불 처리가 완료되었습니다.');
        }}
        onRequestOrderAction={async (orderId, action, reason) => {
          await requestOrderAction(orderId, action, reason);
          await refreshMemberData(authUser);
          showToast(
            action === 'cancel_request'
              ? '취소 요청이 접수되었습니다. 관리자 확인 후 처리됩니다.'
              : '교환/반품 신청이 접수되었습니다. 검수 확인 후 환불됩니다.',
          );
        }}
        onLogout={handleLogout}
        onWithdrawAccount={async (reason) => {
          await withdrawMemberAccount(reason);
          await supabase.auth.signOut();
          setMemberModalOpen(false);
          setMemberModalInitialTab(undefined);
          setAuthUser(null);
          setProfile(null);
          setContact(null);
          setPointsHistory([]);
          setOrders([]);
          setOrdersTotalCount(0);
          setMemberLikes([]);
          showToast('회원 탈퇴가 완료되었습니다. 거래 기록은 법령에 따라 5년간 분리 보관되며 90일간 재가입이 제한됩니다.');
          navigate('/');
        }}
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
      <Age14GateModal
        open={Boolean(
          authUser &&
            profile &&
            !profile.isWithdrawn &&
            !profile.age14ConfirmedAt &&
            !readLocalAge14Confirmed(authUser.id) &&
            !authUser.user_metadata?.age_14_confirmed_at &&
            pathname !== '/reset-password' &&
            pathname !== '/auth/callback',
        )}
        displayName={profile?.displayName}
        onConfirm={async () => {
          if (!authUser) return;
          const result = await confirmAge14Plus();
          writeLocalAge14Confirmed(authUser.id);
          setProfile((prev) =>
            prev ? { ...prev, age14ConfirmedAt: result.confirmedAt } : prev,
          );
          showToast('만 14세 이상 확인이 완료되었습니다.');
        }}
        onDecline={async () => {
          await supabase.auth.signOut();
          setAuthUser(null);
          setProfile(null);
          setContact(null);
          setPointsHistory([]);
          setOrders([]);
          setOrdersTotalCount(0);
          setMemberLikes([]);
          showToast('만 14세 미만은 회원가입 및 이용이 제한되어 로그아웃되었습니다.');
          navigate('/');
        }}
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
        if (!savedState || savedState !== state) {
          throw new Error('보안 상태값(state)이 유효하지 않거나 만료되었습니다. 다시 로그인해 주세요.');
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
        try {
          await ensureMemberAccount(displayName);
        } catch (ensureErr) {
          await supabase.auth.signOut();
          throw ensureErr;
        }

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
