import { FormEvent, useCallback, useEffect, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { Check, Heart, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import {
  deleteProductReview,
  fetchProductReviews,
  submitProductReview,
  subscribeProductReviews,
} from '../lib/reviewService';
import { Product, ProductReview, UserProfile } from '../types';

interface ProductDetailProps {
  product: Product;
  isLiked: boolean;
  onToggleLike: (id: number) => void;
  onOrderProduct: (product: Product, quantity: number) => void;
  onAddToCart: (product: Product, quantity: number) => void;
  onBack: () => void;
  authUser: User | null;
  profile: UserProfile | null;
  showToast: (message: string) => void;
  onGoLogin: () => void;
}

function DetailHeroImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#EFECE5] text-[#756F67] p-6 text-center">
        <ShoppingBag className="w-8 h-8 mb-2 opacity-60" />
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
      className="w-full h-full object-cover"
    />
  );
}

function formatReviewDate(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}. ${String(date.getMonth() + 1).padStart(2, '0')}. ${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

export function ProductDetail({
  product,
  isLiked,
  onToggleLike,
  onOrderProduct,
  onAddToCart,
  onBack,
  authUser,
  profile,
  showToast,
  onGoLogin,
}: ProductDetailProps) {
  const [quantity, setQuantity] = useState(1);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewSchemaReady, setReviewSchemaReady] = useState(true);
  const [reviewError, setReviewError] = useState('');
  const [rating, setRating] = useState(5);
  const [newReview, setNewReview] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    setQuantity(1);
  }, [product.id]);

  const loadReviews = useCallback(async () => {
    try {
      setReviewError('');
      const result = await fetchProductReviews(product.id);
      setReviewSchemaReady(result.schemaReady);
      setReviews(result.reviews);
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : '후기를 불러오지 못했습니다.');
    } finally {
      setReviewsLoading(false);
    }
  }, [product.id]);

  useEffect(() => {
    setReviewsLoading(true);
    void loadReviews();
    const unsubscribe = subscribeProductReviews(product.id, () => {
      void loadReviews();
    });
    return () => {
      unsubscribe();
    };
  }, [product.id, loadReviews]);

  const handleSubmitReview = async (event: FormEvent) => {
    event.preventDefault();
    if (!authUser) {
      showToast('로그인 후 후기를 작성할 수 있습니다.');
      return;
    }
    const trimmed = newReview.trim();
    if (!trimmed) {
      showToast('후기 내용을 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    try {
      const displayName =
        profile?.displayName?.trim() ||
        (authUser.user_metadata?.full_name as string | undefined)?.trim() ||
        (authUser.user_metadata?.name as string | undefined)?.trim() ||
        '보호자';

      await submitProductReview({
        productId: product.id,
        userId: authUser.id,
        userName: displayName,
        rating,
        comment: trimmed,
      });
      setNewReview('');
      setRating(5);
      await loadReviews();
      showToast('후기를 등록했습니다.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '후기 등록 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    setDeletingId(reviewId);
    try {
      await deleteProductReview(reviewId);
      setReviews((prev) => prev.filter((item) => item.id !== reviewId));
      showToast('후기를 삭제했습니다.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '후기 삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingId(null);
    }
  };

  const detailContent = product.detailContent?.trim() ?? '';
  const detailImages = product.detailImages ?? [];
  const highlights = product.detailSections?.highlights ?? [];
  const ingredients = product.detailSections?.ingredients ?? [];
  const specRows = product.detailSections?.specRows ?? [];
  const feedingGuideTitle = product.detailSections?.feedingGuideTitle?.trim() || '급여 및 사용 가이드';
  const feedingGuide = product.detailSections?.feedingGuide ?? [];

  const totalPrice = product.price * quantity;
  const averageRating =
    reviews.length > 0
      ? (reviews.reduce((sum, item) => sum + item.rating, 0) / reviews.length).toFixed(1)
      : null;

  const metaParts = [product.category, product.option, product.badge]
    .map((part) => part?.trim())
    .filter(Boolean);

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-16">
      <button
        type="button"
        onClick={onBack}
        className="text-xs text-[#57524C] hover:text-[#1C1B19] mb-8 inline-block cursor-pointer"
      >
        ← 스토어 전체 보기
      </button>

      {/* [섹션 1] 메인 히어로 & 구매 영역 */}
      <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="lg:col-span-7 aspect-[4/3] bg-[#F4F1EA] border border-[#EAE4DB] overflow-hidden">
          <DetailHeroImage src={product.image} alt={product.name} />
        </div>

        <div className="lg:col-span-5 bg-white border border-[#EAE4DB] p-6 sm:p-8 space-y-5">
          <div>
            {metaParts.length > 0 && (
              <p className="text-xs text-[#756F67]">{metaParts.join(' · ')}</p>
            )}
            <h1 className="text-2xl sm:text-3xl font-semibold mt-2 leading-tight text-[#1C1B19]">
              {product.name}
            </h1>
          </div>

          <div className="flex items-baseline gap-2.5 pt-3 border-t border-[#F0ECE6] tabular-nums">
            <strong className="text-2xl font-semibold text-[#1C1B19]">
              {product.price.toLocaleString()}원
            </strong>
            {product.oldPrice && (
              <del className="text-sm text-[#9B948B]">{product.oldPrice.toLocaleString()}원</del>
            )}
          </div>

          {product.description && (
            <p className="text-sm text-[#57524C] leading-relaxed whitespace-pre-line">
              {product.description}
            </p>
          )}

          {/* 수량 선택 */}
          <div className="pt-3 border-t border-[#F0ECE6] flex items-center justify-between gap-4">
            <span className="text-xs font-medium text-[#57524C]">수량</span>
            <div className="flex items-center gap-4">
              <div className="flex items-center border border-[#D4CCC0] bg-white">
                <button
                  type="button"
                  onClick={() => setQuantity((prev) => Math.max(1, prev - 1))}
                  aria-label="수량 감소"
                  className="w-8 h-8 flex items-center justify-center text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-9 text-center text-sm font-medium tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((prev) => Math.min(99, prev + 1))}
                  aria-label="수량 증가"
                  className="w-8 h-8 flex items-center justify-center text-[#1C1B19] hover:bg-[#FAF9F6] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-right tabular-nums min-w-[84px]">
                <p className="text-[11px] text-[#756F67]">합계</p>
                <p className="text-sm font-semibold text-[#1C1B19]">
                  {totalPrice.toLocaleString()}원
                </p>
              </div>
            </div>
          </div>

          <div className="pt-1 flex gap-2.5">
            <button
              type="button"
              onClick={() => onToggleLike(product.id)}
              aria-label="찜하기"
              className="w-12 h-12 border border-[#D4CCC0] flex items-center justify-center hover:bg-[#FAF9F6] shrink-0 cursor-pointer"
            >
              <Heart
                className={`w-4 h-4 ${
                  isLiked ? 'fill-[#9A4329] text-[#9A4329]' : 'text-[#1C1B19]'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => onOrderProduct(product, quantity)}
              className="flex-1 h-12 bg-[#9A4329] text-white text-sm font-medium hover:bg-[#823620] transition-colors cursor-pointer"
            >
              주문
            </button>
            <button
              type="button"
              onClick={() => onAddToCart(product, quantity)}
              className="flex-1 h-12 bg-[#1C1B19] text-white text-sm font-medium hover:bg-[#33312E] transition-colors cursor-pointer"
            >
              장바구니 담기
            </button>
          </div>
        </div>
      </div>

      {/* 상품 상세 설명 글 & 세로로 긴 상세 이미지 */}
      {(detailContent || detailImages.length > 0) && (
        <div className="mt-14 pt-10 border-t border-[#EAE4DB] space-y-8">
          <div className="border-b border-[#EAE4DB] pb-4">
            <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Product Details</p>
            <h2
              className="text-2xl font-medium mt-1 text-[#1C1B19]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              상품 상세 정보
            </h2>
          </div>

          {detailContent && (
            <div className="max-w-3xl mx-auto bg-white border border-[#EAE4DB] p-6 sm:p-8">
              <p className="text-sm sm:text-[15px] text-[#3F3B36] leading-8 whitespace-pre-line">
                {detailContent}
              </p>
            </div>
          )}

          {detailImages.length > 0 && (
            <div className="max-w-3xl mx-auto bg-white border border-[#EAE4DB] overflow-hidden">
              {detailImages.map((imgSrc, index) => (
                <img
                  key={`${imgSrc}-${index}`}
                  src={imgSrc}
                  alt={`${product.name} 상세 이미지 ${index + 1}`}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto block"
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* [섹션 2] 추천 대상 체크리스트 */}
      {highlights.length > 0 && (
        <div className="mt-14 pt-10 border-t border-[#EAE4DB] space-y-6">
          <div className="border-b border-[#EAE4DB] pb-4">
            <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Recommended For</p>
            <h2
              className="text-2xl font-medium mt-1 text-[#1C1B19]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              이런 반려견에게 추천합니다
            </h2>
          </div>

          <ul className="grid sm:grid-cols-2 gap-3.5 max-w-4xl">
            {highlights.map((item, index) => (
              <li
                key={`${item}-${index}`}
                className="bg-white border border-[#EAE4DB] p-4 flex items-start gap-3"
              >
                <span className="w-5 h-5 mt-0.5 bg-[#FDF4F2] border border-[#E7C2B8] text-[#9A4329] flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" />
                </span>
                <span className="text-sm text-[#3F3B36] leading-relaxed">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* [섹션 3] 핵심 원료 카드 */}
      {ingredients.length > 0 && (
        <div className="mt-14 pt-10 border-t border-[#EAE4DB] space-y-6">
          <div className="border-b border-[#EAE4DB] pb-4">
            <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Key Ingredients</p>
            <h2
              className="text-2xl font-medium mt-1 text-[#1C1B19]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              핵심 원료
            </h2>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {ingredients.map((item, index) => (
              <div
                key={`${item.title}-${index}`}
                className="bg-white border border-[#EAE4DB] p-5 space-y-2"
              >
                <p className="text-[11px] font-medium tracking-[0.08em] text-[#9A4329] tabular-nums">
                  {String(index + 1).padStart(2, '0')}
                </p>
                {item.title && (
                  <h3 className="text-base font-semibold text-[#1C1B19]">{item.title}</h3>
                )}
                {item.description && (
                  <p className="text-sm text-[#57524C] leading-relaxed whitespace-pre-line">
                    {item.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* [섹션 4] 제품 정보 표 & 급여·사용 가이드 */}
      {(specRows.length > 0 || feedingGuide.length > 0) && (
        <div className="mt-14 pt-10 border-t border-[#EAE4DB] space-y-6">
          <div className="border-b border-[#EAE4DB] pb-4">
            <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Specification & Guide</p>
            <h2
              className="text-2xl font-medium mt-1 text-[#1C1B19]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              제품 정보 및 가이드
            </h2>
          </div>

          <div
            className={`grid gap-6 ${
              specRows.length > 0 && feedingGuide.length > 0 ? 'lg:grid-cols-12' : ''
            }`}
          >
            {specRows.length > 0 && (
              <div
                className={`bg-white border border-[#EAE4DB] overflow-hidden ${
                  feedingGuide.length > 0 ? 'lg:col-span-7' : ''
                }`}
              >
                <table className="w-full text-sm border-collapse">
                  <tbody className="divide-y divide-[#EAE4DB]">
                    {specRows.map((row, index) => (
                      <tr key={`${row.label}-${index}`}>
                        <th className="w-32 sm:w-40 bg-[#FAF9F6] px-4 py-3 text-left text-xs font-medium text-[#57524C] align-top border-r border-[#EAE4DB]">
                          {row.label}
                        </th>
                        <td className="px-4 py-3 text-sm text-[#1C1B19] leading-relaxed whitespace-pre-line">
                          {row.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {feedingGuide.length > 0 && (
              <div
                className={`bg-white border border-[#EAE4DB] p-5 sm:p-6 space-y-4 ${
                  specRows.length > 0 ? 'lg:col-span-5' : ''
                }`}
              >
                <h3 className="text-sm font-semibold text-[#1C1B19] pb-3 border-b border-[#F0ECE6]">
                  {feedingGuideTitle}
                </h3>
                <ol className="space-y-2.5">
                  {feedingGuide.map((step, index) => (
                    <li key={`${step}-${index}`} className="flex items-start gap-2.5 text-sm text-[#3F3B36] leading-relaxed">
                      <span className="text-xs font-semibold text-[#9A4329] tabular-nums mt-0.5 shrink-0">
                        {index + 1}.
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>
      )}

      {/* [섹션 5] 실시간 구매 후기 (Supabase Realtime) */}
      <div className="mt-14 pt-10 border-t border-[#EAE4DB] space-y-6">
        <div className="border-b border-[#EAE4DB] pb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Customer Reviews</p>
            <h2
              className="text-2xl font-medium mt-1 text-[#1C1B19]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              보호자님들의 생생한 후기{' '}
              <span className="text-lg text-[#9A4329] tabular-nums">({reviews.length})</span>
            </h2>
          </div>
          {averageRating && (
            <p className="text-xs text-[#57524C] tabular-nums">
              평균 평점 <strong className="text-sm text-[#1C1B19]">★ {averageRating}</strong> / 5.0
            </p>
          )}
        </div>

        {!reviewSchemaReady ? (
          <div className="bg-[#FDF4F2] border border-[#E7C2B8] p-5 text-xs text-[#7D2E18] space-y-1">
            <p className="font-semibold">리뷰 테이블이 아직 준비되지 않았습니다.</p>
            <p>
              Supabase SQL Editor에서 <code>product_reviews</code> 테이블 생성 SQL을 실행해 주세요.
            </p>
          </div>
        ) : (
          <div className="space-y-6 max-w-4xl">
            {/* 후기 작성 폼 */}
            {authUser ? (
              <form
                onSubmit={handleSubmitReview}
                className="bg-white border border-[#EAE4DB] p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#1C1B19]">후기 작성하기</span>
                  <div className="flex items-center gap-1" role="radiogroup" aria-label="별점 선택">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star)}
                        aria-label={`${star}점`}
                        aria-pressed={rating === star}
                        className={`text-lg leading-none px-0.5 cursor-pointer transition-colors ${
                          star <= rating ? 'text-[#C88424]' : 'text-[#DDD6CB] hover:text-[#C88424]/60'
                        }`}
                      >
                        ★
                      </button>
                    ))}
                    <span className="ml-1.5 text-xs text-[#57524C] tabular-nums">{rating}점</span>
                  </div>
                </div>

                <textarea
                  rows={3}
                  maxLength={2000}
                  value={newReview}
                  onChange={(e) => setNewReview(e.target.value)}
                  placeholder="실제 급여 또는 사용 경험을 자유롭게 남겨 주세요."
                  className="w-full p-3 border border-[#D4CCC0] bg-[#FAF9F6] text-sm text-[#1C1B19] outline-none focus:border-[#1C1B19] focus:bg-white resize-y"
                />

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-[#756F67] tabular-nums">
                    {newReview.length} / 2,000자
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 h-9 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? '등록 중...' : '후기 등록'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="bg-white border border-[#EAE4DB] p-5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs sm:text-sm text-[#57524C]">
                  로그인한 회원만 상품 후기를 작성할 수 있습니다.
                </p>
                <button
                  type="button"
                  onClick={onGoLogin}
                  className="px-4 h-9 bg-[#1C1B19] text-white text-xs font-medium hover:bg-[#33312E] cursor-pointer whitespace-nowrap"
                >
                  로그인하고 후기 쓰기
                </button>
              </div>
            )}

            {reviewError && (
              <div className="bg-[#FDF4F2] border border-[#E7C2B8] p-4 text-xs text-[#9A4329]">
                {reviewError}
              </div>
            )}

            {/* 후기 목록 */}
            {reviewsLoading ? (
              <p className="text-xs text-[#756F67] py-8 text-center bg-white border border-[#EAE4DB]">
                후기를 불러오는 중입니다...
              </p>
            ) : reviews.length === 0 ? (
              <p className="text-xs sm:text-sm text-[#756F67] py-10 text-center bg-white border border-[#EAE4DB]">
                아직 등록된 후기가 없습니다. 첫 번째 후기를 남겨 주세요.
              </p>
            ) : (
              <ul className="bg-white border border-[#EAE4DB] divide-y divide-[#EAE4DB]">
                {reviews.map((review) => {
                  const canDelete = Boolean(
                    authUser && (authUser.id === review.userId || profile?.role === 'admin'),
                  );
                  return (
                    <li key={review.id} className="p-5 sm:p-6 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-semibold text-[#1C1B19]">
                            {review.userName}
                          </span>
                          <span
                            className="text-xs text-[#C88424] tracking-tight"
                            aria-label={`${review.rating}점`}
                          >
                            {'★'.repeat(review.rating)}
                            <span className="text-[#E5DFD5]">
                              {'★'.repeat(Math.max(0, 5 - review.rating))}
                            </span>
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-[11px] text-[#756F67] tabular-nums">
                            {formatReviewDate(review.createdAtMs)}
                          </span>
                          {canDelete && (
                            <button
                              type="button"
                              disabled={deletingId === review.id}
                              onClick={() => void handleDeleteReview(review.id)}
                              className="inline-flex items-center gap-1 text-[11px] text-[#756F67] hover:text-[#9A4329] disabled:opacity-40 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              {deletingId === review.id ? '삭제 중' : '삭제'}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-sm text-[#3F3B36] leading-relaxed whitespace-pre-line">
                        {review.comment}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
