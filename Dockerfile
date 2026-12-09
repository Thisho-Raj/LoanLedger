# Single-container build: the React app is built and served by the FastAPI API.
# Used for one-service hosts such as Render. Docker Compose uses backend/ + frontend/ instead.
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 LL_STATIC_DIR=/app/static
WORKDIR /app
RUN useradd --create-home --uid 10001 app
COPY backend/pyproject.toml ./
RUN pip install --upgrade pip && pip install .
COPY backend/alembic.ini ./
COPY backend/alembic ./alembic
COPY backend/app ./app
COPY backend/docker-entrypoint.sh ./
COPY --from=web /web/dist ./static
RUN chmod +x docker-entrypoint.sh
USER app
EXPOSE 10000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-10000} --proxy-headers --forwarded-allow-ips '*'"]
