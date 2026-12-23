import type { Request, Response } from 'express';

// Load the Express app inside the request handler so module-startup failures
// are captured in Vercel runtime logs instead of appearing as an opaque crash.
export default async function handler(req: Request, res: Response) {
  try {
    const { default: app } = await import('../server.ts');
    return app(req, res);
  } catch (error) {
    console.error('[Character Verse] Failed to load API server module:', error);
    if (!res.headersSent) {
      return res.status(500).json({
        error: 'The API server failed to start. Check the Vercel runtime logs for the startup error.',
      });
    }
    return res.end();
  }
}
