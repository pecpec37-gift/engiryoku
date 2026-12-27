import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base を './' にしているので、GitHub Pages でも Firebase Hosting でもそのまま動きます。
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
})
