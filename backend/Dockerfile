# Backend: Node/Express + mssql
FROM node:20-alpine

WORKDIR /app

# Headless Chromium for WhatsApp Web (whatsapp-web.js) and bill PDFs, with fonts for English and Tamil.
RUN apk add --no-cache chromium nss freetype harfbuzz ca-certificates ttf-freefont font-noto font-noto-tamil
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    WHATSAPP_CHROME_PATH=/usr/bin/chromium-browser

# Install dependencies first (better layer caching)
COPY package*.json ./
RUN npm install --omit=dev

# Copy source
COPY src ./src

ENV NODE_ENV=production
ENV PORT=5000
EXPOSE 5000

CMD ["node", "src/server.js"]
