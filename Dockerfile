FROM node:22-slim AS verify
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY server.mjs ./
COPY server ./server
COPY tests ./tests
COPY web/src/*.mjs ./web/src/
COPY web/scripts ./web/scripts
COPY web/public ./web/public
COPY web/index.html ./web/index.html
COPY web/package.json ./web/package.json
COPY nhost ./nhost
COPY scripts ./scripts
RUN npm run lint && npm run check && npm test

FROM node:22-slim AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.mjs ./
COPY server ./server
COPY nhost ./nhost
RUN for f in server.mjs server/*.mjs; do node --check "$f" || exit 1; done
COPY --from=web /app/web/dist ./web/dist
ENV NODE_ENV=production
ENV TZ=Europe/Rome
EXPOSE 8080
CMD ["node", "server.mjs"]
