export type MembershipTier = 'pooch_club' | 'gold_dog' | 'vip';

export interface UserProfile {
  uid: string;
  displayName: string;
  username?: string;
  tier: MembershipTier;
  points: number;
  totalSpent: number;
  welcomeBonusClaimed: boolean;
  role: 'member' | 'admin';
  isWithdrawn?: boolean;
  age14ConfirmedAt?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UserPrivateContact {
  uid: string;
  email: string;
  phone: string;
  postcode: string;
  address: string;
  addressDetail: string;
  updatedAtMs: number;
}

export type PointsHistoryType = 'signup_bonus' | 'order_redeem' | 'order_earn' | 'admin_adjust' | 'order_refund' | 'withdrawal_forfeit';

export interface PointsHistoryEntry {
  id: string;
  uid: string;
  label: string;
  amount: number;
  type: PointsHistoryType;
  orderId: string;
  createdAtMs: number;
}


export type OrderStatus =
  | 'pending_payment'
  | 'payment_failed'
  | 'confirmed'
  | 'preparing'
  | 'cancel_requested'
  | 'shipped'
  | 'delivered'
  | 'return_requested'
  | 'cancelled';

export type PaymentProvider = 'legacy' | 'toss' | 'points_only';

export interface OrderRecord {
  id: string;
  uid: string;
  orderNumber: string;
  itemsSummary: string;
  itemCount: number;
  subtotal: number;
  pointsUsed: number;
  pointsEarned: number;
  discountWon: number;
  totalAmount: number;
  refundedAmount?: number;
  status: OrderStatus;
  requestReason?: string;
  requestedAtMs?: number;
  expiresAtMs?: number;
  paymentProvider?: PaymentProvider;
  paymentKey?: string;
  paymentMethod?: string;
  paidAtMs?: number;
  recipientName: string;
  phone: string;
  postcode: string;
  address: string;
  addressDetail: string;
  deliveryRequest: string;
  trackingNumber?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface OrderReceipt {
  orderNumber: string;
  pointsEarned: number;
  totalAmount: number;
  paymentMethod?: string;
  alreadyConfirmed?: boolean;
}

export interface PendingOrderResult {
  requiresPayment: boolean;
  orderId: string;
  orderNumber: string;
  orderName: string;
  amount: number;
  totalAmount: number;
  pointsUsed: number;
  pointsEarned: number;
}

export interface OrderItemRecord {
  id: string;
  uid: string;
  orderId: string;
  productId: number;
  name: string;
  option: string;
  price: number;
  quantity: number;
}

export type ProductCategory = '사료' | '간식' | '위생' | '놀이' | '의류';

export interface ProductDetailIngredient {
  title: string;
  description: string;
}

export interface ProductDetailSpecRow {
  label: string;
  value: string;
}

export interface ProductDetailSections {
  highlights?: string[];
  ingredients?: ProductDetailIngredient[];
  specRows?: ProductDetailSpecRow[];
  feedingGuideTitle?: string;
  feedingGuide?: string[];
}

export interface ProductReview {
  id: string;
  productId: number;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
  createdAtMs: number;
}

export interface Product {
  id: number;
  category: ProductCategory;
  name: string;
  option: string;
  price: number;
  oldPrice?: number;
  rating: number;
  reviews: number;
  badge: string;
  description: string;
  image: string;
  detailContent?: string;
  detailImages?: string[];
  detailSections?: ProductDetailSections;
}
//메뉴추가
export interface Category {
  name: ProductCategory;
  sub: string;
  image: string;
}

export interface CartItem extends Product {
  quantity: number;
}

export interface ShippingForm {
  recipientName: string;
  phone: string;
  postcode: string;
  address: string;
  addressDetail: string;
  request: string;
}

export interface ManagedProduct extends Product {
  isActive: boolean;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface AdminMemberRecord {
  uid: string;
  displayName: string;
  username?: string;
  email: string;
  phone: string;
  tier: MembershipTier;
  points: number;
  totalSpent: number;
  role: 'member' | 'admin';
  createdAtMs: number;
  updatedAtMs: number;
}

export type NoticeCategory = '공지' | '배송' | '혜택' | '안내';

export interface NoticeRecord {
  id: number;
  category: NoticeCategory;
  pinned: boolean;
  title: string;
  content: string;
  views: number;
  date: string;
  createdAtMs: number;
}

export type QnaCategory = '배송' | '주문/결제' | '회원/포인트' | '교환/반품';

export interface QnaRecord {
  id: number;
  category: QnaCategory;
  title: string;
  author: string;
  status: 'answered' | 'pending';
  question: string;
  answer: string;
  date: string;
  createdAtMs: number;
}
