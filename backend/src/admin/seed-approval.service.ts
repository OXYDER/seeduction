import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AuditService } from '../audit/audit.service';
import { jobMonitor } from '../common/utils/job-monitor';
import { AdminService } from './admin.service';

/** Chaque minute : approuve les torrents « en attente de seed » dont le seeder est arrivé (voir AdminService.approveSeeded). */
@Injectable()
export class SeedApprovalService {
  private readonly log = new Logger(SeedApprovalService.name);
  private running = false;

  constructor(private admin: AdminService, private audit: AuditService) {}

  @Cron('* * * * *')
  async tick() {
    if (this.running) return;
    this.running = true;
    jobMonitor.run('torrents.attente-seed', 60_000);
    try {
      const r = await this.admin.approveSeeded();
      for (const t of r.approved) await this.audit.log(null, 'TORRENT_APPROVE', { torrentId: t.id, name: t.name, auto: 'seed' });
    } catch (e) {
      jobMonitor.fail('torrents.attente-seed', e);
      this.log.warn(`Approbation à l'arrivée du seed : ${(e as Error).message}`);
    } finally { this.running = false; }
  }
}
