import type { User } from '@supabase/supabase-js';
import type {
  OrderItemRecord,
  OrderRecord,
  PointsHistoryEntry,
  UserPrivateContact,
  UserProfile,
} from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE_TIME = Date.now();

export const DEMO_USER_ID = 'demo-user';

export const DEMO_USER = {
  id: DEMO_USER_ID,
  app_metadata: {},
  user_metadata: {
    full_name: '김멍득',
    name: '김멍득',
  },
  aud: 'authenticated',
  email: 'demo@mung-deuktem.shop',
  created_at: new Date(BASE_TIME - 90 * DAY_MS).toISOString(),
} as unknown as User;

export function createDemoMemberData(): {
  profile: UserProfile;
  contact: UserPrivateContact;
  pointsHistory: PointsHistoryEntry[];
  orders: OrderRecord[];
  orderItemsMap: Record<string, OrderItemRecord[]>;
} {
  const profile: UserProfile = {
    uid: DEMO_USER_ID,
    displayName: '김멍득',
    tier: 'gold_dog',
    points: 4200,
    totalSpent: 268500,
    welcomeBonusClaimed: true,
    role: 'member',
    createdAtMs: BASE_TIME - 90 * DAY_MS,
    updatedAtMs: BASE_TIME - 1 * DAY_MS,
  };

  const contact: UserPrivateContact = {
    uid: DEMO_USER_ID,
    email: 'demo@mung-deuktem.shop',
    phone: '010-1234-5678',
    postcode: '12345',
    address: '경기도 남양주시 다산순환로 20',
    addressDetail: '6층 AA-06-019',
    updatedAtMs: BASE_TIME - 1 * DAY_MS,
  };

  const orders: OrderRecord[] = Array.from({ length: 12 }, (_, idx) => {
    const seq = 12 - idx;
    const isKibble = idx % 2 === 0;
    const qty = idx % 3 === 0 ? 2 : 1;
    const subtotal = isKibble ? 29000 * qty : 8900 * qty;
    const pointsUsed = idx === 1 ? 200 : 0;
    const discountWon = pointsUsed * 10;
    const totalAmount = Math.max(0, subtotal - discountWon);
    const pointsEarned = Math.floor(totalAmount * 0.05 / 10);
    const status: OrderRecord['status'] =
      idx === 0
        ? 'confirmed'
        : idx === 1
          ? 'shipped'
          : idx === 5
            ? 'cancelled'
            : 'delivered';
    const createdAtMs = BASE_TIME - idx * 6 * DAY_MS;

    return {
      id: `demo-order-${seq}`,
      uid: DEMO_USER_ID,
      orderNumber: `MD-2026-${String(1000 + seq)}`,
      itemsSummary: isKibble
        ? `데일리 그레인 프리 사료 × ${qty}`
        : `오늘의 부드러운 덴탈 트릿 × ${qty}`,
      itemCount: qty,
      subtotal,
      pointsUsed,
      pointsEarned: status === 'cancelled' ? 0 : pointsEarned,
      discountWon,
      totalAmount,
      status,
      trackingNumber: status === 'shipped' || status === 'delivered' ? `CJ-5820-${1000 + seq}` : '',
      recipientName: '김멍득',
      phone: '010-1234-5678',
      postcode: '12345',
      address: '경기도 남양주시 다산순환로 20',
      addressDetail: '6층 AA-06-019',
      deliveryRequest: '문 앞에 놓아주세요',
      createdAtMs,
      updatedAtMs: createdAtMs,
    };
  });

  const orderItemsMap: Record<string, OrderItemRecord[]> = {};
  orders.forEach((order, idx) => {
    const isKibble = idx % 2 === 0;
    orderItemsMap[order.id] = [
      {
        id: `${order.id}-item-1`,
        uid: DEMO_USER_ID,
        orderId: order.id,
        productId: isKibble ? 1 : 2,
        name: isKibble ? '데일리 그레인 프리 사료' : '오늘의 부드러운 덴탈 트릿',
        option: isKibble ? '연어·고구마 2kg' : '닭가슴살 120g',
        price: isKibble ? 29000 : 8900,
        quantity: order.itemCount,
      },
    ];
  });

  const pointsHistory: PointsHistoryEntry[] = [
    {
      id: 'demo-pt-1',
      uid: DEMO_USER_ID,
      label: '주문 MD-2026-1012 결제 적립',
      amount: 290,
      type: 'order_earn',
      orderId: 'demo-order-12',
      createdAtMs: BASE_TIME,
    },
    {
      id: 'demo-pt-2',
      uid: DEMO_USER_ID,
      label: '주문 MD-2026-1011 포인트 사용',
      amount: -200,
      type: 'order_redeem',
      orderId: 'demo-order-11',
      createdAtMs: BASE_TIME - 6 * DAY_MS,
    },
    {
      id: 'demo-pt-3',
      uid: DEMO_USER_ID,
      label: '주문 MD-2026-1010 결제 적립',
      amount: 145,
      type: 'order_earn',
      orderId: 'demo-order-10',
      createdAtMs: BASE_TIME - 12 * DAY_MS,
    },
    {
      id: 'demo-pt-4',
      uid: DEMO_USER_ID,
      label: '주문 MD-2026-1009 결제 적립',
      amount: 133,
      type: 'order_earn',
      orderId: 'demo-order-9',
      createdAtMs: BASE_TIME - 18 * DAY_MS,
    },
    {
      id: 'demo-pt-5',
      uid: DEMO_USER_ID,
      label: '주문 MD-2026-1008 결제 적립',
      amount: 145,
      type: 'order_earn',
      orderId: 'demo-order-8',
      createdAtMs: BASE_TIME - 24 * DAY_MS,
    },
    {
      id: 'demo-pt-6',
      uid: DEMO_USER_ID,
      label: '회원가입 웰컴 포인트',
      amount: 3000,
      type: 'signup_bonus',
      orderId: '',
      createdAtMs: BASE_TIME - 90 * DAY_MS,
    },
  ];

  return { profile, contact, pointsHistory, orders, orderItemsMap };
}
