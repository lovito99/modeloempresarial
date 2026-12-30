FROM node:22-alpine AS build
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend .
COPY risk-engine /app/risk-engine
COPY execution-engine /app/execution-engine
COPY broker-adapters /app/broker-adapters
RUN npm run build && npm prune --omit=dev
FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/backend/node_modules node_modules
COPY --from=build /app/backend/dist dist
COPY backend/package.json .
USER node
CMD ["node", "dist/backend/src/index.js"]
