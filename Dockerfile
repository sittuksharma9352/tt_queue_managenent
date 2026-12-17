# TT Arena – one container serving the API, Socket.IO and the React app on a single origin.
#   docker build -t tt-arena .
#   docker run -p 5000:5000 --env-file server/.env -e CLIENT_ORIGIN=https://your-domain tt-arena

# ---- 1. Build the React client --------------------------------------------------------
FROM node:24-slim AS client
WORKDIR /build/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
# Same origin as the API, so no VITE_API_URL is needed.
RUN npm run build

# ---- 2. Build the server ----------------------------------------------------------------
FROM node:24-slim AS server
WORKDIR /build/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./
RUN npm run build && npm prune --omit=dev

# ---- 3. Runtime image (no compilers, no dev dependencies, non-root) -----------------------
FROM node:24-slim
ENV NODE_ENV=production \
    PORT=5000 \
    SERVE_CLIENT_DIR=/app/public
WORKDIR /app
COPY --from=server --chown=node:node /build/server/package.json ./
COPY --from=server --chown=node:node /build/server/node_modules ./node_modules
COPY --from=server --chown=node:node /build/server/dist ./dist
COPY --from=client --chown=node:node /build/client/dist ./public
USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
