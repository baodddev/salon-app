# Build từ thư mục gốc repo: docker compose build api
FROM node:20-alpine AS build
WORKDIR /app
COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci
COPY apps/api/ ./
RUN npm run build && npm prune --omit=dev

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
EXPOSE 3000
# Seed chỉ tạo dữ liệu mẫu khi CSDL còn trống, sau đó chạy API.
CMD ["sh", "-c", "node dist/seed/seed.js && node dist/main.js"]
