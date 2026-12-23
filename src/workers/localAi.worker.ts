import {
  env,
  InterruptableStoppingCriteria,
  pipeline,
  TextStreamer,
  type TextGenerationPipeline,
} from '@huggingface/transformers';

const DEFAULT_MODEL_ID = 'onnx-community/Qwen2.5-1.5B-Instruct';

env.allowLocalModels = false;
env.useBrowserCache = true;

// Keep WASM single-threaded when falling back from WebGPU so COOP/COEP headers
// are not required (which keeps Google Sign-In popups working cleanly).
try {
  const onnxBackends = env.backends as unknown as {
    onnx?: { wasm?: { numThreads?: number } };
  };
  if (onnxBackends?.onnx?.wasm) {
    onnxBackends.onnx.wasm.numThreads = 1;
  }
} catch {
  // Ignore if runtime exposes read-only backend settings
}

type WorkerRequest =
  | { type: 'load'; modelId?: string }
  | {
      type: 'generate';
      requestId: string;
      modelId?: string;
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      maxNewTokens?: number;
      temperature?: number;
    }
  | { type: 'abort' };

type WorkerResponse =
  | { type: 'progress'; progress: number; status: string; file?: string }
  | { type: 'ready'; modelId: string; backend: 'webgpu' | 'wasm' }
  | { type: 'token'; requestId: string; text: string }
  | { type: 'done'; requestId: string; reply: string; backend: 'webgpu' | 'wasm' }
  | { type: 'error'; requestId?: string; error: string };

interface ProgressInfo {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

let activeGenerator: TextGenerationPipeline | null = null;
let loadedModelId: string | null = null;
let activeBackend: 'webgpu' | 'wasm' = 'wasm';
let loadPromise: Promise<TextGenerationPipeline> | null = null;
let stoppingCriteria = new InterruptableStoppingCriteria();
let activeRequestId: string | null = null;

function post(msg: WorkerResponse) {
  self.postMessage(msg);
}

async function detectWebGpu(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

function createProgressAggregator() {
  const files = new Map<string, { loaded: number; total: number }>();

  return (info: ProgressInfo) => {
    const status = info.status || 'loading';
    if (info.file && typeof info.total === 'number' && info.total > 0) {
      files.set(info.file, {
        loaded: Math.min(info.loaded ?? 0, info.total),
        total: info.total,
      });
      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of files.values()) {
        sumLoaded += entry.loaded;
        sumTotal += entry.total;
      }
      const overall = sumTotal > 0 ? Math.round((sumLoaded / sumTotal) * 100) : 0;
      post({
        type: 'progress',
        progress: Math.max(0, Math.min(99, overall)),
        status: status === 'ready' ? 'Initializing model...' : 'Downloading model...',
        file: info.file,
      });
      return;
    }

    if (typeof info.progress === 'number') {
      post({
        type: 'progress',
        progress: Math.max(0, Math.min(99, Math.round(info.progress))),
        status: status === 'initiate' ? 'Preparing download...' : 'Downloading model...',
        file: info.file,
      });
    } else if (status === 'ready') {
      post({ type: 'progress', progress: 99, status: 'Initializing model...' });
    }
  };
}

async function ensureModelLoaded(modelId: string): Promise<TextGenerationPipeline> {
  if (activeGenerator && loadedModelId === modelId) {
    return activeGenerator;
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    const progressCallback = createProgressAggregator();
    const hasWebGpu = await detectWebGpu();

    if (hasWebGpu) {
      try {
        post({ type: 'progress', progress: 2, status: 'Connecting WebGPU...' });
        const gpuPipeline = await pipeline('text-generation', modelId, {
          device: 'webgpu',
          dtype: 'q4f16',
          progress_callback: progressCallback,
        });
        activeGenerator = gpuPipeline;
        loadedModelId = modelId;
        activeBackend = 'webgpu';
        post({ type: 'ready', modelId, backend: 'webgpu' });
        return gpuPipeline;
      } catch {
        // Fall back smoothly to WASM CPU execution if WebGPU shader init fails
        post({ type: 'progress', progress: 4, status: 'Falling back to CPU mode...' });
      }
    }

    post({ type: 'progress', progress: 5, status: 'Loading on-device model...' });
    const wasmPipeline = await pipeline('text-generation', modelId, {
      device: 'wasm',
      dtype: 'q4',
      progress_callback: progressCallback,
    });
    activeGenerator = wasmPipeline;
    loadedModelId = modelId;
    activeBackend = 'wasm';
    post({ type: 'ready', modelId, backend: 'wasm' });
    return wasmPipeline;
  })();

  try {
    return await loadPromise;
  } finally {
    loadPromise = null;
  }
}

function cleanReplyText(raw: string): string {
  return raw
    .replace(/<\|im_end\|>/g, '')
    .replace(/<\|endoftext\|>/g, '')
    .replace(/<\|im_start\|>(assistant|user|system)?/g, '')
    .trim();
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const data = event.data;

  if (data.type === 'abort') {
    stoppingCriteria.interrupt();
    return;
  }

  if (data.type === 'load') {
    const modelId = data.modelId || DEFAULT_MODEL_ID;
    try {
      await ensureModelLoaded(modelId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load on-device AI model.';
      post({ type: 'error', error: msg });
    }
    return;
  }

  if (data.type === 'generate') {
    const { requestId, messages } = data;
    const modelId = data.modelId || DEFAULT_MODEL_ID;
    activeRequestId = requestId;
    stoppingCriteria = new InterruptableStoppingCriteria();

    try {
      const generator = await ensureModelLoaded(modelId);
      if (activeRequestId !== requestId) return;

      let streamedText = '';
      const streamer = new TextStreamer(generator.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (chunk: string) => {
          if (activeRequestId !== requestId || !chunk) return;
          const sanitized = chunk
            .replace(/<\|im_end\|>/g, '')
            .replace(/<\|endoftext\|>/g, '');
          if (!sanitized) return;
          streamedText += sanitized;
          post({
            type: 'token',
            requestId,
            text: sanitized,
          });
        },
      });

      const prompt = generator.tokenizer.apply_chat_template(messages, {
        tokenize: false,
        add_generation_prompt: true,
      }) as string;

      const output = await generator(prompt, {
        max_new_tokens: Math.min(Math.max(data.maxNewTokens ?? 140, 32), 260),
        temperature: data.temperature ?? 0.72,
        top_p: 0.85,
        do_sample: true,
        repetition_penalty: 1.12,
        return_full_text: false,
        streamer,
        stopping_criteria: stoppingCriteria,
      });

      let finalText = streamedText;
      if (!finalText.trim() && Array.isArray(output) && output[0]) {
        const candidate = (output[0] as { generated_text?: unknown }).generated_text;
        if (typeof candidate === 'string') {
          finalText = candidate;
        }
      }

      post({
        type: 'done',
        requestId,
        reply: cleanReplyText(finalText),
        backend: activeBackend,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'On-device generation failed.';
      post({ type: 'error', requestId, error: msg });
    } finally {
      if (activeRequestId === requestId) {
        activeRequestId = null;
      }
    }
  }
};
