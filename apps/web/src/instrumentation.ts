import type { Instrumentation } from 'next';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { createLogger } = await import('@biznex/logger');
    const logger = createLogger({ service: 'web', context: 'Server' });
    logger.info('Biznex ERP Next.js Web Server initialized');
  }
}

export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { createLogger, resolveRequestId, runWithLogContext, sanitizeUrl } =
    await import('@biznex/logger');
  const logger = createLogger({ service: 'web', context: 'NextRequestError' });
  const requestId = resolveRequestId(request.headers['x-request-id']);
  const digest =
    typeof error === 'object' && error !== null && 'digest' in error
      ? String((error as { digest?: unknown }).digest)
      : undefined;

  runWithLogContext(
    {
      service: 'web',
      requestId,
      method: request.method,
      path: sanitizeUrl(request.path),
    },
    () => {
      logger.error(
        `Server request error on ${request.method} ${sanitizeUrl(request.path)}`,
        error,
        {
          routerKind: context.routerKind,
          routePath: context.routePath,
          routeType: context.routeType,
          ...(digest ? { digest } : {}),
        },
      );
    },
  );
};
