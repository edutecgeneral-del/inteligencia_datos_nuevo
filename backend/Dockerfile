# Imagen del API para srv2200047 (proyecto Docker «inteli-datos», /opt/inteli-datos).
# La construye desplegar.sh; el commit llega como argumento y /api/version lo reporta.
FROM node:22-bookworm-slim

ARG INTELI_RELEASE_COMMIT=desconocido
LABEL org.opencontainers.image.revision="${INTELI_RELEASE_COMMIT}"
ENV INTELI_RELEASE_COMMIT=${INTELI_RELEASE_COMMIT}
ENV NODE_ENV=production
WORKDIR /app
RUN chown node:node /app
COPY --chown=node:node package.json package-lock.json ./
USER node
RUN npm ci --omit=dev
COPY --chown=node:node src ./src

CMD ["node", "src/server.js"]
