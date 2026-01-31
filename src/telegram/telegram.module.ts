import { Module } from '@nestjs/common';
import { AdvertisementsModule } from '../advertisements/advertisements.module';
import { TelegramService } from './telegram.service';

@Module({
  imports: [AdvertisementsModule],
  providers: [TelegramService],
})
export class TelegramModule {}
