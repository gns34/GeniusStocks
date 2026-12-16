import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { marketApiPlugin } from './server/marketApi'

export default defineConfig({
  plugins: [react(), marketApiPlugin()],
})
