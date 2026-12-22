import { getAuthHeaders } from './api';

let currentAudio: HTMLAudioElement | null = null;
let currentObjectUrl: string | null = null;

export function stopSpeaking(): void {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function speakWithBrowserFallback(
  text: string,
  onEnd?: () => void
): Promise<'browser'> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd?.();
      resolve('browser');
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    utterance.pitch = 1.0;
    utterance.onend = () => {
      onEnd?.();
      resolve('browser');
    };
    utterance.onerror = () => {
      onEnd?.();
      resolve('browser');
    };
    window.speechSynthesis.speak(utterance);
  });
}

export async function speakCharacterText(
  text: string,
  voiceName: string,
  voiceStyle: string,
  onStart?: () => void,
  onEnd?: () => void
): Promise<'ai' | 'browser'> {
  stopSpeaking();
  const cleanText = text.replace(/\*[^*]*\*/g, '').trim();
  if (!cleanText) {
    onEnd?.();
    return 'browser';
  }

  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: cleanText, voiceName, voiceStyle }),
    });

    if (!res.ok) {
      throw new Error(`TTS HTTP ${res.status}`);
    }

    const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
    if (!data.audioBase64) {
      throw new Error('Missing audio payload');
    }

    const binary = atob(data.audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
    const objectUrl = URL.createObjectURL(blob);
    currentObjectUrl = objectUrl;

    const audio = new Audio(objectUrl);
    currentAudio = audio;

    onStart?.();
    await new Promise<void>((resolve, reject) => {
      audio.onended = () => {
        stopSpeaking();
        onEnd?.();
        resolve();
      };
      audio.onerror = () => {
        stopSpeaking();
        reject(new Error('Audio playback failed'));
      };
      audio.play().catch(reject);
    });
    return 'ai';
  } catch {
    onStart?.();
    return speakWithBrowserFallback(cleanText, onEnd);
  }
}

export async function transcribeAudioBlob(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const audioBase64 = btoa(binary);

  const headers = await getAuthHeaders();
  const res = await fetch('/api/voice/transcribe', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      audioBase64,
      mimeType: blob.type || 'audio/webm',
    }),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Could not transcribe recording.');
  }

  const data = (await res.json()) as { text?: string };
  return data.text?.trim() || '';
}
