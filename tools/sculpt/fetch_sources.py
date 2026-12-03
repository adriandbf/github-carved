"""Downloads a family's source scans into tools/sculpt/sources and verifies their checksums.

Sources marked "manual" need a sign-in to download; for those it only checks the file
you saved and says where to get it if it's missing.

Usage: python3 -I tools/sculpt/fetch_sources.py bust-forward
"""

from __future__ import annotations

import hashlib
import logging
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from carving.config import load_family  # noqa: E402

log = logging.getLogger("fetch_sources")
CHUNK_BYTES = 1 << 20
MAX_SOURCE_BYTES = 200 * 1024 * 1024


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(CHUNK_BYTES), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch(url: str, target: Path, expected_sha256: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": "github-carved-sculpt"})
    with urllib.request.urlopen(request, timeout=60) as response, partial.open("wb") as out:
        received = 0
        for chunk in iter(lambda: response.read(CHUNK_BYTES), b""):
            received += len(chunk)
            if received > MAX_SOURCE_BYTES:
                raise RuntimeError(f"{url} is larger than {MAX_SOURCE_BYTES} bytes")
            out.write(chunk)
    actual = sha256_of(partial)
    if actual != expected_sha256:
        partial.unlink()
        raise RuntimeError(f"Checksum mismatch for {url}: expected {expected_sha256}, got {actual}")
    partial.replace(target)


def main(argv: list[str]) -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if len(argv) != 1:
        log.error("Usage: fetch_sources.py <family-id>")
        return 2
    missing = 0
    for statue in load_family(argv[0]).statues:
        source = statue.source
        if source.path.is_file() and sha256_of(source.path) == source.sha256:
            log.info("%s: already present", statue.id)
            continue
        if source.manual:
            # These sites need a sign-in, so the file can't be fetched here.
            state = "has the wrong checksum" if source.path.is_file() else "is missing"
            log.error(
                "%s: %s %s. Download it from %s (signed in) and save it as %s",
                statue.id,
                source.path.name,
                state,
                source.url,
                source.path,
            )
            missing += 1
            continue
        log.info("%s: downloading %s", statue.id, source.url)
        fetch(source.url, source.path, source.sha256)
    if missing:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
