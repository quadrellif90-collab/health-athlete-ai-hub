FROM node:22-slim AS verify
WORKDIR /app
COPY package.json ./
COPY server.mjs ./
COPY server ./server
COPY tests ./tests
COPY web/src/workout-provenance.mjs ./web/src/workout-provenance.mjs
COPY web/src/analysis-date-presets.mjs ./web/src/analysis-date-presets.mjs
COPY web/src/week-navigation.mjs ./web/src/week-navigation.mjs
COPY web/src/week-comparison.mjs ./web/src/week-comparison.mjs
COPY web/src/week-load-trend.mjs ./web/src/week-load-trend.mjs
COPY web/src/week-report.mjs ./web/src/week-report.mjs
COPY web/src/week-session-filters.mjs ./web/src/week-session-filters.mjs
COPY web/src/week-note-summary.mjs ./web/src/week-note-summary.mjs
COPY web/src/week-tags.mjs ./web/src/week-tags.mjs
COPY web/src/week-archive-search.mjs ./web/src/week-archive-search.mjs
COPY web/src/week-alignment.mjs ./web/src/week-alignment.mjs
COPY web/src/week-year-ago.mjs ./web/src/week-year-ago.mjs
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
  && node --check server/mcp-sources.mjs \
  && node --check server/mcp-oauth.mjs \
  && node --check server/security.mjs \
  && node --check server/store.mjs \
  && node --check server/analysis.mjs \
  && node --check server/analysis-notes.mjs \
  && node --check server/week-notes.mjs \
  && node --check server/week-tags.mjs \
  && node --check server/fueling.mjs \
  && node --check server/planning.mjs \
  && node --check server/strength.mjs
COPY --from=web /app/web/dist ./web/dist
ENV NODE_ENV=production
ENV TZ=Europe/Rome
EXPOSE 8080
CMD ["node", "server.mjs"]
