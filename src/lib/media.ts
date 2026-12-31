import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import { auth } from './firebase';

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
const MAX_CLIENT_BYTES = 5 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected image file.'));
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

export async function uploadImageBlob(blob: Blob, fileName = 'generated-portrait'): Promise<string> {
  if (!blob.type || !ALLOWED_TYPES.has(blob.type)) {
    throw new Error('Generated image has an unsupported format.');
  }
  if (!blob.size || blob.size > MAX_CLIENT_BYTES) {
    throw new Error('Generated image is empty or exceeds the 5 MB limit.');
  }

  const user = auth.currentUser;
  if (!user) throw new Error('Your session expired. Please sign in again before saving this image.');

  const extension = blob.type === 'image/jpeg' ? 'jpg'
    : blob.type === 'image/png' ? 'png'
    : blob.type === 'image/gif' ? 'gif'
    : 'webp';
  const safeName = fileName.replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'generated-portrait';
  const objectPath = `character-media/${user.uid}/${safeName}-${crypto.randomUUID()}.${extension}`;
  const storage = getStorage(user.app);
  const objectRef = ref(storage, objectPath);

  try {
    await uploadBytes(objectRef, blob, {
      contentType: blob.type,
      cacheControl: 'public,max-age=31536000,immutable',
    });
    return await getDownloadURL(objectRef);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
    if (code === 'storage/unauthorized') {
      throw new Error('Firebase Storage rules are blocking uploads. Publish the storage.rules file, then try again.');
    }
    if (code === 'storage/quota-exceeded') {
      throw new Error('Firebase Storage quota has been reached.');
    }
    throw new Error('Could not save the generated portrait to Firebase Storage.');
  }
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

  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in again before uploading an image.');

  const dataUrl = await compressImageIfNeeded(file);
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error('Could not prepare the selected image.');
  const blob = await response.blob();
  if (blob.size > MAX_CLIENT_BYTES) {
    throw new Error('Image is too large after processing. Please choose a smaller image.');
  }

  const extension = blob.type === 'image/jpeg' ? 'jpg'
    : blob.type === 'image/png' ? 'png'
    : blob.type === 'image/gif' ? 'gif'
    : 'webp';
  const objectPath = `character-media/${user.uid}/${crypto.randomUUID()}.${extension}`;
  const storage = getStorage(user.app);
  const objectRef = ref(storage, objectPath);

  try {
    await uploadBytes(objectRef, blob, {
      contentType: blob.type || 'image/webp',
      cacheControl: 'public,max-age=31536000,immutable',
    });
    return await getDownloadURL(objectRef);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
    if (code === 'storage/unauthorized') {
      throw new Error('Firebase Storage rules are blocking uploads. Publish the storage.rules file, then try again.');
    }
    if (code === 'storage/quota-exceeded') {
      throw new Error('Firebase Storage quota has been reached.');
    }
    throw new Error('Image upload failed. Check Firebase Storage setup and try again.');
  }
}
