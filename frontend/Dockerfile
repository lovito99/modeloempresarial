FROM cgr.dev/chainguard/node:latest-dev@sha256:cd6411a6487a418a7b43c3d4eb08a392b7ba2a1c7cada742713de01f28c7cfa1 AS build
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
RUN npm run build

FROM cgr.dev/chainguard/nginx:latest@sha256:5b5ddcd66b9260db5ec252a46f9db07ac602aa1e5066354f4437ade681cb22da
# Replaces the image default server (server_name localhost), which would otherwise answer
# http://localhost:8088 without the /api and /ws proxy.
COPY nginx.conf /etc/nginx/conf.d/nginx.default.conf
COPY --from=build /app/dist/ /usr/share/nginx/html/
