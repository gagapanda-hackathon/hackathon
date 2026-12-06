FROM node:20-alpine AS topics-builder
WORKDIR /src
COPY scripts/build_seo_topics.js scripts/sync_version.js scripts/
COPY scripts/check_distribution.cjs scripts/
COPY data/dataset-profile.json data/dataset-profile.json
COPY scripts/topics scripts/topics
COPY data/topics data/topics
COPY data/sources data/sources
COPY js js
COPY assets/poetry/core.js assets/poetry/templates.js assets/poetry/
COPY topics/assets topics/assets
COPY index.html app-release.json sitemap.xml llms.txt ./
RUN node scripts/check_distribution.cjs && node scripts/build_seo_topics.js --html-only

FROM nginx:alpine
COPY --chmod=a+rX index.html app-release.json manifest.webmanifest robots.txt sitemap.xml llms.txt /usr/share/nginx/html/
COPY --chmod=a+rX assets /usr/share/nginx/html/assets
COPY --chmod=a+rX css /usr/share/nginx/html/css
COPY --chmod=a+rX js /usr/share/nginx/html/js
COPY --chmod=a+rX geojson /usr/share/nginx/html/geojson
COPY --chmod=a+rX data/experiments /usr/share/nginx/html/data/experiments
COPY --chmod=a+rX data/compare /usr/share/nginx/html/data/compare
COPY --chmod=a+rX data/sources /usr/share/nginx/html/data/sources
COPY --chmod=a+rX server/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=topics-builder --chmod=a+rX /src/topics /usr/share/nginx/html/topics
EXPOSE 80
