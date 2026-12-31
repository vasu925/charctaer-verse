import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import {
  ALLOWED_VOICES,
  IS_PROD,
  MAX_CHAT_TURNS,
  MAX_TEXT_LENGTH,
  PORT,
  getAllowedAppHost,
  getModel1Key,
} from './server/config';
import {
  optionalFirebaseAuth,
  requireFirebaseAuth,
} from './server/middleware/firebaseAuth';
import {
  createConcurrencyGuard,
  createRateLimiter,
  originGuard,
  securityHeaders,
} from './server/middleware/security';
import {
  CharacterPayload,
  ChatGenerationOptions,
  ChatMessagePayload,
  MemoryPayload,
  buildCharacterSystemInstruction,
  extractApiError,
  geminiAudioClient,
  geminiClient,
  generateGeminiReply,
  getProviderSummary,
  streamGeminiReply,
  resolveGenerationParams,
  runCustomPoolChat,
  runCustomPoolStream,
  runModel2Chat,
  runModel2Stream,
  stripSpeakerPrefix,
} from './server/services/aiRouter';
import {
  resolvePortraitPath,
  saveUploadedImage,
} from './server/services/storage';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(securityHeaders(IS_PROD));
app.use('/api', originGuard(getAllowedAppHost()));

const defaultJsonParser = express.json({ limit: '128kb' });
const largeJsonParser = express.json({ limit: '8mb' });

const apiReadLimiter = createRateLimiter({
  keyPrefix: 'read',
  windowMs: 60_000,
  max: 180,
});
const chatLimiter = createRateLimiter({
  keyPrefix: 'chat',
  windowMs: 60_000,
  max: 40,
  guestMax: 12,
  message: 'Too many messages sent quickly. Please pause a few seconds and try again.',
});
const mediaUploadLimiter = createRateLimiter({
  keyPrefix: 'upload',
  windowMs: 60_000,
  max: 25,
  message: 'Upload limit reached for now. Please wait a minute before uploading more images.',
});
const imageGenLimiter = createRateLimiter({
  keyPrefix: 'imggen',
  windowMs: 60_000,
  max: 15,
  message: 'Portrait generation limit reached. Please wait a minute and try again.',
});
const voiceLimiter = createRateLimiter({
  keyPrefix: 'voice',
  windowMs: 60_000,
  max: 30,
  guestMax: 10,
  message: 'Voice request limit reached. Please wait a moment and try again.',
});
const memoryLimiter = createRateLimiter({
  keyPrefix: 'memory',
  windowMs: 60_000,
  max: 45,
});

const aiConcurrencyGuard = createConcurrencyGuard({ maxGlobal: 60, maxPerIp: 4 });
const heavyMediaConcurrencyGuard = createConcurrencyGuard({ maxGlobal: 24, maxPerIp: 3 });

const MAX_AUDIO_BASE64_LENGTH = 6 * 1024 * 1024;

function writeSse(res: Response, payload: Record<string, unknown>): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function endSse(res: Response): void {
  if (!res.writableEnded && !res.destroyed) {
    res.end();
  }
}

// Service health & configured inference backends (boolean/count flags only, zero secrets)
app.get('/api/health', apiReadLimiter, (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    services: {
      authAndData: 'firebase',
      mediaStorage: 'firebase-storage',
      inferenceRouter: 'active',
    },
    providers: getProviderSummary(),
  });
});

