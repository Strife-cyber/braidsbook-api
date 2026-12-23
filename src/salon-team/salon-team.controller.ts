import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { SalonParamsDto } from '../professionals/salon.contracts.js';
import { EmployeeService } from './employee.service.js';
import {
  ChangeRoleDto,
  CreateEmployeeDto,
  DepartureDto,
  ListTeamDto,
  TeamMemberDto,
  TeamMemberParamsDto,
  TeamPageDto,
} from './salon-team.contracts.js';
import { TeamMemberService } from './team-member.service.js';
import { TeamReader } from './team-reader.service.js';

@ApiTags('salon team')
@Controller('salons/:salonId')
export class SalonTeamController {
  constructor(
    private readonly reader: TeamReader,
    private readonly members: TeamMemberService,
    private readonly employees: EmployeeService,
  ) {}

  @Roles('hairdresser', 'salon_owner')
  @Get('hairdressers')
  @ZodSerializerDto(TeamPageDto)
  @ApiOkResponse({ type: TeamPageDto })
  list(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Query() query: ListTeamDto,
  ): Promise<TeamPageDto> {
    return this.reader.list(user.userId, salonId, query);
  }

  @Roles('hairdresser', 'salon_owner')
  @Get('hairdressers/:hairdresserId')
  @ZodSerializerDto(TeamMemberDto)
  @ApiOkResponse({ type: TeamMemberDto })
  getById(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId, hairdresserId }: TeamMemberParamsDto,
  ): Promise<TeamMemberDto> {
    return this.reader.one(user.userId, salonId, hairdresserId);
  }

  @Roles('salon_owner')
  @Post('employees')
  @ZodSerializerDto(TeamMemberDto)
  @ApiCreatedResponse({ type: TeamMemberDto })
  async createEmployee(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Body() input: CreateEmployeeDto,
  ): Promise<TeamMemberDto> {
    const hairdresserId = await this.employees.create(user.userId, salonId, input);
    return this.reader.one(user.userId, salonId, hairdresserId);
  }

  @Roles('salon_owner')
  @Post('hairdressers/:hairdresserId/approve')
  @HttpCode(200)
  @ZodSerializerDto(TeamMemberDto)
  @ApiOkResponse({ type: TeamMemberDto })
  async approve(@CurrentUser() user: CurrentUserData, @Param() target: TeamMemberParamsDto) {
    await this.members.approve(user.userId, target);
    return this.getById(user, target);
  }

  @Roles('salon_owner')
  @Post('hairdressers/:hairdresserId/suspend')
  @HttpCode(200)
  @ZodSerializerDto(TeamMemberDto)
  @ApiOkResponse({ type: TeamMemberDto })
  async suspend(@CurrentUser() user: CurrentUserData, @Param() target: TeamMemberParamsDto) {
    await this.members.suspend(user.userId, target);
    return this.getById(user, target);
  }

  @Roles('salon_owner')
  @Post('hairdressers/:hairdresserId/reactivate')
  @HttpCode(200)
  @ZodSerializerDto(TeamMemberDto)
  @ApiOkResponse({ type: TeamMemberDto })
  async reactivate(@CurrentUser() user: CurrentUserData, @Param() target: TeamMemberParamsDto) {
    await this.members.reactivate(user.userId, target);
    return this.getById(user, target);
  }

  @Roles('salon_owner')
  @Put('hairdressers/:hairdresserId/role')
  @ZodSerializerDto(TeamMemberDto)
  @ApiOkResponse({ type: TeamMemberDto })
  async changeRole(
    @CurrentUser() user: CurrentUserData,
    @Param() target: TeamMemberParamsDto,
    @Body() input: ChangeRoleDto,
  ) {
    await this.members.changeRole(user.userId, target, input);
    return this.getById(user, target);
  }

  @Roles('salon_owner')
  @Delete('hairdressers/:hairdresserId')
  @ZodSerializerDto(DepartureDto)
  @ApiOkResponse({ type: DepartureDto })
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param() target: TeamMemberParamsDto,
  ): Promise<DepartureDto> {
    return this.members.remove(user, target);
  }

  @Roles('hairdresser')
  @Post('leave')
  @HttpCode(200)
  @ZodSerializerDto(DepartureDto)
  @ApiOkResponse({ type: DepartureDto })
  leave(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
  ): Promise<DepartureDto> {
    return this.members.leave(user, salonId);
  }
}
