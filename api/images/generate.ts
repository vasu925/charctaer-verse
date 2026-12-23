import app from '../../server-bundle.mjs';

// Explicit Vercel route for AI-generated character portraits.
// The shared Express app performs authentication, provider checks and generation.
export default app;
