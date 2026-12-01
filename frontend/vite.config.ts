import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [solid(), tailwindcss()],
  server: {
    port: 5173,
    // Las llamadas a /api van al backend: mismo origen para el navegador,
    // así la cookie de sesión funciona sin configurar CORS.
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: false },
    },
  },
  build: { target: 'es2022' },
});
