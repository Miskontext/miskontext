// Writes dist/_headers for production deploys only (netlify.toml build command).
// Own models are called from the browser with the user's key, so the site lets
// no script run except our own bundle. connect-src stays open so any
// OpenAI-compatible address works. Not part of `npm run build`: the local dev
// server applies dist/_headers live, and hot reload needs an inline script.
import { writeFileSync } from "node:fs";

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src *",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

writeFileSync(
  "dist/_headers",
  `/*\n  Content-Security-Policy: ${CSP}\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n`,
);
console.log("Wrote dist/_headers");
