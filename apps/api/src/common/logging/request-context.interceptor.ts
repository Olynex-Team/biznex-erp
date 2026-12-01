import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { updateLogContext } from '@biznex/logger';
import type { Observable } from 'rxjs';
import type { RequestWithObservability } from './http-request-logger.middleware';

/**
 * Enriches the active AsyncLocalStorage request context once Guards (JWT, Permissions, WebsiteApiKey)
 * have populated req.user, req.websiteContext, and Express route params.
 */
@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http') {
      const req = context.switchToHttp().getRequest<RequestWithObservability>();

      const rawParamBiz = req.params?.businessId;
      const paramBusinessId =
        typeof rawParamBiz === 'string'
          ? rawParamBiz
          : Array.isArray(rawParamBiz)
            ? rawParamBiz[0]
            : undefined;
      const businessId =
        paramBusinessId ||
        (typeof req.headers?.['x-business-id'] === 'string'
          ? req.headers['x-business-id']
          : undefined) ||
        (req.body &&
        typeof req.body === 'object' &&
        typeof (req.body as Record<string, unknown>).businessId === 'string'
          ? ((req.body as Record<string, unknown>).businessId as string)
          : undefined) ||
        req.websiteContext?.businessId;

      const routePath =
        typeof (req as { route?: { path?: unknown } }).route?.path === 'string'
          ? (req as { route?: { path?: string } }).route?.path
          : undefined;

      updateLogContext({
        route: routePath,
        userId: req.user?.id,
        userEmail: req.user?.email,
        organizationId:
          req.user?.organizationId ?? req.websiteContext?.organizationId,
        businessId,
        connectorId: req.websiteContext?.connectorId,
        connectorDomain: req.websiteContext?.domain,
      });
    }

    return next.handle();
  }
}
