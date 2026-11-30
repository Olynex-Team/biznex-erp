import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../common/prisma/prisma.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'System health and Supabase PostgreSQL connectivity check' })
  async check() {
    let database: 'connected' | 'unconfigured' | 'error' = 'unconfigured';
    if (process.env.DATABASE_URL) {
      try {
        await this.prisma.client.$queryRaw`SELECT 1`;
        database = 'connected';
      } catch {
        database = 'error';
      }
    }

    return {
      status: database === 'error' ? 'degraded' : 'ok',
      service: 'biznex-erp-api',
      version: '0.1.0',
      timezone: process.env.APP_TIMEZONE || 'Asia/Dhaka',
      database,
      timestamp: new Date().toISOString(),
    };
  }
}
