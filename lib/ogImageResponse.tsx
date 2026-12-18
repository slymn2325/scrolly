import { ImageResponse } from 'next/og';
import type { ReactElement } from 'react';

export interface SafeOgImageOptions {
  width: number;
  height: number;
  headers?: Record<string, string>;
  fallbackTitle?: string;
  fallbackSubtitle?: string;
  fallbackKicker?: string;
}

// Valid 1x1 indigo (#4F46E5) PNG as an ultimate zero-dependency last-resort fallback.
const EMERGENCY_FALLBACK_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function decodeBase64Png(base64: string): ArrayBuffer {
  const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function buildMinimalFallbackElement(
  kicker: string,
  title: string,
  subtitle: string
): ReactElement {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: '#F8FAFC',
        padding: '48px',
        fontFamily: 'sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          width: '100%',
          height: '100%',
          background: '#FFFFFF',
          borderRadius: '28px',
          border: '2px solid #E2E8F0',
          borderTop: '8px solid #4F46E5',
          padding: '48px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', fontSize: '22px', fontWeight: 800, color: '#4F46E5' }}>
            {kicker}
          </div>
          <div style={{ display: 'flex', fontSize: '50px', fontWeight: 800, color: '#0F172A' }}>
            {title}
          </div>
          <div style={{ display: 'flex', fontSize: '26px', fontWeight: 600, color: '#475569' }}>
            {subtitle}
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: '26px', fontWeight: 800, color: '#0F172A' }}>
          scrolly.live
        </div>
      </div>
    </div>
  );
}

/**
 * Materializes a `next/og` ImageResponse into a PNG ArrayBuffer before returning the Response.
 * This prevents lazy ReadableStream Satori errors from crashing response piping with
 * `Error: failed to pipe response` or HTTP 503 for crawlers.
 */
export async function renderSafeOgImage(
  element: ReactElement,
  options: SafeOgImageOptions
): Promise<Response> {
  const { width, height, headers = {} } = options;
  const responseHeaders = new Headers({
    'Content-Type': 'image/png',
    'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
    ...headers,
  });

  try {
    const primary = new ImageResponse(element, { width, height });
    const buffer = await primary.arrayBuffer();
    if (buffer.byteLength > 0) {
      return new Response(buffer, { status: 200, headers: responseHeaders });
    }
  } catch {
    // Fall through to safe minimal fallback card
  }

  const fallbackHeaders = new Headers({
    'Content-Type': 'image/png',
    'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600',
  });

  try {
    const fallbackEl = buildMinimalFallbackElement(
      options.fallbackKicker || 'SCROLLY',
      options.fallbackTitle || 'Scrolly — Micro-Learning',
      options.fallbackSubtitle || 'Verified micro-learning cards, quizzes, and duels at scrolly.live'
    );
    const fallback = new ImageResponse(fallbackEl, { width, height });
    const buffer = await fallback.arrayBuffer();
    if (buffer.byteLength > 0) {
      return new Response(buffer, { status: 200, headers: fallbackHeaders });
    }
  } catch {
    // Ultimate binary PNG fallback so crawlers still receive HTTP 200 image/png
  }

  return new Response(decodeBase64Png(EMERGENCY_FALLBACK_PNG_BASE64), {
    status: 200,
    headers: fallbackHeaders,
  });
}
