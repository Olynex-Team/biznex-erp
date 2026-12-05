import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, WebhookDeliveryStatus, WebsiteConnector } from '@biznex/database';
import { loggedFetch } from '@biznex/logger';
import { CredentialVaultService } from '../crypto/credential-vault.service';
import { apiNestLogger } from '../logging/logging.module';
import { PrismaService } from '../prisma/prisma.service';
import { QueueProducerService } from '../queues/queue-producer.service';
import {
  signWebhookPayload,
  truncateResponseSnippet,
} from './webhook-signature.util';

@Injectable()
export class WebhookDispatcherService {
  private readonly logger = new Logger(WebhookDispatcherService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vault: CredentialVaultService,
    @Optional() private readonly queues?: QueueProducerService,
  ) {}

  async deliverToConnector(
    connector: Pick<
      WebsiteConnector,
      | 'id'
      | 'organizationId'
      | 'businessId'
      | 'domain'
      | 'webhookUrl'
      | 'webhookSecretEncrypted'
      | 'webhookSecretIv'
      | 'webhookSecretAuthTag'
    >,
    eventName: string,
    payload: Record<string, unknown>,
    replayLogId?: string,
  ) {
    if (!connector.webhookUrl) {
      throw new BadRequestException(
        `Connector ${connector.domain} has no outbound webhookUrl configured.`,
      );
    }

    const envelope: Record<string, unknown> = replayLogId
      ? payload
      : {
          event: eventName,
          type: eventName,
          timestamp: new Date().toISOString(),
          ...payload,
        };

    const rawBody = JSON.stringify(envelope);
    let signature = '';
    if (
      connector.webhookSecretEncrypted &&
      connector.webhookSecretIv &&
      connector.webhookSecretAuthTag
    ) {
      const secret = this.vault.decryptString({
        ciphertext: connector.webhookSecretEncrypted,
        iv: connector.webhookSecretIv,
        authTag: connector.webhookSecretAuthTag,
      });
      signature = signWebhookPayload(rawBody, secret);
    }

    const startedAt = Date.now();
    let status: WebhookDeliveryStatus = WebhookDeliveryStatus.FAILED;
    let httpStatus: number | null = null;
    let responseSnippet: string | null = null;

    try {
      const res = await loggedFetch(
        apiNestLogger.getLogger().child('WebhookDispatch'),
        connector.webhookUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Biznex-Event': eventName,
            ...(signature ? { 'X-Biznex-Signature': signature } : {}),
          },
          body: rawBody,
          signal: AbortSignal.timeout(6000),
        },
        {
          provider: 'WEBHOOK',
          target: connector.domain,
          propagateRequestId: true,
        },
      );
      httpStatus = res.status;
      status = res.ok
        ? WebhookDeliveryStatus.SUCCESS
        : WebhookDeliveryStatus.FAILED;
      const responseText = await res.text().catch(() => '');
      responseSnippet =
        truncateResponseSnippet(responseText) ||
        (res.ok ? `HTTP ${res.status}` : `HTTP ${res.status} ${res.statusText}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      status = WebhookDeliveryStatus.FAILED;
      httpStatus = null;
      responseSnippet = truncateResponseSnippet(msg);
      this.logger.warn(
        `Outbound webhook failed for connector ${connector.domain} (${eventName}): ${msg}`,
      );
    }

    const durationMs = Math.max(0, Date.now() - startedAt);

    void this.prisma.client.websiteConnector
      .update({
        where: { id: connector.id },
        data: { lastEventAt: new Date() },
      })
      .catch(() => {});

    if (replayLogId) {
      return this.prisma.client.webhookDeliveryLog.update({
        where: { id: replayLogId },
        data: {
          status,
          httpStatus,
          responseSnippet,
          durationMs,
          attemptCount: { increment: 1 },
        },
        include: {
          connector: {
            select: { id: true, name: true, domain: true, platform: true },
          },
        },
      });
    }

    return this.prisma.client.webhookDeliveryLog.create({
      data: {
        organizationId: connector.organizationId,
        businessId: connector.businessId,
        connectorId: connector.id,
        eventName,
        targetUrl: connector.webhookUrl,
        payloadJson: envelope as Prisma.InputJsonValue,
        status,
        httpStatus,
        responseSnippet,
        durationMs,
        attemptCount: 1,
      },
      include: {
        connector: {
          select: { id: true, name: true, domain: true, platform: true },
        },
      },
    });
  }

  async broadcast(
    organizationId: string,
    businessId: string,
    eventName: string,
    payload: Record<string, unknown>,
  ) {
    try {
      const connectors = await this.prisma.client.websiteConnector.findMany({
        where: {
          organizationId,
          businessId,
          isActive: true,
          webhookUrl: { not: null },
        },
      });
      if (connectors.length === 0) return [];

      // If BullMQ + Redis is configured, offload delivery with 5x exponential backoff to apps/worker
      if (this.queues?.isEnabled()) {
        const queuedResults = await Promise.allSettled(
          connectors
            .filter((c) => Boolean(c.webhookUrl))
            .map(async (c) => {
              const enq = await this.queues!.enqueueWebhookDelivery({
                organizationId,
                businessId,
                connectorId: c.id,
                event: eventName,
                targetUrl: c.webhookUrl!,
                payload,
              });
              if (enq.queued) {
                return { queued: true, connectorId: c.id, jobId: enq.jobId };
              }
              return this.deliverToConnector(c, eventName, payload);
            }),
        );
        return queuedResults;
      }

      return await Promise.allSettled(
        connectors
          .filter((c) => Boolean(c.webhookUrl))
          .map((c) => this.deliverToConnector(c, eventName, payload)),
      );
    } catch (err) {
      this.logger.warn(
        `Webhook broadcast error (${eventName}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return [];
    }
  }

