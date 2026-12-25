import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { User } from '@supabase/supabase-js';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { tierMetadata } from '../data/catalog';
import {
  PRESET_BADGES,
  getBadgeStyleClass,
  parseBadges,
  toggleBadgeValue,
} from '../lib/badgeUtils';
import { formatAuthAccountLabel, isInternalAuthEmail } from '../lib/authUtils';
import {
  adjustAdminMemberPoints,
  answerAdminQna,
  deleteAdminNotice,
  deleteAdminProduct,
  deleteAdminQna,
  expireStalePendingOrders,
  fetchAdminOrderItems,
  loadAdminDashboardData,
  saveAdminNotice,
  saveAdminProduct,
  sanitizeImageUrl,
  updateAdminMemberTier,
  updateAdminOrderStatus,
  uploadProductImage,
} from '../lib/adminService';
import { cancelOrderWithPayment } from '../lib/paymentService';
import {
  calculatePartialRefundBreakdown,
  DELAY_INTEREST_RATE_PERCENT,
  formatRemainingExpireText,
  getRefundDeadlineInfo,
} from '../lib/refundPolicy';
import {
  AdminMemberRecord,
  ManagedProduct,
  MembershipTier,
  NoticeCategory,
  NoticeRecord,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  ProductCategory,
  ProductDetailIngredient,
  ProductDetailSpecRow,
  QnaRecord,
  UserProfile,
} from '../types';
import { startNaverOAuth } from './AuthView';

type AdminTab = 'dashboard' | 'refunds' | 'orders' | 'payments' | 'products' | 'members' | 'support';

type PaymentFilter = 'all' | 'paid' | 'pending' | 'failed' | 'cancelled';

const PAYMENT_PROVIDER_LABEL: Record<string, string> = {
  toss: '토스',
  points_only: '포인트',
  legacy: '기존',
};

function getPaymentStatusMeta(status: OrderStatus): {
  filterKey: Exclude<PaymentFilter, 'all'>;
  label: string;
  className: string;
} {
  if (status === 'pending_payment') {
    return {
      filterKey: 'pending',
      label: '결제 대기',
      className: 'bg-[#FAF9F6] text-[#756F67] border-[#D9D2C7]',
    };
  }
  if (status === 'payment_failed') {
    return {
      filterKey: 'failed',
      label: '결제 실패',
      className: 'bg-[#FDF4F2] text-[#7D2E18] border-[#E7C2B8]',
    };
  }
  if (status === 'cancelled') {
    return {
      filterKey: 'cancelled',
      label: '취소/환불',
      className: 'bg-[#F4F1EA] text-[#756F67] border-[#D9D2C7]',
    };
  }
  if (status === 'cancel_requested') {
    return {
      filterKey: 'paid',
      label: '결제 완료 (취소 요청)',
      className: 'bg-[#FDF4F2] text-[#9A4329] border-[#E7C2B8]',
    };
  }
  if (status === 'return_requested') {
    return {
      filterKey: 'paid',
      label: '결제 완료 (반품 신청)',
      className: 'bg-[#FDF4F2] text-[#9A4329] border-[#E7C2B8]',
    };
  }
  return {
    filterKey: 'paid',
    label: '결제 완료',
    className: 'bg-[#EEF5F0] text-[#245C3E] border-[#C3DEC9]',
  };
}

const ORDER_STATUS_META: Record<OrderStatus, { label: string; className: string }> = {
  pending_payment: { label: '결제 대기', className: 'bg-[#FAF9F6] text-[#756F67] border-[#D9D2C7]' },
  payment_failed: { label: '결제 실패', className: 'bg-[#FDF4F2] text-[#7D2E18] border-[#E7C2B8]' },
  confirmed: { label: '결제 완료', className: 'bg-[#FDF4F2] text-[#9A4329] border-[#E7C2B8]' },
  preparing: { label: '상품준비중', className: 'bg-[#FAF5EB] text-[#8B5E12] border-[#E5D3B3]' },
  cancel_requested: { label: '취소 요청중 (환불 진행 중)', className: 'bg-[#FDF4F2] text-[#9A4329] border-[#E7C2B8]' },
  shipped: { label: '배송중', className: 'bg-[#F0F4F8] text-[#28517A] border-[#C6D6E6]' },
  delivered: { label: '배송 완료', className: 'bg-[#EEF5F0] text-[#245C3E] border-[#C3DEC9]' },
  return_requested: { label: '교환/반품 신청 (환불 진행 중)', className: 'bg-[#FDF4F2] text-[#9A4329] border-[#E7C2B8]' },
  cancelled: { label: '주문 취소 (환불 완료)', className: 'bg-[#F4F1EA] text-[#756F67] border-[#D9D2C7]' },
};

function isOrderRefundable(order: OrderRecord): boolean {
  if (
    order.status === 'cancelled' ||
    order.status === 'pending_payment' ||
    order.status === 'payment_failed'
  ) {
    return false;
  }
  if (order.paymentProvider === 'toss' && order.paymentKey) {
    return Math.max(0, order.totalAmount - (order.refundedAmount ?? 0)) > 0;
  }
  return true;
}

