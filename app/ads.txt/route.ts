import { NextResponse } from 'next/server';

export const dynamic = 'force-static';
export const revalidate = 3600;

export const ADS_TXT_BODY = [
  '# Scrolly (scrolly.live) — Authorized Digital Sellers (Google AdSense)',
  'google.com, pub-1368005726792126, DIRECT, f08c47fec0942fa0',
  '',
].join('\n');

export const ADS_TXT_HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400',
  'X-Robots-Tag': 'all',
} as const;

export function GET() {
  return new NextResponse(ADS_TXT_BODY, {
    status: 200,
    headers: ADS_TXT_HEADERS,
  });
}
