import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../appointments/appointments.module';
import { BranchesModule } from '../../branches/branches.module';
import { CatalogModule } from '../../catalog/catalog.module';
import { CustomersModule } from '../../customers/customers.module';
import { LoyaltyModule } from '../../loyalty/loyalty.module';
import { CustomerStrictAuthGuard } from './customer-assistant.auth.guard';
import { CustomerAssistantController } from './customer-assistant.controller';
import { CustomerAssistantService } from './customer-assistant.service';

/**
 * Cô lập quyền tối thiểu (Least Privilege DI):
 * TUYỆT ĐỐI không import ReportsModule, InventoryModule, EmployeesModule,
 * SessionsModule, BillingModule, PayrollModule, OperationsModule.
 */
@Module({
  imports: [AppointmentsModule, CatalogModule, BranchesModule, LoyaltyModule, CustomersModule],
  controllers: [CustomerAssistantController],
  providers: [CustomerAssistantService, CustomerStrictAuthGuard],
})
export class CustomerAssistantModule {}
