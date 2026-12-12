# Live ABR ladder worker. Node runs the TypeScript sources directly (type stripping).
FROM node:24-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund --no-package-lock
COPY src ./src
ENV NODE_ENV=production
CMD ["node", "src/index.ts"]
