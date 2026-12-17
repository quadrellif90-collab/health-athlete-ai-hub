FROM node:22-slim AS verify
WORKDIR /app
COPY package.json ./
COPY server.mjs ./
COPY server ./server
COPY tests ./tests
COPY nhost ./nhost
RUN npm run check && npm test


FROM verify AS web
WORKDIR /app/web
COPY web/package.json ./
RUN npm install
COPY web/ ./
RUN npm run build

FROM node:22-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.mjs ./
COPY server ./server
COPY nhost ./nhost
RUN node --check server.mjs \
  && node --check server/llm.mjs \
  && node --check server/nhost-graphql.mjs \
  && node --check server/http-security.mjs \
  && node --check server/providers.mjs \
  && node --check server/security.mjs \
  && node --check server/store.mjs \
  && node --check server/analysis.mjs \
  && node --check server/fueling.mjs \
  && node --check server/planning.mjs \
  && node --check server/strength.mjs
COPY --from=web /app/web/dist ./web/dist
ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
