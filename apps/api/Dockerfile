# Build from the repository root:  docker build -f apps/api/Dockerfile -t solucien-api .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY . .
RUN npm ci --no-audit --no-fund && npm run build -w @solucien/api \
 && rm -rf node_modules \
 && npm ci --omit=dev -w @solucien/api --no-audit --no-fund \
 && rm -rf node_modules/@solucien \
 && mkdir -p apps/api/node_modules

FROM node:22-bookworm-slim AS runtime
# git is required by the live GitHub provisioner (copies the pinned commit into the new repository)
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates tini && rm -rf /var/lib/apt/lists/* \
 && mkdir /data && chown node:node /data
WORKDIR /app
COPY --from=build --chown=node:node /repo/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=node:node /repo/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /repo/apps/api/assets ./apps/api/assets
WORKDIR /app/apps/api/dist
ENV NODE_ENV=production PORT=4000 DATABASE_PATH=/data/solucien.sqlite
USER node
VOLUME ["/data"]
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "node migrate.js && exec node server.js"]
