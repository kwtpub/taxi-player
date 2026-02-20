# Android Taxi App Backend

Backend service on NestJS + Prisma + PostgreSQL for advertisement storage and Telegram-based admin actions.

## Main endpoints

- API base: `/api`
- Swagger UI: `/api/docs`
- Files: `/files/<path>`

## Local run without Docker

```bash
npm install
cp .env.example .env
# set DATABASE_URL for your local PostgreSQL
npm run build
npm run start:prod
```

## VPS deployment with Docker Compose

### 1. Prepare environment

```bash
cp .env.example .env
```

Set at least these values in `.env`:

- `POSTGRES_PASSWORD`
- `PUBLIC_BASE_URL` (for example `https://api.example.com`)
- `TELEGRAM_BOT_TOKEN` (if Telegram bot is used)

### 2. Build and start

```bash
docker compose up -d --build
```

This starts:

- `db` (PostgreSQL 16)
- `app` (NestJS API)

On startup `app` runs `prisma migrate deploy` automatically (`RUN_MIGRATIONS=true` by default).

### 3. Check status

```bash
docker compose ps
docker compose logs -f app
```

### 4. Update release

```bash
git pull
docker compose up -d --build
```

## Persisted data

Docker volumes are used for persistent storage:

- `postgres_data` - PostgreSQL data
- `uploads_data` - uploaded advertisement files (mounted to `/app/uploads`)

## Environment variables

Use `.env.example` as the source of truth. Important values:

- `APP_PORT` - host port exposed by Docker Compose
- `PORT` - app port inside container
- `PUBLIC_BASE_URL` - public URL used in generated file links
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` - database credentials
- `RUN_MIGRATIONS` - run Prisma migrations before app start
- `TELEGRAM_ENABLED`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHAT_IDS` - Telegram bot controls
