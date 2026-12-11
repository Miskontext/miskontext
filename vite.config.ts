import { rmSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import netlify from "@netlify/vite-plugin";

// The Netlify plugin gives `npm run dev` local functions, Netlify Database and
// the site's environment variables. Local `.env` values (for example a
// local-only OWNER_PASSWORD_HASH) fill in anything not already set.
export default defineConfig(({ command, mode }) => {
  if (command === "serve") {
    // The Netlify dev server applies dist/_headers from the last deploy build,
    // whose strict policy would block hot reload's inline script.
    rmSync("dist/_headers", { force: true });
    for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ""))) {
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
  return { plugins: [react(), netlify()] };
});
