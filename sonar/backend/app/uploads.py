"""Import d'un fichier audio : validation réelle, inspection ffprobe, stockage, enregistrement."""

from __future__ import annotations

import logging
import os
import shutil
import tempfile
import uuid
from typing import BinaryIO

from sqlalchemy.orm import Session

from . import audio as audiolib
from .config import get_settings
from .errors import ApiError
from .models import AudioAsset, Project
from .storage import StorageError, get_storage

log = logging.getLogger("sonar.uploads")

ALLOWED = tuple(audiolib.AUDIO_FORMATS)


def storage_key_for(project_id: uuid.UUID, asset_id: uuid.UUID, ext: str) -> str:
    # Clé entièrement générée côté serveur : le nom d'origine n'y apparaît jamais.
    return f"projects/{project_id}/audio/{asset_id}.{ext}"


def import_audio(session: Session, project: Project, filename: str | None, stream: BinaryIO) -> AudioAsset:
    settings = get_settings()
    safe_name = audiolib.sanitize_filename(filename)
    ext = audiolib.extension_of(safe_name)
    if ext not in ALLOWED:
        raise ApiError(
            415,
            "UNSUPPORTED_FORMAT",
            "Format non pris en charge : MP3, WAV ou FLAC uniquement.",
            {"extension": ext or None, "allowed": list(ALLOWED)},
        )

    workdir = tempfile.mkdtemp(prefix="sonar-upload-", dir=audiolib.temp_dir(settings.temp_dir))
    path = os.path.join(workdir, "upload")
    try:
        size = 0
        with open(path, "wb") as out:
            while chunk := stream.read(1024 * 1024):
                size += len(chunk)
                if size > settings.max_upload_bytes:
                    raise ApiError(
                        413,
                        "FILE_TOO_LARGE",
                        f"Fichier trop volumineux (limite : {settings.max_upload_mb} Mo).",
                        {"maxBytes": settings.max_upload_bytes},
                    )
                out.write(chunk)
        if size == 0:
            raise ApiError(400, "EMPTY_FILE", "Le fichier est vide.")

        detected = audiolib.sniff_format(path)
        if detected is None:
            raise ApiError(
                415,
                "UNSUPPORTED_FORMAT",
                "Contenu non reconnu : ce n'est pas un fichier MP3, WAV ou FLAC.",
                {"extension": ext},
            )
        if detected != ext:
            raise ApiError(
                415,
                "FORMAT_MISMATCH",
                f"L'extension .{ext} ne correspond pas au contenu réel du fichier ({detected.upper()}).",
                {"extension": ext, "detected": detected},
            )
        try:
            info = audiolib.probe(path, settings.ffprobe_path)
            audiolib.check_probe_matches(detected, info)
        except audiolib.AudioError as e:
            status = 503 if e.code == "FFPROBE_UNAVAILABLE" else 422
            raise ApiError(status, e.code, e.message) from e
        assert info.duration is not None
        if not settings.min_duration_seconds <= info.duration <= settings.max_duration_seconds:
            raise ApiError(
                422,
                "DURATION_OUT_OF_RANGE",
                f"Durée hors limites ({info.duration:.1f} s) : entre {settings.min_duration_seconds:g} s et "
                f"{settings.max_duration_seconds / 60:g} min.",
                {"duration": info.duration, "min": settings.min_duration_seconds, "max": settings.max_duration_seconds},
            )

        asset_id = uuid.uuid4()
        key = storage_key_for(project.id, asset_id, detected)
        content_type = audiolib.AUDIO_FORMATS[detected]["content_type"]
        storage = get_storage()
        try:
            with open(path, "rb") as f:
                storage.put_file(key, f, content_type)
        except StorageError as e:
            log.warning("upload_storage_failed", extra={"error": str(e)})
            raise ApiError(
                503, "STORAGE_UNAVAILABLE", "Le stockage audio est indisponible. Réessayez plus tard."
            ) from e

        asset = AudioAsset(
            id=asset_id,
            project_id=project.id,
            original_filename=safe_name,
            storage_key=key,
            content_type=content_type,
            file_extension=detected,
            file_size=size,
            duration=info.duration,
            sample_rate=info.sample_rate,
            channels=info.channels,
            bitrate=info.bitrate,
            codec=info.codec,
            bits_per_sample=info.bits_per_sample,
            tags=info.tags or None,
        )
        session.add(asset)
        try:
            session.commit()
        except Exception:
            session.rollback()
            try:  # compensation : pas d'objet orphelin si l'écriture en base échoue
                storage.delete(key)
            except StorageError:
                log.error("orphan_object", extra={"key": key})
            raise
        log.info("audio_imported", extra={"asset_id": str(asset_id), "format": detected, "size": size})
        return asset
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
