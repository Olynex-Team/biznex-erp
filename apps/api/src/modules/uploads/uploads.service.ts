import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);
  private readonly localRoot: string;

  constructor(private readonly config: ConfigService) {
    this.localRoot = path.resolve(
      process.cwd(),
      this.config.get<string>('UPLOADS_LOCAL_DIR') || 'uploads/receipts',
    );
  }

  private getSigningSecret(): string {
    return (
      this.config.get<string>('JWT_ACCESS_SECRET') ||
      process.env.JWT_ACCESS_SECRET ||
      'biznex-dev-upload-secret'
    );
  }

  signFileAccess(orgId: string, fileName: string): string {
    return createHmac('sha256', this.getSigningSecret())
      .update(`${orgId}/${fileName}`)
      .digest('hex')
      .slice(0, 32);
  }

  verifyFileAccess(orgId: string, fileName: string, sig: string): boolean {
    if (!sig) return false;
    const expected = this.signFileAccess(orgId, fileName);
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  /**
   * Uploads a receipt/document (PDF, JPG, PNG, WEBP up to 5 MB).
   * Uses Cloudflare R2 / AWS S3 (SigV4 PUT) when S3_* env vars are configured,
   * otherwise persists to local disk and returns a signed `/api/v1/uploads/files/...` URL.
   */
  async uploadReceipt(params: {
    organizationId: string;
    fileName?: string;
    mimeType: string;
    dataBase64: string;
    apiBaseUrl?: string;
  }): Promise<{ url: string; storage: 'S3_R2' | 'LOCAL'; bytes: number; mimeType: string }> {
    const normalizedMime = params.mimeType.trim().toLowerCase();
    const ext = ALLOWED_MIME_TO_EXT[normalizedMime];
    if (!ext) {
      throw new BadRequestException(
        'Unsupported file format. Only JPG, PNG, WEBP, and PDF receipts are allowed.',
      );
    }

    // Strip optional data URI prefix (`data:image/png;base64,...`)
    const cleanBase64 = params.dataBase64.includes(',')
      ? params.dataBase64.split(',').pop() || ''
      : params.dataBase64;
    const buffer = Buffer.from(cleanBase64.trim(), 'base64');

    if (buffer.length === 0) {
      throw new BadRequestException('Uploaded file is empty.');
    }
    if (buffer.length > MAX_BYTES) {
      throw new BadRequestException('Receipt attachment exceeds 5 MB limit.');
    }

    const safeFileName = `${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
    const objectKey = `receipts/${params.organizationId}/${safeFileName}`;

    // Attempt S3 / Cloudflare R2 SigV4 upload when configured
    const s3Endpoint = (this.config.get<string>('S3_ENDPOINT') || '').replace(/\/+$/, '');
    const s3Bucket = (this.config.get<string>('S3_BUCKET') || '').trim();
    const s3AccessKey = (this.config.get<string>('S3_ACCESS_KEY_ID') || '').trim();
    const s3SecretKey = (this.config.get<string>('S3_SECRET_ACCESS_KEY') || '').trim();
    const s3Region = (this.config.get<string>('S3_REGION') || 'auto').trim();
    const s3PublicBase = (this.config.get<string>('S3_PUBLIC_BASE_URL') || '').replace(/\/+$/, '');

    if (s3Endpoint && s3Bucket && s3AccessKey && s3SecretKey) {
      const targetUrl = `${s3Endpoint}/${s3Bucket}/${objectKey}`;
      const parsed = new URL(targetUrl);
      const now = new Date();
      const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
      const dateStamp = amzDate.slice(0, 8);
      const payloadHash = sha256Hex(buffer);

      const canonicalHeaders =
        `content-type:${normalizedMime}\n` +
        `host:${parsed.host}\n` +
        `x-amz-content-sha256:${payloadHash}\n` +
        `x-amz-date:${amzDate}\n`;
      const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
      const canonicalRequest = [
        'PUT',
        parsed.pathname,
        '',
        canonicalHeaders,
        signedHeaders,
        payloadHash,
      ].join('\n');

      const credentialScope = `${dateStamp}/${s3Region}/s3/aws4_request`;
      const stringToSign = [
        'AWS4-HMAC-SHA256',
        amzDate,
        credentialScope,
        sha256Hex(canonicalRequest),
      ].join('\n');

      const kDate = hmacSha256(`AWS4${s3SecretKey}`, dateStamp);
      const kRegion = hmacSha256(kDate, s3Region);
      const kService = hmacSha256(kRegion, 's3');
      const kSigning = hmacSha256(kService, 'aws4_request');
      const signature = createHmac('sha256', kSigning)
        .update(stringToSign)
        .digest('hex');

      const authHeader =
        `AWS4-HMAC-SHA256 Credential=${s3AccessKey}/${credentialScope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`;

      const res = await fetch(targetUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': normalizedMime,
          'x-amz-content-sha256': payloadHash,
          'x-amz-date': amzDate,
          Authorization: authHeader,
        },
        body: buffer,
        signal: AbortSignal.timeout(15_000),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        this.logger.warn(`S3/R2 upload HTTP ${res.status}: ${text.slice(0, 200)}`);
        throw new BadRequestException(
          `Object storage upload failed (HTTP ${res.status}).`,
        );
      }

      const publicUrl = s3PublicBase
        ? `${s3PublicBase}/${objectKey}`
        : targetUrl;

      return {
        url: publicUrl,
        storage: 'S3_R2',
        bytes: buffer.length,
        mimeType: normalizedMime,
      };
    }

    // Local disk storage fallback with HMAC-signed read URL
    const orgDir = path.join(this.localRoot, params.organizationId);
    await mkdir(orgDir, { recursive: true });
    await writeFile(path.join(orgDir, safeFileName), buffer);

    const sig = this.signFileAccess(params.organizationId, safeFileName);
    const relativePath = `/api/v1/uploads/files/${encodeURIComponent(params.organizationId)}/${encodeURIComponent(safeFileName)}?sig=${sig}`;
    const url = params.apiBaseUrl
      ? `${params.apiBaseUrl.replace(/\/+$/, '')}${relativePath}`
      : relativePath;

    return {
      url,
      storage: 'LOCAL',
      bytes: buffer.length,
      mimeType: normalizedMime,
    };
  }

  async readLocalReceipt(
    orgId: string,
    fileName: string,
    sig: string,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    if (
      !/^[a-zA-Z0-9_-]+$/.test(orgId) ||
      !/^[a-zA-Z0-9._-]+$/.test(fileName) ||
      fileName.includes('..')
    ) {
      throw new BadRequestException('Invalid file path.');
    }
    if (!this.verifyFileAccess(orgId, fileName, sig)) {
      throw new ForbiddenException('Invalid or expired receipt signature.');
    }

    const fullPath = path.join(this.localRoot, orgId, fileName);
    try {
      const buffer = await readFile(fullPath);
      const ext = path.extname(fileName).slice(1).toLowerCase();
      const contentType =
        ext === 'pdf'
          ? 'application/pdf'
          : ext === 'png'
            ? 'image/png'
            : ext === 'webp'
              ? 'image/webp'
              : 'image/jpeg';
      return { buffer, contentType };
    } catch {
      throw new NotFoundException('Receipt file not found.');
    }
  }
}
