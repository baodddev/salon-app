# syntax=docker/dockerfile:1
# Build từ thư mục gốc repo (cần packages/shared): docker compose build web-customer
FROM node:20-alpine AS build
WORKDIR /repo/apps/web-customer
COPY apps/web-customer/package.json apps/web-customer/package-lock.json ./
RUN npm ci
COPY packages/shared /repo/packages/shared
COPY apps/web-customer/ ./
# Vite nhúng biến VITE_* lúc build; bỏ trống thì ẩn nút đăng nhập Google
ARG VITE_GOOGLE_CLIENT_ID=
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /repo/apps/web-customer/dist /usr/share/nginx/html
# Web gọi /api cùng origin, nginx chuyển tiếp sang container api.
COPY <<'EOF' /etc/nginx/conf.d/default.conf
server {
  listen 80;
  root /usr/share/nginx/html;
  location /api/customer-assistant/stream {
    proxy_pass http://api:3000;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 120s;
  }
  location /api/ { proxy_pass http://api:3000; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
  location / { try_files $uri /index.html; }
}
EOF
