import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards, Request, BadRequestException } from '@nestjs/common';
import { TemplatesService } from './templates.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

const STAFF_ROLES = ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'];

@UseGuards(JwtAuthGuard)
@Controller('templates')
export class TemplatesController {
  constructor(private templatesService: TemplatesService) {}

  @Get()
  list(@Request() req: any) {
    return this.templatesService.list(req.user.userId);
  }

  @Get(':id/variables')
  variables(@Param('id') id: string) {
    return this.templatesService.variablesOf(id);
  }

  @Post()
  create(@Body() body: { name: string; kind: string; content: string; global?: boolean }, @Request() req: any) {
    return this.templatesService.create(req.user.userId, STAFF_ROLES.includes(req.user.role), body);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: { name?: string; content?: string }, @Request() req: any) {
    return this.templatesService.update(id, req.user.userId, STAFF_ROLES.includes(req.user.role), body);
  }

  @Delete(':id')
  delete(@Param('id') id: string, @Request() req: any) {
    return this.templatesService.delete(id, req.user.userId, STAFF_ROLES.includes(req.user.role));
  }

  /** Description d'un pack de films (ordre chronologique de sortie). */
  @Post('generate-pack')
  generatePack(@Body() body: { films: any[]; values?: Record<string, string> }) {
    return this.templatesService.generatePack({ films: body?.films ?? [], values: body?.values ?? {} });
  }

  @Post('generate')
  generate(@Body() body: { templateId?: string; content?: string; values: Record<string, string> }) {
    if (typeof body?.content === 'string' && body.content.length > 20_000) throw new BadRequestException('Modèle trop long (20 000 caractères au plus)');
    return this.templatesService.generate({ templateId: body.templateId, content: body.content, values: body.values ?? {} });
  }
}
