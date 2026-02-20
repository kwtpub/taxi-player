import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Advertisement, AdvertisementStatus } from '@prisma/client';
import { Telegraf } from 'telegraf';
import { Markup } from 'telegraf';
import { AdvertisementsService } from '../advertisements/advertisements.service';

@Injectable()
export class TelegramService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramService.name);
  private bot: Telegraf | null = null;
  private readonly pendingActions = new Map<
    number,
    { type: 'extend'; adId: string }
  >();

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

    const sendMainMenu = async (ctx: any) => {
      await ctx.reply(
        'Админка рекламы: выбери действие',
        Markup.inlineKeyboard([
          [Markup.button.callback('Создать', 'ad:create:help')],
          [Markup.button.callback('Все рекламы', 'ads:list')],
        ]),
      );
    };

    const sendCreateHelp = async (ctx: any) => {
      await ctx.reply(
        'Отправь видео или картинку с подписью:\n' +
          'title: <название>\n' +
          'expires: <YYYY-MM-DD или ISO>\n\n' +
          'Пример:\n' +
          'title: Промо баннер\n' +
          'expires: 2026-02-15T12:00:00Z',
      );
    };

    this.bot.start(async (ctx) => {
      await sendMainMenu(ctx);
    });

    this.bot.command('menu', async (ctx) => {
      await sendMainMenu(ctx);
    });

    this.bot.command('ads', async (ctx) => {
      await this.sendAdsList(ctx);
    });

    this.bot.command('create', async (ctx) => {
      await sendCreateHelp(ctx);
    });

    this.bot.on('video', async (ctx) => {
      if (!this.isAllowed(ctx.chat?.id)) {
        await ctx.reply('Доступ запрещен.');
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

    this.bot.on('photo', async (ctx) => {
      if (!this.isAllowed(ctx.chat?.id)) {
        await ctx.reply('Доступ запрещен.');
        return;
      }

      const caption = ctx.message.caption ?? '';
      const parsed = this.parseCaption(caption);
      if (!parsed) {
        await ctx.reply(
          'Неверная подпись. Используй:\n' +
            'title: <название>\n' +
            'expires: <YYYY-MM-DD или ISO>',
        );
        return;
      }

      try {
        const photo = ctx.message.photo?.[ctx.message.photo.length - 1];
        if (!photo?.file_id) {
          await ctx.reply('Не удалось получить фото.');
          return;
        }

        const file = await ctx.telegram.getFile(photo.file_id);
        const fileLink = await ctx.telegram.getFileLink(photo.file_id);
        const response = await fetch(fileLink.href);
        if (!response.ok) {
          throw new Error(`Failed to download file: ${response.status}`);
        }

        const arrayBuffer = await response.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const fileName = file.file_path ?? 'photo.jpg';
        const contentType = 'image/jpeg';

        const ad = await this.advertisements.createFromTelegram({
          title: parsed.title,
          expiresAt: parsed.expiresAt,
          contentType,
          fileName,
          buffer,
        });

        await ctx.reply(`Сохранена реклама ${ad.id}`);
      } catch (error) {
        this.logger.error('Failed to handle photo', error as Error);
        await ctx.reply('Не удалось сохранить рекламу.');
      }
    });

    this.bot.on('text', async (ctx) => {
      const chatId = ctx.chat?.id;
      if (typeof chatId !== 'number') {
        return;
      }

      const pending = this.pendingActions.get(chatId);
      if (!pending) {
        return;
      }

      const text = (ctx.message.text ?? '').trim();
      if (!text) {
        return;
      }

      if (text.toLowerCase() === 'отмена' || text === '/cancel') {
        this.pendingActions.delete(chatId);
        await ctx.reply('Действие отменено.');
        return;
      }

      if (pending.type === 'extend') {
        const expiresAt = new Date(text);
        if (Number.isNaN(expiresAt.getTime())) {
          await ctx.reply('Неверная дата. Формат: YYYY-MM-DD или ISO.');
          return;
        }

        try {
          const updated = await this.advertisements.extend(
            pending.adId,
            expiresAt,
          );
          this.pendingActions.delete(chatId);
          await ctx.reply(
            `Продлено до ${updated.expiresAt.toISOString()}.`,
          );
        } catch (error) {
          this.pendingActions.delete(chatId);
          await ctx.reply('Не удалось продлить рекламу.');
        }
      }
    });

    this.bot.on('callback_query', async (ctx) => {
      const callback = ctx.callbackQuery;
      if (!callback || !('data' in callback)) {
        return;
      }
      const data = callback.data ?? '';
      if (!data) {
        return;
      }

      try {
        if (data === 'ads:list') {
          await ctx.answerCbQuery();
          await this.sendAdsList(ctx);
          return;
        }

        if (data === 'ad:create:help') {
          await ctx.answerCbQuery();
          await sendCreateHelp(ctx);
          return;
        }

        if (data.startsWith('ad:delete:')) {
          const id = data.replace('ad:delete:', '');
          await ctx.answerCbQuery('Удаляю...');
          await this.advertisements.delete(id);
          await ctx.reply('Реклама удалена.');
          return;
        }

        if (data.startsWith('ad:deactivate:')) {
          const id = data.replace('ad:deactivate:', '');
          await ctx.answerCbQuery();
          await this.advertisements.deactivate(id);
          await ctx.reply('Реклама деактивирована.');
          return;
        }

        if (data.startsWith('ad:extend:')) {
          const id = data.replace('ad:extend:', '');
          await ctx.answerCbQuery('Введи новую дату');
          const chatId = ctx.chat?.id;
          if (typeof chatId === 'number') {
            this.pendingActions.set(chatId, { type: 'extend', adId: id });
          }
          await ctx.reply(
            'Отправь новую дату окончания (YYYY-MM-DD или ISO). Для отмены: "отмена".',
          );
          return;
        }
      } catch (error) {
        this.logger.error('Telegram callback error', error as Error);
        await ctx.reply('Ошибка обработки команды.');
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
    } catch (error) {
      // Do not block app startup if Telegram is slow/unreachable.
      this.logger.warn(
        `Telegram bot launch failed: ${(error as Error)?.message ?? error}`,
      );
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

  private statusLabel(status: AdvertisementStatus): string {
    switch (status) {
      case AdvertisementStatus.ACTIVE:
        return 'Активна';
      case AdvertisementStatus.EXPIRED:
        return 'Истекла';
      case AdvertisementStatus.MISSING:
        return 'Файл отсутствует';
      default:
        return String(status);
    }
  }

  private async sendAdsList(ctx: any) {
    const ads = await this.advertisements.listAll();
    if (!ads.length) {
      await ctx.reply('Реклам нет.');
      return;
    }

    for (const ad of ads) {
      const exists = await this.advertisements.ensureR2Status(ad);
      const fileUrl = exists ? await this.advertisements.getPresignedUrl(ad) : null;
      const canShowUrl = fileUrl ? this.isTelegramUrlAllowed(fileUrl) : false;
      await ctx.reply(
        this.formatAd(ad, fileUrl),
        Markup.inlineKeyboard([
          [
            Markup.button.callback('Деактивировать', `ad:deactivate:${ad.id}`),
            Markup.button.callback('Продлить', `ad:extend:${ad.id}`),
          ],
          [Markup.button.callback('Удалить', `ad:delete:${ad.id}`)],
          ...(canShowUrl ? [[Markup.button.url('Файл', fileUrl!)]] : []),
        ]),
      );
    }
  }

  private formatAd(ad: Advertisement, fileUrl: string | null): string {
    const expiresAt = ad.expiresAt.toISOString();
    const status = this.statusLabel(ad.status);
    return (
      `Реклама: ${ad.title}\n` +
      `ID: ${ad.id}\n` +
      `Статус: ${status}\n` +
      `Окончание: ${expiresAt}\n` +
      `Файл: ${fileUrl ?? 'нет'}`
    );
  }

  private isTelegramUrlAllowed(url: string): boolean {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return false;
      }
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host.endsWith('.local')) {
        return false;
      }
      if (
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
        host === '0.0.0.0'
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }
}
