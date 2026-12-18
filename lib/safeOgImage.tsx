import type { ReactElement } from 'react';
import { ImageResponse } from 'next/og';
import BrandLogo from '@/components/BrandLogo';

const UNSUPPORTED_OG_SCRIPT_RE =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Valid 1x1 indigo (#4F46E5) PNG as an ultimate zero-dependency last-resort fallback.
const EMERGENCY_FALLBACK_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function decodeBase64Png(base64: string): ArrayBuffer {
  const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/** Detects scripts (currently Arabic blocks) that crash Satori's bundled OpenType parser. */
export function hasUnsupportedOgScript(text: string | null | undefined): boolean {
  if (!text) return false;
  return UNSUPPORTED_OG_SCRIPT_RE.test(text);
}

export interface SafeOgImageOptions {
  width: number;
  height: number;
  headers?: Record<string, string>;
}

export interface SafeOgFallbackCopy {
  title: string;
  subtitle: string;
  badge?: string;
}

function buildFallbackElement(copy: SafeOgFallbackCopy, isPortrait: boolean): ReactElement {
  const safeTitle = (copy.title || 'Scrolly Micro-Learning').slice(0, 120);
  const safeSubtitle = (
    copy.subtitle || 'Verified micro-learning facts, quizzes, and duels at scrolly.live.'
  ).slice(0, 200);
  const safeBadge = (copy.badge || 'SCROLLY.LIVE').slice(0, 40);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        background: 'linear-gradient(165deg, #F8FAFC 0%, #F1F5F9 55%, #EEF2FF 100%)',
        padding: isPortrait ? '64px 56px' : '36px',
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
          borderRadius: isPortrait ? '36px' : '28px',
          border: '2px solid #E2E8F0',
          borderTop: '8px solid #4F46E5',
          padding: isPortrait ? '64px 56px' : '44px 52px 36px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: '10px 20px',
            borderRadius: '999px',
            background: '#EEF2FF',
            border: '2px solid #C7D2FE',
            color: '#4338CA',
            fontSize: isPortrait ? '24px' : '20px',
            fontWeight: 800,
            alignSelf: 'flex-start',
          }}
        >
          <span>{safeBadge}</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              display: 'flex',
              fontSize: isPortrait ? '62px' : '50px',
              fontWeight: 800,
              lineHeight: 1.15,
              color: '#0F172A',
            }}
          >
            {safeTitle}
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: isPortrait ? '34px' : '26px',
              fontWeight: 600,
              lineHeight: 1.4,
              color: '#475569',
            }}
          >
            {safeSubtitle}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <BrandLogo size={isPortrait ? 80 : 64} id="safe-og-fallback-logo" title="Scrolly" />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: isPortrait ? '34px' : '26px', fontWeight: 800, color: '#0F172A' }}>
              Scrolly
            </span>
            <span style={{ fontSize: isPortrait ? '24px' : '20px', fontWeight: 700, color: '#64748B' }}>
              scrolly.live
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Materializes a Satori ImageResponse inside try/catch so OpenType/layout errors
 * never bubble out as HTTP 500 responses to crawlers.
 */
export async function renderSafeOgImage(
  primaryElement: ReactElement,
  options: SafeOgImageOptions,
  fallbackCopy: SafeOgFallbackCopy
): Promise<Response> {
  const responseHeaders: Record<string, string> = {
    'Content-Type': 'image/png',
    ...(options.headers ?? {}),
  };

  try {
    const primary = new ImageResponse(primaryElement, {
      width: options.width,
      height: options.height,
    });
    const buffer = await primary.arrayBuffer();
    return new Response(buffer, {
      status: 200,
      headers: responseHeaders,
    });
  } catch (err) {
    console.warn('[lib/safeOgImage] Primary OG render failed, using fallback:', err);
  }

  try {
    const fallback = new ImageResponse(
      buildFallbackElement(fallbackCopy, options.height > options.width),
      {
        width: options.width,
        height: options.height,
      }
    );
    const buffer = await fallback.arrayBuffer();
    return new Response(buffer, {
      status: 200,
      headers: responseHeaders,
    });
  } catch (fallbackErr) {
    console.error('[lib/safeOgImage] Fallback OG render failed:', fallbackErr);
    try {
      const minimal = new ImageResponse(
        (
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: '#4F46E5',
              color: '#FFFFFF',
              fontSize: '48px',
              fontWeight: 800,
            }}
          >
            Scrolly — scrolly.live
          </div>
        ),
        { width: options.width, height: options.height }
      );
      const buffer = await minimal.arrayBuffer();
      return new Response(buffer, {
        status: 200,
        headers: responseHeaders,
      });
    } catch {
      return new Response(decodeBase64Png(EMERGENCY_FALLBACK_PNG_BASE64), {
        status: 200,
        headers: responseHeaders,
      });
    }
  }
}
