import app from '../../server-bundle.mjs';

// Explicit Vercel route for custom character and chat-background uploads.
// The shared Express app performs authentication, validation, rate limiting and storage.
export default app;
