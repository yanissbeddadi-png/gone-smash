"""Stockage objet abstrait. Implémentation S3 (MinIO en local, S3 distant en production).

Remplacer MinIO par un autre fournisseur S3 ne demande qu'un changement de configuration ;
remplacer S3 par un autre système demande une nouvelle implémentation de `ObjectStorage`.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from dataclasses import dataclass
from functools import lru_cache
from typing import BinaryIO, Protocol

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from .config import get_settings

log = logging.getLogger("sonar.storage")


class StorageError(Exception):
    """Stockage indisponible ou opération refusée (erreur transitoire probable)."""


class ObjectNotFound(StorageError):
    pass


@dataclass(frozen=True)
class ObjectInfo:
    key: str
    size: int
    content_type: str | None


@dataclass
class ObjectStream:
    body: Iterator[bytes]
    size: int
    content_length: int
    content_range: str | None
    close: object


class ObjectStorage(Protocol):
    def ensure_bucket(self) -> None: ...
    def check(self) -> None: ...
    def put_file(self, key: str, fileobj: BinaryIO, content_type: str) -> None: ...
    def head(self, key: str) -> ObjectInfo: ...
    def download_to(self, key: str, fileobj: BinaryIO, chunk_size: int = ...) -> Iterator[int]: ...
    def open_range(self, key: str, start: int | None, end: int | None) -> ObjectStream: ...
    def delete(self, key: str) -> None: ...
    def delete_prefix(self, prefix: str) -> int: ...


def _is_missing(err: ClientError) -> bool:
    code = str(err.response.get("Error", {}).get("Code", ""))
    return code in {"404", "NoSuchKey", "NotFound"}


class S3Storage:
    def __init__(self, bucket: str, client: object) -> None:
        self.bucket = bucket
        self.client = client  # boto3 S3 client

    @classmethod
    def from_settings(cls) -> S3Storage:
        s = get_settings()
        client = boto3.client(
            "s3",
            endpoint_url=s.s3_endpoint_url or None,
            aws_access_key_id=s.s3_access_key,
            aws_secret_access_key=s.s3_secret_key,
            region_name=s.s3_region,
            config=Config(
                signature_version="s3v4",
                s3={"addressing_style": "path"},
                retries={"max_attempts": 3, "mode": "standard"},
                connect_timeout=3,
                read_timeout=30,
            ),
        )
        return cls(s.s3_bucket, client)

    # -- infrastructure ---------------------------------------------------
    def ensure_bucket(self) -> None:
        c = self.client
        try:
            c.head_bucket(Bucket=self.bucket)  # type: ignore[attr-defined]
        except ClientError as e:
            if not _is_missing(e):
                raise StorageError(str(e)) from e
            c.create_bucket(Bucket=self.bucket)  # type: ignore[attr-defined]
            log.info("bucket_created", extra={"bucket": self.bucket})
        except BotoCoreError as e:
            raise StorageError(str(e)) from e

    def check(self) -> None:
        try:
            self.client.head_bucket(Bucket=self.bucket)  # type: ignore[attr-defined]
        except (ClientError, BotoCoreError) as e:
            raise StorageError(str(e)) from e

    # -- objets -----------------------------------------------------------
    def put_file(self, key: str, fileobj: BinaryIO, content_type: str) -> None:
        try:
            # upload_fileobj découpe automatiquement en multipart au-delà de 8 Mo (pas de chargement complet).
            self.client.upload_fileobj(fileobj, self.bucket, key, ExtraArgs={"ContentType": content_type})  # type: ignore[attr-defined]
        except (ClientError, BotoCoreError) as e:
            raise StorageError(str(e)) from e

    def head(self, key: str) -> ObjectInfo:
        try:
            r = self.client.head_object(Bucket=self.bucket, Key=key)  # type: ignore[attr-defined]
        except ClientError as e:
            if _is_missing(e):
                raise ObjectNotFound(key) from e
            raise StorageError(str(e)) from e
        except BotoCoreError as e:
            raise StorageError(str(e)) from e
        return ObjectInfo(key=key, size=int(r["ContentLength"]), content_type=r.get("ContentType"))

    def download_to(self, key: str, fileobj: BinaryIO, chunk_size: int = 1024 * 1024) -> Iterator[int]:
        """Copie l'objet par blocs dans `fileobj` ; produit le nombre d'octets copiés après chaque bloc."""
        try:
            r = self.client.get_object(Bucket=self.bucket, Key=key)  # type: ignore[attr-defined]
        except ClientError as e:
            if _is_missing(e):
                raise ObjectNotFound(key) from e
            raise StorageError(str(e)) from e
        except BotoCoreError as e:
            raise StorageError(str(e)) from e
        body = r["Body"]
        copied = 0
        try:
            for chunk in body.iter_chunks(chunk_size):
                fileobj.write(chunk)
                copied += len(chunk)
                yield copied
        except BotoCoreError as e:
            raise StorageError(str(e)) from e
        finally:
            body.close()

    def open_range(self, key: str, start: int | None, end: int | None) -> ObjectStream:
        kwargs: dict[str, object] = {"Bucket": self.bucket, "Key": key}
        if start is not None:
            kwargs["Range"] = f"bytes={start}-{'' if end is None else end}"
        try:
            r = self.client.get_object(**kwargs)  # type: ignore[attr-defined]
        except ClientError as e:
            if _is_missing(e):
                raise ObjectNotFound(key) from e
            raise StorageError(str(e)) from e
        except BotoCoreError as e:
            raise StorageError(str(e)) from e
        body = r["Body"]
        content_range = r.get("ContentRange")
        total = int(content_range.rsplit("/", 1)[1]) if content_range else int(r["ContentLength"])
        return ObjectStream(
            body=body.iter_chunks(256 * 1024),
            size=total,
            content_length=int(r["ContentLength"]),
            content_range=content_range,
            close=body.close,
        )

    def delete(self, key: str) -> None:
        try:
            self.client.delete_object(Bucket=self.bucket, Key=key)  # type: ignore[attr-defined]
        except (ClientError, BotoCoreError) as e:
            raise StorageError(str(e)) from e

    def delete_prefix(self, prefix: str) -> int:
        if not prefix or not prefix.endswith("/"):
            raise ValueError("Le préfixe doit être non vide et se terminer par '/'.")
        deleted = 0
        try:
            paginator = self.client.get_paginator("list_objects_v2")  # type: ignore[attr-defined]
            for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix):
                keys = [{"Key": o["Key"]} for o in page.get("Contents", [])]
                if keys:
                    self.client.delete_objects(Bucket=self.bucket, Delete={"Objects": keys, "Quiet": True})  # type: ignore[attr-defined]
                    deleted += len(keys)
        except (ClientError, BotoCoreError) as e:
            raise StorageError(str(e)) from e
        return deleted


@lru_cache
def get_storage() -> ObjectStorage:
    return S3Storage.from_settings()
