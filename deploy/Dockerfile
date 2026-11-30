# AntRoute: one image with the API and the built frontend (docs/12-ui.md 12.12).
# Build from the repository root:  docker compose up --build

# ---------------------------------------------------------------- frontend
FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY web/ ./
RUN npm run build

# ---------------------------------------------------------------- API
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    NUMBA_CACHE_DIR=/app/.numba-cache \
    ANTROUTE_API_WORKERS=2
WORKDIR /app

# dependencies first (cached layer)
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev --no-install-project

COPY antroute/ antroute/
COPY config/ config/
COPY deploy/data/ deploy/data/
RUN uv sync --frozen --no-dev

COPY --from=web /web/dist web/dist

# compile the Numba kernels into the image (no warm-up wait on the first start)
RUN uv run --no-sync python -c "from antroute.api import service; service.warmup()"

EXPOSE 8000
CMD ["uv", "run", "--no-sync", "uvicorn", "antroute.api.app:app", "--host", "0.0.0.0", "--port", "8000"]
