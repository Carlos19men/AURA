FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/chat-web/package.json apps/chat-web/package.json

RUN npm ci --workspace chat-web

COPY apps/chat-web apps/chat-web

RUN npm run build --workspace chat-web

WORKDIR /app/apps/chat-web

EXPOSE 5173

CMD ["npm", "run", "preview", "--", "--host", "0.0.0.0", "--port", "5173"]
