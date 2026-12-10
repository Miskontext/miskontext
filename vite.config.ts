import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import netlify from "@netlify/vite-plugin";

// The Netlify plugin gives `npm run dev` local functions, Netlify Database and
// AI Gateway (the gateway needs one production deploy first).
export default defineConfig({
  plugins: [react(), netlify()],
});
