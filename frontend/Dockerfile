# syntax=docker/dockerfile:1

FROM node:22-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src

# Same-origin deployment: the browser talks to nginx, which proxies /api/ to the
# API container, so no absolute URL and no CORS preflight in production.
ARG VITE_API_URL=/api/v1
ENV VITE_API_URL=$VITE_API_URL

RUN npm run build


FROM nginx:1.27-alpine AS runtime

ENV API_UPSTREAM=http://api:4000 \
    TZ=Africa/Cairo

# The stock site would answer requests for this server_name with the nginx
# welcome page instead of the app.
RUN rm -f /etc/nginx/conf.d/default.conf

# Rendered to /etc/nginx/conf.d/company-training.conf by the image entrypoint,
# which substitutes ${API_UPSTREAM} and leaves nginx's own $variables alone.
COPY nginx.conf.template /etc/nginx/templates/company-training.conf.template
COPY nginx-headers.conf /etc/nginx/snippets/app-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
