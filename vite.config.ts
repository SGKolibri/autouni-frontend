import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

/**
 * No Vercel (que define VERCEL=1 no build) as URLs do backend são obrigatórias
 * e precisam ser públicas e seguras. Sem isso o build passaria com o fallback
 * `http://localhost`, e o site publicado não falaria com a API. Builds locais
 * não são afetados. Ver .env.production.example.
 */
function assertDeployEnv(env: Record<string, string>) {
  if (!process.env.VERCEL) return;
  const errors: string[] = [];
  const api = env.VITE_API_URL ?? "";
  const ws = env.VITE_WS_URL ?? "";

  if (!/^https:\/\//.test(api)) errors.push("VITE_API_URL precisa começar com https://");
  if (!/^(https|wss):\/\//.test(ws)) errors.push("VITE_WS_URL precisa começar com https:// ou wss://");
  for (const [name, url] of [["VITE_API_URL", api], ["VITE_WS_URL", ws]]) {
    if (/localhost|127\.0\.0\.1/.test(url)) errors.push(`${name} aponta para localhost`);
  }
  // O socket.io leria /api como namespace, e os eventos não chegariam.
  if (/\/api\/?$/.test(ws)) errors.push("VITE_WS_URL não pode terminar em /api (o socket.io acrescenta /socket.io sozinho)");

  if (errors.length) {
    throw new Error(
      `Variáveis de ambiente do Vercel inválidas:\n  - ${errors.join("\n  - ")}\n` +
        "Configure em Project → Settings → Environment Variables e faça o redeploy.",
    );
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  assertDeployEnv(loadEnv(mode, process.cwd(), "VITE_"));

  return {
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
        "@types": path.resolve(__dirname, "./src/types"),
        "@store": path.resolve(__dirname, "./src/store"),
        "@components": path.resolve(__dirname, "./src/components"),
        "@hooks": path.resolve(__dirname, "./src/hooks"),
        "@services": path.resolve(__dirname, "./src/services"),
        "@utils": path.resolve(__dirname, "./src/utils"),
        "@features": path.resolve(__dirname, "./src/features"),
      },
    },
  };
});
