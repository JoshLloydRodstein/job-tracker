# --- deps stage: install production dependencies only ---
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-fund --no-audit

# --- final stage: slim runtime image ---
FROM node:20-alpine
WORKDIR /app

# Alpine's node image already ships a non-root "node" user (uid 1000).
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY seed-data.json ./seed-data.json

# Data directory: this is where the PVC (k8s) or named volume (compose)
# gets mounted. Owned by "node" so the app can write to it without running
# as root.
RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV PORT=4173
ENV HOST=0.0.0.0
EXPOSE 4173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4173/healthz || exit 1

CMD ["node", "src/server.js"]
