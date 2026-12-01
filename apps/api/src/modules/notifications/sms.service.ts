import { Injectable, Logger } from '@nestjs/common';
import { IntegrationProvider, SmsStatus } from '@biznex/database';
import { loggedFetch } from '@biznex/logger';
import {
  normalizeBdPhone,
  parseOperationalSettings,
  poishaToBdt,
  renderMessageTemplate,
} from '@biznex/shared';
import { CredentialVaultService } from '../../common/crypto/credential-vault.service';
import { apiNestLogger } from '../../common/logging/logging.module';
import { PrismaService } from '../../common/prisma/prisma.service';

const smsLogger = apiNestLogger.getLogger().child('SmsService');

export type OrderSmsLifecycleEvent =
  | 'ORDER_PLACED'
  | 'ORDER_CONFIRMED'
  | 'ORDER_DISPATCHED'
  | 'ORDER_DELIVERED';

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vault: CredentialVaultService,
  ) {}

  async listLogs(organizationId: string, businessId: string, limit = 100) {
    return this.prisma.client.smsLog.findMany({
      where: { organizationId, businessId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(250, Math.max(1, limit)),
    });
  }

  async sendSms(params: {
    organizationId: string;
    businessId: string;
    phone: string;
    message: string;
    eventType: string;
    orderId?: string;
  }) {
    const normalizedPhone =
      normalizeBdPhone(params.phone) || params.phone.replace(/[^\d]/g, '');

    const cred = await this.prisma.client.integrationCredential.findFirst({
      where: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        provider: IntegrationProvider.SMS_GATEWAY,
        isActive: true,
      },
      orderBy: { updatedAt: 'desc' },
    });

    if (!cred) {
      return this.prisma.client.smsLog.create({
        data: {
          organizationId: params.organizationId,
          businessId: params.businessId,
          orderId: params.orderId ?? null,
          recipientPhone: normalizedPhone,
          eventType: params.eventType,
          message: params.message,
          provider: 'BULKSMSBD',
          status: SmsStatus.SIMULATED,
          providerResponse:
            'Simulated (SMS_GATEWAY credentials not configured in Vault)',
        },
      });
    }

    const secrets = this.vault.decryptJson<Record<string, string>>({
      ciphertext: cred.encryptedPayload,
      iv: cred.iv,
      authTag: cred.authTag,
    });

    const apiKey = secrets.apiKey || '';
    const senderId = secrets.senderId || '';
    const apiUrl = secrets.apiUrl || 'https://bulksmsbd.net/api/smsapi';

    let status: SmsStatus = SmsStatus.FAILED;
    let providerResponse = '';

    try {
      const formData = new URLSearchParams();
      formData.append('api_key', apiKey);
      formData.append('senderid', senderId);
      formData.append('number', normalizedPhone);
      formData.append('message', params.message);

      const res = await loggedFetch(
        smsLogger,
        apiUrl,
        {
          method: 'POST',
          body: formData,
          signal: AbortSignal.timeout(8_000),
        },
        { provider: 'BULKSMSBD', target: params.eventType },
      );

      const rawText = await res.text().catch(() => '');
      providerResponse = rawText.slice(0, 500);

      try {
        const parsed = JSON.parse(rawText) as { response_code?: number };
        if (parsed.response_code === 202 || (res.ok && !parsed.response_code)) {
          status = SmsStatus.SENT;
        }
      } catch {
        if (res.ok) status = SmsStatus.SENT;
      }
    } catch (err) {
      providerResponse =
        err instanceof Error ? err.message : 'BulkSMSBD request failed';
      this.logger.warn(`SMS dispatch failed (${normalizedPhone}): ${providerResponse}`);
    }

    return this.prisma.client.smsLog.create({
      data: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        orderId: params.orderId ?? null,
        recipientPhone: normalizedPhone,
        eventType: params.eventType,
        message: params.message,
        provider: 'BULKSMSBD',
        status,
        providerResponse,
      },
    });
  }

  async sendOrderLifecycleSms(params: {
    organizationId: string;
    businessId: string;
    orderId: string;
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    totalPoisha: bigint;
    trackingUrl?: string | null;
    eventType: OrderSmsLifecycleEvent;
  }) {
    try {
      const business = await this.prisma.client.business.findFirst({
        where: { id: params.businessId, organizationId: params.organizationId },
        select: { name: true, operationalSettings: true },
      });
      if (!business) return null;

      const settings = parseOperationalSettings(business.operationalSettings);
      const { smsRules } = settings;

      let enabled = false;
      let template = '';
      switch (params.eventType) {
        case 'ORDER_PLACED':
          enabled = smsRules.onOrderPlaced;
          template = smsRules.templates.placed;
          break;
        case 'ORDER_CONFIRMED':
          enabled = smsRules.onOrderConfirmed;
          template = smsRules.templates.confirmed;
          break;
        case 'ORDER_DISPATCHED':
          enabled = smsRules.onOrderDispatched;
          template = smsRules.templates.dispatched;
          break;
        case 'ORDER_DELIVERED':
          enabled = smsRules.onOrderDelivered;
          template = smsRules.templates.delivered;
          break;
      }

      if (!enabled || !template) return null;

      const rendered = renderMessageTemplate(template, {
        name: params.customerName,
        orderNumber: params.orderNumber,
        total: poishaToBdt(params.totalPoisha),
        trackingUrl: params.trackingUrl || 'Pending courier link',
        businessName: business.name,
      });

      return await this.sendSms({
        organizationId: params.organizationId,
        businessId: params.businessId,
        orderId: params.orderId,
        phone: params.customerPhone,
        eventType: params.eventType,
        message: rendered,
      });
    } catch (err) {
      this.logger.warn(
        `Lifecycle SMS failed silently: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }
}
