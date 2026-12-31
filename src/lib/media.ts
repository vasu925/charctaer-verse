import {
  getDownloadURL,
  getStorage,
  ref,
  uploadBytesResumable,
  type UploadTaskSnapshot,
} from 'firebase/storage';
import { auth } from './firebase';

const ALLOWED_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);
const MAX_STORAGE_BYTES = 5 * 1024 * 1024;
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onabort = () => reject(new Error('Image processing was cancelled.'));
    reader.readAsDataURL(file);
  });
}

async function prepareImage(file: File): Promise<Blob> {
  // Keep small images and GIF animation intact.
  if (file.type === 'image/gif' || file.size <= 3.5 * 1024 * 1024) {
    return file;
  }

  const dataUrl = await readFileAsDataUrl(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        reject(new Error('The selected file is not a valid image.'));
        return;
      }

      const maxDimension = 1600;
      const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
      const width = Math.max(1, Math.round(img.naturalWidth * scale));
      const height = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const context = canvas.getContext('2d');
      if (!context) {
        reject(new Error('Your browser could not prepare this image. Try a smaller file.'));
        return;
      }

      context.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Your browser could not compress this image.'));
            return;
          }
          resolve(blob);
        },
        'image/webp',
        0.86
      );
    };
    img.onerror = () => reject(new Error('Could not open this image. Try a PNG, JPG, WebP, or GIF file.'));
    img.src = dataUrl;
  });
}

function storageError(error: unknown, fallback: string): Error {
  const code = error && typeof error === 'object' && 'code' in error
    ? String((error as { code: unknown }).code)
    : '';

  if (code === 'storage/unauthorized') {
    return new Error('Firebase Storage denied this upload. Check that the latest storage.rules are published and that you are signed in.');
  }
  if (code === 'storage/quota-exceeded') {
    return new Error('Firebase Storage quota has been reached. Check the project storage and billing limits.');
  }
  if (code === 'storage/canceled') {
    return new Error('The image upload was cancelled. Please try again.');
  }
  if (code === 'storage/retry-limit-exceeded' || code === 'storage/network-request-failed') {
    return new Error('The upload lost its connection. Check your internet and try again.');
  }
  return new Error(fallback);
}

function uploadBlob(blob: Blob, objectPath: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    return Promise.reject(new Error('Your session expired. Please sign in again before uploading an image.'));
  }

  const storage = getStorage(user.app);
  const objectRef = ref(storage, objectPath);
  const task = uploadBytesResumable(objectRef, blob, {
    contentType: blob.type,
    cacheControl: 'public,max-age=31536000,immutable',
  });

  return new Promise((resolve, reject) => {
    task.on(
      'state_changed',
      (_snapshot: UploadTaskSnapshot) => {
        // Firebase resumable uploads automatically retry transient network failures.
      },
      (error) => reject(storageError(error, 'Image upload failed. Please try again.')),
      async () => {
        try {
          resolve(await getDownloadURL(task.snapshot.ref));
        } catch (error) {
          reject(storageError(error, 'Upload completed, but the image URL could not be loaded.'));
        }
      }
    );
  });
}

function extensionFor(blob: Blob): string {
  if (blob.type === 'image/jpeg') return 'jpg';
  if (blob.type === 'image/png') return 'png';
  if (blob.type === 'image/gif') return 'gif';
  return 'webp';
}

export async function uploadImageBlob(blob: Blob, fileName = 'generated-portrait'): Promise<string> {
  if (!blob.type || !ALLOWED_TYPES.has(blob.type)) {
    throw new Error('Generated image has an unsupported format.');
  }
  if (!blob.size || blob.size > MAX_STORAGE_BYTES) {
    throw new Error('Generated image is empty or exceeds the 5 MB limit.');
  }

  const user = auth.currentUser;
  if (!user) throw new Error('Your session expired. Please sign in again before saving this image.');

  const safeName = fileName.replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'generated-portrait';
  const objectPath = `character-media/${user.uid}/${safeName}-${crypto.randomUUID()}.${extensionFor(blob)}`;
  return uploadBlob(blob, objectPath);
}

export async function uploadCustomImage(file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Please choose a PNG, JPG, WebP, or GIF image.');
  }
  if (!file.size) {
    throw new Error('The selected image is empty. Choose another file.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Image is too large. Please pick an image under 12 MB.');
  }
  if (file.type === 'image/gif' && file.size > MAX_STORAGE_BYTES) {
    throw new Error('GIF images must be under 5 MB so their animation can be preserved.');
  }

  if (!auth.currentUser) {
    throw new Error('Please sign in again before uploading an image.');
  }

  const blob = await prepareImage(file);
  if (!blob.size || blob.size > MAX_STORAGE_BYTES) {
    throw new Error('Image is still larger than 5 MB after processing. Choose a smaller image.');
  }

  const user = auth.currentUser;
  if (!user) {
    throw new Error('Your session expired. Please sign in again before uploading an image.');
  }

  const objectPath = `character-media/${user.uid}/${crypto.randomUUID()}.${extensionFor(blob)}`;
  return uploadBlob(blob, objectPath);
}
