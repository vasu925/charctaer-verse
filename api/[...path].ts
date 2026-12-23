import app from '../server.ts';

// Keep this as a static import so Vercel's function bundler includes the
// TypeScript Express application and its server-side dependencies.
export default app;
