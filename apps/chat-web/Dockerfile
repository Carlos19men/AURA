FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/chat-web/package.json apps/chat-web/package.json

RUN npm ci --workspace chat-web

COPY apps/chat-web apps/chat-web

RUN npm run build --workspace chat-web

# Static files plus the same-origin /api proxy, without root.
FROM nginxinc/nginx-unprivileged:1.29-alpine

ENV CHAT_API_URL=http://chat-api:3001 \
  NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1

COPY apps/chat-web/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/chat-web/dist /usr/share/nginx/html

EXPOSE 5173