function formatDateTime(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}. ${String(date.getMonth() + 1).padStart(2, '0')}. ${String(
    date.getDate(),
  ).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`;
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

interface AdminPageProps {
  authReady: boolean;
  profileReady: boolean;
  authUser: User | null;
  profile: UserProfile | null;
  onNavigate: (path: string) => void;
  onRefreshMember: () => Promise<void>;
  onProductsChanged: () => Promise<void>;
  showToast: (message: string) => void;
}

export function AdminPage({
  authReady,
  profileReady,
  authUser,
  profile,
  onNavigate,
  onRefreshMember,
  onProductsChanged,
  showToast,
}: AdminPageProps) {
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [loading, setLoading] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [members, setMembers] = useState<AdminMemberRecord[]>([]);
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [notices, setNotices] = useState<NoticeRecord[]>([]);
  const [qnaItems, setQnaItems] = useState<QnaRecord[]>([]);

  // Orders filters & editing state
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | OrderStatus>('all');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [orderItemsMap, setOrderItemsMap] = useState<Record<string, OrderItemRecord[]>>({});
  const [orderDrafts, setOrderDrafts] = useState<
    Record<string, { status: OrderStatus; trackingNumber: string }>
  >({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);

  // Payments filters & forced cancellation modal state
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [cancelModalOrder, setCancelModalOrder] = useState<OrderRecord | null>(null);
  const [cancelModalAmount, setCancelModalAmount] = useState('');
  const [cancelModalReason, setCancelModalReason] = useState('');
  const [cancelModalError, setCancelModalError] = useState('');
  const [cancellingPaymentId, setCancellingPaymentId] = useState<string | null>(null);
  const [calcItemPrice, setCalcItemPrice] = useState('');
  const [calcShippingFee, setCalcShippingFee] = useState('0');
  const [calcSellerFault, setCalcSellerFault] = useState(false);
  const [expiringStale, setExpiringStale] = useState(false);

  // Members filters & adjustment state
  const [memberSearch, setMemberSearch] = useState('');
  const [adjustTargetUid, setAdjustTargetUid] = useState<string | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustLabel, setAdjustLabel] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);

  // Products form state
  const [editingProductId, setEditingProductId] = useState<number | 'new' | null>(null);
  const [prodCategory, setProdCategory] = useState<ProductCategory>('사료');
  const [prodName, setProdName] = useState('');
  const [prodOption, setProdOption] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodOldPrice, setProdOldPrice] = useState('');
  const [prodBadge, setProdBadge] = useState('');
  const [prodDescription, setProdDescription] = useState('');
  const [prodImage, setProdImage] = useState('');
  const [prodDetailContent, setProdDetailContent] = useState('');
  const [prodDetailImages, setProdDetailImages] = useState<string[]>([]);
  const [detailImageInput, setDetailImageInput] = useState('');
  const [prodHighlightsText, setProdHighlightsText] = useState('');
  const [prodIngredients, setProdIngredients] = useState<ProductDetailIngredient[]>([]);
  const [prodSpecRows, setProdSpecRows] = useState<ProductDetailSpecRow[]>([]);
  const [prodGuideTitle, setProdGuideTitle] = useState('');
  const [prodGuideText, setProdGuideText] = useState('');
  const [mainImageUploading, setMainImageUploading] = useState(false);
  const [detailImagesUploading, setDetailImagesUploading] = useState(false);
  const [prodActive, setProdActive] = useState(true);
  const [prodBusy, setProdBusy] = useState(false);
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<number | null>(null);

  // Support (Notices & Q&A) state
  const [supportSubTab, setSupportSubTab] = useState<'notices' | 'qna'>('notices');
  const [editingNoticeId, setEditingNoticeId] = useState<number | 'new' | null>(null);
  const [noticeCategory, setNoticeCategory] = useState<NoticeCategory>('공지');
  const [noticePinned, setNoticePinned] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeContent, setNoticeContent] = useState('');
  const [noticeBusy, setNoticeBusy] = useState(false);
  const [confirmDeleteNoticeId, setConfirmDeleteNoticeId] = useState<number | null>(null);

  const [qnaFilterPending, setQnaFilterPending] = useState(false);
  const [answeringQnaId, setAnsweringQnaId] = useState<number | null>(null);
  const [answerDraft, setAnswerDraft] = useState('');
  const [answerBusy, setAnswerBusy] = useState(false);
  const [confirmDeleteQnaId, setConfirmDeleteQnaId] = useState<number | null>(null);

  const isAdmin = Boolean(authUser && profile?.role === 'admin');

  const fetchDashboard = useCallback(async () => {
    if (!authUser || profile?.role !== 'admin') return;
    setLoading(true);
    setLoadError('');
    try {
      const snapshot = await loadAdminDashboardData();
      setSchemaReady(snapshot.schemaReady);
      setOrders(snapshot.orders);
      setMembers(snapshot.members);
      setProducts(snapshot.products);
      setNotices(snapshot.notices);
      setQnaItems(snapshot.qnaItems);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : '데이터를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [authUser, profile?.role]);

  useEffect(() => {
    if (isAdmin) {
      void fetchDashboard();
    }
  }, [isAdmin, fetchDashboard]);

  const stats = useMemo(() => {
    const validOrders = orders.filter(
      (order) =>
        order.status !== 'cancelled' &&
        order.status !== 'pending_payment' &&
        order.status !== 'payment_failed',
    );
    const totalSales = validOrders.reduce(
      (sum, order) => sum + Math.max(0, order.totalAmount - (order.refundedAmount ?? 0)),
      0,
    );
    const pendingShipCount = orders.filter(
      (order) => order.status === 'confirmed' || order.status === 'preparing',
    ).length;
    const shippedCount = orders.filter((order) => order.status === 'shipped').length;
    const requestCount = orders.filter(
      (order) => order.status === 'cancel_requested' || order.status === 'return_requested',
    ).length;
    const pendingQnaCount = qnaItems.filter((item) => item.status === 'pending').length;
    return {
      totalSales,
      orderCount: validOrders.length + orders.filter((order) => order.status === 'cancelled').length,
      pendingShipCount,
      shippedCount,
      requestCount,
      memberCount: members.length,
      productCount: products.length,
      pendingQnaCount,
    };
  }, [orders, members, products, qnaItems]);

  const refundQueue = useMemo(() => {
    const items = orders
      .filter((order) => order.status === 'cancel_requested' || order.status === 'return_requested')
      .map((order) => ({
        order,
        deadline: getRefundDeadlineInfo(order.requestedAtMs ?? order.updatedAtMs),
      }));
    items.sort((a, b) => {
      if (a.deadline.priorityRank !== b.deadline.priorityRank) {
        return a.deadline.priorityRank - b.deadline.priorityRank;
      }
      return a.deadline.requestedAtMs - b.deadline.requestedAtMs;
    });
    return {
      items,
      overdueCount: items.filter((entry) => entry.deadline.severity === 'overdue').length,
      urgentCount: items.filter((entry) => entry.deadline.severity === 'urgent').length,
      cautionCount: items.filter((entry) => entry.deadline.severity === 'caution').length,
    };
  }, [orders]);

  const memberMap = useMemo(() => {
    const map = new Map<string, AdminMemberRecord>();
    for (const member of members) {
      map.set(member.uid, member);
    }
    return map;
  }, [members]);

  const getOrderBuyerInfo = useCallback(
    (order: OrderRecord) => {
      const member = memberMap.get(order.uid);
      const name = member?.displayName.trim() || order.recipientName;
      const username =
        member?.username?.trim() ||
        (member?.email && isInternalAuthEmail(member.email) ? member.email.split('@')[0] : '');
      return {
        name,
        username,
        label: username ? `${name} (${username})` : name,
      };
    },
    [memberMap],
  );

  const filteredOrders = useMemo(() => {
    const keyword = orderSearch.trim().toLowerCase();
    return orders.filter((order) => {
      const statusMatch = orderStatusFilter === 'all' || order.status === orderStatusFilter;
      if (!statusMatch) return false;
      if (!keyword) return true;
      const buyer = getOrderBuyerInfo(order);
      return `${buyer.name} ${buyer.username} ${order.orderNumber} ${order.recipientName} ${order.phone} ${order.itemsSummary}`
        .toLowerCase()
        .includes(keyword);
    });
  }, [orders, orderSearch, orderStatusFilter, getOrderBuyerInfo]);

  const paymentStats = useMemo(() => {
    let paidAmount = 0;
    let paidCount = 0;
    let cancelledAmount = 0;
    let cancelledCount = 0;
    let pendingCount = 0;
    let failedCount = 0;

    for (const order of orders) {
      const key = getPaymentStatusMeta(order.status).filterKey;
      const refunded = Math.max(0, order.refundedAmount ?? 0);
      if (key === 'paid') {
        paidAmount += Math.max(0, order.totalAmount - refunded);
        paidCount += 1;
        if (refunded > 0) {
          cancelledAmount += refunded;
        }
      } else if (key === 'cancelled') {
        cancelledAmount += order.totalAmount;
        cancelledCount += 1;
      } else if (key === 'pending') {
        pendingCount += 1;
      } else if (key === 'failed') {
        failedCount += 1;
      }
    }

    return {
      totalCount: orders.length,
      paidAmount,
      paidCount,
      cancelledAmount,
      cancelledCount,
      pendingCount,
      failedCount,
    };
  }, [orders]);

  const filteredPayments = useMemo(() => {
    const keyword = paymentSearch.trim().toLowerCase();
    return orders.filter((order) => {
      const pMeta = getPaymentStatusMeta(order.status);
      if (paymentFilter !== 'all' && pMeta.filterKey !== paymentFilter) return false;
      if (!keyword) return true;
      const buyer = getOrderBuyerInfo(order);
      return `${buyer.name} ${buyer.username} ${order.orderNumber} ${order.paymentMethod ?? ''} ${order.paymentKey ?? ''} ${order.itemsSummary}`
        .toLowerCase()
        .includes(keyword);
    });
  }, [orders, paymentSearch, paymentFilter, getOrderBuyerInfo]);

  const filteredMembers = useMemo(() => {
    const keyword = memberSearch.trim().toLowerCase();
    if (!keyword) return members;
    return members.filter((member) =>
      `${member.displayName} ${member.email} ${member.phone}`.toLowerCase().includes(keyword),
    );
  }, [members, memberSearch]);

  const filteredQna = useMemo(() => {
    if (!qnaFilterPending) return qnaItems;
    return qnaItems.filter((item) => item.status === 'pending');
  }, [qnaItems, qnaFilterPending]);

  const handleToggleOrderDetail = async (order: OrderRecord) => {
    if (expandedOrderId === order.id) {
      setExpandedOrderId(null);
      return;
    }
    setExpandedOrderId(order.id);
    setOrderDrafts((prev) => ({
      ...prev,
      [order.id]: prev[order.id] ?? {
        status: order.status,
        trackingNumber: order.trackingNumber ?? '',
      },
    }));
    if (!orderItemsMap[order.id]) {
      try {
        const items = await fetchAdminOrderItems(order.id);
        setOrderItemsMap((prev) => ({ ...prev, [order.id]: items }));
      } catch (error) {
        showToast(error instanceof Error ? error.message : '주문 품목 조회 실패');
      }
    }
  };

  const openCancelModal = (order: OrderRecord, defaultReason = '') => {
    const remaining = Math.max(0, order.totalAmount - (order.refundedAmount ?? 0));
    setCancelModalOrder(order);
    setCancelModalAmount(String(remaining));
    setCancelModalReason(defaultReason || order.requestReason || '');
    setCancelModalError('');
    setCalcItemPrice('');
    setCalcShippingFee('0');
    setCalcSellerFault(false);
  };

  const closeCancelModal = () => {
    if (cancellingPaymentId) return;
    setCancelModalOrder(null);
    setCancelModalAmount('');
    setCancelModalReason('');
    setCancelModalError('');
    setCalcItemPrice('');
    setCalcShippingFee('0');
    setCalcSellerFault(false);
  };

  const handleExpireStaleOrders = async () => {
    setExpiringStale(true);
    try {
      const count = await expireStalePendingOrders();
      await fetchDashboard();
      showToast(
        count > 0
          ? `24시간 경과 미결제·결제 실패 주문 ${count}건을 자동 만료 처리했습니다.`
          : '만료 처리할 24시간 경과 주문이 없습니다.',
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : '만료 주문 정리 실패');
    } finally {
      setExpiringStale(false);
    }
  };

  const handleSaveOrder = async (order: OrderRecord) => {
    const draft = orderDrafts[order.id] ?? {
      status: order.status,
      trackingNumber: order.trackingNumber ?? '',
    };
    if (
      draft.status === 'cancelled' &&
      order.status !== 'cancelled' &&
      order.paymentProvider === 'toss' &&
      order.paymentKey
    ) {
      openCancelModal(order, order.requestReason || '관리자 주문 취소');
      return;
    }

    setSavingOrderId(order.id);
    try {
      await updateAdminOrderStatus(order.id, draft.status, draft.trackingNumber);
      setOrders((prev) =>
        prev.map((row) =>
          row.id === order.id
            ? {
                ...row,
                status: draft.status,
                trackingNumber: draft.trackingNumber.trim(),
                updatedAtMs: Date.now(),
              }
            : row,
        ),
      );
      showToast(`주문 ${order.orderNumber} 상태를 저장했습니다.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '주문 상태 저장 실패');
    } finally {
      setSavingOrderId(null);
    }
  };

  const handleConfirmForcedCancel = async (event: FormEvent) => {
    event.preventDefault();
    if (!cancelModalOrder) return;

    const order = cancelModalOrder;
    const isTossOrder = Boolean(order.paymentProvider === 'toss' && order.paymentKey);
    const alreadyRefunded = Math.max(0, order.refundedAmount ?? 0);
    const remaining = Math.max(0, order.totalAmount - alreadyRefunded);
    const reason = cancelModalReason.trim();

    if (!reason) {
      setCancelModalError('취소 사유를 입력해 주세요.');
      return;
    }

    let parsedAmount = remaining;
    if (isTossOrder) {
      parsedAmount = Math.trunc(Number(cancelModalAmount.replace(/,/g, '').trim()));
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        setCancelModalError('취소 금액은 1원 이상의 정수로 입력해 주세요.');
        return;
      }
      if (parsedAmount > remaining) {
        setCancelModalError(
          `잔여 환불 가능 금액(${remaining.toLocaleString()}원)을 초과할 수 없습니다.`,
        );
        return;
      }
    }

    setCancelModalError('');
    setCancellingPaymentId(order.id);
    try {
      if (isTossOrder) {
        const result = await cancelOrderWithPayment(order.id, reason, parsedAmount);
        const nextStatus: OrderStatus =
          result.status ?? (parsedAmount < remaining ? order.status : 'cancelled');
        const nextRefunded =
          typeof result.refundedAmount === 'number'
            ? result.refundedAmount
            : alreadyRefunded + parsedAmount;
        setOrders((prev) =>
          prev.map((row) =>
            row.id === order.id
              ? {
                  ...row,
                  status: nextStatus,
                  refundedAmount: nextRefunded,
                  requestReason: reason,
                  updatedAtMs: Date.now(),
                }
              : row,
          ),
        );
        setOrderDrafts((prev) => ({
          ...prev,
          [order.id]: {
            status: nextStatus,
            trackingNumber: prev[order.id]?.trackingNumber ?? order.trackingNumber ?? '',
          },
        }));
        showToast(
          result.partial || parsedAmount < remaining
            ? `주문 ${order.orderNumber}에서 ${parsedAmount.toLocaleString()}원 부분 환불 처리를 완료했습니다.`
            : `주문 ${order.orderNumber} 전액 결제 취소 및 환불 처리를 완료했습니다.`,
        );
      } else {
        await updateAdminOrderStatus(order.id, 'cancelled', order.trackingNumber ?? '');
        setOrders((prev) =>
          prev.map((row) =>
            row.id === order.id
              ? { ...row, status: 'cancelled', updatedAtMs: Date.now() }
              : row,
          ),
        );
        setOrderDrafts((prev) => ({
          ...prev,
          [order.id]: {
            status: 'cancelled',
            trackingNumber: prev[order.id]?.trackingNumber ?? order.trackingNumber ?? '',
          },
        }));
        showToast(`주문 ${order.orderNumber} 주문을 취소했습니다.`);
      }
      setCancelModalOrder(null);
      setCancelModalAmount('');
      setCancelModalReason('');
    } catch (error) {
      setCancelModalError(error instanceof Error ? error.message : '결제 취소 처리 실패');
    } finally {
      setCancellingPaymentId(null);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label}를 복사했습니다.`);
    } catch {
      showToast(`${label} 복사에 실패했습니다.`);
    }
  };

  const handleAdjustPoints = async (event: FormEvent, member: AdminMemberRecord) => {
    event.preventDefault();
    const numericAmount = Math.trunc(Number(adjustAmount));
    if (!Number.isFinite(numericAmount) || numericAmount === 0) {
      showToast('0이 아닌 정수(예: 1000 또는 -500)를 입력해 주세요.');
      return;
    }
    setAdjustBusy(true);
    try {
      const nextPoints = await adjustAdminMemberPoints(member.uid, numericAmount, adjustLabel);
      setMembers((prev) =>
        prev.map((row) => (row.uid === member.uid ? { ...row, points: nextPoints } : row)),
      );
      setAdjustTargetUid(null);
      setAdjustAmount('');
      setAdjustLabel('');
      showToast(`${member.displayName}님의 적립금이 ${nextPoints.toLocaleString()}P로 변경되었습니다.`);
      if (member.uid === authUser?.id) {
        await onRefreshMember();
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '적립금 조정에 실패했습니다.');
    } finally {
      setAdjustBusy(false);
    }
  };

  const handleChangeTier = async (member: AdminMemberRecord, tier: MembershipTier) => {
    try {
      await updateAdminMemberTier(member.uid, tier);
      setMembers((prev) =>
        prev.map((row) => (row.uid === member.uid ? { ...row, tier } : row)),
      );
      showToast(`${member.displayName}님의 등급을 변경했습니다.`);
      if (member.uid === authUser?.id) {
        await onRefreshMember();
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '등급 변경에 실패했습니다.');
    }
  };

  const openNewProductForm = () => {
    setEditingProductId('new');
    setProdCategory('사료');
    setProdName('');
    setProdOption('');
    setProdPrice('');
    setProdOldPrice('');
    setProdBadge('');
    setProdDescription('');
    setProdImage('');
    setProdDetailContent('');
    setProdDetailImages([]);
    setDetailImageInput('');
    setProdHighlightsText('');
    setProdIngredients([]);
    setProdSpecRows([]);
    setProdGuideTitle('');
    setProdGuideText('');
    setProdActive(true);
  };

  const openEditProductForm = (product: ManagedProduct) => {
    setEditingProductId(product.id);
    setProdCategory(product.category);
    setProdName(product.name);
    setProdOption(product.option);
    setProdPrice(String(product.price));
    setProdOldPrice(product.oldPrice ? String(product.oldPrice) : '');
    setProdBadge(product.badge);
    setProdDescription(product.description);
    setProdImage(product.image);
    setProdDetailContent(product.detailContent ?? '');
    setProdDetailImages(product.detailImages ?? []);
    setDetailImageInput('');
    setProdHighlightsText((product.detailSections?.highlights ?? []).join('\n'));
    setProdIngredients(product.detailSections?.ingredients ?? []);
    setProdSpecRows(product.detailSections?.specRows ?? []);
    setProdGuideTitle(product.detailSections?.feedingGuideTitle ?? '');
    setProdGuideText((product.detailSections?.feedingGuide ?? []).join('\n'));
    setProdActive(product.isActive);
  };

  const handleUploadMainImage = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setMainImageUploading(true);
    try {
      const publicUrl = await uploadProductImage(file, 'main');
      setProdImage(publicUrl);
      showToast('대표 이미지를 업로드했습니다. 저장하기 버튼을 눌러 반영해 주세요.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '대표 이미지 업로드 실패');
    } finally {
      setMainImageUploading(false);
    }
  };

  const handleUploadDetailImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileArray = Array.from(files);
    const remainingSlots = Math.max(0, 30 - prodDetailImages.length);
    if (remainingSlots === 0) {
      showToast('상세 이미지는 최대 30장까지 등록할 수 있습니다.');
      return;
    }
    const targetFiles = fileArray.slice(0, remainingSlots);
    setDetailImagesUploading(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of targetFiles) {
        const publicUrl = await uploadProductImage(file, 'detail');
        uploadedUrls.push(publicUrl);
      }
      setProdDetailImages((prev) => [...prev, ...uploadedUrls]);
      showToast(
        `상세 이미지 ${uploadedUrls.length}장을 업로드했습니다. 저장하기 버튼을 눌러 반영해 주세요.`,
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : '상세 이미지 업로드 실패');
    } finally {
      setDetailImagesUploading(false);
    }
  };

  const handleAddDetailImageUrl = () => {
    const raw = detailImageInput.trim();
    if (!raw) return;
    if (prodDetailImages.length >= 30) {
      showToast('상세 이미지는 최대 30장까지 등록할 수 있습니다.');
      return;
    }
    try {
      const safe = sanitizeImageUrl(raw);
      if (!safe) return;
      setProdDetailImages((prev) => [...prev, safe]);
      setDetailImageInput('');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '올바른 이미지 경로 또는 URL을 입력해 주세요.');
    }
  };

  const handleMoveDetailImage = (index: number, direction: -1 | 1) => {
    setProdDetailImages((prev) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[nextIndex];
      copy[nextIndex] = temp;
      return copy;
    });
  };

  const handleRemoveDetailImage = (index: number) => {
    setProdDetailImages((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmitProduct = async (event: FormEvent) => {
    event.preventDefault();
    setProdBusy(true);
    try {
      const highlights = prodHighlightsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const ingredients = prodIngredients
        .map((item) => ({ title: item.title.trim(), description: item.description.trim() }))
        .filter((item) => item.title || item.description);
      const specRows = prodSpecRows
        .map((row) => ({ label: row.label.trim(), value: row.value.trim() }))
        .filter((row) => row.label || row.value);
      const feedingGuide = prodGuideText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      const saved = await saveAdminProduct({
        id: editingProductId && editingProductId !== 'new' ? editingProductId : undefined,
        category: prodCategory,
        name: prodName,
        option: prodOption,
        price: Number(prodPrice),
        oldPrice: prodOldPrice.trim() ? Number(prodOldPrice) : undefined,
        badge: prodBadge,
        description: prodDescription,
        image: prodImage,
        detailContent: prodDetailContent,
        detailImages: prodDetailImages,
        detailSections: {
          highlights,
          ingredients,
          specRows,
          feedingGuideTitle: prodGuideTitle.trim() || undefined,
          feedingGuide,
        },
        isActive: prodActive,
      });
      setProducts((prev) => {
        const exists = prev.some((item) => item.id === saved.id);
        return exists
          ? prev.map((item) => (item.id === saved.id ? saved : item))
          : [...prev, saved];
      });
      setEditingProductId(null);
      await onProductsChanged();
      showToast(editingProductId === 'new' ? '신규 상품을 등록했습니다.' : '상품 정보를 수정했습니다.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '상품 저장에 실패했습니다.');
    } finally {
      setProdBusy(false);
    }
  };

  const handleDeleteProduct = async (id: number) => {
    try {
      await deleteAdminProduct(id);
      setProducts((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteProdId(null);
      await onProductsChanged();
      showToast('상품을 삭제했습니다.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '상품 삭제에 실패했습니다.');
    }
  };

  const openNewNoticeForm = () => {
    setEditingNoticeId('new');
    setNoticeCategory('공지');
    setNoticePinned(false);
    setNoticeTitle('');
    setNoticeContent('');
  };

  const openEditNoticeForm = (notice: NoticeRecord) => {
    setEditingNoticeId(notice.id);
    setNoticeCategory(notice.category);
    setNoticePinned(notice.pinned);
    setNoticeTitle(notice.title);
    setNoticeContent(notice.content);
  };

  const handleSubmitNotice = async (event: FormEvent) => {
    event.preventDefault();
    setNoticeBusy(true);
    try {
      const saved = await saveAdminNotice({
        id: editingNoticeId && editingNoticeId !== 'new' ? editingNoticeId : undefined,
        category: noticeCategory,
        pinned: noticePinned,
        title: noticeTitle,
        content: noticeContent,
      });
      setNotices((prev) => {
        const next = prev.some((item) => item.id === saved.id)
          ? prev.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...prev];
        return [...next].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.id - a.id);
      });
      setEditingNoticeId(null);
      showToast(editingNoticeId === 'new' ? '공지사항을 등록했습니다.' : '공지사항을 수정했습니다.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '공지사항 저장 실패');
    } finally {
      setNoticeBusy(false);
    }
  };

  const handleDeleteNotice = async (id: number) => {
    try {
      await deleteAdminNotice(id);
      setNotices((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteNoticeId(null);
      showToast('공지사항을 삭제했습니다.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '공지사항 삭제 실패');
    }
  };

  const handleSubmitAnswer = async (event: FormEvent, qnaId: number) => {
    event.preventDefault();
    setAnswerBusy(true);
    try {
      const updated = await answerAdminQna(qnaId, answerDraft);
      setQnaItems((prev) => prev.map((item) => (item.id === qnaId ? updated : item)));
      setAnsweringQnaId(null);
      setAnswerDraft('');
      showToast('Q&A 답변을 저장했습니다.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '답변 저장에 실패했습니다.');
    } finally {
      setAnswerBusy(false);
    }
  };

  const handleDeleteQna = async (id: number) => {
    try {
      await deleteAdminQna(id);
      setQnaItems((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteQnaId(null);
      showToast('Q&A 글을 삭제했습니다.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Q&A 삭제 실패');
    }
  };

  const promoteSql = `update public.member_profiles\nset role = 'admin', updated_at = now()\nwhere id = (select id from auth.users where email = '${authUser?.email || '관리자_이메일'}');`;

  if (!authReady || (authUser && !profileReady)) {
    return (
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-24 text-center text-sm text-[#756F67]">
        {authUser ? '관리자 권한을 확인하고 있습니다...' : '인증 상태를 확인하고 있습니다...'}
      </section>
    );
  }

  if (!authUser) {
    return (
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-20">
        <div className="max-w-md mx-auto bg-white border border-[#EAE4DB] p-8 text-center space-y-5">
          <div className="w-11 h-11 mx-auto bg-[#FAF9F6] border border-[#EAE4DB] flex items-center justify-center">
            <Lock className="w-5 h-5 text-[#9A4329]" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-[#1C1B19]">관리자 로그인이 필요합니다</h1>
            <p className="text-xs text-[#57524C] mt-2 leading-relaxed">
              스토어 관리 페이지는 관리자 권한이 부여된 계정으로 로그인해야 접근할 수 있습니다.
            </p>
          </div>
          <div className="flex flex-col gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => startNaverOAuth('/admin')}
              className="w-full py-2.5 px-4 bg-[#03C75A] text-white text-xs font-medium hover:bg-[#02b350] transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span className="font-extrabold text-[13px] leading-none" aria-hidden="true">
                N
              </span>
              네이버 계정으로 로그인
            </button>
            <div className="flex justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  try {
                    sessionStorage.setItem('mung-shop-post-login-path', '/admin');
                  } catch {
                    // ignore storage errors
                  }
                  onNavigate('/login');
                }}
                className="flex-1 px-5 py-2.5 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] cursor-pointer"
              >
                다른 계정으로 로그인
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="px-5 py-2.5 border border-[#D4CCC0] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
              >
                홈으로
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-16">
        <div className="max-w-xl mx-auto bg-white border border-[#EAE4DB] p-8 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-[#FDF4F2] border border-[#E7C2B8] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4 text-[#9A4329]" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-[#1C1B19]">관리자 권한이 없습니다</h1>
              <p className="text-xs text-[#57524C] mt-1.5 leading-relaxed">
                현재 로그인 계정(<strong>{formatAuthAccountLabel(authUser)}</strong>)은 일반 회원 권한입니다.
                보안을 위해 관리자 권한은 데이터베이스에서 직접 부여해야 합니다.
              </p>
            </div>
          </div>

          <div className="bg-[#FAF9F6] border border-[#EAE4DB] p-4 space-y-2.5 text-xs">
            <p className="font-semibold text-[#1C1B19]">최초 관리자 설정 방법 (Supabase SQL Editor)</p>
            <p className="text-[#57524C] leading-relaxed">
              1. 프로젝트의 <code className="font-mono">supabase/schema.sql</code> 전체 내용을 SQL Editor에서 실행합니다.
              <br />
              2. 아래 SQL을 실행해 현재 계정을 관리자로 지정한 뒤 새로고침하세요.
            </p>
            <pre className="bg-white border border-[#EAE4DB] p-3 text-[11px] font-mono overflow-x-auto text-[#1C1B19]">
              {promoteSql}
            </pre>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(promoteSql);
                  showToast('관리자 지정 SQL을 복사했습니다.');
                }}
                className="px-3 py-1.5 border border-[#D4CCC0] bg-white text-[11px] font-medium text-[#1C1B19] inline-flex items-center gap-1.5 hover:bg-[#EFECE5] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> SQL 복사
              </button>
              <button
                type="button"
                onClick={() => void onRefreshMember()}
                className="px-3 py-1.5 bg-[#1C1B19] text-white text-[11px] font-medium hover:bg-[#33312E] cursor-pointer"
              >
                권한 다시 확인
              </button>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-4 py-2 border border-[#D4CCC0] text-xs font-medium text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
            >
              스토어로 돌아가기
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header */}
      <div className="border-b border-[#EAE4DB] pb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Store Administration</p>
          <h1
            className="text-3xl font-medium mt-1 text-[#1C1B19]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            관리자 페이지
          </h1>
          <p className="text-xs text-[#57524C] mt-1.5">
            주문·배송, 결제, 상품, 회원 적립금 및 고객센터 게시글을 한곳에서 관리합니다.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchDashboard()}
            className="px-3.5 h-9 border border-[#D4CCC0] bg-white text-xs font-medium text-[#1C1B19] inline-flex items-center gap-1.5 hover:bg-[#FAF9F6] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-3.5 h-9 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] cursor-pointer"
          >
            스토어 보기
          </button>
        </div>
      </div>

      {!schemaReady && (
        <div className="bg-[#FDF4F2] border border-[#E7C2B8] p-5 text-xs text-[#7D2E18] space-y-1.5">
          <p className="font-semibold">관리자 DB 확장 스키마가 아직 적용되지 않았습니다.</p>
          <p>
            Supabase Dashboard &gt; SQL Editor에서 업데이트된 <code>supabase/schema.sql</code>을 실행한 뒤 새로고침을 눌러 주세요.
          </p>
        </div>
      )}

      {loadError && (
        <div className="bg-[#FDF4F2] border border-[#E7C2B8] p-4 text-xs text-[#9A4329]">
          {loadError}
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[#EAE4DB] overflow-x-auto">
        {(
          [
            { id: 'dashboard', label: '대시보드' },
            {
              id: 'refunds',
              label:
                refundQueue.overdueCount > 0
                  ? `환불 대기함 (지연 ${refundQueue.overdueCount})`
                  : refundQueue.items.length > 0
                    ? `환불 대기함 (${refundQueue.items.length})`
                    : '환불 대기함',
            },
            { id: 'orders', label: `주문/배송 (${stats.orderCount})` },
            { id: 'payments', label: `결제 (${paymentStats.totalCount})` },
            { id: 'products', label: `상품 (${stats.productCount})` },
            { id: 'members', label: `회원/적립금 (${stats.memberCount})` },
            {
              id: 'support',
              label:
                stats.pendingQnaCount > 0
                  ? `고객센터 (미답변 ${stats.pendingQnaCount})`
                  : '고객센터',
            },
          ] as { id: AdminTab; label: string }[]
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-4 py-3 text-xs font-medium border-b-2 -mb-[1px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'border-[#1C1B19] text-[#1C1B19]'
                  : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. Dashboard */}
      {tab === 'dashboard' && (
        <div className="space-y-8">
          {(refundQueue.overdueCount > 0 || refundQueue.urgentCount > 0) && (
            <div className="bg-[#FDF4F2] border border-[#9A4329] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-[#9A4329]">
                  {refundQueue.overdueCount > 0
                    ? `지연 경고: 3영업일 환불 기한 초과 ${refundQueue.overdueCount}건 (연 ${DELAY_INTEREST_RATE_PERCENT}% 지연이자 위험)`
                    : `긴급: 환불 기한 잔여 1영업일 이내 ${refundQueue.urgentCount}건`}
                </p>
                <p className="text-[#57524C]">
                  전자상거래법에 따라 청약철회/회수 확인 후 3영업일 이내 환불이 의무입니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('refunds')}
                className="px-3.5 py-2 bg-[#9A4329] text-white font-medium hover:bg-[#823620] cursor-pointer shrink-0"
              >
                환불 대기함 바로가기 →
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">누적 결제 금액 (취소 제외)</p>
              <p className="text-2xl font-semibold text-[#1C1B19] mt-2 tabular-nums">
                {stats.totalSales.toLocaleString()}원
              </p>
            </div>
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">출고 대기 / 배송중</p>
              <p className="text-2xl font-semibold text-[#9A4329] mt-2 tabular-nums">
                {stats.pendingShipCount} / {stats.shippedCount}건
              </p>
            </div>
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">전체 회원 수</p>
              <p className="text-2xl font-semibold text-[#1C1B19] mt-2 tabular-nums">
                {stats.memberCount}명
              </p>
            </div>
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">취소/반품 요청 · 미답변 문의</p>
              <p className="text-2xl font-semibold text-[#1C1B19] mt-2 tabular-nums">
                {stats.requestCount} / {stats.pendingQnaCount}건
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#EAE4DB]">
            <div className="px-5 py-4 border-b border-[#EAE4DB] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1C1B19]">최근 주문 내역</h2>
              <button
                type="button"
                onClick={() => setTab('orders')}
                className="text-xs text-[#9A4329] hover:underline cursor-pointer"
              >
                전체 보기 →
              </button>
            </div>
            {orders.length === 0 ? (
              <p className="px-5 py-10 text-center text-xs text-[#756F67]">
                아직 접수된 주문이 없습니다.
              </p>
            ) : (
              <div className="divide-y divide-[#F0ECE6]">
                {orders.slice(0, 6).map((order) => {
                  const meta = ORDER_STATUS_META[order.status] ?? ORDER_STATUS_META.confirmed;
                  const buyer = getOrderBuyerInfo(order);
                  return (
                    <div
                      key={order.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#1C1B19]">
                            {buyer.label}
                          </span>
                          <span className={`px-2 py-0.5 border text-[11px] ${meta.className}`}>
                            {meta.label}
                          </span>
                          <span className="text-[11px] text-[#756F67] tabular-nums">
                            {order.orderNumber}
                          </span>
                        </div>
                        <p className="text-[#57524C] truncate">
                          {order.recipientName !== buyer.name ? `수령인 ${order.recipientName} · ` : ''}
                          {order.itemsSummary}
                        </p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className="font-semibold text-[#1C1B19]">
                          {order.totalAmount.toLocaleString()}원
                        </p>
                        <p className="text-[11px] text-[#756F67]">
                          {formatDateTime(order.createdAtMs)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1-2. 3-Business-Day Refund Queue (환불 대기함) */}
      {tab === 'refunds' && (
        <div className="space-y-5">
          {refundQueue.overdueCount > 0 && (
            <div className="bg-[#9A4329] text-white p-4 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                지연 경고: 3영업일 환불 기한 초과 {refundQueue.overdueCount}건 — 미이행 시 연 {DELAY_INTEREST_RATE_PERCENT}% 지연이자가 발생합니다. 최상단 건부터 즉시 처리해 주세요.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">전체 대기 건수</p>
              <p className="text-2xl font-semibold text-[#1C1B19] mt-2 tabular-nums">
                {refundQueue.items.length}건
              </p>
            </div>
            <div className="bg-white border border-[#E7C2B8] p-5">
              <p className="text-[11px] text-[#9A4329]">3영업일 초과 (지연 경고)</p>
              <p className="text-2xl font-semibold text-[#9A4329] mt-2 tabular-nums">
                {refundQueue.overdueCount}건
              </p>
            </div>
            <div className="bg-white border border-[#E7C2B8] p-5">
              <p className="text-[11px] text-[#9A4329]">잔여 1영업일 (긴급)</p>
              <p className="text-2xl font-semibold text-[#9A4329] mt-2 tabular-nums">
                {refundQueue.urgentCount}건
              </p>
            </div>
            <div className="bg-white border border-[#E5D3B3] p-5">
              <p className="text-[11px] text-[#8B5E12]">잔여 2영업일 (주의)</p>
              <p className="text-2xl font-semibold text-[#8B5E12] mt-2 tabular-nums">
                {refundQueue.cautionCount}건
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#EAE4DB] divide-y divide-[#EAE4DB]">
            {refundQueue.items.length === 0 ? (
              <p className="px-5 py-12 text-center text-xs text-[#756F67]">
                현재 처리 대기 중인 취소 요청 또는 교환/반품 신청 건이 없습니다.
              </p>
            ) : (
              refundQueue.items.map(({ order, deadline }) => {
                const buyer = getOrderBuyerInfo(order);
                const meta = ORDER_STATUS_META[order.status] ?? ORDER_STATUS_META.confirmed;
                const remaining = Math.max(0, order.totalAmount - (order.refundedAmount ?? 0));
                return (
                  <div
                    key={order.id}
                    className={`p-5 flex flex-wrap items-start justify-between gap-4 text-xs ${
                      deadline.severity === 'overdue'
                        ? 'bg-[#FDF4F2]/70'
                        : deadline.severity === 'urgent'
                          ? 'bg-[#FDF8F6]'
                          : ''
                    }`}
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 border text-[11px] ${deadline.badgeClassName}`}>
                          {deadline.badgeLabel}
                        </span>
                        <span className={`px-2 py-0.5 border text-[11px] ${meta.className}`}>
                          {meta.label}
                        </span>
                        <span className="text-sm font-semibold text-[#1C1B19]">{buyer.label}</span>
                        <span className="text-[11px] text-[#756F67] tabular-nums">{order.orderNumber}</span>
                      </div>
                      <p className="text-[#57524C]">{order.itemsSummary}</p>
                      <p className="text-[11px] text-[#756F67] tabular-nums">
                        접수: {formatDateTime(deadline.requestedAtMs)} · 3영업일 마감:{' '}
                        <strong className="text-[#1C1B19]">{formatDate(deadline.deadlineMs)}</strong> ·{' '}
                        {deadline.detailText}
                      </p>
                      <p className="text-[11px] text-[#57524C]">
                        결제 수단: {order.paymentMethod || (order.paymentProvider === 'points_only' ? '포인트 전액 결제' : '기존 주문')}
                        {order.discountWon > 0 ? ` · 사용 할인 -${order.discountWon.toLocaleString()}원` : ''}
                      </p>
                      <p className="text-[11px] text-[#9A4329] bg-white border border-[#E7C2B8] px-2.5 py-1 inline-block">
                        고객 사유: {order.requestReason || '사유 미입력'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0 tabular-nums">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-[#1C1B19]">
                          잔여 {remaining.toLocaleString()}원
                        </p>
                        <p className="text-[11px] text-[#756F67]">
                          원 결제 {order.totalAmount.toLocaleString()}원
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openCancelModal(order, order.requestReason || '환불 대기함 처리')}
                        className="px-3.5 h-8 bg-[#9A4329] text-white text-[11px] font-medium hover:bg-[#823620] whitespace-nowrap cursor-pointer"
                      >
                        결제 취소(강제 환불)
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 2. Orders */}
      {tab === 'orders' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-[#EFECE5] p-1 overflow-x-auto">
              {(
                [
                  { id: 'all', label: '전체' },
                  { id: 'confirmed', label: '결제완료' },
                  { id: 'preparing', label: '상품준비중' },
                  { id: 'cancel_requested', label: '취소 요청중' },
                  { id: 'shipped', label: '배송중' },
                  { id: 'delivered', label: '배송 완료' },
                  { id: 'return_requested', label: '교환/반품 신청' },
                  { id: 'cancelled', label: '취소' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setOrderStatusFilter(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    orderStatusFilter === item.id
                      ? 'bg-white text-[#1C1B19]'
                      : 'text-[#57524C] hover:text-[#1C1B19]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <input
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="주문자, 아이디, 주문번호, 연락처 검색"
              className="w-full sm:w-64 h-9 px-3 bg-white border border-[#D4CCC0] text-xs outline-none focus:border-[#1C1B19]"
            />
          </div>

          <div className="bg-white border border-[#EAE4DB] divide-y divide-[#EAE4DB]">
            {filteredOrders.length === 0 ? (
              <p className="px-5 py-12 text-center text-xs text-[#756F67]">
                조건에 맞는 주문이 없습니다.
              </p>
            ) : (
              filteredOrders.map((order) => {
                const expanded = expandedOrderId === order.id;
                const meta = ORDER_STATUS_META[order.status] ?? ORDER_STATUS_META.confirmed;
                const buyer = getOrderBuyerInfo(order);
                const draft = orderDrafts[order.id] ?? {
                  status: order.status,
                  trackingNumber: order.trackingNumber ?? '',
                };
                const items = orderItemsMap[order.id] || [];
                const refundedAmount = Math.max(0, order.refundedAmount ?? 0);
                const isPartiallyRefunded =
                  refundedAmount > 0 && refundedAmount < order.totalAmount;
                const canRefund = isOrderRefundable(order);

                return (
                  <div key={order.id} className="p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#1C1B19]">
                            {buyer.label}
                          </span>
                          <span className={`px-2 py-0.5 border text-[11px] ${meta.className}`}>
                            {meta.label}
                          </span>
                          {isPartiallyRefunded && (
                            <span className="px-2 py-0.5 border border-[#E7C2B8] bg-[#FDF4F2] text-[11px] text-[#9A4329] tabular-nums">
                              부분 환불 {refundedAmount.toLocaleString()}원
                            </span>
                          )}
                          <span className="text-[11px] text-[#756F67] tabular-nums">
                            {order.orderNumber}
                          </span>
                          {order.trackingNumber && (
                            <span className="text-[11px] text-[#57524C] tabular-nums">
                              송장: {order.trackingNumber}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#57524C]">{order.itemsSummary}</p>
                        <p className="text-[11px] text-[#756F67]">
                          {order.recipientName} ({order.phone}) · {formatDateTime(order.createdAtMs)}
                        </p>
                        {order.requestReason && (
                          <p className="text-[11px] text-[#9A4329] bg-[#FDF4F2] border border-[#E7C2B8] px-2.5 py-1 inline-block mt-1">
                            고객 요청 사유: {order.requestReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <div className="text-right tabular-nums mr-1">
                          <p className="text-sm font-semibold text-[#1C1B19]">
                            {order.totalAmount.toLocaleString()}원
                          </p>
                          <p className="text-[11px] text-[#756F67]">
                            사용 {order.pointsUsed.toLocaleString()}P · 적립 {order.pointsEarned.toLocaleString()}P
                          </p>
                        </div>
                        {canRefund && (
                          <button
                            type="button"
                            onClick={() => openCancelModal(order)}
                            className="px-2.5 h-8 border border-[#E7C2B8] bg-[#FDF4F2] text-[11px] font-medium text-[#9A4329] hover:bg-[#F9E4DF] whitespace-nowrap cursor-pointer"
                          >
                            결제 취소(강제 환불)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleToggleOrderDetail(order)}
                          className="px-3 h-8 border border-[#D4CCC0] text-xs font-medium text-[#1C1B19] inline-flex items-center gap-1 hover:bg-[#FAF9F6] cursor-pointer"
                        >
                          관리 {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="pt-4 border-t border-[#F0ECE6] grid lg:grid-cols-12 gap-5 text-xs">
                        <div className="lg:col-span-6 space-y-2">
                          <p className="font-semibold text-[#1C1B19]">배송 정보 및 주문 품목</p>
                          <p className="text-[#57524C]">
                            [{order.postcode || '-'}] {order.address} {order.addressDetail}
                          </p>
                          {(order.paymentMethod || order.paidAtMs) && (
                            <p className="text-[#57524C]">
                              결제: {order.paymentMethod || '-'}
                              {order.paidAtMs ? ` · ${formatDateTime(order.paidAtMs)}` : ''}
                            </p>
                          )}
                          {order.paymentKey && (
                            <p className="text-[11px] text-[#756F67] break-all">
                              결제키: {order.paymentKey}
                            </p>
                          )}
                          {order.deliveryRequest && (
                            <p className="text-[#756F67]">요청사항: {order.deliveryRequest}</p>
                          )}
                          <div className="bg-[#FAF9F6] border border-[#EAE4DB] p-3 space-y-1.5 mt-2">
                            {items.length === 0 ? (
                              <p className="text-[#756F67]">품목을 불러오는 중이거나 내역이 없습니다.</p>
                            ) : (
                              items.map((item) => (
                                <div key={item.id} className="flex justify-between gap-2 tabular-nums">
                                  <span>
                                    {item.name} ({item.option}) × {item.quantity}
                                  </span>
                                  <span className="font-medium">
                                    {(item.price * item.quantity).toLocaleString()}원
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="lg:col-span-6 space-y-3 bg-[#FAF9F6] border border-[#EAE4DB] p-4">
                          <p className="font-semibold text-[#1C1B19]">상태 및 송장번호 수정</p>
                          <div className="grid sm:grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="text-[11px] text-[#756F67]">주문 상태</span>
                              <select
                                value={draft.status}
                                onChange={(e) =>
                                  setOrderDrafts((prev) => ({
                                    ...prev,
                                    [order.id]: {
                                      ...draft,
                                      status: e.target.value as OrderStatus,
                                    },
                                  }))
                                }
                                className="w-full h-9 px-2.5 bg-white border border-[#D4CCC0] text-xs outline-none focus:border-[#1C1B19]"
                              >
                                <option value="confirmed">결제완료</option>
                                <option value="preparing">상품준비중</option>
                                <option value="cancel_requested">취소 요청중</option>
                                <option value="shipped">배송중</option>
                                <option value="delivered">배송 완료</option>
                                <option value="return_requested">교환/반품 신청</option>
                                <option value="cancelled">주문 취소</option>
                              </select>
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[11px] text-[#756F67]">송장번호</span>
                              <input
                                value={draft.trackingNumber}
                                onChange={(e) =>
                                  setOrderDrafts((prev) => ({
                                    ...prev,
                                    [order.id]: {
                                      ...draft,
                                      trackingNumber: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="예: 1234-5678-9012"
                                className="w-full h-9 px-2.5 bg-white border border-[#D4CCC0] text-xs outline-none focus:border-[#1C1B19]"
                              />
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            {canRefund ? (
                              <button
                                type="button"
                                onClick={() => openCancelModal(order)}
                                className="px-3 h-9 border border-[#E7C2B8] bg-[#FDF4F2] text-xs font-medium text-[#9A4329] hover:bg-[#F9E4DF] cursor-pointer"
                              >
                                결제 취소(강제 환불)
                              </button>
                            ) : (
                              <span />
                            )}
                            <button
                              type="button"
                              disabled={savingOrderId === order.id}
                              onClick={() => void handleSaveOrder(order)}
                              className="px-4 h-9 bg-[#9A4329] text-white text-xs font-medium hover:bg-[#823620] disabled:opacity-50 cursor-pointer"
                            >
                              {savingOrderId === order.id ? '저장 중...' : '변경 저장'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 2.5 Payments */}
      {tab === 'payments' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">결제 완료 합계</p>
              <p className="text-2xl font-semibold text-[#1C1B19] mt-2 tabular-nums">
                {paymentStats.paidAmount.toLocaleString()}원
              </p>
            </div>
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">결제 완료 건수</p>
              <p className="text-2xl font-semibold text-[#245C3E] mt-2 tabular-nums">
                {paymentStats.paidCount}건
              </p>
            </div>
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">취소/환불 합계 ({paymentStats.cancelledCount}건)</p>
              <p className="text-2xl font-semibold text-[#756F67] mt-2 tabular-nums">
                {paymentStats.cancelledAmount.toLocaleString()}원
              </p>
            </div>
            <div className="bg-white border border-[#EAE4DB] p-5">
              <p className="text-[11px] text-[#756F67]">결제 대기 / 실패</p>
              <p className="text-2xl font-semibold text-[#9A4329] mt-2 tabular-nums">
                {paymentStats.pendingCount} / {paymentStats.failedCount}건
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-[#EFECE5] p-1 overflow-x-auto">
              {(
                [
                  { id: 'all', label: '전체' },
                  { id: 'paid', label: '결제 완료' },
                  { id: 'pending', label: '결제 대기' },
                  { id: 'failed', label: '결제 실패' },
                  { id: 'cancelled', label: '취소/환불' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPaymentFilter(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    paymentFilter === item.id
                      ? 'bg-white text-[#1C1B19]'
                      : 'text-[#57524C] hover:text-[#1C1B19]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={expiringStale}
                onClick={() => void handleExpireStaleOrders()}
                className="h-9 px-3 border border-[#D4CCC0] bg-white text-xs font-medium text-[#57524C] hover:text-[#1C1B19] hover:bg-[#FAF9F6] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {expiringStale ? '정리 중...' : '24시간 만료 주문 정리'}
              </button>
              <input
                value={paymentSearch}
                onChange={(e) => setPaymentSearch(e.target.value)}
                placeholder="주문자, 아이디, 주문번호, 결제수단 검색"
                className="w-full sm:w-64 h-9 px-3 bg-white border border-[#D4CCC0] text-xs outline-none focus:border-[#1C1B19]"
              />
            </div>
          </div>

          <div className="bg-white border border-[#EAE4DB] divide-y divide-[#EAE4DB]">
            {filteredPayments.length === 0 ? (
              <p className="px-5 py-12 text-center text-xs text-[#756F67]">
                조건에 맞는 결제 내역이 없습니다.
              </p>
            ) : (
              filteredPayments.map((order) => {
                const pMeta = getPaymentStatusMeta(order.status);
                const buyer = getOrderBuyerInfo(order);
                const providerLabel =
                  PAYMENT_PROVIDER_LABEL[order.paymentProvider ?? 'legacy'] ?? '기존';
                const canCancel = isOrderRefundable(order);
                const refundedAmount = Math.max(0, order.refundedAmount ?? 0);
                const isPartiallyRefunded =
                  refundedAmount > 0 && refundedAmount < order.totalAmount;

                return (
                  <div key={order.id} className="p-5 flex flex-wrap items-start justify-between gap-4 text-xs">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#1C1B19]">
                          {buyer.label}
                        </span>
                        <span className={`px-2 py-0.5 border text-[11px] ${pMeta.className}`}>
                          {pMeta.label}
                        </span>
                        {isPartiallyRefunded && (
                          <span className="px-2 py-0.5 border border-[#E7C2B8] bg-[#FDF4F2] text-[11px] text-[#9A4329] tabular-nums">
                            부분 환불 {refundedAmount.toLocaleString()}원
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 bg-[#FAF9F6] border border-[#D9D2C7] text-[10px] text-[#57524C]">
                          {providerLabel}
                        </span>
                        <span className="text-[11px] text-[#756F67] tabular-nums">
                          {order.orderNumber}
                        </span>
                      </div>

                      <p className="text-[#57524C]">
                        {order.paymentMethod || (order.paymentProvider === 'points_only' ? '포인트 전액 결제' : '결제수단 정보 없음')}
                        {' · '}
                        {formatDateTime(order.paidAtMs ?? order.createdAtMs)}
                      </p>

                      <p className="text-[11px] text-[#756F67] truncate">
                        {order.itemsSummary}
                      </p>

                      {(order.status === 'pending_payment' || order.status === 'payment_failed') && (
                        <p className="text-[11px] text-[#8B5E12] bg-[#FAF5EB] border border-[#E5D3B3] px-2 py-0.5 inline-block tabular-nums">
                          {formatRemainingExpireText(order.expiresAtMs, order.createdAtMs)} (24시간 후 자동 만료)
                        </p>
                      )}

                      {order.requestReason && (
                        <p className="text-[11px] text-[#9A4329] bg-[#FDF4F2] border border-[#E7C2B8] px-2.5 py-1 inline-block">
                          사유: {order.requestReason}
                        </p>
                      )}

                      {order.paymentKey && (
                        <div className="flex items-center gap-1.5 text-[11px] text-[#756F67] pt-0.5">
                          <span className="truncate max-w-[260px] sm:max-w-[380px]">
                            결제키: {order.paymentKey}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(order.paymentKey!, '결제키')}
                            aria-label="결제키 복사"
                            className="p-1 text-[#57524C] hover:text-[#1C1B19] cursor-pointer shrink-0"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-2 shrink-0 tabular-nums">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-[#1C1B19]">
                          {order.totalAmount.toLocaleString()}원
                        </p>
                        {isPartiallyRefunded && (
                          <p className="text-[11px] text-[#9A4329]">
                            실결제 잔액 {Math.max(0, order.totalAmount - refundedAmount).toLocaleString()}원
                          </p>
                        )}
                        <p className="text-[11px] text-[#756F67]">
                          상품 {order.subtotal.toLocaleString()}원
                          {order.discountWon > 0 ? ` · 할인 -${order.discountWon.toLocaleString()}원` : ''}
                        </p>
                        <p className="text-[11px] text-[#756F67]">
                          사용 {order.pointsUsed.toLocaleString()}P · 적립 {order.pointsEarned.toLocaleString()}P
                        </p>
                      </div>

                      {canCancel && (
                        <button
                          type="button"
                          onClick={() => openCancelModal(order)}
                          className="px-3 h-7 border border-[#E7C2B8] bg-[#FDF4F2] text-[11px] font-medium text-[#9A4329] hover:bg-[#F9E4DF] cursor-pointer"
                        >
                          결제 취소(강제 환불)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 3. Products */}
      {tab === 'products' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[#57524C]">
              판매중으로 설정된 상품만 스토어에 노출됩니다.
            </p>
            <button
              type="button"
              onClick={openNewProductForm}
              className="px-4 h-9 bg-[#1C1B19] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#33312E] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> 상품 등록
            </button>
          </div>

          {editingProductId !== null && (
            <form
              onSubmit={handleSubmitProduct}
              className="bg-white border border-[#1C1B19] p-6 space-y-4 text-xs"
            >
              <h2 className="text-sm font-semibold text-[#1C1B19]">
                {editingProductId === 'new' ? '신규 상품 등록' : `상품 수정 (#${editingProductId})`}
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[#756F67]">카테고리</span>
                  <select
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value as ProductCategory)}
                    className="w-full h-9 px-2.5 bg-white border border-[#D4CCC0]"
                  >
                    <option value="사료">사료</option>
                    <option value="간식">간식</option>
                    <option value="위생">위생</option>
                    <option value="놀이">놀이</option>
                    <option value="의류">의류</option>
                  </select>
                </label>
                <label className="space-y-1 lg:col-span-2">
                  <span className="text-[11px] text-[#756F67]">상품명 *</span>
                  <input
                    required
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    className="w-full h-9 px-2.5 border border-[#D4CCC0]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[#756F67]">옵션 / 용량</span>
                  <input
                    value={prodOption}
                    onChange={(e) => setProdOption(e.target.value)}
                    placeholder="예: 연어 2kg"
                    className="w-full h-9 px-2.5 border border-[#D4CCC0]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[#756F67]">판매가 (원) *</span>
                  <input
                    required
                    type="number"
                    min={0}
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    className="w-full h-9 px-2.5 border border-[#D4CCC0] tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[#756F67]">정상가 (선택)</span>
                  <input
                    type="number"
                    min={0}
                    value={prodOldPrice}
                    onChange={(e) => setProdOldPrice(e.target.value)}
                    className="w-full h-9 px-2.5 border border-[#D4CCC0] tabular-nums"
                  />
                </label>
                <label className="space-y-1 flex flex-col justify-end">
                  <span className="inline-flex items-center gap-2 h-9 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prodActive}
                      onChange={(e) => setProdActive(e.target.checked)}
                    />
                    <span>스토어에 노출(판매중)</span>
                  </span>
                </label>
              </div>
              <div className="space-y-2 border border-[#EAE4DB] bg-[#FAF9F6] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#57524C]">
                    배지 문구 (쉼표로 여러 개 동시 등록 가능 · 최대 8개)
                  </span>
                  <span className="text-[11px] text-[#756F67] tabular-nums">
                    {parseBadges(prodBadge).length} / 8개
                  </span>
                </div>
                <input
                  value={prodBadge}
                  onChange={(e) => setProdBadge(e.target.value)}
                  placeholder="예: 추천, BEST, SALE 50%, 무료배송"
                  className="w-full h-9 px-2.5 bg-white border border-[#D4CCC0]"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-[#756F67] mr-1">빠른 선택:</span>
                  {PRESET_BADGES.map((preset) => {
                    const selected = parseBadges(prodBadge).includes(preset);
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setProdBadge((prev) => toggleBadgeValue(prev, preset))}
                        className={`px-2 py-0.5 border text-[11px] transition-colors cursor-pointer ${
                          selected
                            ? getBadgeStyleClass(preset)
                            : 'bg-white text-[#57524C] border-[#D4CCC0] hover:border-[#1C1B19]'
                        }`}
                      >
                        {selected ? `✓ ${preset}` : `+ ${preset}`}
                      </button>
                    );
                  })}
                </div>
                {parseBadges(prodBadge).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#EAE4DB]">
                    <span className="text-[10px] text-[#756F67] mr-1">미리보기:</span>
                    {parseBadges(prodBadge).map((badge) => (
                      <span
                        key={badge}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[10px] font-medium ${getBadgeStyleClass(
                          badge,
                        )}`}
                      >
                        {badge}
                        <button
                          type="button"
                          onClick={() => setProdBadge((prev) => toggleBadgeValue(prev, badge))}
                          aria-label={`${badge} 배지 제거`}
                          className="hover:opacity-70 cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#756F67]">대표 이미지 업로드 또는 경로/URL</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={prodImage}
                      onChange={(e) => setProdImage(e.target.value)}
                      placeholder="파일 업로드 또는 public\images\products\snack1.jpg"
                      className="flex-1 min-w-[200px] h-9 px-2.5 border border-[#D4CCC0]"
                    />
                    <label
                      className={`h-9 px-3 border border-[#1C1B19] bg-white text-[#1C1B19] font-medium inline-flex items-center gap-1.5 hover:bg-[#FAF9F6] cursor-pointer whitespace-nowrap shrink-0 ${
                        mainImageUploading ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {mainImageUploading ? '업로드 중...' : '파일 업로드'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        className="sr-only"
                        disabled={mainImageUploading}
                        onChange={(e) => {
                          void handleUploadMainImage(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {(() => {
                      let previewSrc = '';
                      try {
                        previewSrc = sanitizeImageUrl(prodImage);
                      } catch {
                        previewSrc = '';
                      }
                      if (!previewSrc) return null;
                      return (
                        <div className="w-9 h-9 bg-[#F4F1EA] border border-[#EAE4DB] overflow-hidden shrink-0">
                          <img
                            src={previewSrc}
                            alt="미리보기"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      );
                    })()}
                  </div>
                </label>
                <p className="text-[11px] text-[#756F67]">
                  JPG/PNG/WEBP/GIF (최대 10MB) 파일은 업로드 시 자동으로 WebP 경량화되어 저장되며, 경로/URL을 직접 입력할 수도 있습니다.
                </p>
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#756F67]">간단 소개 (상품 상단 표시)</span>
                <textarea
                  rows={2}
                  value={prodDescription}
                  onChange={(e) => setProdDescription(e.target.value)}
                  className="w-full p-2.5 border border-[#D4CCC0] resize-y"
                />
              </label>

              {/* Detail Page Editor (Text + Multiple Long Images) */}
              <div className="border-t border-[#EAE4DB] pt-4 space-y-4">
                <div>
                  <h3 className="text-xs font-semibold text-[#1C1B19]">
                    상세 페이지 관리 (한 번에 저장)
                  </h3>
                  <p className="text-[11px] text-[#756F67] mt-0.5">
                    상품 상세 페이지 하단에 노출될 상세 설명 글과 세로로 긴 안내 이미지(여러 장)를 등록합니다.
                  </p>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[#756F67]">상세 설명 글</span>
                  <textarea
                    rows={5}
                    value={prodDetailContent}
                    onChange={(e) => setProdDetailContent(e.target.value)}
                    placeholder="원료, 특징, 급여 방법, 보관 유의사항 등 상세 안내 글을 입력하세요."
                    className="w-full p-2.5 border border-[#D4CCC0] resize-y leading-relaxed"
                  />
                </label>

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[#756F67]">
                      상세 이미지 ({prodDetailImages.length} / 30장)
                    </span>
                    <label
                      className={`h-8 px-3 bg-[#1C1B19] text-white font-medium inline-flex items-center gap-1.5 hover:bg-[#33312E] cursor-pointer whitespace-nowrap shrink-0 ${
                        detailImagesUploading ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {detailImagesUploading ? '업로드 중...' : '상세 이미지 여러 장 업로드'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        multiple
                        className="sr-only"
                        disabled={detailImagesUploading}
                        onChange={(e) => {
                          void handleUploadDetailImages(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {/* Optional path/URL quick append for easy switching later */}
                  <div className="flex items-center gap-2">
                    <input
                      value={detailImageInput}
                      onChange={(e) => setDetailImageInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddDetailImageUrl();
                        }
                      }}
                      placeholder="경로 또는 URL 직접 추가 (예: public\images\products\detail1.jpg)"
                      className="flex-1 h-8 px-2.5 border border-[#D4CCC0]"
                    />
                    <button
                      type="button"
                      onClick={handleAddDetailImageUrl}
                      className="h-8 px-3 border border-[#D4CCC0] bg-white text-[#1C1B19] font-medium hover:bg-[#FAF9F6] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      추가
                    </button>
                  </div>

                  {prodDetailImages.length === 0 ? (
                    <p className="text-[11px] text-[#756F67] py-4 text-center border border-dashed border-[#D4CCC0] bg-[#FAF9F6]">
                      등록된 상세 이미지가 없습니다. 위 버튼으로 여러 장을 한 번에 업로드하거나 경로를 추가하세요.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {prodDetailImages.map((imgUrl, index) => (
                        <li
                          key={`${imgUrl}-${index}`}
                          className="flex items-center gap-3 p-2 border border-[#EAE4DB] bg-[#FAF9F6]"
                        >
                          <span className="text-[11px] font-semibold text-[#756F67] tabular-nums w-6 text-center shrink-0">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <div className="w-12 h-12 bg-white border border-[#EAE4DB] overflow-hidden shrink-0">
                            <img
                              src={imgUrl}
                              alt={`상세 이미지 ${index + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <span className="flex-1 min-w-0 truncate text-[11px] text-[#57524C] font-mono">
                            {imgUrl}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => handleMoveDetailImage(index, -1)}
                              aria-label="위로 이동"
                              className="w-7 h-7 border border-[#D4CCC0] bg-white flex items-center justify-center hover:bg-[#EFECE5] disabled:opacity-30 cursor-pointer"
                            >
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={index === prodDetailImages.length - 1}
                              onClick={() => handleMoveDetailImage(index, 1)}
                              aria-label="아래로 이동"
                              className="w-7 h-7 border border-[#D4CCC0] bg-white flex items-center justify-center hover:bg-[#EFECE5] disabled:opacity-30 cursor-pointer"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveDetailImage(index)}
                              aria-label="상세 이미지 삭제"
                              className="w-7 h-7 border border-[#E7C2B8] bg-white text-[#9A4329] flex items-center justify-center hover:bg-[#FDF4F2] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Structured Detail Sections */}
                <div className="border-t border-[#EAE4DB] pt-4 space-y-4">
                  <div>
                    <h4 className="text-xs font-semibold text-[#1C1B19]">
                      상세페이지 섹션 항목 (선택 입력)
                    </h4>
                    <p className="text-[11px] text-[#756F67] mt-0.5">
                      비워둔 항목은 상품 상세 페이지에서 자동으로 숨겨집니다.
                    </p>
                  </div>

                  {/* Highlights */}
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#756F67]">
                      추천 대상 체크리스트 (줄바꿈으로 구분)
                    </span>
                    <textarea
                      rows={3}
                      value={prodHighlightsText}
                      onChange={(e) => setProdHighlightsText(e.target.value)}
                      placeholder={'예:\n곡물 알레르기가 걱정되는 아이\n피부와 털 윤기를 관리하고 싶은 아이'}
                      className="w-full p-2.5 border border-[#D4CCC0] resize-y leading-relaxed"
                    />
                  </label>

                  {/* Key Ingredients */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#756F67]">
                        핵심 원료 ({prodIngredients.length} / 12개)
                      </span>
                      <button
                        type="button"
                        disabled={prodIngredients.length >= 12}
                        onClick={() =>
                          setProdIngredients((prev) => [...prev, { title: '', description: '' }])
                        }
                        className="h-7 px-2.5 border border-[#D4CCC0] bg-white text-[11px] font-medium text-[#1C1B19] inline-flex items-center gap-1 hover:bg-[#FAF9F6] disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> 원료 추가
                      </button>
                    </div>
                    {prodIngredients.length === 0 ? (
                      <p className="text-[11px] text-[#756F67] py-3 text-center border border-dashed border-[#D4CCC0] bg-[#FAF9F6]">
                        등록된 핵심 원료가 없습니다.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {prodIngredients.map((item, idx) => (
                          <div
                            key={idx}
                            className="p-2.5 border border-[#EAE4DB] bg-[#FAF9F6] grid sm:grid-cols-12 gap-2 items-start"
                          >
                            <input
                              value={item.title}
                              onChange={(e) =>
                                setProdIngredients((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, title: e.target.value } : row,
                                  ),
                                )
                              }
                              placeholder="원료명 (예: 신선한 연어)"
                              className="sm:col-span-4 h-8 px-2.5 bg-white border border-[#D4CCC0]"
                            />
                            <input
                              value={item.description}
                              onChange={(e) =>
                                setProdIngredients((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, description: e.target.value } : row,
                                  ),
                                )
                              }
                              placeholder="간단 설명 (예: 오메가-3가 풍부해 피모 건강에 도움)"
                              className="sm:col-span-7 h-8 px-2.5 bg-white border border-[#D4CCC0]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setProdIngredients((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="핵심 원료 삭제"
                              className="sm:col-span-1 h-8 border border-[#E7C2B8] bg-white text-[#9A4329] flex items-center justify-center hover:bg-[#FDF4F2] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Product Info Spec Rows */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#756F67]">
                        제품 정보 표 ({prodSpecRows.length} / 20줄)
                      </span>
                      <button
                        type="button"
                        disabled={prodSpecRows.length >= 20}
                        onClick={() =>
                          setProdSpecRows((prev) => [...prev, { label: '', value: '' }])
                        }
                        className="h-7 px-2.5 border border-[#D4CCC0] bg-white text-[11px] font-medium text-[#1C1B19] inline-flex items-center gap-1 hover:bg-[#FAF9F6] disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> 항목 추가
                      </button>
                    </div>
                    {prodSpecRows.length === 0 ? (
                      <p className="text-[11px] text-[#756F67] py-3 text-center border border-dashed border-[#D4CCC0] bg-[#FAF9F6]">
                        등록된 제품 정보 항목이 없습니다.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {prodSpecRows.map((row, idx) => (
                          <div
                            key={idx}
                            className="p-2.5 border border-[#EAE4DB] bg-[#FAF9F6] grid sm:grid-cols-12 gap-2 items-start"
                          >
                            <input
                              value={row.label}
                              onChange={(e) =>
                                setProdSpecRows((prev) =>
                                  prev.map((entry, i) =>
                                    i === idx ? { ...entry, label: e.target.value } : entry,
                                  ),
                                )
                              }
                              placeholder="항목명 (예: 용량, 원산지)"
                              className="sm:col-span-4 h-8 px-2.5 bg-white border border-[#D4CCC0]"
                            />
                            <input
                              value={row.value}
                              onChange={(e) =>
                                setProdSpecRows((prev) =>
                                  prev.map((entry, i) =>
                                    i === idx ? { ...entry, value: e.target.value } : entry,
                                  ),
                                )
                              }
                              placeholder="내용 (예: 2kg / 국내 제조)"
                              className="sm:col-span-7 h-8 px-2.5 bg-white border border-[#D4CCC0]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setProdSpecRows((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="제품 정보 항목 삭제"
                              className="sm:col-span-1 h-8 border border-[#E7C2B8] bg-white text-[#9A4329] flex items-center justify-center hover:bg-[#FDF4F2] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Feeding / Usage Guide */}
                  <div className="grid sm:grid-cols-12 gap-3">
                    <label className="sm:col-span-4 space-y-1">
                      <span className="text-[11px] text-[#756F67]">가이드 제목</span>
                      <input
                        value={prodGuideTitle}
                        onChange={(e) => setProdGuideTitle(e.target.value)}
                        placeholder="기본: 급여 및 사용 가이드"
                        className="w-full h-9 px-2.5 border border-[#D4CCC0]"
                      />
                    </label>
                    <label className="sm:col-span-8 space-y-1">
                      <span className="text-[11px] text-[#756F67]">
                        가이드 단계 (줄바꿈으로 구분)
                      </span>
                      <textarea
                        rows={3}
                        value={prodGuideText}
                        onChange={(e) => setProdGuideText(e.target.value)}
                        placeholder={'예:\n기존 사료와 7일에 걸쳐 서서히 교체해 주세요.\n항상 깨끗한 물을 함께 준비해 주세요.'}
                        className="w-full p-2.5 border border-[#D4CCC0] resize-y leading-relaxed"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProductId(null)}
                  className="px-4 h-9 border border-[#D4CCC0] hover:bg-[#FAF9F6] cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={prodBusy || mainImageUploading || detailImagesUploading}
                  className="px-4 h-9 bg-[#9A4329] text-white font-medium hover:bg-[#823620] disabled:opacity-50 cursor-pointer"
                >
                  {prodBusy ? '저장 중...' : '저장하기'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#EAE4DB] divide-y divide-[#EAE4DB]">
            {products.length === 0 ? (
              <p className="px-5 py-12 text-center text-xs text-[#756F67]">등록된 상품이 없습니다.</p>
            ) : (
              products.map((product) => (
                <div
                  key={product.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-14 h-14 bg-[#F4F1EA] border border-[#EAE4DB] overflow-hidden shrink-0 flex items-center justify-center">
                      {product.image ? (
                        <img
                          src={product.image}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ShoppingBag className="w-5 h-5 text-[#A39C93]" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#1C1B19] text-sm truncate">
                          {product.name}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 border text-[10px] ${
                            product.isActive
                              ? 'bg-[#EEF5F0] text-[#245C3E] border-[#C3DEC9]'
                              : 'bg-[#F4F1EA] text-[#756F67] border-[#D9D2C7]'
                          }`}
                        >
                          {product.isActive ? '판매중' : '숨김'}
                        </span>
                        {parseBadges(product.badge).map((badge) => (
                          <span
                            key={badge}
                            className={`px-1.5 py-0.5 border text-[10px] font-medium ${getBadgeStyleClass(
                              badge,
                            )}`}
                          >
                            {badge}
                          </span>
                        ))}
                      </div>
                      <p className="text-[#57524C]">
                        {product.category} · {product.option || '-'}
                        {product.detailImages && product.detailImages.length > 0 && (
                          <span className="ml-2 text-[#756F67] tabular-nums">
                            · 상세 이미지 {product.detailImages.length}장
                          </span>
                        )}
                      </p>
                      <p className="text-[#1C1B19] font-medium tabular-nums">
                        {product.price.toLocaleString()}원
                        {product.oldPrice && (
                          <del className="ml-2 text-[#9B948B] font-normal">
                            {product.oldPrice.toLocaleString()}원
                          </del>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditProductForm(product)}
                      className="px-3 h-8 border border-[#D4CCC0] inline-flex items-center gap-1 hover:bg-[#FAF9F6] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" /> 수정
                    </button>
                    {confirmDeleteProdId === product.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDeleteProduct(product.id)}
                          className="px-3 h-8 bg-[#9A4329] text-white font-medium cursor-pointer"
                        >
                          삭제 확인
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteProdId(null)}
                          className="px-2.5 h-8 border border-[#D4CCC0] cursor-pointer"
                        >
                          취소
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProdId(product.id)}
                        aria-label={`${product.name} 삭제`}
                        className="px-2.5 h-8 border border-[#D4CCC0] text-[#756F67] hover:text-[#9A4329] hover:border-[#E7C2B8] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 4. Members & Points */}
      {tab === 'members' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#57524C]">
              회원 등급 변경 및 적립금 수동 지급·차감은 즉시 원장 내역에 기록됩니다.
            </p>
            <input
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="이름, 이메일, 연락처 검색"
              className="w-full sm:w-64 h-9 px-3 bg-white border border-[#D4CCC0] text-xs outline-none focus:border-[#1C1B19]"
            />
          </div>

          <div className="bg-white border border-[#EAE4DB] divide-y divide-[#EAE4DB]">
            {filteredMembers.length === 0 ? (
              <p className="px-5 py-12 text-center text-xs text-[#756F67]">
                조회된 회원이 없습니다.
              </p>
            ) : (
              filteredMembers.map((member) => {
                const adjusting = adjustTargetUid === member.uid;
                return (
                  <div key={member.uid} className="p-5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#1C1B19]">
                            {member.displayName}
                          </span>
                          {member.role === 'admin' && (
                            <span className="px-1.5 py-0.5 bg-[#1C1B19] text-white text-[10px]">
                              관리자
                            </span>
                          )}
                        </div>
                        <p className="text-[#57524C]">
                          {member.email || '-'} · {member.phone || '연락처 미등록'}
                        </p>
                        <p className="text-[11px] text-[#756F67]">
                          가입일 {formatDate(member.createdAtMs)} · 누적 구매{' '}
                          {member.totalSpent.toLocaleString()}원
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <span className="text-sm font-semibold text-[#9A4329] tabular-nums mr-1">
                          {member.points.toLocaleString()}P
                        </span>
                        <select
                          aria-label={`${member.displayName} 등급 변경`}
                          value={member.tier}
                          onChange={(e) =>
                            void handleChangeTier(member, e.target.value as MembershipTier)
                          }
                          className="h-8 px-2 bg-white border border-[#D4CCC0] text-xs outline-none focus:border-[#1C1B19]"
                        >
                          {(['pooch_club', 'gold_dog', 'vip'] as const).map((tierKey) => (
                            <option key={tierKey} value={tierKey}>
                              {tierMetadata[tierKey].label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            if (adjusting) {
                              setAdjustTargetUid(null);
                            } else {
                              setAdjustTargetUid(member.uid);
                              setAdjustAmount('');
                              setAdjustLabel('');
                            }
                          }}
                          className="px-3 h-8 border border-[#D4CCC0] font-medium hover:bg-[#FAF9F6] cursor-pointer"
                        >
                          {adjusting ? '닫기' : '적립금 조정'}
                        </button>
                      </div>
                    </div>

                    {adjusting && (
                      <form
                        onSubmit={(e) => void handleAdjustPoints(e, member)}
                        className="bg-[#FAF9F6] border border-[#EAE4DB] p-4 grid sm:grid-cols-12 gap-3 items-end"
                      >
                        <label className="sm:col-span-3 space-y-1">
                          <span className="text-[11px] text-[#756F67]">조정 포인트 (차감은 음수)</span>
                          <input
                            required
                            type="number"
                            value={adjustAmount}
                            onChange={(e) => setAdjustAmount(e.target.value)}
                            placeholder="예: 1000 또는 -500"
                            className="w-full h-9 px-2.5 bg-white border border-[#D4CCC0] tabular-nums"
                          />
                        </label>
                        <label className="sm:col-span-6 space-y-1">
                          <span className="text-[11px] text-[#756F67]">조정 사유</span>
                          <input
                            value={adjustLabel}
                            onChange={(e) => setAdjustLabel(e.target.value)}
                            placeholder="예: 이벤트 당첨 지급 / 주문 보정"
                            className="w-full h-9 px-2.5 bg-white border border-[#D4CCC0]"
                          />
                        </label>
                        <div className="sm:col-span-3 flex justify-end">
                          <button
                            type="submit"
                            disabled={adjustBusy}
                            className="w-full h-9 bg-[#9A4329] text-white font-medium hover:bg-[#823620] disabled:opacity-50 cursor-pointer"
                          >
                            {adjustBusy ? '처리 중...' : '반영하기'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 5. Support (Notices & Q&A) */}
      {tab === 'support' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-[#EFECE5] p-1">
              <button
                type="button"
                onClick={() => setSupportSubTab('notices')}
                className={`px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                  supportSubTab === 'notices'
                    ? 'bg-white text-[#1C1B19]'
                    : 'text-[#57524C] hover:text-[#1C1B19]'
                }`}
              >
                공지사항 ({notices.length})
              </button>
              <button
                type="button"
                onClick={() => setSupportSubTab('qna')}
                className={`px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                  supportSubTab === 'qna'
                    ? 'bg-white text-[#1C1B19]'
                    : 'text-[#57524C] hover:text-[#1C1B19]'
                }`}
              >
                Q&amp;A ({qnaItems.length})
              </button>
            </div>

            {supportSubTab === 'notices' ? (
              <button
                type="button"
                onClick={openNewNoticeForm}
                className="px-4 h-9 bg-[#1C1B19] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#33312E] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> 공지 작성
              </button>
            ) : (
              <label className="inline-flex items-center gap-2 text-xs text-[#57524C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={qnaFilterPending}
                  onChange={(e) => setQnaFilterPending(e.target.checked)}
                />
                <span>미답변만 보기 ({stats.pendingQnaCount})</span>
              </label>
            )}
          </div>

          {supportSubTab === 'notices' && (
            <div className="space-y-4">
              {editingNoticeId !== null && (
                <form
                  onSubmit={handleSubmitNotice}
                  className="bg-white border border-[#1C1B19] p-6 space-y-4 text-xs"
                >
                  <h2 className="text-sm font-semibold text-[#1C1B19]">
                    {editingNoticeId === 'new' ? '새 공지사항 작성' : '공지사항 수정'}
                  </h2>
                  <div className="grid sm:grid-cols-12 gap-3">
                    <label className="sm:col-span-3 space-y-1">
                      <span className="text-[11px] text-[#756F67]">분류</span>
                      <select
                        value={noticeCategory}
                        onChange={(e) => setNoticeCategory(e.target.value as NoticeCategory)}
                        className="w-full h-9 px-2.5 bg-white border border-[#D4CCC0]"
                      >
                        <option value="공지">공지</option>
                        <option value="배송">배송</option>
                        <option value="혜택">혜택</option>
                        <option value="안내">안내</option>
                      </select>
                    </label>
                    <label className="sm:col-span-7 space-y-1">
                      <span className="text-[11px] text-[#756F67]">제목 *</span>
                      <input
                        required
                        value={noticeTitle}
                        onChange={(e) => setNoticeTitle(e.target.value)}
                        className="w-full h-9 px-2.5 border border-[#D4CCC0]"
                      />
                    </label>
                    <label className="sm:col-span-2 flex items-end">
                      <span className="inline-flex items-center gap-1.5 h-9 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={noticePinned}
                          onChange={(e) => setNoticePinned(e.target.checked)}
                        />
                        <span>상단 고정</span>
                      </span>
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#756F67]">내용 *</span>
                    <textarea
                      required
                      rows={4}
                      value={noticeContent}
                      onChange={(e) => setNoticeContent(e.target.value)}
                      className="w-full p-2.5 border border-[#D4CCC0] resize-y"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingNoticeId(null)}
                      className="px-4 h-9 border border-[#D4CCC0] cursor-pointer"
                    >
                      취소
                    </button>
                    <button
                      type="submit"
                      disabled={noticeBusy}
                      className="px-4 h-9 bg-[#9A4329] text-white font-medium hover:bg-[#823620] disabled:opacity-50 cursor-pointer"
                    >
                      {noticeBusy ? '저장 중...' : '저장하기'}
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-[#EAE4DB] divide-y divide-[#EAE4DB]">
                {notices.map((notice) => (
                  <div
                    key={notice.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {notice.pinned && (
                          <span className="px-1.5 py-0.5 bg-[#9A4329] text-white text-[10px]">
                            고정
                          </span>
                        )}
                        <span className="text-[#756F67]">[{notice.category}]</span>
                        <span className="font-semibold text-[#1C1B19] truncate">{notice.title}</span>
                      </div>
                      <p className="text-[11px] text-[#756F67]">{notice.date}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditNoticeForm(notice)}
                        className="px-3 h-8 border border-[#D4CCC0] inline-flex items-center gap-1 hover:bg-[#FAF9F6] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" /> 수정
                      </button>
                      {confirmDeleteNoticeId === notice.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDeleteNotice(notice.id)}
                            className="px-3 h-8 bg-[#9A4329] text-white font-medium cursor-pointer"
                          >
                            삭제 확인
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteNoticeId(null)}
                            className="px-2.5 h-8 border border-[#D4CCC0] cursor-pointer"
                          >
                            취소
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteNoticeId(notice.id)}
                          aria-label={`${notice.title} 삭제`}
                          className="px-2.5 h-8 border border-[#D4CCC0] text-[#756F67] hover:text-[#9A4329] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {supportSubTab === 'qna' && (
            <div className="bg-white border border-[#EAE4DB] divide-y divide-[#EAE4DB]">
              {filteredQna.length === 0 ? (
                <p className="px-5 py-12 text-center text-xs text-[#756F67]">
                  <Package className="w-5 h-5 mx-auto mb-2 opacity-50" />
                  표시할 Q&amp;A 문의가 없습니다.
                </p>
              ) : (
                filteredQna.map((item) => {
                  const isAnswering = answeringQnaId === item.id;
                  return (
                    <div key={item.id} className="p-5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 border text-[10px] ${
                                item.status === 'answered'
                                  ? 'bg-[#EEF5F0] text-[#245C3E] border-[#C3DEC9]'
                                  : 'bg-[#FDF4F2] text-[#9A4329] border-[#E7C2B8]'
                              }`}
                            >
                              {item.status === 'answered' ? '답변 완료' : '답변 대기'}
                            </span>
                            <span className="text-[#756F67]">[{item.category}]</span>
                            <span className="font-semibold text-[#1C1B19]">{item.title}</span>
                          </div>
                          <p className="text-[11px] text-[#756F67]">
                            작성자 {item.author} · {item.date}
                          </p>
                          <p className="text-[#3F3B36] leading-relaxed pt-1 whitespace-pre-wrap">
                            {item.question}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isAnswering) {
                                setAnsweringQnaId(null);
                              } else {
                                setAnsweringQnaId(item.id);
                                setAnswerDraft(item.answer);
                              }
                            }}
                            className="px-3 h-8 border border-[#D4CCC0] font-medium hover:bg-[#FAF9F6] cursor-pointer"
                          >
                            {isAnswering ? '닫기' : item.answer ? '답변 수정' : '답변 작성'}
                          </button>
                          {confirmDeleteQnaId === item.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleDeleteQna(item.id)}
                                className="px-3 h-8 bg-[#9A4329] text-white font-medium cursor-pointer"
                              >
                                삭제 확인
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteQnaId(null)}
                                className="px-2.5 h-8 border border-[#D4CCC0] cursor-pointer"
                              >
                                취소
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteQnaId(item.id)}
                              aria-label={`${item.title} 삭제`}
                              className="px-2.5 h-8 border border-[#D4CCC0] text-[#756F67] hover:text-[#9A4329] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {item.answer && !isAnswering && (
                        <div className="bg-[#FAF9F6] border-l-2 border-[#9A4329] p-3 text-[#3F3B36] whitespace-pre-wrap">
                          <p className="text-[11px] font-semibold text-[#9A4329] mb-1">등록된 답변</p>
                          {item.answer}
                        </div>
                      )}

                      {isAnswering && (
                        <form
                          onSubmit={(e) => void handleSubmitAnswer(e, item.id)}
                          className="bg-[#FAF9F6] border border-[#EAE4DB] p-4 space-y-3"
                        >
                          <textarea
                            rows={4}
                            value={answerDraft}
                            onChange={(e) => setAnswerDraft(e.target.value)}
                            placeholder="고객님께 전달할 답변을 입력하세요. (비워두면 답변 대기로 변경됩니다)"
                            className="w-full p-2.5 bg-white border border-[#D4CCC0] resize-y"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setAnsweringQnaId(null)}
                              className="px-3.5 h-8 border border-[#D4CCC0] bg-white cursor-pointer"
                            >
                              취소
                            </button>
                            <button
                              type="submit"
                              disabled={answerBusy}
                              className="px-4 h-8 bg-[#9A4329] text-white font-medium hover:bg-[#823620] disabled:opacity-50 cursor-pointer"
                            >
                              {answerBusy ? '저장 중...' : '답변 저장'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Admin Forced Cancel / Partial Refund Safety Confirmation Modal */}
      {cancelModalOrder && (() => {
        const target = cancelModalOrder;
        const buyer = getOrderBuyerInfo(target);
        const isTossOrder = Boolean(target.paymentProvider === 'toss' && target.paymentKey);
        const alreadyRefunded = Math.max(0, target.refundedAmount ?? 0);
        const remaining = Math.max(0, target.totalAmount - alreadyRefunded);
        const numericAmount = Math.trunc(Number(cancelModalAmount.replace(/,/g, '').trim()));
        const isValidAmount =
          !isTossOrder ||
          (Number.isFinite(numericAmount) && numericAmount > 0 && numericAmount <= remaining);
        const isPartialPreview = isTossOrder && isValidAmount && numericAmount < remaining;
        const displayCancelAmount = isTossOrder
          ? Number.isFinite(numericAmount) && numericAmount > 0
            ? numericAmount
            : 0
          : remaining;
        const isBusy = cancellingPaymentId === target.id;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-cancel-modal-title"
          >
            <button
              type="button"
              onClick={closeCancelModal}
              aria-label="취소 확인 창 닫기"
              className="fixed inset-0 bg-black/45 cursor-pointer"
            />
            <form
              onSubmit={(e) => void handleConfirmForcedCancel(e)}
              className="relative z-10 w-full max-w-md bg-white border border-[#E5DFD5] p-6 space-y-5 text-xs"
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#EAE4DB]">
                <div>
                  <h2 id="admin-cancel-modal-title" className="text-base font-semibold text-[#1C1B19]">
                    정말 결제를 취소하시겠습니까?
                  </h2>
                  <p className="text-[11px] text-[#9A4329] mt-1">
                    {isTossOrder
                      ? '실행 즉시 토스페이먼츠 취소 API가 호출되어 환불 처리됩니다.'
                      : '실행 시 주문이 취소되며 사용/적립 포인트가 복구됩니다.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeCancelModal}
                  aria-label="닫기"
                  className="p-1 text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="bg-[#FAF9F6] border border-[#EAE4DB] p-3.5 space-y-1.5 tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="text-[#756F67]">주문번호</span>
                  <span className="font-medium text-[#1C1B19]">{target.orderNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#756F67]">주문자</span>
                  <span className="text-[#1C1B19]">{buyer.label}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#756F67]">결제 수단</span>
                  <span className="text-[#1C1B19]">
                    {target.paymentMethod ||
                      (target.paymentProvider === 'points_only' ? '포인트 전액 결제' : '기존 주문')}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-1.5 border-t border-[#E5DFD5]">
                  <span className="text-[#756F67]">원 결제 금액</span>
                  <span className="text-[#1C1B19]">{target.totalAmount.toLocaleString()}원</span>
                </div>
                {alreadyRefunded > 0 && (
                  <div className="flex justify-between gap-2 text-[#9A4329]">
                    <span>기 환불 금액</span>
                    <span>-{alreadyRefunded.toLocaleString()}원</span>
                  </div>
                )}
                <div className="flex justify-between gap-2 font-semibold text-[#1C1B19]">
                  <span>잔여 환불 가능 금액</span>
                  <span>{remaining.toLocaleString()}원</span>
                </div>
              </div>

              <div className="space-y-3">
                <label className="block space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#1C1B19]">
                      취소 금액 (원)
                    </span>
                    {isTossOrder && (
                      <button
                        type="button"
                        onClick={() => setCancelModalAmount(String(remaining))}
                        className="text-[11px] text-[#9A4329] hover:underline cursor-pointer"
                      >
                        전액 입력 ({remaining.toLocaleString()}원)
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={remaining}
                    step={1}
                    disabled={!isTossOrder || isBusy}
                    value={isTossOrder ? cancelModalAmount : String(remaining)}
                    onChange={(e) => setCancelModalAmount(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-[#D4CCC0] text-sm font-medium tabular-nums outline-none focus:border-[#1C1B19] disabled:bg-[#F4F1EA] disabled:text-[#57524C]"
                  />
                  <p className="text-[11px] text-[#756F67] tabular-nums">
                    {!isTossOrder
                      ? '포인트 전액 결제/기존 주문은 전액 취소만 지원합니다.'
                      : isPartialPreview
                        ? `부분 취소 예정 (취소 후 잔여 결제액: ${(remaining - numericAmount).toLocaleString()}원)`
                        : `취소 금액: ${displayCancelAmount.toLocaleString()}원 (전액 취소)`}
                  </p>
                </label>

                {isTossOrder && (
                  <div className="bg-[#FAF9F6] border border-[#E5DFD5] p-3 space-y-2.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1C1B19]">부분 환불 안분 계산기</span>
                      <span className="text-[#756F67]">원 단위 절사</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[#57524C]">환불 상품 판매가 (원)</span>
                        <input
                          type="number"
                          min={0}
                          max={target.subtotal || target.totalAmount}
                          value={calcItemPrice}
                          onChange={(e) => setCalcItemPrice(e.target.value)}
                          placeholder="예: 30000"
                          className="w-full h-8 px-2 bg-white border border-[#D4CCC0] text-xs tabular-nums outline-none focus:border-[#1C1B19]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[#57524C]">배송비 차감 (미정·직접 입력)</span>
                        <input
                          type="number"
                          min={0}
                          disabled={calcSellerFault}
                          value={calcSellerFault ? '0' : calcShippingFee}
                          onChange={(e) => setCalcShippingFee(e.target.value)}
                          placeholder="0"
                          className="w-full h-8 px-2 bg-white border border-[#D4CCC0] text-xs tabular-nums outline-none focus:border-[#1C1B19] disabled:bg-[#F4F1EA]"
                        />
                      </label>
                    </div>
                    <label className="flex items-center gap-2 text-[#57524C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={calcSellerFault}
                        onChange={(e) => setCalcSellerFault(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#9A4329]"
                      />
                      <span>판매자 귀책 (파손·오배송 등 — 배송비 차감 없음)</span>
                    </label>
                    {Number(calcItemPrice) > 0 && (() => {
                      const breakdown = calculatePartialRefundBreakdown({
                        orderSubtotal: target.subtotal || target.totalAmount,
                        totalDiscountWon: target.discountWon || 0,
                        refundItemSubtotal: Number(calcItemPrice),
                        shippingDeductionWon: Number(calcShippingFee) || 0,
                        isSellerFault: calcSellerFault,
                      });
                      const clampedRefund = Math.min(remaining, breakdown.finalRefundAmount);
                      return (
                        <div className="pt-2 border-t border-[#E5DFD5] flex flex-wrap items-center justify-between gap-2 tabular-nums">
                          <div className="text-[#57524C] space-y-0.5">
                            <p>
                              할인 안분 차감: <strong>-{breakdown.proratedDiscountWon.toLocaleString()}원</strong>
                              {breakdown.shippingDeductionWon > 0
                                ? ` · 배송비 -${breakdown.shippingDeductionWon.toLocaleString()}원`
                                : ''}
                            </p>
                            <p className="text-[#1C1B19] font-semibold">
                              권장 환불액: {clampedRefund.toLocaleString()}원
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCancelModalAmount(String(clampedRefund))}
                            className="px-2.5 h-7 border border-[#1C1B19] bg-white text-[11px] font-medium text-[#1C1B19] hover:bg-[#EFECE5] cursor-pointer"
                          >
                            계산 금액 적용
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}

                <label className="block space-y-1.5">
                  <span className="text-[11px] font-medium text-[#1C1B19]">취소 사유 *</span>
                  <input
                    type="text"
                    maxLength={200}
                    required
                    disabled={isBusy}
                    value={cancelModalReason}
                    onChange={(e) => setCancelModalReason(e.target.value)}
                    placeholder="예: 고객 반품 회수 확인 / 품절로 인한 판매자 직권 취소"
                    className="w-full h-9 px-3 bg-white border border-[#D4CCC0] text-xs outline-none focus:border-[#1C1B19]"
                  />
                </label>
              </div>

              {cancelModalError && (
                <p className="text-xs text-[#9A4329] bg-[#FDF4F2] border border-[#E7C2B8] p-2.5">
                  {cancelModalError}
                </p>
              )}

              <div className="pt-2 border-t border-[#EAE4DB] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={closeCancelModal}
                  className="px-4 h-9 border border-[#D4CCC0] bg-white text-xs font-medium text-[#57524C] hover:text-[#1C1B19] disabled:opacity-50 cursor-pointer"
                >
                  닫기
                </button>
                <button
                  type="submit"
                  disabled={isBusy || !isValidAmount}
                  className="px-4 h-9 bg-[#9A4329] text-white text-xs font-medium hover:bg-[#823620] disabled:opacity-50 tabular-nums cursor-pointer"
                >
                  {isBusy
                    ? '결제 취소 처리 중...'
                    : `결제 취소 실행 (${displayCancelAmount.toLocaleString()}원)`}
                </button>
              </div>
            </form>
          </div>
        );
      })()}
    </section>
  );
}
