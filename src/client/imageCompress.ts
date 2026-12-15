import { getAdminToken, getAuthToken } from './api.js';

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen seleccionada.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('No se pudo comprimir la imagen.'));
        else resolve(blob);
      },
      type,
      quality
    );
  });
}

export async function compressImageToWebp(
  file: File,
  opts?: { maxWidth?: number; maxHeight?: number; squareCrop?: boolean; quality?: number }
): Promise<Blob> {
  const img = await loadImage(file);
  let targetW = opts?.maxWidth ?? 640;
  let targetH = opts?.maxHeight ?? 640;
  const squareCrop = opts?.squareCrop ?? true;

  const attemptEncode = async (maxW: number, maxH: number, quality: number): Promise<Blob> => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Navegador sin soporte de canvas.');

    if (squareCrop) {
      const size = Math.min(maxW, maxH);
      canvas.width = size;
      canvas.height = size;
      const side = Math.min(img.width, img.height);
      const sx = Math.max(0, (img.width - side) / 2);
      const sy = Math.max(0, (img.height - side) / 2);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    } else {
      const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
      canvas.width = Math.max(1, Math.round(img.width * ratio));
      canvas.height = Math.max(1, Math.round(img.height * ratio));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }

    const webp = await canvasToBlob(canvas, 'image/webp', quality);
    if (webp.type === 'image/webp') return webp;
    return canvasToBlob(canvas, 'image/jpeg', quality);
  };

  let blob = await attemptEncode(targetW, targetH, opts?.quality ?? 0.78);
  if (blob.size > 80_000) {
    blob = await attemptEncode(Math.round(targetW * 0.78), Math.round(targetH * 0.78), 0.62);
  }
  if (blob.size > 88_000) {
    blob = await attemptEncode(420, 420, 0.5);
  }
  return blob;
}

export async function uploadCompressedImage(
  file: File,
  role: 'owner' | 'admin',
  opts?: { maxWidth?: number; maxHeight?: number; squareCrop?: boolean }
): Promise<{ url: string; key: string; sizeBytes: number }> {
  const blob = await compressImageToWebp(file, opts);
  const token = role === 'admin' ? getAdminToken() : getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': blob.type || 'image/webp'
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch('/api/panel/media/upload', {
    method: 'POST',
    headers,
    body: blob
  });
  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    key?: string;
    sizeBytes?: number;
    error?: string;
  };
  if (!res.ok || !data.url || !data.key) {
    throw new Error(data.error || 'No se pudo subir la imagen.');
  }
  return {
    url: data.url,
    key: data.key,
    sizeBytes: Number(data.sizeBytes || blob.size)
  };
}
