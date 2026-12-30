import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

// Tauri 2 标准 Vite 配置：开发端口 1420，产物给 src-tauri 用
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? { protocol: "ws", host, port: 1424 }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    // 禁用自动清空输出目录：避免在受限环境下 rmSync 被安全删除机制拦截导致构建失败
    emptyOutDir: false,
  },
});
