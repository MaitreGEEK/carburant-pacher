FROM oven/bun:alpine

WORKDIR /app

COPY server.js .
COPY public/ ./public/
COPY scripts/ ./scripts/
COPY package.json .

RUN bun install --production

RUN mkdir -p locales

ENV NODE_ENV=production

CMD ["bun", "start"]