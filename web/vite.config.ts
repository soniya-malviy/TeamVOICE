import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The API's CORS_ORIGINS must include this origin (http://localhost:5173 by default).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
});
