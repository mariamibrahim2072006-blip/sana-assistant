import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During local development the browser talks to Vite (port 5173).
// Any request to /api is forwarded to the small Express server on port 3001.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});
