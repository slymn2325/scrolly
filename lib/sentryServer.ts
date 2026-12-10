import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';

export const API_NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
} as const;

export function captureServerException(
  error: unknown,
  context: {
    component: string;
    operation: string;
    route?: string;
    method?: string;
    errorCode?: string;
    extra?: Record<string, unknown>;
  }
): void {
  try {
    const normalized =
      error instanceof Error ? error : new Error(String(error || 'Unknown server error'));
    Sentry.withScope((scope) => {
      scope.setTag('component', context.component);
      scope.setTag('operation', context.operation);
      if (context.route) scope.setTag('route', context.route);
      if (context.method) scope.setTag('http.method', context.method);
      if (context.errorCode) scope.setTag('error_code', context.errorCode);
      if (context.extra) {
        scope.setExtras(context.extra);
      }
      Sentry.captureException(normalized);
    });
  } catch {
    // Never mask the original failure if Sentry capture fails
  }
}

export function captureServerMessage(
  message: string,
  context: {
    component: string;
    operation: string;
    level?: 'warning' | 'error' | 'info';
    route?: string;
    extra?: Record<string, unknown>;
  }
): void {
  try {
    Sentry.withScope((scope) => {
      scope.setLevel(context.level ?? 'error');
      scope.setTag('component', context.component);
      scope.setTag('operation', context.operation);
      if (context.route) scope.setTag('route', context.route);
      if (context.extra) {
        scope.setExtras(context.extra);
      }
      Sentry.captureMessage(message);
    });
  } catch {
    // Non-fatal
  }
}

export function apiServiceUnavailableResponse(params: {
  route: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  errorCode: string;
  error: unknown;
  extraBody?: Record<string, unknown>;
  headers?: HeadersInit;
}): NextResponse {
  console.error(
    `[API ${params.route} ${params.method}] Service unavailable (${params.errorCode}):`,
    params.error
  );
  captureServerException(params.error, {
    component: 'api',
    operation: `${params.method} ${params.route}`,
    route: params.route,
    method: params.method,
    errorCode: params.errorCode,
  });

  return NextResponse.json(
    {
      ok: false,
      error: params.errorCode,
      ...params.extraBody,
    },
    {
      status: 503,
      headers: {
        ...API_NO_STORE_HEADERS,
        ...params.headers,
      },
    }
  );
}
