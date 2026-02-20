# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci

FROM deps AS build
COPY nest-cli.json tsconfig*.json ./
COPY src ./src
COPY openapi.yaml ./openapi.yaml
RUN npm run build

FROM base AS prod-deps
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev && npm cache clean --force

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache dumb-init

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package*.json ./
COPY prisma ./prisma
COPY openapi.yaml ./openapi.yaml
COPY docker/entrypoint.sh ./docker/entrypoint.sh

RUN mkdir -p uploads \
  && chmod +x ./docker/entrypoint.sh \
  && chown -R node:node /app

USER node

EXPOSE 5171

ENTRYPOINT ["dumb-init", "--"]
CMD ["./docker/entrypoint.sh"]
