import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 프론트엔드 빌드 산출물은 dist/client 로 나가고, wrangler.jsonc 의 assets.directory 가 이 폴더를 서빙한다.
// `npm run dev` 로 Vite 개발 서버를 띄울 때는 /api 요청을 로컬 Worker(wrangler dev, 8787)로 프록시한다.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: false,
      },
    },
  },
});
