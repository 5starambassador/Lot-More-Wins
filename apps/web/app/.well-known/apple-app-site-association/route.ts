import { NextResponse } from 'next/server';
import { appleAppSiteAssociation } from '@/lib/app-association';

export const dynamic = 'force-dynamic';

/** iOS Universal Links: which /invite links open in which app. Must be JSON, without a redirect. */
export function GET() {
  return NextResponse.json(appleAppSiteAssociation(), { headers: { 'Cache-Control': 'public, max-age=300' } });
}
