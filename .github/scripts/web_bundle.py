"""Package and validate the three files consumed by the server web fetcher."""

import argparse
import datetime
import hashlib
import json
import pathlib
import re
import stat
import sys
import unicodedata
import zipfile

ARCHIVE = "web-management-dist.zip"
FILES = {ARCHIVE, "manifest.json", "SHA256SUMS"}
SHA256 = re.compile(r"[0-9a-f]{64}\Z")
REVISION = re.compile(r"[0-9a-f]{40}\Z")
BASE = "/admin/"


def safe_name(name: str) -> bool:
    return bool(name) and not (
        "\\" in name
        or name.startswith("/")
        or any(part in ("", ".", "..") for part in name.split("/"))
        or re.match(r"^[A-Za-z]:", name)
        or any(unicodedata.category(char) == "Cc" for char in name)
    )


def digest(path: pathlib.Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify(directory: pathlib.Path, revision: str) -> None:
    if not REVISION.fullmatch(revision):
        raise ValueError("Invalid source revision")
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError("Invalid release directory")
    files = {path.name for path in directory.iterdir()}
    if files != FILES or any(path.is_symlink() or not path.is_file() for path in directory.iterdir()):
        raise ValueError("Release must contain exactly the three regular files")
    checksums = {}
    for line in (directory / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        match = re.fullmatch(r"([0-9a-f]{64})  (.+)", line)
        if not match or match[2] not in FILES - {"SHA256SUMS"} or match[2] in checksums:
            raise ValueError("Invalid SHA256SUMS entry")
        checksums[match[2]] = match[1]
    if set(checksums) != FILES - {"SHA256SUMS"}:
        raise ValueError("Missing SHA256SUMS entry")
    for name, expected in checksums.items():
        if digest(directory / name) != expected:
            raise ValueError(f"Checksum mismatch: {name}")
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    if not isinstance(manifest, dict) or manifest.get("revision") != revision:
        raise ValueError("Manifest revision mismatch")
    if manifest.get("base_path") != BASE or manifest.get("filename") != ARCHIVE:
        raise ValueError("Manifest archive metadata mismatch")
    manifest_digest = manifest.get("sha256")
    if (
        not isinstance(manifest_digest, str)
        or manifest_digest != checksums[ARCHIVE]
        or not SHA256.fullmatch(manifest_digest)
    ):
        raise ValueError("Manifest archive digest mismatch")
    try:
        built_at = datetime.datetime.fromisoformat(manifest["built_at"].replace("Z", "+00:00"))
    except (KeyError, AttributeError, ValueError, TypeError) as error:
        raise ValueError("Invalid manifest build time") from error
    if built_at.utcoffset() != datetime.timedelta(0):
        raise ValueError("Manifest build time must be UTC")
    seen = set()
    regular_files = set()
    with zipfile.ZipFile(directory / ARCHIVE) as archive:
        for member in archive.infolist():
            name = member.filename.rstrip("/") if member.is_dir() else member.filename
            kind = stat.S_IFMT(member.external_attr >> 16)
            if (
                not safe_name(name)
                or name in seen
                or kind not in (0, stat.S_IFDIR if member.is_dir() else stat.S_IFREG)
            ):
                raise ValueError("Unsafe or duplicate ZIP member")
            parents = pathlib.PurePosixPath(name).parents
            if any(str(parent) in regular_files for parent in parents):
                raise ValueError("ZIP file conflicts with a parent path")
            if not member.is_dir() and any(other.startswith(f"{name}/") for other in seen):
                raise ValueError("ZIP file conflicts with a directory path")
            seen.add(name)
            if not member.is_dir():
                regular_files.add(name)
        if "index.html" not in regular_files or not any(name.startswith("assets/") for name in regular_files):
            raise ValueError("ZIP must contain root index.html and assets")
        if not archive.read("index.html") or b"/admin/assets/" not in archive.read("index.html"):
            raise ValueError("The application does not use the /admin/ base path")
        if archive.testzip() is not None:
            raise ValueError("ZIP integrity check failed")


def pack(dist: pathlib.Path, directory: pathlib.Path, revision: str) -> None:
    if dist.is_symlink() or not dist.is_dir() or not REVISION.fullmatch(revision):
        raise ValueError("Invalid build directory or revision")
    directory.mkdir(parents=True, exist_ok=True)
    if any(directory.iterdir()):
        raise ValueError("Release directory must be empty")
    with zipfile.ZipFile(directory / ARCHIVE, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(dist.rglob("*")):
            relative = path.relative_to(dist).as_posix()
            if path.is_symlink() or not safe_name(relative):
                raise ValueError(f"Unsafe build entry: {relative}")
            if path.is_file():
                archive.write(path, relative)
            elif not path.is_dir():
                raise ValueError(f"Invalid build entry: {relative}")
    manifest = {
        "revision": revision,
        "built_at": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
        "base_path": BASE,
        "filename": ARCHIVE,
        "sha256": digest(directory / ARCHIVE),
    }
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    (directory / "SHA256SUMS").write_text(
        "".join(f"{digest(directory / name)}  {name}\n" for name in (ARCHIVE, "manifest.json")), encoding="utf-8"
    )
    verify(directory, revision)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("pack", "verify"))
    parser.add_argument("--directory", type=pathlib.Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--dist", type=pathlib.Path)
    args = parser.parse_args()
    if args.mode == "pack":
        if args.dist is None:
            parser.error("pack requires --dist")
        pack(args.dist, args.directory, args.revision)
    else:
        verify(args.directory, args.revision)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, zipfile.BadZipFile) as error:
        print(f"Invalid web release: {error}", file=sys.stderr)
        sys.exit(1)
