import { defineConfig } from "vite";

// Port sabit kalsın: Entra'da kayıtlı adres http://localhost:5173/
export default defineConfig({
  server: { port: 5173, strictPort: true },
});