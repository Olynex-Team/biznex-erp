import { createLogger, resolveRequestId, sanitizeUrl } from '@biznex/logger';
import { NextResponse, type NextRequest } from 'next/server';

const webLogger = createLogger({ service: 'web', context: 'Proxy' });

function extractClientIp(request: NextRequest): string | undefined {
  const xff = request.headers.get('x-forwarded-for');
  const raw = xff ? xff.split(',')[0] : request.headers.get('x-real-ip');
  const ip = raw?.trim();
  if (!ip) return undefined;
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

export function proxy(request: NextRequest) {
  const requestId = resolveRequestId(
    request.headers.get('x-request-id') ??
      request.headers.get('x-correlation-id') ??
      undefined,
  );
  const ip = extractClientIp(request);
  const path = sanitizeUrl(
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
  );

  webLogger.httpStart(
    {
      method: request.method,
      path,
      requestId,
      ip,
      userAgent: request.headers.get('user-agent') ?? undefined,
    },
    'info',
  );

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-request-id', requestId);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set('X-Request-Id', requestId);
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff2?)$).*)',
  ],
};
