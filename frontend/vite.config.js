import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: '/',   // la app vive en la raíz de campaña360 (antes /inteli_datos/; nginx redirige lo viejo)
  plugins: [react()],
})