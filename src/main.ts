import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as express from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';
import swaggerUi from 'swagger-ui-express';
import { parse as parseYaml } from 'yaml';
import { AppModule } from './app.module';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const startedAt = Date.now();
  logger.log('Starting bootstrap');
  const app = await NestFactory.create(AppModule, { logger });
  app.setGlobalPrefix('api');

  const localStorageDir = process.env.LOCAL_STORAGE_DIR ?? 'uploads';
  app.use('/files', express.static(join(process.cwd(), localStorageDir)));
  logger.log(`Local file serving enabled at /files (dir: ${localStorageDir})`);

  const openApiPath = join(process.cwd(), 'openapi.yaml');
  try {
    const raw = readFileSync(openApiPath, 'utf8');
    const document = parseYaml(raw);
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(document));
    logger.log(`Swagger UI enabled at /api/docs (spec: ${openApiPath})`);
  } catch (error: any) {
    logger.warn(
      `Swagger UI disabled (failed to load ${openApiPath}): ${error?.message ?? error}`,
    );
  }

  const port = Number(process.env.PORT) || 5171;
  const host = process.env.HOST || '0.0.0.0';
  const listenTimeoutMs = Number(process.env.LISTEN_TIMEOUT_MS) || 30000;
  const httpServer = app.getHttpServer();
  httpServer.once('error', (err: Error) => {
    logger.error(`Server listen error: ${err.message}`);
  });
  let timeoutId: NodeJS.Timeout | undefined;
  try {
    logger.log(`Initializing app (port ${port})`);
    const initStart = Date.now();
    await app.init();
    logger.log(`App init completed in ${Date.now() - initStart}ms`);

    logger.log('Starting listen()');
    await Promise.race([
      app.listen(port, host),
      new Promise((_, reject) => {
        timeoutId = setTimeout(
          () =>
            reject(new Error(`listen() timeout after ${listenTimeoutMs}ms`)),
          listenTimeoutMs,
        );
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
  logger.log(`Listening on ${await app.getUrl()}`);
  logger.log(`Bootstrap finished in ${Date.now() - startedAt}ms`);
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Bootstrap error:', err);
  process.exit(1);
});
