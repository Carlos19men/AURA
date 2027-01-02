FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY services/grupo1-api/package.json services/grupo1-api/package.json

RUN npm ci --workspace grupo1-api

COPY services/grupo1-api services/grupo1-api

RUN npm run prisma:generate --workspace grupo1-api \
  && npm run build --workspace grupo1-api

WORKDIR /app/services/grupo1-api

USER node

EXPOSE 3000

CMD ["npm", "run", "start:prod"]
