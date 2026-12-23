import app from '../server.ts';

// Explicit extension is important here: the repository also contains a
// "server/" directory, so importing "../server" is ambiguous in the
// Vercel function bundler. This exports the Express app as the serverless handler.
export default app;
