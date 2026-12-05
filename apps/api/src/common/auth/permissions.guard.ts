import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, Permission } from '@biznex/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser, PERMISSIONS_KEY } from './auth.decorators';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const req = context.switchToHttp().getRequest<{
      user?: AuthenticatedUser;
      params?: Record<string, string>;
      headers?: Record<string, string | string[] | undefined>;
      body?: Record<string, unknown>;
    }>();

    const user = req.user;
    if (!required || required.length === 0) {
      if (user) {
        const businessId = this.extractBusinessId(req);
        if (businessId) {
          await this.assertBusinessBelongsToOrganization(
            businessId,
            user.organizationId,
          );
        }
      }
      return true;
    }

    if (!user) {
      throw new ForbiddenException('Missing authenticated session.');
    }

    const businessId = this.extractBusinessId(req);

    // Always enforce Organization -> Business tenant isolation (including for Super Admin)
    if (businessId) {
      await this.assertBusinessBelongsToOrganization(
        businessId,
        user.organizationId,
      );
    }

    // Super Admin holds all permissions strictly within their own Organization
    if (user.isSuperAdmin) {
      return true;
    }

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

  private extractBusinessId(req: {
    params?: Record<string, string>;
    headers?: Record<string, string | string[] | undefined>;
    body?: Record<string, unknown>;
  }): string | undefined {
    return (
      req.params?.businessId ||
      (typeof req.headers?.['x-business-id'] === 'string'
        ? req.headers['x-business-id']
        : undefined) ||
      (typeof req.body?.businessId === 'string' ? req.body.businessId : undefined)
    );
  }

  private async assertBusinessBelongsToOrganization(
    businessId: string,
    organizationId: string,
  ): Promise<void> {
    const owned = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId },
      select: { id: true },
    });
    if (!owned) {
      throw new ForbiddenException(
        'Business workspace does not belong to your organization.',
      );
    }
  }
}
