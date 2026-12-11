FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HOME=/home/appuser

WORKDIR /app

# Dependencias del sistema para OpenCV, Pillow y controladores de base de datos
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libpq-dev \
    gcc \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt /app/requirements.txt
RUN pip install --upgrade pip && pip install -r /app/requirements.txt

COPY . /app

RUN groupadd --system appgroup \
    && useradd --system --gid appgroup --home-dir /home/appuser --create-home appuser \
    && mkdir -p /app/media /app/staticfiles \
    && chown -R appuser:appgroup /app /home/appuser

WORKDIR /app/backend
USER appuser