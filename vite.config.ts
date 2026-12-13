import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/ws': { target: 'http://127.0.0.1:8793', ws: true } } },
  test: { include: ['server/**/*.test.ts', 'src/**/*.test.ts'], environment: 'node' },
} as never)
