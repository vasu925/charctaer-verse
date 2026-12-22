import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PORTRAITS_DIR } from '../config';

const ALLOWED_PORTRAIT_FILE = /^[a-f0-9-]+\.(png|jpg|jpeg|webp|gif)$/i;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB max per uploaded image
const MAX_STORED_FILES = 2_500;
const MAX_STORAGE_BYTES = 500 * 1024 * 1024; // 500 MB soft cap

fs.mkdirSync(PORTRAITS_DIR, { recursive: true });

let storageStatsCache: { files: number; bytes: number; checkedAt: number } = {
  files: 0,
  bytes: 0,
  checkedAt: 0,
};

async function hasStorageCapacity(incomingBytes: number): Promise<boolean> {
  const now = Date.now();
  if (now - storageStatsCache.checkedAt > 60_000) {
    try {
      const entries = await fs.promises.readdir(PORTRAITS_DIR);
      let totalBytes = 0;
      let count = 0;
      for (const name of entries) {
        if (!ALLOWED_PORTRAIT_FILE.test(name)) continue;
        const stat = await fs.promises.stat(path.join(PORTRAITS_DIR, name)).catch(() => null);
        if (stat?.isFile()) {
          count += 1;
          totalBytes += stat.size;
        }
      }
      storageStatsCache = { files: count, bytes: totalBytes, checkedAt: now };
    } catch {
      return true;
    }
  }
  return (
    storageStatsCache.files + 1 <= MAX_STORED_FILES &&
    storageStatsCache.bytes + incomingBytes <= MAX_STORAGE_BYTES
  );
}

export async function resolvePortraitPath(
  filename: string
): Promise<{ path?: string; error?: string; status?: number }> {
  if (!ALLOWED_PORTRAIT_FILE.test(filename)) {
    return { status: 400, error: 'Invalid image filename.' };
  }
  const resolved = path.resolve(PORTRAITS_DIR, filename);
  if (!resolved.startsWith(PORTRAITS_DIR + path.sep)) {
    return { status: 403, error: 'Forbidden path.' };
  }
  try {
    await fs.promises.access(resolved, fs.constants.R_OK);
    return { path: resolved };
  } catch {
    return { status: 404, error: 'Image not found.' };
  }
}

function detectImageExtension(buffer: Buffer): 'png' | 'jpg' | 'webp' | 'gif' | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // GIF: GIF87a or GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return 'gif';
  }
  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'webp';
  }
  return null;
}

export async function savePortraitImage(base64Data: string, mimeType: string): Promise<string> {
  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg')
    ? 'jpg'
    : mimeType.includes('webp')
      ? 'webp'
      : mimeType.includes('gif')
        ? 'gif'
        : 'png';
  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(PORTRAITS_DIR, filename);

  if (!targetPath.startsWith(PORTRAITS_DIR + path.sep)) {
    throw new Error('Could not save generated portrait.');
  }

  const buffer = Buffer.from(base64Data, 'base64');
  if (!(await hasStorageCapacity(buffer.length))) {
    throw new Error('Media storage is full right now. Please try again later.');
  }
  await fs.promises.writeFile(targetPath, buffer);
  storageStatsCache.files += 1;
  storageStatsCache.bytes += buffer.length;
  return `/api/portraits/${filename}`;
}

export async function saveUploadedImage(
  rawDataUrl: string
): Promise<{ imageUrl?: string; error?: string; status?: number }> {
  if (typeof rawDataUrl !== 'string' || !rawDataUrl.trim()) {
    return { status: 400, error: 'Image data is required.' };
  }

  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(rawDataUrl.trim());
  if (!match) {
    return {
      status: 400,
      error: 'Unsupported image format. Please upload a PNG, JPG, WebP, or GIF image.',
    };
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) {
    return { status: 400, error: 'Uploaded image is empty.' };
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    return { status: 413, error: 'Image is too large. Please upload an image under 5 MB.' };
  }

  const detectedExt = detectImageExtension(buffer);
  if (!detectedExt) {
    return {
      status: 400,
      error: 'The file content does not match a valid PNG, JPG, WebP, or GIF image.',
    };
  }

  const filename = `${crypto.randomUUID()}.${detectedExt}`;
  const targetPath = path.resolve(PORTRAITS_DIR, filename);
  if (!targetPath.startsWith(PORTRAITS_DIR + path.sep)) {
    return { status: 500, error: 'Could not store uploaded image.' };
  }

  if (!(await hasStorageCapacity(buffer.length))) {
    return { status: 507, error: 'Media storage is temporarily full. Please try again later.' };
  }

  await fs.promises.writeFile(targetPath, buffer);
  storageStatsCache.files += 1;
  storageStatsCache.bytes += buffer.length;
  return { imageUrl: `/api/portraits/${filename}` };
}
