# Image commune à l'API et au worker (même code, commandes différentes).
# ffmpeg/ffprobe : binaires statiques copiés depuis une image dédiée (pas de dépendance à apt).
FROM mwader/static-ffmpeg:7.1.1 AS ffmpeg

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    # Cache des fonctions compilées par numba (librosa), inscriptible par l'utilisateur non root.
    NUMBA_CACHE_DIR=/home/sonar/.cache/numba

COPY --from=ffmpeg /ffmpeg /ffprobe /usr/local/bin/
RUN useradd --create-home --uid 10001 sonar

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app

USER sonar
# Précompilation numba (moteur musical) : évite ~3 s au premier job de chaque worker.
RUN python -c "from app.analysis.engine import warmup; print('warmup', warmup(), 's')"
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