// Dedicated Media Storage routes
app.get('/api/portraits/:filename', apiReadLimiter, async (req: Request, res: Response) => {
  const result = await resolvePortraitPath(String(req.params.filename || ''));
  if (!result.path) {
    res.status(result.status || 400).json({ error: result.error });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
  res.sendFile(result.path);
});

app.post(
  '/api/media/upload',
  requireFirebaseAuth,
  mediaUploadLimiter,
  heavyMediaConcurrencyGuard,
  largeJsonParser,
  async (req: Request, res: Response) => {
    const body = req.body as { dataUrl?: unknown };
    const result = await saveUploadedImage(typeof body?.dataUrl === 'string' ? body.dataUrl : '');
    if (!result.imageUrl) {
      res.status(result.status || 400).json({ error: result.error || 'Upload failed.' });
      return;
    }
    res.json({ imageUrl: result.imageUrl });
  }
);

// AI inference endpoint for cloud and local model providers
app.post(
  '/api/chat',
  optionalFirebaseAuth,
  chatLimiter,
  aiConcurrencyGuard,
  defaultJsonParser,
  async (req: Request, res: Response) => {
    const body = req.body as {
      character?: CharacterPayload;
      messages?: ChatMessagePayload[];
      memories?: MemoryPayload[];
      engine?: 'auto' | 'gemini' | 'grok' | 'custom';
      stream?: boolean;
      chatSettings?: ChatGenerationOptions;
    };

    if (!body?.character?.name || typeof body.character.name !== 'string') {
      res.status(400).json({ error: 'Character profile is required.' });
      return;
    }

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const messages: ChatMessagePayload[] = rawMessages
      .slice(-MAX_CHAT_TURNS)
      .filter(
        (m): m is ChatMessagePayload =>
          (m?.role === 'user' || m?.role === 'assistant') &&
          typeof m?.content === 'string' &&
          m.content.trim().length > 0
      )
      .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_TEXT_LENGTH) }));

    if (messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    const memories: MemoryPayload[] = Array.isArray(body.memories)
      ? body.memories
          .filter((m) => typeof m?.fact === 'string' && m.fact.trim().length > 0)
          .slice(0, 30)
          .map((m) => ({ fact: m.fact.trim().slice(0, 300), category: m.category }))
      : [];

    const chatSettings: ChatGenerationOptions = {
      creativity:
        body.chatSettings?.creativity === 'grounded' || body.chatSettings?.creativity === 'expressive'
          ? body.chatSettings.creativity
          : 'balanced',
      replyLength:
        body.chatSettings?.replyLength === 'short' || body.chatSettings?.replyLength === 'detailed'
          ? body.chatSettings.replyLength
          : 'medium',
    };
    const { geminiMaxOutputTokens } = resolveGenerationParams(chatSettings);

    const safeString = (val: unknown, max: number): string | undefined =>
      typeof val === 'string' ? val.trim().slice(0, max) : undefined;

    const safeCharacterName = body.character.name.trim().slice(0, 60);

    const systemInstruction = buildCharacterSystemInstruction(
      {
        name: safeCharacterName,
        tagline: safeString(body.character.tagline, 140),
        personality: safeString(body.character.personality, 2000),
        background: safeString(body.character.background, 2000),
        dialogueStyle: safeString(body.character.dialogueStyle, 1000),
        intro: safeString(body.character.intro, 1000),
      },
      memories,
      chatSettings
    );

    const requestedEngine =
      body.engine === 'auto' || body.engine === 'grok' || body.engine === 'custom' || body.engine === 'gemini'
        ? body.engine
        : 'auto';
    const wantsStream = body.stream === true;
    const providers = getProviderSummary();

    const inputSteps = messages.map((m) =>
      m.role === 'user'
        ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.content }] }
        : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.content }] }
    );

    if (wantsStream) {
      let clientAborted = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          clientAborted = true;
        }
      });

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();

      try {
        // Model 3: Multi-node self-hosted AI server pool
        if (requestedEngine === 'custom') {
          if (!providers.custom) {
            writeSse(res, {
              type: 'error',
              error: 'Model 3 is not connected on the server yet.',
            });
            endSse(res);
            return;
          }
          try {
            const customResult = await runCustomPoolStream(
              systemInstruction,
              messages,
              () => writeSse(res, { type: 'meta', modelUsed: 'Model 3' }),
              (chunk) => {
                if (!clientAborted) writeSse(res, { type: 'delta', text: chunk });
              },
              chatSettings,
              safeCharacterName
            );
            if (customResult) {
              writeSse(res, { type: 'done', reply: customResult.reply, modelUsed: 'Model 3' });
              endSse(res);
              return;
            }
            writeSse(res, {
              type: 'error',
              error: 'All configured Model 3 AI server nodes are currently unreachable.',
            });
            endSse(res);
            return;
          } catch (err) {
            const info = extractApiError(err);
            writeSse(res, { type: 'error', error: info.message });
            endSse(res);
            return;
          }
        }

        // Model 2: Alternate cloud inference backend with fast fallback
        if ((requestedEngine === 'grok' || requestedEngine === 'auto') && providers.grok) {
          let emittedAny = false;
          try {
            const reply = await runModel2Stream(
              systemInstruction,
              messages,
              () => writeSse(res, { type: 'meta', modelUsed: 'Model 2' }),
              (chunk) => {
                emittedAny = true;
                if (!clientAborted) writeSse(res, { type: 'delta', text: chunk });
              },
              chatSettings,
              safeCharacterName
            );
            if (reply) {
              writeSse(res, { type: 'done', reply, modelUsed: 'Model 2' });
              endSse(res);
              return;
            }
          } catch {
            if (emittedAny) {
              writeSse(res, {
                type: 'error',
                error: 'Model 2 stream was interrupted. Please try again.',
              });
              endSse(res);
              return;
            }
            if (!providers.gemini) {
              writeSse(res, {
                type: 'error',
                error: 'Model 2 is currently unavailable. Please try again.',
              });
              endSse(res);
              return;
            }
          }
        }

        // Model 1: Fast streaming default
        if (!getModel1Key()) {
          writeSse(res, {
            type: 'error',
            error: 'Model 1 is not configured on the server yet.',
          });
          endSse(res);
          return;
        }

        writeSse(res, { type: 'meta', modelUsed: 'Model 1' });
        const fullReply = await streamGeminiReply(
          systemInstruction,
          messages.map((message) => `${message.role === 'user' ? 'User' : 'Character'}: ${message.content}`).join('\n'),
          geminiMaxOutputTokens,
          (text) => {
            if (!clientAborted && !res.destroyed) writeSse(res, { type: 'delta', text });
          }
        );

        if (clientAborted || res.destroyed) {
          endSse(res);
          return;
        }

        const trimmed = stripSpeakerPrefix(fullReply, safeCharacterName);
        if (!trimmed) {
          writeSse(res, {
            type: 'error',
            error: 'The character did not produce a reply. Please try again.',
          });
          endSse(res);
          return;
        }

        writeSse(res, { type: 'done', reply: trimmed, modelUsed: 'Model 1' });
        endSse(res);
        return;
      } catch (err) {
        const info = extractApiError(err);
        writeSse(res, { type: 'error', error: info.message });
        endSse(res);
        return;
      }
    }

    // Non-streaming JSON fallback
    try {
      if (requestedEngine === 'custom') {
        if (!providers.custom) {
          res.status(503).json({
            error: 'Model 3 is not connected on the server yet.',
          });
          return;
        }
        const customResult = await runCustomPoolChat(
          systemInstruction,
          messages,
          chatSettings,
          safeCharacterName
        );
        if (customResult) {
          res.json({ reply: customResult.reply, modelUsed: 'Model 3' });
          return;
        }
        res.status(502).json({
          error: 'All configured Model 3 AI server nodes are currently unreachable.',
        });
        return;
      }

      if ((requestedEngine === 'grok' || requestedEngine === 'auto') && providers.grok) {
        try {
          const reply = await runModel2Chat(
            systemInstruction,
            messages,
            chatSettings,
            safeCharacterName
          );
          if (reply) {
            res.json({ reply, modelUsed: 'Model 2' });
            return;
          }
        } catch {
          if (!providers.gemini) {
            res.status(502).json({
              error: 'Model 2 is currently unavailable. Please try again.',
            });
            return;
          }
        }
      }

      if (!getModel1Key()) {
        res.status(503).json({
          error: 'Model 1 is not configured on the server yet.',
        });
        return;
      }

      const rawReply = await generateGeminiReply(
        systemInstruction,
        messages.map((message) => `${message.role === 'user' ? 'User' : 'Character'}: ${message.content}`).join('\n'),
        geminiMaxOutputTokens
      );

      const reply = stripSpeakerPrefix(rawReply, safeCharacterName);
      if (!reply) {
        res.status(502).json({ error: 'The character did not produce a reply. Please try again.' });
        return;
      }

      res.json({ reply, modelUsed: 'Model 1' });
    } catch (err) {
      const info = extractApiError(err);
      res.status(info.status).json({ error: info.message });
    }
  }
);

