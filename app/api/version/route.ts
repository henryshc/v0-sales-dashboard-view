import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

// Version publicada en este dominio. La app la compara con la suya (NEXT_PUBLIC_BUILD_ID).
export async function GET() {
  return NextResponse.json(
    { build: process.env.NEXT_PUBLIC_BUILD_ID || null, env: process.env.VERCEL_ENV || null },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  )
}
