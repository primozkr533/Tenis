# Base image can be swapped (e.g. --build-arg NODE_IMAGE=public.ecr.aws/docker/library/node:22-slim).
ARG NODE_IMAGE=node:22-slim

# ---- Build ---------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/tennis-physics/package.json packages/tennis-physics/
COPY packages/tennis-rules/package.json packages/tennis-rules/
COPY packages/motion-engine/package.json packages/motion-engine/
COPY packages/ai-opponent/package.json packages/ai-opponent/
COPY packages/game-engine/package.json packages/game-engine/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @swing/web build && pnpm --filter @swing/server build \
 && pnpm --filter @swing/server deploy --prod --legacy /out/server

# ---- Runtime -------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
COPY --from=build /out/server/node_modules ./apps/server/node_modules
COPY --from=build /out/server/package.json ./apps/server/package.json
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/server/drizzle ./apps/server/drizzle
COPY --from=build /app/apps/web/dist ./apps/web/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
