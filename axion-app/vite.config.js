import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Proxy /api and /static to FitFusion-AI FastAPI backend when running together
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/static': 'http://127.0.0.1:8000',
    },
  },
});