// Automatic Long-Term Memory extraction
app.post(
  '/api/memories/extract',
  requireFirebaseAuth,
  memoryLimiter,
  aiConcurrencyGuard,
  defaultJsonParser,
  async (req: Request, res: Response) => {
    try {
      if (!getModel1Key()) {
        res.json({ memories: [] });
        return;
      }

      const body = req.body as {
        characterName?: string;
        userMessage?: string;
        assistantMessage?: string;
        existingFacts?: string[];
      };

      const userMessage =
        typeof body?.userMessage === 'string' ? body.userMessage.trim().slice(0, 2000) : '';
      const assistantMessage =
        typeof body?.assistantMessage === 'string' ? body.assistantMessage.trim().slice(0, 2000) : '';
      if (!userMessage) {
        res.json({ memories: [] });
        return;
      }

      const existingList = Array.isArray(body.existingFacts)
        ? body.existingFacts.slice(0, 40).map((f) => `- ${String(f).slice(0, 200)}`).join('\n')
        : 'None';

      const charName =
        typeof body.characterName === 'string' ? body.characterName.trim().slice(0, 60) : 'Character';

      const prompt = [
        `Analyze the latest exchange between a user and the AI character "${charName}".`,
        `Extract 0 to 2 genuinely meaningful, durable facts the user revealed about themselves (name, preferences, goals, projects, relationships, hobbies, or important life events).`,
        `Do NOT extract trivial small talk, questions, or facts already listed below.`,
        `Keep each fact concise (under 140 characters), written in third person ("User ...").`,
        `\nExisting memories:\n${existingList}`,
        `\nLatest user message:\n"${userMessage}"`,
        assistantMessage ? `\nCharacter reply:\n"${assistantMessage}"` : '',
      ].join('\n');

      const interaction = await geminiClient.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              memories: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    fact: { type: 'string' },
                    category: {
                      type: 'string',
                      enum: ['preference', 'fact', 'goal', 'relationship', 'event'],
                    },
                    importance: {
                      type: 'string',
                      enum: ['high', 'normal'],
                    },
                  },
                  required: ['fact', 'category', 'importance'],
                },
              },
            },
            required: ['memories'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{"memories":[]}') as {
        memories?: Array<{ fact?: string; category?: string; importance?: string }>;
      };

      const allowedCategories = new Set(['preference', 'fact', 'goal', 'relationship', 'event']);
      const cleanMemories = (parsed.memories || [])
        .filter((m) => typeof m.fact === 'string' && m.fact.trim().length >= 5)
        .slice(0, 2)
        .map((m) => ({
          fact: m.fact!.trim().slice(0, 280),
          category: allowedCategories.has(String(m.category)) ? String(m.category) : 'fact',
          importance: m.importance === 'high' ? 'high' : 'normal',
        }));

      res.json({ memories: cleanMemories });
    } catch {
      res.json({ memories: [] });
    }
  }
);

