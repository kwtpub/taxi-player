import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Telegraf } from 'telegraf';
import { AdvertisementsService } from '../advertisements/advertisements.service';

@Injectable()
export class TelegramService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramService.name);
  private bot: Telegraf | null = null;

  constructor(private readonly advertisements: AdvertisementsService) {}

  async onModuleInit() {
    if (process.env.TELEGRAM_ENABLED === 'false') {
      this.logger.warn('TELEGRAM_ENABLED=false; telegram bot disabled.');
      return;
    }

    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) {
      this.logger.warn('TELEGRAM_BOT_TOKEN not set; telegram bot disabled.');
      return;
    }

    this.bot = new Telegraf(token);

    this.bot.start(async (ctx) => {
      await ctx.reply(
        'Send a video with caption:\n' +
          'title: <name>\n' +
          'expires: <YYYY-MM-DD or ISO datetime>',
      );
    });

    this.bot.on('video', async (ctx) => {
      if (!this.isAllowed(ctx.chat?.id)) {
        await ctx.reply('Access denied.');
        return;
      }

      const caption = ctx.message.caption ?? '';
      const parsed = this.parseCaption(caption);
      if (!parsed) {
        await ctx.reply(
          'Invalid caption. Use:\n' +
            'title: <name>\n' +
            'expires: <YYYY-MM-DD or ISO datetime>',
        );
        return;
      }

      try {
        const fileId = ctx.message.video.file_id;
        const fileLink = await ctx.telegram.getFileLink(fileId);
        const response = await fetch(fileLink.href);
        if (!response.ok) {
          throw new Error(`Failed to download file: ${response.status}`);
        }

        const arrayBuffer = await response.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const fileName = ctx.message.video.file_name;
        const contentType = ctx.message.video.mime_type;

        const ad = await this.advertisements.createFromTelegram({
          title: parsed.title,
          expiresAt: parsed.expiresAt,
          contentType,
          fileName,
          buffer,
        });

        await ctx.reply(`Saved advertisement ${ad.id}`);
      } catch (error) {
        this.logger.error('Failed to handle video', error as Error);
        await ctx.reply('Failed to save advertisement.');
      }
    });

    this.bot.catch((error) => {
      this.logger.error('Telegram bot error', error);
    });

    const launchTimeoutMs =
      Number(process.env.TELEGRAM_LAUNCH_TIMEOUT_MS) || 10000;
    let timeoutId: NodeJS.Timeout | undefined;
    try {
      this.logger.log('Telegram bot launching');
      const startedAt = Date.now();
      await Promise.race([
        this.bot.launch(),
        new Promise((_, reject) => {
          timeoutId = setTimeout(
            () =>
              reject(
                new Error(
                  `Telegram bot launch timeout after ${launchTimeoutMs}ms`,
                ),
              ),
            launchTimeoutMs,
          );
        }),
      ]);
      this.logger.log(`Telegram bot started in ${Date.now() - startedAt}ms`);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  async onModuleDestroy() {
    if (this.bot) {
      await this.bot.stop();
      this.logger.log('Telegram bot stopped.');
    }
  }

  private parseCaption(
    caption: string,
  ): { title: string; expiresAt: Date } | null {
    const lines = caption
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const titleLine = lines.find((line) => line.toLowerCase().startsWith('title:'));
    const expiresLine = lines.find((line) =>
      line.toLowerCase().startsWith('expires:'),
    );

    if (!titleLine || !expiresLine) {
      return null;
    }

    const title = titleLine.slice('title:'.length).trim();
    const expiresRaw = expiresLine.slice('expires:'.length).trim();
    if (!title || !expiresRaw) {
      return null;
    }

    const expiresAt = new Date(expiresRaw);
    if (Number.isNaN(expiresAt.getTime())) {
      return null;
    }

    return { title, expiresAt };
  }

  private isAllowed(chatId?: number): boolean {
    const allowedRaw = process.env.TELEGRAM_ALLOWED_CHAT_IDS;
    if (!allowedRaw) {
      return true;
    }

    if (typeof chatId !== 'number') {
      return false;
    }

    const allowed = allowedRaw
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => !Number.isNaN(value));

    return allowed.includes(chatId);
  }
}
