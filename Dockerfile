FROM node:22-alpine

WORKDIR /app

# Install dependencies cleanly
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy application source and build frontend bundle
COPY . .
RUN npm run build && mkdir -p /app/data && chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=3000

USER node

EXPOSE 3000

CMD ["node", "server.ts"]