// Expressive AI Voice TTS endpoint
app.post(
  '/api/voice/speak',
  optionalFirebaseAuth,
  voiceLimiter,
  aiConcurrencyGuard,
  defaultJsonParser,
  async (req: Request, res: Response) => {
    try {
      if (!getModel1Key()) {
        res.status(503).json({ error: 'Voice synthesis is not configured on the server yet.' });
        return;
      }

      const body = req.body as { text?: string; voiceName?: string; voiceStyle?: string };
      const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 1200) : '';
      if (!text) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      const voice = ALLOWED_VOICES.has(String(body?.voiceName)) ? String(body.voiceName) : 'Kore';
      const style =
        typeof body?.voiceStyle === 'string' && body.voiceStyle.trim().length > 0
          ? body.voiceStyle.trim().slice(0, 160)
          : 'Warm, natural, expressive conversational voice';

      const interaction = await geminiAudioClient.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text,
            annotations: [{ type: 'speech_metadata', style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'en-US', voice }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio returned from voice synthesis.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      const info = extractApiError(err);
      res.status(info.status).json({ error: info.message });
    }
  }
);

// Audio transcription endpoint
app.post(
  '/api/voice/transcribe',
  optionalFirebaseAuth,
  voiceLimiter,
  heavyMediaConcurrencyGuard,
  largeJsonParser,
  async (req: Request, res: Response) => {
    try {
      if (!getModel1Key()) {
        res.status(503).json({ error: 'Voice transcription is not configured on the server yet.' });
        return;
      }

      const body = req.body as { audioBase64?: string; mimeType?: string };
      const audioBase64 = typeof body?.audioBase64 === 'string' ? body.audioBase64.trim() : '';
      const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.split(';')[0].trim() : '';
      const allowedAudioMimes = new Set([
        'audio/webm',
        'audio/mp4',
        'audio/mpeg',
        'audio/ogg',
        'audio/wav',
        'audio/x-m4a',
      ]);
      const mimeType = allowedAudioMimes.has(rawMime) ? rawMime : 'audio/webm';

      if (!audioBase64) {
        res.status(400).json({ error: 'Audio data is required.' });
        return;
      }
      if (audioBase64.length > MAX_AUDIO_BASE64_LENGTH) {
        res.status(413).json({ error: 'Recording is too large. Please keep voice clips shorter.' });
        return;
      }

      const interaction = await geminiAudioClient.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          { type: 'audio', data: audioBase64, mime_type: mimeType },
          { type: 'text', text: 'Transcribe the spoken words accurately. Return only the spoken text.' },
        ],
        store: false,
      });

      res.json({ text: interaction.output_text?.trim() || '' });
    } catch (err) {
      const info = extractApiError(err);
      res.status(info.status).json({ error: info.message });
    }
  }
);

