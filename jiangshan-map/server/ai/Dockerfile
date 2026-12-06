FROM node:20-alpine
WORKDIR /app
COPY --chown=node:node server/atlas_domain.cjs ./server/atlas_domain.cjs
COPY --chown=node:node server/ai/tutor_gateway.cjs ./server/ai/tutor_gateway.cjs
COPY --chown=node:node server/app.cjs server/poetry.cjs ./server/
COPY --chown=node:node app-release.json ./app-release.json
COPY --chown=node:node js ./js
COPY --chown=node:node assets/poetry/core.js ./assets/poetry/core.js
COPY --chown=node:node assets/poetry/templates.js ./assets/poetry/templates.js
COPY --chown=node:node scripts/sync_version.js ./scripts/sync_version.js
COPY --chown=node:node data/sources ./data/sources
COPY --chown=node:node data/experiments ./data/experiments
COPY --chown=node:node data/compare ./data/compare
COPY --chown=node:node data/dataset-profile.json ./data/dataset-profile.json
USER node
EXPOSE 8787
CMD ["node", "server/ai/tutor_gateway.cjs"]
