import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { ApiThrottlerGuard } from './common/guards/api-throttler.guard';
import { AuthModule } from './auth/auth.module';
import { AnonymityModule } from './anonymity/anonymity.module';
import { UsersModule } from './users/users.module';
import { TorrentsModule } from './torrents/torrents.module';
import { TrackerModule } from './tracker/tracker.module';
import { StatsModule } from './stats/stats.module';
import { ForumModule } from './forum/forum.module';
import { MessagesModule } from './messages/messages.module';
import { RequestsModule } from './requests/requests.module';
import { AdminModule } from './admin/admin.module';
import { LockdownModule } from './lockdown/lockdown.module';
import { ImporterModule } from './importer/importer.module';
import { CategoriesModule } from './categories/categories.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { TemplatesModule } from './templates/templates.module';
import { NotificationsModule } from './notifications/notifications.module';
import { CollectionsModule } from './collections/collections.module';
import { FavoritesModule } from './favorites/favorites.module';
import { CommentsModule } from './comments/comments.module';
import { SettingsModule } from './settings/settings.service';
import { AuditModule } from './audit/audit.service';
import { SavedSearchesModule } from './saved-searches/saved-searches.module';
import { SubtitlesModule } from './subtitles/subtitles.module';
import { ReferralsModule } from './referrals/referrals.module';
import { MessageRequestsModule } from './message-requests/message-requests.module';
import { RecapModule } from './recap/recap.module';
import { SeriesFollowModule } from './series-follow/series-follow.module';
import { PushModule } from './push/push.module';
import { EconomyModule } from './economy/economy.module';
import { PotModule } from './pot/pot.module';
import { SocialModule } from './social/social.module';
import { MailModule } from './mail/mail.service';
import { SearchModule } from './search/search.module';
import { AdultModule } from './adult/adult.service';
import { ReportsModule } from './reports/reports.module';
import { BadgesModule } from './badges/badges.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { PublicApiModule } from './public-api/public-api.module';
import { TorznabModule } from './torznab/torznab.module';
import { ChatModule } from './chat/chat.module';
import { MonitoringModule } from './monitoring/monitoring.module';
import { LedgerModule } from './ledger/ledger.module';
import { CoversModule } from './covers/covers.module';
import { MetadataModule } from './metadata/metadata.module';
import { EntitiesModule } from './entities/entities.module';
import { FriendsModule } from './friends/friends.module';
import { DmModule } from './dm/dm.module';
import { StreamModule } from './stream/stream.module';
import { VodModule } from './vod/vod.module';
import { RadioModule } from './radio/radio.module';
import { PodcastsModule } from './podcasts/podcasts.module';
import { MusicModule } from './music/music.module';
import { WikiModule } from './wiki/wiki.module';
import { MessengerModule } from './messenger/messenger.module';
import { FamilyModule } from './family/family.module';
import { WatchHistoryModule } from './watch-history/watch-history.module';
import { PrismaModule } from './common/prisma.module';
import { MemberActivityModule } from './member-activity/member-activity.module';
import { UsageModule } from './usage/usage.module';
import { RoadmapModule } from './roadmap/roadmap.module';
import { SystemModule } from './system/system.module';
import { DonationsModule } from './donations/donations.module';
import { AntiCheatModule } from './anticheat/anticheat.module';
import { BackupModule } from './backup/backup.module';
import { EventThemesModule } from './event-themes/event-themes.module';
import { SportsModule } from './sports/sports.module';
import { LiveModule } from './live/live.module';
import { FoundersModule } from './founders/founders.module';
import { PlayersModule } from './players/players.module';
import { GamesModule } from './games/games.module';
import { UploadCreditModule } from './upload-credit/upload-credit.module';
import { TeamsModule } from './teams/teams.module';
import { WallModule } from './wall/wall.module';
import { SupportModule } from './support/support.module';
import { TelegramModule } from './telegram/telegram.module';
import { SuggestionsModule } from './suggestions/suggestions.module';
import { WebmailModule } from './webmail/webmail.module';
import { MemberMailModule } from './member-mail/member-mail.module';

@Module({
  providers: [{ provide: APP_GUARD, useClass: ApiThrottlerGuard }],
  imports: [
    PrismaModule,
    ScheduleModule.forRoot(), // active les @Cron (snapshots ratio, purge peers)
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.API_RATE_LIMIT) || 1500 }]), // plafond général par IP (filet anti-abus, voir ApiThrottlerGuard)
    AuthModule,
    AnonymityModule,
    UsersModule,
    TorrentsModule,
    TrackerModule,
    StatsModule,
    ForumModule,
    MessagesModule,
    RequestsModule,
    AdminModule,
    LockdownModule,
    ImporterModule,
    CategoriesModule,
    AnnouncementsModule,
    TemplatesModule,
    NotificationsModule,
    CollectionsModule,
    FavoritesModule,
    CommentsModule,
    SettingsModule,
    AuditModule,
    SavedSearchesModule,
    SubtitlesModule,
    ReferralsModule,
    RecapModule,
    MessageRequestsModule,
    SeriesFollowModule,
    PushModule,
    EconomyModule,
    PotModule,
    SocialModule,
    MailModule,
    SearchModule,
    AdultModule,
    ReportsModule,
    BadgesModule,
    ApiKeysModule,
    PublicApiModule,
    TorznabModule,
    ChatModule,
    MonitoringModule,
    LedgerModule,
    CoversModule,
    MetadataModule,
    EntitiesModule,
    FriendsModule,
    DmModule,
    StreamModule,
    VodModule,
    RadioModule,
    PodcastsModule,
    MusicModule,
    WikiModule,
    MessengerModule,
    FamilyModule,
    WatchHistoryModule,
    MemberActivityModule,
    UsageModule,
    RoadmapModule,
    SystemModule,
    DonationsModule,
    AntiCheatModule,
    BackupModule,
    EventThemesModule,
    SportsModule,
    LiveModule,
    FoundersModule,
    PlayersModule,
    GamesModule,
    UploadCreditModule,
    TeamsModule,
    WallModule,
    SupportModule,
    TelegramModule,
    SuggestionsModule,
    WebmailModule,
    MemberMailModule,
  ],
})
export class AppModule {}
