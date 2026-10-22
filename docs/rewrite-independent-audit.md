# Independent integration provenance review — 9f228a2

This read-only review inspected `/Users/neo/dev/cdj-clean2` at `9f228a2`, against imported mirror `e4e02fdd36b617a6a487045c14d737cdeaa47885`. It reviewed the final-audit checkpoint, interface, engine, deck, stage and residual-contract provenance. No historical implementation bodies or body-containing diffs were displayed. Historical bytes were processed mechanically for hashes and token metadata only. The reviewer authored the independent deck lane, so this is not a second independent attestation of that lane's authorship.

## Finding

**No known inherited Dinkum implementation or original imported artwork remains identified in the shipped `public/` source/asset inventory, on the documented engineering evidence.** The isolated residual replacement `22e99d` resolves the executable S2/S3 ranges raised in the earlier review. This conclusion combines replacement/exposure records with inventory and overlap checks; it does not infer independence solely from changed hashes or zero exact-function matches.

Earlier S2/S3 work was not strict isolated clean-room work and must remain described that way. The later targeted isolation does not rewrite that history. This review does not establish legal certification, exclusive ownership of every identifier or simple expression, identical behavior, or zero third-party code. Functional engine timing fixes and complete final-build regression are separate integration gates.

## Inventory checks

- All 39 original source paths were accounted for: 38 changed, and `audio/demo-track.js` removed. No original source blob was found at a renamed path anywhere in the 200-file `public/` tree.
- No imported app icon, favicon, social-preview, HTML or other first-party static blob survives unchanged. Decoded embedded image payloads in current first-party SVG/HTML/CSS/JS also match no original imported asset blob.
- The only three exact imported blobs are the intentionally retained separately licensed FLAC, mpg123 and mediabunny vendor bundles. Their notices must remain; a statement that the product contains no third-party code would be false.
- No public frozen reference, scratch module or source map was found. The build copies `public/`, transforms first-party JavaScript and excludes source maps from `dist`; the final deploy artifact still needs to be built and checked after all integration changes.
- The supplied whole-function tool reports zero identical complete functions of at least 40 tokens. An independent scan additionally compared every current `public/src` JavaScript function against every imported JavaScript function across paths and also found zero. Thus this check is not limited to unchanged filenames.
- The companion `rewrite-independent-inventory.json` freezes all 200 paths, sizes and SHA-256 hashes plus imported-blob matches and the 39-path lexical report at this checkpoint.

## Remaining lexical findings: dispositions for all 13 files

The comment-stripped heuristic reports 1,499 overlapping 60-token windows. These are overlapping windows, not independent copied blocks or a percentage of derived code. Short expressions can also join across method boundaries. No finding below is treated as cleared merely because an entire function differs.

| Current path under public/src | Windows | Disposition and supporting record |
| --- | ---: | --- |
| audio/blocks.js | 16 | Lines 6–15: public block/budget constants and elementary block-size arithmetic. S3 output contracts specify these observable values; no remaining complex executable range was identified here. |
| audio/library.js | 10 | Lines 125–144: finishing/delegation boundaries and `describeTrack` signature. The formerly concerning constructors/ingest/analyser/metadata bodies are now isolated residual replacements, with full PCM-array hashes, alignment/padding and known/unknown BPM boundary recordings. |
| core/deck.js | 499 | Default own-state fields, exported options, display/serialization field names and short model delegations. Independent deck authorship and 3,812 recorded states are documented in `rewrite-deck.md`; the two incidental whole-method findings were re-expressed without old-body exposure. No frozen module is imported or shipped. |
| core/fx.js | 111 | Public effect constants/specification tables, observed parameter laws and short state/accessor expressions. S5b records every exported constant, parameter-law edge cases and randomized state/digests; its single displayed clamp-line exposure remains disclosed. Manual description strings are not represented as new M3DS prose. |
| core/loop.js | 36 | Lines 10–26: span object, constructor state, elementary length/beat accessors. S4a manual plus frozen loop-state contracts establish the independently authored model. |
| core/media.js | 167 | Only lines 27–48 remain: public filter/history/tag/playlist constants and option tables. The earlier constructor, entry, tagging and persistence ranges were replaced by the isolated residual lane. |
| core/midi.js | 17 | Short public state/reset/press/release/system-message delegation sequences. S5a MIDI specification/runtime contracts establish the implementation; the separately flagged settings constructor was independently corrected. |
| core/mixer.js | 89 | Input/state initialization and serialized mixer/channel/microphone field contracts. S5d full-state recordings and seeded digests support the independent implementation; the flagged microphone serializer was separately corrected during the root audit. |
| core/settings.js | 421 | Lines 15–55 are public manual/API option tables; lines 574–593 are elementary standby state/accessor boundaries. The seven previously identical executable methods were replaced from new runtime observations; S5c's correction supersedes its earlier overstatement. |
| core/tempo.js | 8 | Short documented tempo-fader pickup/lock transition expressions. S4a's independent manual/runtime implementation preserves the exposed state transitions. |
| core/transport.js | 31 | Short jog/slip state transitions and scratch-release equations within the independently authored S4b model; its manual/runtime provenance and 2,135-state transport recordings supply evidence beyond token counts. |
| ui/controls.js | 1 | Lines 240–247 cross a meter return, the public slider parameter signature and root element construction. `meterBar` and `createSlider` are isolated residual replacements validated by DOM/event recordings and native held-mouse/touch tests. |
| ui/quality.js | 93 | 88 windows at lines 11–29 are the observable ladder/timing constant table. Five windows at lines 52–59 cover constructor-state boundary plus refresh-window sample/guard operations. The ratio, refresh constructor/add and governor constructor have fresh target-body-isolated provenance and S2/runtime observations; the previous unresolved executable-body exposure gap is addressed. |

These dispositions accept functional compatibility data and independently expressed simple operations; they do not seek zero textual overlap by changing behavior or mechanically renaming source.

## Styles and artwork

The interface record discloses reading old bootstrap HTML before its rewrite and does not falsely claim it was unread. It documents independent markup/canvas/stylesheet creation and replacement of the old social preview with an original geometric asset. The social-preview blob no longer matches the imported one.

Recovered EFX and RMX styles are reuse of previously original M3DS work, not reuse of the old imported interface implementation: 115 of 118 and 122 of 125 nonblank current lines respectively match addition-only lines of their documented creation commits `3b0ac61` and `605ed1a`; the remaining lines are headers/adaptations. Both have zero 60-token windows against the imported stylesheet. Creation history and the interface exposure disclosure support this recovery; no manufacturer photographs were introduced by it. Supplied logos/wallpapers retain their documented owner/history provenance, which is not a separate certification of external ownership rights.

## Remaining decision-record housekeeping

`rewrite-final-audit.md` remains a stale integration checkpoint: its major-lane rows still say pending and its social-preview paragraph still says replacement is required. Before making the final notice decision, replace that checkpoint with actual integrated commit/hash, residual dispositions and final regression results, while preserving historical exposure disclosures. This is a record-completeness issue, not a newly identified inherited implementation. No global notice was removed by this review.
