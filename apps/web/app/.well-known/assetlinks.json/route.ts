import { NextResponse } from 'next/server';
import { androidAssetLinks } from '@/lib/app-association';

export const dynamic = 'force-dynamic';

/** Android App Links: proves this domain belongs to the apps that open its /invite links. */
export function GET() {
  return NextResponse.json(androidAssetLinks(), { headers: { 'Cache-Control': 'public, max-age=300' } });
}
