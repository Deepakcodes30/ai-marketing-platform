# Backend image for a container host (Railway, Render, Fly, a plain Docker server...).
# ffmpeg/ffprobe are needed for video and slideshow processing; fonts for text drawn onto images and video.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fontconfig fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production

# Dependencies first so a code-only change does not reinstall them.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .
# The app writes uploads/ and private-uploads/ here when STORAGE_PROVIDER=local; keep them writable for the non-root user.
RUN mkdir -p uploads private-uploads && chown -R node:node /app
USER node

EXPOSE 5050
# 1) wait for the database to accept connections (and say why if it never does), 2) apply any new migrations, 3) start.
# If any step fails the container exits and the platform keeps the previous release running.
CMD ["sh", "-c", "node scripts/wait-for-db.js && npx sequelize-cli db:migrate && node src/server.js"]
