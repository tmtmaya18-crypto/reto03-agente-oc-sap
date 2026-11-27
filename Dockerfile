# Imagen de producción para Render (o cualquier host con Docker).
# Misma versión de Bun que en desarrollo para evitar diferencias.
FROM oven/bun:1.4.2-slim

WORKDIR /app

# Dependencias primero: se cachean mientras package.json y bun.lock no cambien
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY agent ./agent
COPY src ./src
COPY web ./web
COPY fixtures ./fixtures

ENV NODE_ENV=production
EXPOSE 3000

# Render inyecta PORT; la clave del modelo llega como variable de entorno, nunca en la imagen
CMD ["bun", "src/server.ts"]
