# Desktop browser validation

The product target is macOS and Windows using Google Chrome, Microsoft Edge and Mozilla Firefox. Windows compatibility is a target, not a result inferred from Mac testing. Linux/WebKit investigations in earlier PR50 history are outside the current release target. The Linux monitor was deleted at the owner's request. Keep the USD10 Actions cap and Stop usage enabled; do not enable paid hosted desktop jobs.

## Mac checkpoint, 2026-10-24

Production build: `ed85b9cf-mvl9pj48`, including pending compatibility repairs. All325 Node tests pass with zero skips.

| Actual browser | Original cadence/resolution | Native faders and chassis,1440 and390 widths | Power generation/capture restoration/cancellation |
| --- | --- | --- | --- |
| Chrome155.0.8059.85 | PASS,78 full/10 reduced paints | PASS | PASS |
| Edge156.0.4314.42 | PASS,79/10 on isolated repeat | PASS | PASS |
| Firefox158.0.1 | PASS,19/11 on repeat | PASS | PASS |

Edge's first run failed during startup (0/5 paints); an isolated repeat passed. Do not discard that failure or call this a full browser-suite pass. The initial Firefox adapter attempts had realm/async-function dispatch defects and are excluded; the corrected native WebDriver BiDi run passes the original power assertions.

Chrome additionally passes all six original sampler layouts, desktop session/preset/recording/reload with decoded master/cue isolation, and all seven original Moments cases including actual720x1280 video, preview/download, cancellation and encoder-failure recovery. Edge also passes the equivalent six-layout sampler, desktop session/preset/recording/reload and all seven Moments cases. Firefox's extended sampler/session/Moments matrix is not yet validated.

These results do not verify Windows, physical audio devices, physical MIDI, authenticated production playback or full CI. No merge or deployment is authorized by this checkpoint.

## Repeat focused tests

Serve the production build on an isolated explicit address, for example:

```sh
npm run build
python3 -m http.server 8766 --bind 127.0.0.1 -d dist
```

Use an isolated Python environment with `playwright==1.58.0` and `selenium==4.51.0`. Selenium uses the stock Firefox engine and native WebDriver BiDi. Supply an installed Firefox with `--executable` if automatic discovery is unsuitable. Selenium Manager may download the official browser driver; a download is not itself a successful test.

```sh
python tests/run_desktop_browser.py --browser chrome --test quality
python tests/run_desktop_browser.py --browser edge --test hardware
python tests/run_desktop_browser.py --browser firefox --test power
```

Run each of `quality`, `hardware` and `power` for each browser. `--executable` supports isolated browser installations; Chrome/Edge discovery includes standard macOS and Windows paths. Use `APP_URL` to choose another server. The runner selects the requested engine while retaining every original assertion; it verifies that the assertion AST is unchanged. It does not emulate Firefox with Chromium, mock audio, replace rendering clocks or lower thresholds. The Firefox adapter intentionally supports only these three suites; it is not a general Playwright replacement.
