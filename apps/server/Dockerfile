FROM node:22-alpine AS builder

WORKDIR /app
RUN npm config set registry https://registry.npmmirror.com \
 && npm install -g pnpm@10.33.0 \
 && pnpm config set registry https://registry.npmmirror.com

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/city-data/package.json packages/city-data/tsconfig.json ./packages/city-data/
COPY packages/core/package.json packages/core/tsconfig.json ./packages/core/
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/
COPY apps/miniprogram/package.json ./apps/miniprogram/

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps/server ./apps/server

RUN pnpm --filter @lets-meet/shared build \
 && pnpm --filter @lets-meet/city-data build \
 && pnpm --filter @lets-meet/core build \
 && pnpm --filter @lets-meet/server build

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=80

RUN npm config set registry https://registry.npmmirror.com \
 && npm install -g pnpm@10.33.0 \
 && pnpm config set registry https://registry.npmmirror.com

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/city-data/package.json ./packages/city-data/
COPY packages/core/package.json ./packages/core/
COPY apps/server/package.json ./apps/server/
COPY apps/miniprogram/package.json ./apps/miniprogram/

RUN pnpm install --prod --frozen-lockfile

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/city-data/dist ./packages/city-data/dist
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/server/sql ./apps/server/sql

EXPOSE 80
CMD ["node", "apps/server/dist/index.js"]
