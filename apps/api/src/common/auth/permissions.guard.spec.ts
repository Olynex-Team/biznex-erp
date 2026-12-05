import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { PermissionsGuard } from './permissions.guard';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from './auth.decorators';

function makeContext(
  user: AuthenticatedUser | undefined,
  businessId?: string,
): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({
        user,
        params: businessId ? { businessId } : {},
        headers: {},
        body: {},
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard (Multi-Tenant Organization Isolation)', () => {
  it('blocks a SuperAdmin from accessing a business belonging to another organization', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(['orders:read']),
    } as unknown as Reflector;
    const prisma = {
      client: {
        business: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
      },
    } as unknown as PrismaService;

    const guard = new PermissionsGuard(reflector, prisma);
    const superAdmin: AuthenticatedUser = {
      id: 'user-1',
      organizationId: 'org-A',
      email: 'owner@orgA.com',
      fullName: 'Org A Owner',
      isSuperAdmin: true,
      memberships: [],
    };

    await expect(
      guard.canActivate(makeContext(superAdmin, 'biz-from-org-B')),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows a SuperAdmin to access a business inside their own organization', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(['orders:read']),
    } as unknown as Reflector;
    const prisma = {
      client: {
        business: {
          findFirst: vi.fn().mockResolvedValue({ id: 'biz-org-A' }),
        },
      },
    } as unknown as PrismaService;

    const guard = new PermissionsGuard(reflector, prisma);
    const superAdmin: AuthenticatedUser = {
      id: 'user-1',
      organizationId: 'org-A',
      email: 'owner@orgA.com',
      fullName: 'Org A Owner',
      isSuperAdmin: true,
      memberships: [],
    };

    await expect(
      guard.canActivate(makeContext(superAdmin, 'biz-org-A')),
    ).resolves.toBe(true);
  });

  it('blocks a non-admin user lacking the required business membership or permission', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(['accounting:post']),
    } as unknown as Reflector;
    const prisma = {
      client: {
        business: {
          findFirst: vi.fn().mockResolvedValue({ id: 'biz-org-A' }),
        },
      },
    } as unknown as PrismaService;

    const guard = new PermissionsGuard(reflector, prisma);
    const moderator: AuthenticatedUser = {
      id: 'user-2',
      organizationId: 'org-A',
      email: 'mod@orgA.com',
      fullName: 'Sales Moderator',
      isSuperAdmin: false,
      memberships: [{ businessId: 'biz-org-A', role: 'SALES_MODERATOR' }],
    };

    await expect(
      guard.canActivate(makeContext(moderator, 'biz-org-A')),
    ).rejects.toThrow(ForbiddenException);
  });
});
