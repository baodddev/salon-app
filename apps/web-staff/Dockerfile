# syntax=docker/dockerfile:1
# Build từ thư mục gốc repo (cần packages/shared): docker compose build web-staff
FROM node:20-alpine AS build
WORKDIR /repo/apps/web-staff
COPY apps/web-staff/package.json apps/web-staff/package-lock.json ./
RUN npm ci
COPY packages/shared /repo/packages/shared
COPY apps/web-staff/ ./
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /repo/apps/web-staff/dist /usr/share/nginx/html
# Web gọi /api cùng origin, nginx chuyển tiếp sang container api.
COPY <<'EOF' /etc/nginx/conf.d/default.conf
server {
  listen 80;
  root /usr/share/nginx/html;
  location /api/realtime/ {
    proxy_pass http://api:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 75s;
  }
  location /api/ { proxy_pass http://api:3000; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
  location / { try_files $uri /index.html; }
}
EOF