// AI Character Portrait Generator (saves file to dedicated media storage)
app.post(
  '/api/images/generate',
  requireFirebaseAuth,
  imageGenLimiter,
  heavyMediaConcurrencyGuard,
  defaultJsonParser,
  async (req: Request, res: Response) => {
    try {
      if (!getModel1Key()) {
        res.status(503).json({
          error: 'Portrait generation is not configured on the server yet.',
        });
        return;
      }

      const body = req.body as { prompt?: string; name?: string; style?: string };
      const userPrompt = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0, 600) : '';
      if (!userPrompt) {
        res.status(400).json({ error: 'Please describe the portrait you want to generate.' });
        return;
      }

      const styleNote =
        typeof body?.style === 'string' && body.style.trim().length > 0
          ? body.style.trim().slice(0, 120)
          : 'Editorial documentary portrait photography, dramatic natural lighting, 35mm film grain';

      const charName = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : '';
      const fullPrompt = `${styleNote}. Portrait of ${charName ? charName + ': ' : ''}${userPrompt}. Vertical 3:4 framing, clean head and shoulders composition, rich atmospheric background, no text, no watermarks, no borders.`;

      const interaction = await geminiClient.interactions.create({
        model: 'gemini-3.1-flash-lite-image',
        input: fullPrompt,
        response_format: { type: 'image', aspect_ratio: '3:4' },
        store: false,
      });

      const img = interaction.output_image;
      if (!img?.data) {
        res.status(502).json({ error: 'Portrait generation returned no image. Try a different prompt.' });
        return;
      }

      const mimeType = img.mime_type || 'image/png';
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mimeType)) {
        res.status(502).json({ error: 'Portrait generation returned an unsupported image format.' });
        return;
      }
      const imageBuffer = Buffer.from(img.data, 'base64');
      if (!imageBuffer.length || imageBuffer.length > 5 * 1024 * 1024) {
        res.status(502).json({ error: 'Generated portrait is empty or exceeds the 5 MB limit.' });
        return;
      }
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(imageBuffer);
    } catch (err) {
      const info = extractApiError(err);
      res.status(info.status).json({ error: info.message });
    }
  }
);

// Reject unknown API routes with clean JSON 404
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Safe global error handler (handles oversized JSON & malformed bodies without leaking stack traces)
app.use((err: { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request payload is too large.' });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  res.status(err?.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
    error: 'Unexpected server error. Please try again.',
  });
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        index: false,
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vesper server listening on http://localhost:${PORT}`);
  });

  // Tuned keep-alive timeouts for Cloudflare / reverse-proxy compatibility
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

// Vercel imports this module as a serverless function. Keep the local listener for development/self-hosting only.
if (process.env.VERCEL !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export default app;

