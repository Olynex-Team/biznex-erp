import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CredentialVaultService } from '../../common/crypto/credential-vault.service';

export interface ConnectedWebsiteContext {
  connectorId: string;
  organizationId: string;
  businessId: string;
  domain: string;
}

@Injectable()
export class WebsiteApiKeyGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vault: CredentialVaultService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      query?: Record<string, string | string[] | undefined>;
      websiteContext?: ConnectedWebsiteContext;
    }>();

    const headerKey = req.headers['x-biznex-api-key'];
    const queryKey = req.query?.apiKey;
    const rawKey = typeof headerKey === 'string' && headerKey.trim()
      ? headerKey
      : typeof queryKey === 'string'
        ? queryKey
        : '';
    const apiKey = rawKey.trim();
    if (!apiKey) {
      throw new UnauthorizedException(
        'Missing X-Biznex-Api-Key header (or ?apiKey=... query param for WooCommerce/Shopify webhooks).',
      );
    }

    const keyHash = this.vault.sha256(apiKey);
    const connector = await this.prisma.client.websiteConnector.findUnique({
      where: { apiKeyHash: keyHash },
      select: {
        id: true,
        organizationId: true,
        businessId: true,
        domain: true,
        isActive: true,
      },
    });

    if (!connector || !connector.isActive) {
      throw new UnauthorizedException('Invalid or inactive Website Connector API key.');
    }

    req.websiteContext = {
      connectorId: connector.id,
      organizationId: connector.organizationId,
      businessId: connector.businessId,
      domain: connector.domain,
    };

    void this.prisma.client.websiteConnector
      .update({
        where: { id: connector.id },
        data: { lastEventAt: new Date() },
      })
      .catch(() => {});

    return true;
  }
}
