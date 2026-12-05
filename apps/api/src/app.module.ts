import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import path from 'node:path';
import { PrismaModule } from './common/prisma/prisma.module';
import { LoggingModule } from './common/logging/logging.module';
import { CryptoModule } from './common/crypto/crypto.module';
import { AuditModule } from './common/audit/audit.module';
import { QueuesModule } from './common/queues/queues.module';
import { WebhooksModule } from './common/webhooks/webhooks.module';
import { HealthModule } from './modules/health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { BusinessesModule } from './modules/businesses/businesses.module';
import { UsersModule } from './modules/users/users.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { FraudModule } from './modules/fraud/fraud.module';
import { MotherModule } from './modules/mother/mother.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { OrdersModule } from './modules/orders/orders.module';
import { CustomersModule } from './modules/customers/customers.module';
import { CouponsModule } from './modules/coupons/coupons.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ConnectModule } from './modules/connect/connect.module';
import { CouriersModule } from './modules/couriers/couriers.module';
import { MarketingModule } from './modules/marketing/marketing.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { ProductionModule } from './modules/production/production.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { WorkforceModule } from './modules/workforce/workforce.module';
import { AssetsModule } from './modules/assets/assets.module';
import { B2bModule } from './modules/b2b/b2b.module';
import { ReportsModule } from './modules/reports/reports.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { AutomationModule } from './modules/automation/automation.module';
import { TaxModule } from './modules/tax/tax.module';
import { SaasModule } from './modules/saas/saas.module';
import { MobileModule } from './modules/mobile/mobile.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(__dirname, '../../../.env.local'),
        path.resolve(__dirname, '../../../.env'),
        path.resolve(process.cwd(), '.env.local'),
        path.resolve(process.cwd(), '.env'),
      ],
    }),
    LoggingModule,
    PrismaModule,
    CryptoModule,
    AuditModule,
    QueuesModule,
    WebhooksModule,
    HealthModule,
    AuthModule,
    BusinessesModule,
    UsersModule,
    LedgerModule,
    FraudModule,
    MotherModule,
    CatalogModule,
    InventoryModule,
    OrdersModule,
    CustomersModule,
    CouponsModule,
    NotificationsModule,
    ConnectModule,
    CouriersModule,
    MarketingModule,
    ExpensesModule,
    ProductionModule,
    ProcurementModule,
    WorkforceModule,
    AssetsModule,
    B2bModule,
    ReportsModule,
    UploadsModule,
    AutomationModule,
    TaxModule,
    SaasModule,
    MobileModule,
  ],
})
export class AppModule {}
