import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, Permission } from '@biznex/shared';
import { AuthenticatedUser, PERMISSIONS_KEY } from './auth.decorators';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required || required.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<{
      user?: AuthenticatedUser;
      params?: Record<string, string>;
      headers?: Record<string, string | string[] | undefined>;
      body?: Record<string, unknown>;
    }>();

    const user = req.user;
    if (!user) {
      throw new ForbiddenException('Missing authenticated session.');
    }

    // Super Admin holds all permissions within their own Organization
    if (user.isSuperAdmin) {
      return true;
    }

    const businessId =
      req.params?.businessId ||
      (typeof req.headers?.['x-business-id'] === 'string'
        ? req.headers['x-business-id']
        : undefined) ||
      (typeof req.body?.businessId === 'string' ? req.body.businessId : undefined);

    if (businessId) {
      const membership = user.memberships.find((m) => m.businessId === businessId);
      if (!membership) {
        throw new ForbiddenException(
          'You do not have access to this business workspace.',
        );
      }
      const allowed = required.every((perm) => hasPermission(membership.role, perm));
      if (!allowed) {
        throw new ForbiddenException(
          `Role ${membership.role} lacks required permission(s): ${required.join(', ')}`,
        );
      }
      return true;
    }

    // Non-business-scoped routes (e.g. mother:view, business:create, users:manage)
    const allowedAny = user.memberships.some((m) =>
      required.every((perm) => hasPermission(m.role, perm)),
    );
    if (!allowedAny) {
      throw new ForbiddenException(
        `Insufficient permissions: ${required.join(', ')}`,
      );
    }
    return true;
  }
}
