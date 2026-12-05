import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountType,
  BusinessTemplate,
  IntegrationProvider,
  Prisma,
  WebsitePlatform,
} from '@biznex/database';
import {
  BUSINESS_TEMPLATES,
  BusinessFeatureFlagsSchema,
  DEFAULT_BD_CHART_OF_ACCOUNTS,
  parseOperationalSettings,
} from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CredentialVaultService } from '../../common/crypto/credential-vault.service';
import { AuditService } from '../../common/audit/audit.service';
import { WebhookDispatcherService } from '../../common/webhooks/webhook-dispatcher.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { SaasService } from '../saas/saas.service';
import {
  CreateBusinessDto,
  CreateWebsiteConnectorDto,
  SaveCredentialDto,
  UpdateBusinessDto,
  UpdateFeatureFlagsDto,
  UpdateOperationalSettingsDto,
  UpdateWebsiteConnectorDto,
  UpsertExternalSkuMappingDto,
} from './businesses.dto';

@Injectable()
export class BusinessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vault: CredentialVaultService,
    private readonly audit: AuditService,
    private readonly webhooks: WebhookDispatcherService,
    private readonly saas: SaasService,
  ) {}

  listTemplates() {
    return Object.values(BUSINESS_TEMPLATES);
  }

  async listAccessible(user: AuthenticatedUser) {
    if (user.isSuperAdmin) {
      return this.prisma.client.business.findMany({
        where: { organizationId: user.organizationId },
        include: {
          _count: {
            select: {
              memberships: true,
              warehouses: true,
              websiteConnectors: true,
              accounts: true,
              journalEntries: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    const ids = user.memberships.map((m) => m.businessId);
    return this.prisma.client.business.findMany({
      where: {
        organizationId: user.organizationId,
        id: { in: ids },
        isActive: true,
      },
      include: {
        _count: {
          select: {
            memberships: true,
            warehouses: true,
            websiteConnectors: true,
            accounts: true,
            journalEntries: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Atomically provisions a brand-new isolated Business workspace:
   * 1. Business record with Template default feature flags
   * 2. Default Primary Warehouse
   * 3. Full 37-account Bangladesh SME Chart of Accounts
   * 4. Optional initial Website Connector (API key + HMAC webhook secret returned ONCE)
   */
  async create(user: AuthenticatedUser, dto: CreateBusinessDto) {
    await this.saas.assertBusinessQuota(user.organizationId);
    const slug = dto.slug.trim().toLowerCase();
    const existing = await this.prisma.client.business.findUnique({
      where: {
        organizationId_slug: {
          organizationId: user.organizationId,
          slug,
        },
      },
    });
    if (existing) {
      throw new ConflictException(`A business with slug "${slug}" already exists.`);
    }

    const template = BUSINESS_TEMPLATES[dto.templateKey];
    const mergedFlags = BusinessFeatureFlagsSchema.parse({
      ...template.defaultFlags,
      ...(dto.featureFlags ?? {}),
    });

    const initialConnectorKeys = dto.websiteDomain
      ? {
          api: this.vault.generateApiKey('bzn_live'),
          rawWebhookSecret: this.vault.generateWebhookSecret(),
        }
      : null;

    const result = await this.prisma.client.$transaction(async (tx) => {
      const business = await tx.business.create({
        data: {
          organizationId: user.organizationId,
          name: dto.name.trim(),
          slug,
          invoicePrefix: dto.invoicePrefix.trim().toUpperCase(),
          templateKey: dto.templateKey as BusinessTemplate,
          phone: dto.phone?.trim() || null,
          email: dto.email?.trim() || null,
          address: dto.address?.trim() || null,
          buildingInfo: dto.buildingInfo?.trim() || null,
          featureFlags: mergedFlags as Prisma.InputJsonValue,
        },
      });

      const warehouse = await tx.warehouse.create({
        data: {
          organizationId: user.organizationId,
          businessId: business.id,
          name: `${business.name} Main Warehouse`,
          code: `${business.invoicePrefix}-WH1`,
          address: business.address,
          isDefault: true,
        },
      });

      await tx.account.createMany({
        data: DEFAULT_BD_CHART_OF_ACCOUNTS.map((acct) => ({
          organizationId: user.organizationId,
          businessId: business.id,
          code: acct.code,
          name: acct.name,
          type: acct.type as AccountType,
          subType: acct.subType,
          isSystem: acct.isSystem,
        })),
      });

      let connectorRecord: {
        id: string;
        name: string;
        domain: string;
        apiKeyPrefix: string;
      } | null = null;

      if (dto.websiteDomain && initialConnectorKeys) {
        const encSecret = this.vault.encryptString(
          initialConnectorKeys.rawWebhookSecret,
        );
        connectorRecord = await tx.websiteConnector.create({
          data: {
            organizationId: user.organizationId,
            businessId: business.id,
            name: `${business.name} Storefront`,
            domain: dto.websiteDomain.trim(),
            apiKeyPrefix: initialConnectorKeys.api.keyPrefix,
            apiKeyHash: initialConnectorKeys.api.keyHash,
            webhookSecretEncrypted: encSecret.ciphertext,
            webhookSecretIv: encSecret.iv,
            webhookSecretAuthTag: encSecret.authTag,
          },
          select: { id: true, name: true, domain: true, apiKeyPrefix: true },
        });
      }

      return { business, warehouse, connectorRecord };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId: result.business.id,
      actorUserId: user.id,
      action: 'BUSINESS_CREATED',
      entityType: 'Business',
      entityId: result.business.id,
      after: {
        name: result.business.name,
        slug: result.business.slug,
        templateKey: result.business.templateKey,
        featureFlags: result.business.featureFlags,
        seededAccountsCount: DEFAULT_BD_CHART_OF_ACCOUNTS.length,
      },
    });

    return {
      business: result.business,
      defaultWarehouse: result.warehouse,
      seededAccountsCount: DEFAULT_BD_CHART_OF_ACCOUNTS.length,
      initialConnector:
        result.connectorRecord && initialConnectorKeys
          ? {
              ...result.connectorRecord,
              apiKeyOnce: initialConnectorKeys.api.rawKey,
              webhookSecretOnce: initialConnectorKeys.rawWebhookSecret,
              notice:
                'Copy these credentials now — raw API keys and webhook secrets are shown only once.',
            }
          : null,
    };
  }

  async getById(user: AuthenticatedUser, businessId: string) {
    const business = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
      include: {
        warehouses: { orderBy: { isDefault: 'desc' } },
        websiteConnectors: {
          select: {
            id: true,
            name: true,
            platform: true,
            domain: true,
            apiKeyPrefix: true,
            webhookUrl: true,
            isActive: true,
            lastEventAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        integrationCredentials: {
          select: {
            id: true,
            provider: true,
            label: true,
            isActive: true,
            lastTestedAt: true,
            updatedAt: true,
          },
          orderBy: { provider: 'asc' },
        },
        _count: {
          select: {
            memberships: true,
            accounts: true,
            journalEntries: true,
            fraudBlacklistEntries: true,
          },
        },
      },
    });

    if (!business) {
      throw new NotFoundException('Business workspace not found.');
    }
    return {
      ...business,
      operationalSettings: parseOperationalSettings(business.operationalSettings),
    };
  }

  async updateOperationalSettings(
    user: AuthenticatedUser,
    businessId: string,
    dto: UpdateOperationalSettingsDto,
  ) {
    const existing = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new NotFoundException('Business workspace not found.');
    }

    const current = parseOperationalSettings(existing.operationalSettings);
    const merged = parseOperationalSettings({
      ...current,
      ...dto,
      whatsappTemplates: {
        ...current.whatsappTemplates,
        ...(dto.whatsappTemplates ?? {}),
      },
      smsRules: {
        ...current.smsRules,
        ...(dto.smsRules ?? {}),
        templates: {
          ...current.smsRules.templates,
          ...(typeof dto.smsRules?.templates === 'object' && dto.smsRules.templates
            ? (dto.smsRules.templates as Record<string, unknown>)
            : {}),
        },
      },
    });

    const updated = await this.prisma.client.business.update({
      where: { id: businessId },
      data: { operationalSettings: merged as Prisma.InputJsonValue },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'BUSINESS_OPERATIONAL_SETTINGS_UPDATED',
      entityType: 'Business',
      entityId: businessId,
      before: current,
      after: merged,
    });

    return {
      ...updated,
      operationalSettings: merged,
    };
  }

  async updateFeatureFlags(
    user: AuthenticatedUser,
    businessId: string,
    dto: UpdateFeatureFlagsDto,
  ) {
    const existing = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new NotFoundException('Business workspace not found.');
    }

    const currentFlags =
      (existing.featureFlags as Record<string, boolean>) ?? {};
    const nextFlags = BusinessFeatureFlagsSchema.parse({
      ...currentFlags,
      ...dto,
    });

    const updated = await this.prisma.client.business.update({
      where: { id: businessId },
      data: { featureFlags: nextFlags as Prisma.InputJsonValue },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'BUSINESS_FEATURES_UPDATED',
      entityType: 'Business',
      entityId: businessId,
      before: currentFlags,
      after: nextFlags,
    });

    return updated;
  }

  async saveCredential(
    user: AuthenticatedUser,
    businessId: string,
    dto: SaveCredentialDto,
  ) {
    const business = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
    });
    if (!business) {
      throw new NotFoundException('Business workspace not found.');
    }

    const encrypted = this.vault.encryptJson(dto.secrets);
    const saved = await this.prisma.client.integrationCredential.upsert({
      where: {
        businessId_provider_label: {
          businessId,
          provider: dto.provider as IntegrationProvider,
          label: dto.label.trim(),
        },
      },
      update: {
        encryptedPayload: encrypted.ciphertext,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        isActive: true,
      },
      create: {
        organizationId: user.organizationId,
        businessId,
        provider: dto.provider as IntegrationProvider,
        label: dto.label.trim(),
        encryptedPayload: encrypted.ciphertext,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
      },
      select: {
        id: true,
        provider: true,
        label: true,
        isActive: true,
        updatedAt: true,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'CREDENTIAL_SAVED',
      entityType: 'IntegrationCredential',
      entityId: saved.id,
      after: { provider: saved.provider, label: saved.label },
    });

    return saved;
  }

  async createConnector(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateWebsiteConnectorDto,
  ) {
    const business = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
    });
    if (!business) {
      throw new NotFoundException('Business workspace not found.');
    }

    const api = this.vault.generateApiKey('bzn_live');
    const rawWebhookSecret = this.vault.generateWebhookSecret();
    const encSecret = this.vault.encryptString(rawWebhookSecret);

    const created = await this.prisma.client.websiteConnector.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        name: dto.name.trim(),
        platform: (dto.platform as WebsitePlatform) || WebsitePlatform.CUSTOM,
        domain: dto.domain.trim(),
        apiKeyPrefix: api.keyPrefix,
        apiKeyHash: api.keyHash,
        webhookUrl: dto.webhookUrl?.trim() || null,
        webhookSecretEncrypted: encSecret.ciphertext,
        webhookSecretIv: encSecret.iv,
        webhookSecretAuthTag: encSecret.authTag,
      },
      select: {
        id: true,
        name: true,
        platform: true,
        domain: true,
        apiKeyPrefix: true,
        webhookUrl: true,
        isActive: true,
        createdAt: true,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'WEBSITE_CONNECTOR_CREATED',
      entityType: 'WebsiteConnector',
      entityId: created.id,
      after: { name: created.name, domain: created.domain },
    });

    return {
      ...created,
      apiKeyOnce: api.rawKey,
      webhookSecretOnce: rawWebhookSecret,
      notice:
        'Store these credentials in your website .env now — they cannot be viewed again.',
    };
  }

  async updateBusiness(
    user: AuthenticatedUser,
    businessId: string,
    dto: UpdateBusinessDto,
  ) {
    const existing = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
    });
    if (!existing) throw new NotFoundException('Business workspace not found.');

    const updated = await this.prisma.client.business.update({
      where: { id: businessId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.invoicePrefix !== undefined
          ? { invoicePrefix: dto.invoicePrefix.trim().toUpperCase() }
          : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone.trim() || null } : {}),
        ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
        ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
        ...(dto.buildingInfo !== undefined
          ? { buildingInfo: dto.buildingInfo.trim() || null }
          : {}),
        ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl.trim() || null } : {}),
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'BUSINESS_PROFILE_UPDATED',
      entityType: 'Business',
      entityId: businessId,
      after: { name: updated.name, invoicePrefix: updated.invoicePrefix },
    });

    return updated;
  }

  async listBusinessStaff(user: AuthenticatedUser, businessId: string) {
    if (!user.isSuperAdmin) {
      const hasMembership = user.memberships.some(
        (m) => m.businessId === businessId,
      );
      if (!hasMembership) {
        throw new ForbiddenException(
          'You do not have access to this business workspace.',
        );
      }
    }

    const [memberships, superAdmins] = await Promise.all([
      this.prisma.client.businessMembership.findMany({
        where: { organizationId: user.organizationId, businessId, isActive: true },
        include: {
          user: { select: { id: true, fullName: true, email: true, isActive: true } },
        },
      }),
      this.prisma.client.user.findMany({
        where: { organizationId: user.organizationId, isSuperAdmin: true, isActive: true },
        select: { id: true, fullName: true, email: true },
      }),
    ]);

    const seen = new Set<string>();
    const staff: Array<{ id: string; fullName: string; email: string; role: string }> = [];
    for (const sa of superAdmins) {
      seen.add(sa.id);
      staff.push({ id: sa.id, fullName: sa.fullName, email: sa.email, role: 'SUPER_ADMIN' });
    }
    for (const m of memberships) {
      if (!m.user.isActive || seen.has(m.user.id)) continue;
      seen.add(m.user.id);
      staff.push({
        id: m.user.id,
        fullName: m.user.fullName,
        email: m.user.email,
        role: m.role,
      });
    }
    return staff;
  }

  async updateConnector(
    user: AuthenticatedUser,
    businessId: string,
    connectorId: string,
    dto: UpdateWebsiteConnectorDto,
  ) {
    const existing = await this.prisma.client.websiteConnector.findFirst({
      where: {
        id: connectorId,
        organizationId: user.organizationId,
        businessId,
      },
    });
    if (!existing) {
      throw new NotFoundException('Website connector not found.');
    }

    const updated = await this.prisma.client.websiteConnector.update({
      where: { id: connectorId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.webhookUrl !== undefined
          ? { webhookUrl: dto.webhookUrl.trim() || null }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      select: {
        id: true,
        name: true,
        platform: true,
        domain: true,
        apiKeyPrefix: true,
        webhookUrl: true,
        isActive: true,
        lastEventAt: true,
        createdAt: true,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'WEBSITE_CONNECTOR_UPDATED',
      entityType: 'WebsiteConnector',
      entityId: updated.id,
      after: {
        name: updated.name,
        webhookUrl: updated.webhookUrl,
        isActive: updated.isActive,
      },
    });

    return updated;
  }

  async listConnectorDeliveries(
    user: AuthenticatedUser,
    businessId: string,
    connectorId?: string,
    limit = 40,
  ) {
    return this.webhooks.listDeliveries(
      user.organizationId,
      businessId,
      connectorId,
      limit,
    );
  }

  async replayConnectorDelivery(
    user: AuthenticatedUser,
    businessId: string,
    logId: string,
  ) {
    return this.webhooks.replayDelivery(user.organizationId, businessId, logId);
  }

  async testConnectorWebhook(
    user: AuthenticatedUser,
    businessId: string,
    connectorId: string,
  ) {
    return this.webhooks.sendTestPing(
      user.organizationId,
      businessId,
      connectorId,
    );
  }

  async listSkuMappings(user: AuthenticatedUser, businessId: string) {
    return this.prisma.client.externalSkuMapping.findMany({
      where: { organizationId: user.organizationId, businessId },
      include: {
        variant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            retailPricePoisha: true,
            product: { select: { id: true, name: true } },
          },
        },
        connector: {
          select: { id: true, name: true, domain: true },
        },
      },
      orderBy: { externalSku: 'asc' },
    });
  }

  async upsertSkuMapping(
    user: AuthenticatedUser,
    businessId: string,
    dto: UpsertExternalSkuMappingDto,
  ) {
    const externalSku = dto.externalSku.trim();
    const variant = await this.prisma.client.productVariant.findFirst({
      where: {
        id: dto.variantId,
        organizationId: user.organizationId,
        businessId,
      },
      select: { id: true, sku: true },
    });
    if (!variant) {
      throw new NotFoundException('Target ProductVariant not found in this business.');
    }

    const mapping = await this.prisma.client.externalSkuMapping.upsert({
      where: {
        businessId_externalSku: {
          businessId,
          externalSku,
        },
      },
      create: {
        organizationId: user.organizationId,
        businessId,
        connectorId: dto.connectorId ?? null,
        externalSku,
        variantId: variant.id,
        note: dto.note?.trim() || null,
      },
      update: {
        connectorId: dto.connectorId ?? null,
        variantId: variant.id,
        note: dto.note?.trim() || null,
      },
      include: {
        variant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            product: { select: { id: true, name: true } },
          },
        },
        connector: {
          select: { id: true, name: true, domain: true },
        },
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'EXTERNAL_SKU_MAPPING_UPSERTED',
      entityType: 'ExternalSkuMapping',
      entityId: mapping.id,
      after: { externalSku, variantId: variant.id, canonicalSku: variant.sku },
    });

    return mapping;
  }

  async deleteSkuMapping(
    user: AuthenticatedUser,
    businessId: string,
    mappingId: string,
  ) {
    const existing = await this.prisma.client.externalSkuMapping.findFirst({
      where: {
        id: mappingId,
        organizationId: user.organizationId,
        businessId,
      },
    });
    if (!existing) {
      throw new NotFoundException('External SKU mapping not found.');
    }

    await this.prisma.client.externalSkuMapping.delete({
      where: { id: mappingId },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'EXTERNAL_SKU_MAPPING_DELETED',
      entityType: 'ExternalSkuMapping',
      entityId: mappingId,
      before: { externalSku: existing.externalSku, variantId: existing.variantId },
    });

    return { deleted: true, id: mappingId };
  }
}
