import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppointmentsModule } from '../../appointments/appointments.module';
import { BranchesModule } from '../../branches/branches.module';
import { CatalogModule } from '../../catalog/catalog.module';
import { CustomersModule } from '../../customers/customers.module';
import { LoyaltyModule } from '../../loyalty/loyalty.module';
import { CustomerStrictAuthGuard } from './customer-assistant.auth.guard';
import { CustomerAssistantController } from './customer-assistant.controller';
import { CustomerAssistantLimiter } from './customer-assistant.guard';
import { CustomerAssistantService } from './customer-assistant.service';
import { CustomerActionTokenService } from './customer-assistant.token';
import { CustomerChatConversation, CustomerChatMessage } from './customer-chat.entities';
import { CustomerChatHistoryService } from './customer-chat-history.service';

/**
 * Cô lập quyền tối thiểu (Least Privilege DI):
 * TUYỆT ĐỐI không import ReportsModule, InventoryModule, EmployeesModule,
 * SessionsModule, BillingModule, PayrollModule, OperationsModule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([CustomerChatConversation, CustomerChatMessage]),
    AppointmentsModule,
    CatalogModule,
    BranchesModule,
    LoyaltyModule,
    CustomersModule,
  ],
  controllers: [CustomerAssistantController],
  providers: [
    { provide: CustomerAssistantLimiter, useFactory: () => new CustomerAssistantLimiter() },
    { provide: CustomerActionTokenService, useFactory: () => new CustomerActionTokenService() },
    CustomerAssistantService,
    CustomerChatHistoryService,
    CustomerStrictAuthGuard,
  ],
})
export class CustomerAssistantModule {}
