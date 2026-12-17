# syntax=docker/dockerfile:1

# ---- Bağımlılıklar (derleme) ----
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ---- Üretim bağımlılıkları (devDependencies yok) ----
FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

# ---- Derleme ----
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_SITE_URL=https://www.bozkiragac.com
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
RUN npm run build

# ---- Runtime varlıkları: derleme cache'i final imaja girmez ----
# webpack cache'i yaklaşık 480 MB; next/image yazdığı /images klasörü korunur.
FROM build AS runtime-assets
RUN rm -rf .next/cache/webpack .next/cache/eslint .next/cache/swc

# ---- Çalışma ----
FROM node:22-alpine AS runner
WORKDIR /app
# Alpine'da tzdata yok; TZ'nin işe yaraması için gerekli.
RUN apk add --no-cache tzdata
ENV NODE_ENV=production
ENV PORT=3000
ENV NEXT_TELEMETRY_DISABLED=1
ENV TZ=Europe/Istanbul
COPY --chown=node:node --from=runtime-assets /app/public ./public
COPY --chown=node:node --from=runtime-assets /app/.next ./.next
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/next.config.mjs ./next.config.mjs
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/docker/entrypoint.sh ./docker/entrypoint.sh
# Windows checkout'unda oluşabilecek CR'leri temizle (shebang/gövde bozulmasın).
RUN sed -i 's/\r$//' ./docker/entrypoint.sh && chmod +x ./docker/entrypoint.sh
USER node
EXPOSE 3000
ENTRYPOINT ["sh", "/app/docker/entrypoint.sh"]
