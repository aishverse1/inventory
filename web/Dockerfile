# ---- build the static site ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- serve it with nginx as a non-root user ----
FROM nginxinc/nginx-unprivileged:alpine
USER root
RUN apk upgrade --no-cache # pick up OS security fixes newer than the base image
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
