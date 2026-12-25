import { ReviewsModule } from './reviews/reviews.module';
import { PortfolioModule } from './portfolio/portfolio.module';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { dbOptions } from './entities';
import { BranchesModule } from './branches/branches.module';
import { LoyaltyModule } from './loyalty/loyalty.module';
import { AuthGuard } from './common/auth.guard';
import { RateLimitGuard } from './common/rate-limit';
import { RateLimitModule } from './common/rate-limit';
import { SharedModule } from './common/shared.services';
import { AuthModule } from './auth/auth.module';
import { CatalogModule } from './catalog/catalog.module';
import { EmployeesModule } from './employees/employees.module';
import { CustomersModule } from './customers/customers.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { SessionsModule } from './sessions/sessions.module';
import { BillingModule } from './billing/billing.module';
import { InventoryModule } from './inventory/inventory.module';
import { ReportsModule } from './reports/reports.module';
import { OperationsModule } from './operations/operations.module';
import { RetentionModule } from './operations/retention.module';
import { PayrollModule } from './payroll/payroll.module';
import { RealtimeModule } from './realtime/realtime.module';
import { AssistantModule } from './assistant/assistant.module';
import { CustomerAssistantModule } from './assistant/customer/customer-assistant.module';
import { TabletModule } from './tablet/tablet.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: () => dbOptions(process.env),
    }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({ secret: c.get('JWT_SECRET', 'dev-secret'), signOptions: { expiresIn: '12h' } }),
    }),
    RateLimitModule,
    ReviewsModule,
    PortfolioModule,
    SharedModule,
    BranchesModule,
    LoyaltyModule,
    AuthModule,
    CatalogModule,
    EmployeesModule,
    CustomersModule,
    AppointmentsModule,
    SessionsModule,
    BillingModule,
    InventoryModule,
    ReportsModule,
    OperationsModule,
    RetentionModule,
    PayrollModule,
    RealtimeModule,
    AssistantModule,
    CustomerAssistantModule,
    TabletModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
