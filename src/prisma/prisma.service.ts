import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    const connectTimeoutMs = Number(process.env.PRISMA_CONNECT_TIMEOUT_MS) || 10000;
    let timeoutId: NodeJS.Timeout | undefined;
    try {
      const startedAt = Date.now();
      this.logger.log('Prisma connect start');
      await Promise.race([
        this.$connect(),
        new Promise((_, reject) => {
          timeoutId = setTimeout(
            () =>
              reject(
                new Error(`Prisma connect timeout after ${connectTimeoutMs}ms`),
              ),
            connectTimeoutMs,
          );
        }),
      ]);
      this.logger.log(`Prisma connect done in ${Date.now() - startedAt}ms`);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
