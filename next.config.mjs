/** @type {import('next').NextConfig} */

// Identificador de esta version de la app. Las pestañas abiertas lo comparan con
// /api/version y, si hay una version nueva publicada, se recargan solas (asi una
// pestaña vieja no vuelve a guardar datos con codigo viejo).
const BUILD_ID = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || ''

const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  env: {
    NEXT_PUBLIC_BUILD_ID: BUILD_ID,
    NEXT_PUBLIC_VERCEL_ENV: process.env.VERCEL_ENV || '',
  },
}

export default nextConfig
