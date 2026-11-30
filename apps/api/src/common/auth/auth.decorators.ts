import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Permission, UserRole } from '@biznex/shared';

export interface AuthenticatedMembership {
  businessId: string;
  role: UserRole;
}

export interface AuthenticatedUser {
  id: string;
  organizationId: string;
  email: string;
  fullName: string;
  isSuperAdmin: boolean;
  memberships: AuthenticatedMembership[];
}

export const PERMISSIONS_KEY = 'biznex:permissions';

export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest<{ user: AuthenticatedUser }>();
    return req.user;
  },
);
