FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/chat-api/package.json apps/chat-api/package.json

RUN npm ci --workspace chat-api

COPY apps/chat-api apps/chat-api

RUN npm run build --workspace chat-api

WORKDIR /app/apps/chat-api

RUN mkdir -p /app/data/documents /app/data/recordings && chown -R node:node /app/data

USER node

EXPOSE 3001

CMD ["npm", "run", "start:prod"]
