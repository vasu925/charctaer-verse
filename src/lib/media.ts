import { getAuthHeaders } from './api';
import { readApiJson } from './apiResponse';

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
const MAX_CLIENT_BYTES = 5 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageIfNeeded(file: File): Promise<string> {
  if (file.type === 'image/gif' || file.size <= 3.5 * 1024 * 1024) {
    return readFileAsDataUrl(file);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/webp', 0.86));
    };
    img.onerror = () => reject(new Error('Could not process the selected image.'));
    img.src = rawDataUrl;
  });
}

export async function uploadCustomImage(file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Please choose a PNG, JPG, WebP, or GIF image.');
  }
  if (file.size > MAX_CLIENT_BYTES && file.type === 'image/gif') {
    throw new Error('GIF images must be under 5 MB.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image is too large. Please pick an image under 12 MB.');
  }

  const dataUrl = await compressImageIfNeeded(file);
  const headers = await getAuthHeaders();
  const res = await fetch('/api/media/upload', {
    method: 'POST',
    headers,
    body: JSON.stringify({ dataUrl }),
  });

  const data = await readApiJson<{ imageUrl?: string; error?: string }>(res);
  if (!data.imageUrl) {
    throw new Error(data.error || 'The upload completed without returning an image URL.');
  }
  return data.imageUrl;
}
