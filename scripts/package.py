"""Build a store ZIP with runtime files, license and privacy policy."""

import hashlib
import json
from pathlib import Path
import re
import stat
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "extension"
DIST = ROOT / "dist"
FILES = (
    "manifest.json",
    "icons/16.png", "icons/32.png", "icons/48.png", "icons/128.png",
    "worker.js", "media.js", "lookup.js", "post-reader.js", "vault.js", "consent.js",
    "bridge.js", "player-data.js", "overlay.js", "panel.js",
    "popup.html", "popup.js", "popup.css", "glass.css",
)
DOCUMENTS = ("LICENSE", "PRIVACY.md")


def check_path(path, *, directory=False):
    """Refuse links, junctions and non-regular files in the release tree."""
    info = path.lstat()
    reparse = getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    expected = stat.S_ISDIR if directory else stat.S_ISREG
    if reparse or not expected(info.st_mode) or path.resolve() != path:
        raise ValueError(f"Unexpected path: {path}")


def check_manifest(manifest):
    version = manifest["version"]
    parts = version.split(".")
    if (manifest["manifest_version"] != 3 or not 1 <= len(parts) <= 4
            or any(not re.fullmatch(r"0|[1-9][0-9]{0,4}", part) for part in parts)
            or not 0 < max(map(int, parts)) <= 65535):
        raise ValueError("Expected a valid Manifest V3 extension version")

    action = manifest["action"]
    refs = [manifest["background"]["service_worker"], action["default_popup"],
            *manifest["icons"].values(), *action["default_icon"].values()]
    for script in manifest.get("content_scripts", []):
        refs.extend(script.get("js", []))
        refs.extend(script.get("css", []))
    for group in manifest.get("web_accessible_resources", []):
        refs.extend(group["resources"])
    for name in refs:
        if name not in FILES:
            raise ValueError(f"Unpackaged manifest reference: {name}")
    return version


def main():
    check_path(SOURCE, directory=True)
    check_path(SOURCE / "icons", directory=True)
    files = {}
    for name in FILES + DOCUMENTS:
        path = (ROOT if name in DOCUMENTS else SOURCE) / name
        check_path(path)
        files[name] = path.read_bytes()
        if not files[name]:
            raise ValueError(f"Empty file: {name}")

    version = check_manifest(json.loads(files["manifest.json"]))
    DIST.mkdir(exist_ok=True)
    check_path(DIST, directory=True)
    output = DIST / f"Framekeep-{version}-store.zip"
    if output.exists() or output.is_symlink():
        check_path(output)
    with TemporaryDirectory(dir=DIST) as temp:
        archive = Path(temp) / output.name
        with ZipFile(archive, "w") as store:
            for name, data in files.items():
                # Keep member timestamps, permissions and order stable across builds.
                entry = ZipInfo(name)
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                store.writestr(entry, data, compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as store:
            if store.namelist() != list(FILES + DOCUMENTS) or any(
                store.read(name) != data for name, data in files.items()
            ):
                raise ValueError("ZIP verification failed")
        archive.replace(output)
    print(f"{output.name} ({len(files)} files)")
    print("SHA-256", hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
