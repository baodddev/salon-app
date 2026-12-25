import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, Roles } from '../common/auth.decorators';
import { STAFF_ROLES } from '../common/enums';
import { AssistantService } from './staff-assistant.service';
import { AssistantConfirmDto, AssistantQueryDto } from './staff-assistant.types';

@ApiTags('assistant')
@Controller('assistant')
export class AssistantController {
  constructor(private readonly svc: AssistantService) {}

  @Roles(...STAFF_ROLES)
  @Get('meta')
  meta(@CurrentUser() u: AuthUser) {
    return this.svc.meta(u);
  }

  @Roles(...STAFF_ROLES)
  @Post('query')
  query(@Body() dto: AssistantQueryDto, @CurrentUser() u: AuthUser) {
    return this.svc.query(dto, u);
  }

  @Roles(...STAFF_ROLES)
  @Post('confirm')
  confirm(@Body() dto: AssistantConfirmDto, @CurrentUser() u: AuthUser) {
    return this.svc.confirm(dto, u);
  }
}
