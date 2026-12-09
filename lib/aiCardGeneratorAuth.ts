import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { enforceSameOrigin, timingSafeStringEqual } from '@/lib/requestSecurity';
import type { AuthUserDto } from '@/types/auth';

export function verifyAuthSecretHeader(request: Request): boolean {
  const candidates = [
    process.env.AUTH_SECRET?.trim(),
    process.env.ADMIN_API_SECRET?.trim(),
    process.env.CRON_SECRET?.trim(),
  ].filter((s): s is string => Boolean(s));
  if (candidates.length === 0) return false;

  const authHeader = (request.headers.get('authorization') || '').trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const suppliedTokens = [
    bearerMatch?.[1]?.trim(),
    request.headers.get('x-auth-secret')?.trim(),
    request.headers.get('x-admin-secret')?.trim(),
  ].filter((t): t is string => Boolean(t));

  for (const supplied of suppliedTokens) {
    for (const secret of candidates) {
      if (timingSafeStringEqual(supplied, secret)) {
        return true;
      }
    }
  }
  return false;
}

export async function resolveStudioOrSecretAuth(request: Request): Promise<
  | { ok: true; mode: 'secret'; user: null }
  | { ok: true; mode: 'session'; user: AuthUserDto }
  | { ok: false; response: NextResponse }
> {
  if (verifyAuthSecretHeader(request)) {
    return { ok: true, mode: 'secret', user: null };
  }

  const originErr = enforceSameOrigin(request);
  if (originErr) {
    return { ok: false, response: originErr };
  }

  const user = await getSessionUserFromRequest(request).catch(() => null);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }

  return { ok: true, mode: 'session', user };
}
