import { ProductReview } from '../types';
import { supabase } from './supabase';

function isMissingReviewsSchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'MISSING_ENV' ||
    msg.includes('product_reviews') && msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function toMs(isoString: string | null | undefined): number {
  if (!isoString) return Date.now();
  const parsed = Date.parse(isoString);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

function mapReviewRow(row: Record<string, unknown>): ProductReview {
  return {
    id: String(row.id),
    productId: Number(row.product_id),
    userId: String(row.user_id ?? ''),
    userName: String(row.user_name ?? '보호자'),
    rating: Math.min(5, Math.max(1, Number(row.rating ?? 5))),
    comment: String(row.comment ?? ''),
    createdAtMs: toMs(row.created_at as string | null | undefined),
  };
}

export async function fetchProductReviews(
  productId: number,
): Promise<{ schemaReady: boolean; reviews: ProductReview[] }> {
  const { data, error } = await supabase
    .from('product_reviews')
    .select('id, product_id, user_id, user_name, rating, comment, created_at')
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    if (isMissingReviewsSchemaError(error)) {
      return { schemaReady: false, reviews: [] };
    }
    throw new Error(error.message || '리뷰를 불러오지 못했습니다.');
  }

  return {
    schemaReady: true,
    reviews: (data || []).map((row) => mapReviewRow(row as Record<string, unknown>)),
  };
}

export async function submitProductReview(params: {
  productId: number;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
}): Promise<ProductReview> {
  const cleanComment = params.comment.trim().slice(0, 2000);
  if (!cleanComment) {
    throw new Error('후기 내용을 입력해 주세요.');
  }
  const cleanName = (params.userName.trim() || '보호자').slice(0, 40);
  const safeRating = Math.min(5, Math.max(1, Math.round(Number(params.rating))));

  const { data, error } = await supabase
    .from('product_reviews')
    .insert({
      product_id: params.productId,
      user_id: params.userId,
      user_name: cleanName,
      rating: safeRating,
      comment: cleanComment,
    })
    .select('id, product_id, user_id, user_name, rating, comment, created_at')
    .single();

  if (error) {
    if (isMissingReviewsSchemaError(error)) {
      throw new Error('Supabase SQL Editor에서 product_reviews 테이블 생성 SQL을 먼저 실행해 주세요.');
    }
    throw new Error(error.message || '리뷰 등록에 실패했습니다.');
  }

  return mapReviewRow(data as Record<string, unknown>);
}

export async function deleteProductReview(reviewId: string): Promise<void> {
  const { error } = await supabase.from('product_reviews').delete().eq('id', reviewId);
  if (error) {
    throw new Error(error.message || '리뷰 삭제에 실패했습니다.');
  }
}

export function subscribeProductReviews(
  productId: number,
  onChange: () => void,
): () => void {
  if (typeof supabase.channel !== 'function') {
    return () => {};
  }

  const channel = supabase
    .channel(`product-reviews-${productId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'product_reviews',
        filter: `product_id=eq.${productId}`,
      },
      () => {
        onChange();
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
