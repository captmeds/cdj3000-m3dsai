# macOS audio baseline

The `*-golden-darwin.json` files were recorded on 2026-10-21 from unchanged
`origin/main` commit de4df8331bbd82c0d477df362b39fa9f173d3542, served separately
from an archived public/ tree. The EFX input/framing changes were not in that tree.
Commands: `APP_URL=http://localhost:8868/index.html RECORD=1 python tests/e2e_s3_decode.py`
and the equivalent `e2e_s3_load.py`. Python Playwright 1.58.0, its WebKit 26.0
(build 2248), installed Google Chrome, system ffmpeg on macOS arm64.

Existing Linux golden files are unchanged and remain the CI reference. macOS
WebKit audio conversion and ffmpeg PCM fixture generation differ from the Linux
recording environment. Both unmodified main and the EFX candidate reproduced
those differences before platform-specific recordings were introduced. These
are fixed input/output regression snapshots, not new expected feature behavior.
