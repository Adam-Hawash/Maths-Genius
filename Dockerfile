# و136 — نشر مستقل بأي استضافة تدعم Dockerfile (Coolify / VPS / أي سيرفر)
# البناء بنفس أوامر الإنتاج المعتمدة: pnpm@9.15.9 install --frozen-lockfile ثم build بذاكرة 1792MB
FROM node:20-alpine AS deps
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN apk add --no-cache libc6-compat openssl \
  && corepack enable && corepack prepare pnpm@9.15.9 --activate
COPY package.json pnpm-lock.yaml ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile --prefer-offline

FROM node:20-alpine AS builder
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV NODE_OPTIONS=--max-old-space-size=1792
RUN apk add --no-cache libc6-compat openssl \
  && corepack enable && corepack prepare pnpm@9.15.9 --activate
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache libc6-compat openssl
COPY --from=builder /app ./
EXPOSE 3000
# ملفات الرفع (upload) لازم تتحط Volume في الاستضافة على المسار ده عشان ما تضيعش مع أي إعادة تشغيل
CMD ["node_modules/.bin/next", "start", "-p", "3000"]
