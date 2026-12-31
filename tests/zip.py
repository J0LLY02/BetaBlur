# Packs the add-on for the RedGIFs button page: python3 tests/zip.py. The same files always give the same zip.
import pathlib, zipfile
here = pathlib.Path(__file__).resolve().parent.parent / 'extension'
with zipfile.ZipFile(here / 'betablur-button.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted(here.iterdir()):
        if f.suffix != '.zip':
            z.writestr(zipfile.ZipInfo(f.name, (2026, 1, 1, 0, 0, 0)), f.read_bytes(), zipfile.ZIP_DEFLATED)
