import app from '../server-bundle.mjs';

// The production build creates server-bundle.mjs with esbuild, bundling the
// TypeScript Express app and all local server modules into a runtime JS file.
export default app;
