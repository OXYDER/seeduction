import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UsageService } from './usage.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';

@Controller()
export class UsageController {
  constructor(private usage: UsageService) {}

  /** Compteurs envoyés par le site (par paquets). Le membre n'est pas retenu. */
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('usage')
  @HttpCode(204)
  record(@Body() body: { events?: unknown }) {
    this.usage.record(body?.events);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OWNER')
  @Get('admin/usage')
  report(@Query('days') days?: string) {
    return this.usage.report(Number(days));
  }
}