  async listDeliveries(
    organizationId: string,
    businessId: string,
    connectorId?: string,
    limit = 40,
  ) {
    const safeLimit = Math.min(100, Math.max(1, Number(limit || 40)));
    return this.prisma.client.webhookDeliveryLog.findMany({
      where: {
        organizationId,
        businessId,
        ...(connectorId ? { connectorId } : {}),
      },
      include: {
        connector: {
          select: { id: true, name: true, domain: true, platform: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });
  }

  async replayDelivery(
    organizationId: string,
    businessId: string,
    logId: string,
  ) {
    const log = await this.prisma.client.webhookDeliveryLog.findFirst({
      where: { id: logId, organizationId, businessId },
      include: { connector: true },
    });
    if (!log) {
      throw new NotFoundException('Webhook delivery log entry not found.');
    }
    if (!log.connector.webhookUrl) {
      throw new BadRequestException(
        `Connector ${log.connector.domain} no longer has a webhookUrl configured.`,
      );
    }

    const payload =
      log.payloadJson && typeof log.payloadJson === 'object'
        ? (log.payloadJson as Record<string, unknown>)
        : { event: log.eventName };

    return this.deliverToConnector(
      log.connector,
      log.eventName,
      payload,
      log.id,
    );
  }

  async sendTestPing(
    organizationId: string,
    businessId: string,
    connectorId: string,
  ) {
    const connector = await this.prisma.client.websiteConnector.findFirst({
      where: { id: connectorId, organizationId, businessId },
    });
    if (!connector) {
      throw new NotFoundException('Website connector not found.');
    }
    if (!connector.webhookUrl) {
      throw new BadRequestException(
        'Configure a Webhook URL on this connector before sending a test ping.',
      );
    }

    return this.deliverToConnector(connector, 'webhook.test', {
      connectorId: connector.id,
      domain: connector.domain,
      message: 'Biznex ERP webhook ping',
    });
  }
}
