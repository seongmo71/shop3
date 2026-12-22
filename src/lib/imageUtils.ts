const MAX_MAIN_EDGE_PX = 1200;
const MAX_DETAIL_WIDTH_PX = 1200;
const MAX_CANVAS_HEIGHT_PX = 8000;
const WEBP_QUALITY = 0.82;

function toWebpFileName(originalName: string): string {
  const withoutExt = originalName.replace(/\.[^.]+$/, '').trim() || 'image';
  return `${withoutExt}.webp`;
}

async function decodeImage(
  file: File,
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      cleanup: () => bitmap.close(),
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('이미지를 읽지 못했습니다.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

export async function compressImageForUpload(
  file: File,
  mode: 'main' | 'detail',
): Promise<File> {
  const mimeType = file.type.toLowerCase();
  if (mimeType === 'image/gif' || typeof document === 'undefined') {
    return file;
  }
  if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mimeType)) {
    return file;
  }

  let decoded: Awaited<ReturnType<typeof decodeImage>> | null = null;
  try {
    decoded = await decodeImage(file);
    const { width: srcW, height: srcH } = decoded;
    if (srcW <= 0 || srcH <= 0) return file;

    let scale = 1;
    if (mode === 'main') {
      const maxEdge = Math.max(srcW, srcH);
      if (maxEdge > MAX_MAIN_EDGE_PX) {
        scale = MAX_MAIN_EDGE_PX / maxEdge;
      }
    } else {
      if (srcW > MAX_DETAIL_WIDTH_PX) {
        scale = Math.min(scale, MAX_DETAIL_WIDTH_PX / srcW);
      }
      if (srcH * scale > MAX_CANVAS_HEIGHT_PX) {
        scale = MAX_CANVAS_HEIGHT_PX / srcH;
      }
    }

    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    // Skip re-encoding if already small WebP with no resize needed
    if (mimeType === 'image/webp' && scale === 1 && file.size <= 350 * 1024) {
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    decoded.draw(ctx, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/webp', WEBP_QUALITY);
    });

    if (!blob || blob.type !== 'image/webp') {
      return file;
    }

    // Keep original only when it is already WebP and smaller than re-encoded blob
    if (mimeType === 'image/webp' && blob.size >= file.size) {
      return file;
    }

    if (blob.size >= file.size && scale === 1) {
      return file;
    }

    return new File([blob], toWebpFileName(file.name), {
      type: 'image/webp',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    decoded?.cleanup();
  }
}
