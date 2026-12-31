# Build from the repository root:  docker build -f apps/admin/Dockerfile -t solucien-admin .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY . .
RUN npm ci --no-audit --no-fund && npm run build -w @solucien/admin

FROM nginx:1.27-alpine AS runtime
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY deploy/40-runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh
RUN chmod +x /docker-entrypoint.d/40-runtime-config.sh
COPY --from=build /repo/apps/admin/dist /usr/share/nginx/html
ENV API_URL=http://localhost:4000
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
