import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { RecallTask, RecallTaskStatus, WaitlistEntry, WaitlistStatus } from './retention.entities';
import { RetentionService } from './retention.service';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { branchScope } from '../common/branch-scope';
import { Role } from '../common/enums';
import { VN_DATE_RE } from '../common/time';
import { PHONE_MSG, PHONE_RE } from '../common/validation';

export class UpdateRecallDto {
  @IsEnum(RecallTaskStatus) status: RecallTaskStatus;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class AddWaitlistDto {
  @IsOptional() @IsInt() branchId?: number;
  @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @Matches(PHONE_RE, { message: PHONE_MSG }) phone: string;
  @Matches(VN_DATE_RE, { message: 'desiredDate phải có dạng YYYY-MM-DD' }) desiredDate: string;
  @IsOptional() @IsString() @MaxLength(5) preferredTime?: string;
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) serviceIds: number[];
  @IsOptional() @IsInt() stylistId?: number | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@ApiTags('retention')
@Controller()
export class RetentionController {
  constructor(private readonly svc: RetentionService) {}

  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.RECEPTIONIST) @Get('retention/recalls')
  listRecalls(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string, @Query('status') status?: RecallTaskStatus) {
    return this.svc.listRecalls(branchScope(u, branchId), status);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.RECEPTIONIST) @Post('retention/recalls/generate')
  generateRecalls(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.svc.generateRecalls(branchScope(u, branchId), u);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.RECEPTIONIST) @Patch('retention/recalls/:id')
  updateRecall(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRecallDto, @CurrentUser() u: AuthUser) {
    return this.svc.updateRecall(id, dto, u);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.RECEPTIONIST) @Get('waitlist')
  listWaitlist(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string, @Query('date') date?: string, @Query('status') status?: WaitlistStatus) {
    return this.svc.listWaitlist(branchScope(u, branchId), date, status);
  }

  @Public() @Post('waitlist')
  addWaitlist(@Body() dto: AddWaitlistDto, @CurrentUser() u: AuthUser | null) {
    return this.svc.addWaitlist(dto, u);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.RECEPTIONIST) @Post('waitlist/:id/cancel')
  cancelWaitlist(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.svc.cancelWaitlist(id, u);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.RECEPTIONIST) @Post('waitlist/:id/notify')
  notifyWaitlist(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.svc.notifyWaitlist(id, u);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([RecallTask, WaitlistEntry])],
  controllers: [RetentionController],
  providers: [RetentionService],
  exports: [RetentionService],
})
export class RetentionModule {}
