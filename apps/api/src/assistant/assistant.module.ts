import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { CustomersModule } from '../customers/customers.module';
import { EmployeesModule } from '../employees/employees.module';
import { InventoryModule } from '../inventory/inventory.module';
import { ReportsModule } from '../reports/reports.module';
import { SessionsModule } from '../sessions/sessions.module';
import { AssistantController } from './staff-assistant.controller';
import { AssistantService } from './staff-assistant.service';

export * from './staff-assistant.types';
export { AssistantService } from './staff-assistant.service';
export { AssistantController } from './staff-assistant.controller';

@Module({
  imports: [AppointmentsModule, ReportsModule, InventoryModule, EmployeesModule, SessionsModule, CustomersModule],
  controllers: [AssistantController],
  providers: [AssistantService],
})
export class AssistantModule {}
