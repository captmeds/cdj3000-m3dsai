// Records core/media.js behaviour: tag readers, filter helpers, MediaList browse/tag/playlist/history/filter/store.
import { writeFileSync } from 'node:fs';
const enc = (s) => new TextEncoder().encode(s);
const cat = (...p) => { const o = new Uint8Array(p.reduce((a, x) => a + x.length, 0)); let k = 0; for (const x of p) { o.set(x, k); k += x.length; } return o; };
const ss = (n) => new Uint8Array([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const be = (n) => new Uint8Array([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const le = (n) => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24]);
function id3(ver, frames, ext = 0) { const body = cat(...frames.map(([id, enc0, txt]) => { const d = cat(new Uint8Array([enc0]), txt); return cat(enc(id), ver === 4 ? ss(d.length) : be(d.length), new Uint8Array(2), d); }));
  const e = ext ? (ver === 4 ? cat(ss(6), new Uint8Array(2)) : cat(be(6), new Uint8Array(6))) : new Uint8Array(0); const all = cat(e, body, new Uint8Array(20)); return cat(enc('ID3'), new Uint8Array([ver, 0, ext ? 0x40 : 0]), ss(all.length), all); }
function flac(comments, pre = true) { const vendor = enc('ref'); const c = cat(le(vendor.length), vendor, le(comments.length), ...comments.map((x) => { const b = enc(x); return cat(le(b.length), b); }));
  const si = new Uint8Array(34); const blocks = [pre ? cat(new Uint8Array([0, 0, 0, 34]), si) : new Uint8Array(0), cat(new Uint8Array([0x84, (c.length >> 16) & 255, (c.length >> 8) & 255, c.length & 255]), c)]; return cat(enc('fLaC'), ...blocks); }
const u16 = (s) => { const b = [0xff, 0xfe]; for (const ch of s) { const c = ch.charCodeAt(0); b.push(c & 255, c >> 8); } return new Uint8Array(b); };
export async function script(M) {
  const out = [];
  out.push(Object.fromEntries(Object.entries(M).filter(([k, v]) => typeof v !== 'function').map(([k, v]) => [k, v])));
  for (const n of ['song.mp3', 'a/b\\c.flac', '', null, '.mp3', 'x'.repeat(60) + '.wav', 'noext', 'my.track.v2.aiff']) out.push(M.fileNameOf(n));
  const tagSamples = [id3(3, [['TPE1', 0, enc('Artist')], ['TBPM', 0, enc('124')], ['TKEY', 0, enc('8A')], ['TIT2', 0, enc('x')]]), id3(4, [['TPE1', 3, enc('Ärtist\0')], ['TBPM', 3, enc('abc')]], 1), id3(3, [['TPE1', 1, u16('Uni')]], 1), id3(2, [['TPE1', 0, enc('a')]]),
    id3(3, [['tpe1', 0, enc('a')]]), flac(['ARTIST=Foo', 'artist=Bar', 'BPM=128.5', 'INITIALKEY=11B', 'junk']), flac(['KEY=1A', 'BPM=x']), flac([], false), enc('RIFF....'), new Uint8Array(0), null, cat(enc('ID3'), new Uint8Array([3, 0, 0]), ss(9999), enc('TPE1'), be(99999))];
  for (const b of tagSamples) out.push(M.readAudioTags(b));
  for (const e of [{ name: 'abc' }, { name: ' zed' }, { name: '' }, null, { name: 9 }]) out.push(M.alphabetLetter(e));
  for (const k of ['1A', '12B', '8a', ' 5 B ', '13A', '0B', 'X', null, '10A']) out.push(M.keySemitone(k));
  for (const [a, b] of [['8A', '8A'], ['8A', '9A'], ['8A', '8B'], ['8A', '3A'], ['--', '--'], [null, '8A'], ['zz', '8A'], ['1A', '12A']]) out.push(M.keysRelated(a, b));
  for (const t of ['Mood/Happy', 'plain', ' a / b / c ', '', null]) out.push(M.myTagCategory(t), M.myTagName(t));
  for (const [own, want, m] of [[['MOOD/HAPPY', 'GENRE/HOUSE'], ['mood/happy'], 'AND'], [['HAPPY'], ['Mood/Happy', 'Mood/Sad'], 'AND'], [['HAPPY'], ['Mood/Happy', 'Mood/Sad'], 'OR'], [null, [], 'AND'], [['A'], ['G/A', 'H/B'], 'OR']]) out.push(M.myTagsMatch(own, want, m));
  out.push(M.defaultFilter(), M.resetFilter());
  const f0 = { bpm: 120, range: 2, key: '8A', rating: 3, color: 'RED', myTags: ['A'], myTagMatch: 'OR' };
  for (const n of [...M.FILTER_CONDITIONS, 'bogus']) out.push(M.filterConditionMarked(f0, n), M.filterConditionMarked({}, n));
  out.push(M.markedFilterConditions(f0), M.markedFilterConditions({ bpm: NaN, key: '' }));
  for (const [n, v] of [['bpm', undefined], ['bpm', 500], ['bpm', 10], ['range', -9], ['range', 'x'], ['key', ' 8A '], ['key', ''], ['rating', 5], ['rating', 7], ['color', 'pink'], ['color', 'gold'], ['myTags', ['a', 'b']], ['myTags', []], ['nope', 1]]) out.push(M.markFilterCondition(f0, n, v), M.markFilterCondition(null, n, v));
  for (const n of ['bpm', 'myTags', 'x']) out.push(M.unmarkFilterCondition(f0, n));
  out.push(M.masterFilterConditions(null), M.masterFilterConditions({ bpm: 120 }), M.masterFilterConditions({ key: '8A', bpm: NaN }), M.masterFilterConditions({}));
  const ms = M.memoryStore({ a: 1 }); out.push(ms.read('a'), ms.read('b'), ms.write('b', 2), ms.read('b'));
  out.push(M.demoMediaEntries());
  // MediaList
  const writes = []; const store = { read: (k) => (k === 'library' ? saved : null), write: (k, v) => { writes.push([k, JSON.parse(JSON.stringify(v))]); } };
  let saved = null;
  const L = new M.MediaList(); out.push(L.toJSON(), L.length, L.current);
  const L2 = new M.MediaList([]); L2.setStore(store);
  const names = ['Bravo', 'alpha', 'Alpine', 'charlie', 'Delta', 'delta two', 'echo', 'Bravo'];
  for (const [i, n] of names.entries()) out.push(L2.push({ name: n, artist: i % 2 ? 'X' : 'Y', bpm: 120 + i, key: ['8A', '9A', '8B', '1A'][i % 4], seconds: 100 + i, rating: i % 6, color: i % 2 ? 'red' : null, myTags: i % 3 ? ['Mood/Happy'] : [], spec: i === 0 ? { a: 1 } : undefined, source: i === 7 ? 'demo' : 'x', id: i === 6 ? 'custom' : undefined }));
  out.push(L2.push({}), L2.push({ rb: 'rb1', name: 'R', album: 'Al', genre: 'G', comments: '', bpm: 'x' }));
  out.push(L2.register(null), L2.register({ name: 'alpha', artist: 'X', bpm: 99, key: '2A', duration: 5 }), L2.register({ name: 'R', artist: 'FILE', bpm: 1, duration: 9 }), L2.register({ name: 'New', artist: 'Z', bpm: 100, duration: 3 }, 'demo'));
  out.push(L2.findByName('Bravo', 'Y'), L2.findByName('no', 'Y'));
  for (const f of [{ name: 'x.mp3', tags: { artist: 'T', bpm: 128, key: '1B' } }, { name: 'x.mp3', tags: { artist: 'T' } }, { name: 'y.txt' }, { name: 'z', type: 'audio/wav', tags: { bpm: NaN } }, {}]) out.push(L2.ingest(f));
  const seq = []; for (const s of [1, 1, 5, -2, -20, 3]) seq.push(L2.selectNext(s) && L2.currentIndex); L2.currentIndex = -1; seq.push(L2.selectPrev(1) && L2.currentIndex); out.push(seq);
  out.push(L2.selectIndex(99), L2.selectIndex(1.5), L2.selectEntry(null), L2.selectEntry({ id: 'nope' }));
  const sub = L2.entries.filter((e, i) => i % 2 === 0); out.push(L2.selectWithin(sub, 1), L2.selectWithin(sub, -3), L2.selectWithin([], 1), L2.cursorIn(sub));
  out.push(L2.searchTracks('al'), L2.searchTracks('  delta   X '), L2.searchTracks('8b'), L2.searchTracks(''), L2.searchTracks(null));
  out.push(L2.letterAt(0), L2.letterAt(), L2.jumpToLetter('d'), L2.jumpToLetter(''), L2.jumpToLetter('q'));
  L2.selectIndex(0); const lj = []; for (const d of [1, 1, 1, -1, -1, 1, 1, 1, 1]) lj.push(L2.selectLetterWithin(L2.entries, d)?.id); out.push(lj); L2.currentIndex = -1; out.push(L2.selectLetterWithin(L2.entries, -1)?.id, L2.selectLetterWithin([], 1));
  const ids = L2.entries.map((e) => e.id);
  out.push(L2.tag(ids[1]), L2.tag(ids[1]), L2.tag('nope'), L2.tag(ids[3]), L2.toggleTag(ids[3]), L2.toggleTag(ids[4]), L2.isTagged(ids[4]), L2.tagCount, L2.taggedEntries.map((e) => e.id), L2.untag('nope'));
  out.push(L2.nextPlaylistName('TAG LIST'), L2.createPlaylist(null, [ids[0], ids[0], 'bad', ids[2]]), L2.createPlaylist('TAG LIST 001', ids.slice(3, 6)), L2.nextPlaylistName('TAG LIST'), L2.nextPlaylistName('PLAYLIST'));
  out.push(L2.selectPlaylist('nope'), L2.selectPlaylist('playlist-1'), L2.currentPlaylist, L2.nextPlaylist(1), L2.nextPlaylist(-1), L2.nextPlaylist(5));
  out.push(L2.addToPlaylist('playlist-0', ids[5]), L2.addToPlaylist('x', ids[5]), L2.removeFromPlaylist('playlist-0', ids[0]), L2.removeFromPlaylist('playlist-0', 'zz'), L2.playlistEntries().map((e) => e.id), L2.playlistEntries('playlist-0').map((e) => e.id), L2.playlistEntries('none'));
  out.push(L2.recordPlay(ids[0], 59), L2.recordPlay(ids[0], 60), L2.recordPlay(ids[0], 80), L2.recordPlay(ids[2], 61), L2.recordPlay('zz', 99), L2.recordPlay(ids[0], NaN), L2.recordPlay(ids[0], 70));
  out.push(L2.historyEntries.map((e) => e.id), L2.isPlayed(ids[2]), L2.isPlayed(ids[3]), L2.deleteHistory(ids[2]), L2.deleteHistory('zz'));
  L2.selectIndex(3); out.push(L2.removeById(ids[3]), L2.currentIndex, L2.removeById('zz')); L2.selectIndex(4); L2.removeById(ids[1]); out.push(L2.currentIndex, L2.tags, L2.playlists);
  for (const c of [{}, { bpm: 122 }, { bpm: 122, range: 2 }, { bpm: 122, range: -3 }, { key: '8A' }, { rating: 2 }, { color: 'red' }, { myTags: ['Mood/Happy'] }, { myTags: ['Mood/Happy', 'X/Y'], myTagMatch: 'OR' }, { bpm: 124, key: '9A', range: 6 }]) out.push(L2.filterEntries(c).map((e) => e.id), L2.matchesFilter(L2.entries[0], c));
  out.push(L2.filterEntries({ bpm: 120 }, L2.entries.slice(0, 2)).map((e) => e.id));
  out.push(L2.libraryState(), L2.removePlaylist('playlist-1'), L2.removePlaylist('zz'), L2.currentPlaylistId, L2.clearTags(), L2.clearTags(), L2.clearHistory(), L2.clearHistory());
  L2.playlists.push({ id: 'rbp', name: 'RB', entryIds: [], rb: true }); out.push(L2.libraryState());
  // hot cue banks
  const hb = L2.listHotCueBanks(); out.push(hb, L2.hotCueBankById('none'), L2.bindHotCueBank(ids[0], 'none'), L2.bindHotCueBank('zz', 'x'), L2.unbindHotCueBank(ids[0]), L2.hotCueBankFor(ids[0]), L2.hotCueBankFor('zz'));
  if (hb.length) { out.push(L2.bindHotCueBank(ids[0], hb[0].id)?.hotCueBankId, L2.hotCueBankFor(ids[0])?.id, L2.unbindHotCueBank(ids[0])); }
  // restore
  saved = { tags: [ids[0], ids[0], 'gone', ids[2]], playlists: [{ id: 'playlist-7', name: 'Keep', entryIds: [ids[0], 'gone', ids[2]] }, { id: 'playlist-7', name: '', entryIds: [] }, null, { id: 'weird', entryIds: 'x' }], currentPlaylistId: 'playlist-7', history: [{ entryId: ids[2], seconds: 90 }, { entryId: 'gone' }, { entryId: ids[0] }, null] };
  const L3 = new M.MediaList(L2.entries.map((e) => ({ ...e }))); const w0 = writes.length; out.push(L3.setStore(store) === store, writes.length - w0, L3.tags, L3.playlists, L3.currentPlaylistId, L3.history, L3.playlistCounter, L3.createPlaylist('n').id);
  out.push(L3.loadLibrary(null), L3.loadLibrary('x'), L3.setStore({}) === store, L3.setStore(null).read('library'));
  const bad = new M.MediaList([]); bad.setStore({ read() { throw new Error('r'); }, write() { throw new Error('w'); } }); out.push(bad.readLibrary(), bad.saveLibrary(), bad.tag('x'));
  const big = new M.MediaList([]); let k = 0; while (big.push({ name: 'n' + k })) k++; out.push(k, big.ingest({ name: 'more.mp3' }), big.push({ rb: 'x', name: 'rb' }) !== null);
  const tl = new M.MediaList(Array.from({ length: 100 }, (_, i) => ({ name: 't' + i }))); for (const e of tl.entries) tl.tag(e.id); out.push(tl.tagCount); tl.push; for (let i = 0; i < 101; i++) tl.createPlaylist('p'); out.push(tl.playlists.length, tl.createPlaylist('x'));
  for (let i = 0; i < 105; i++) { tl.history.unshift({ entryId: 'q' }); } out.push(tl.recordPlay(tl.entries[0].id, 100) !== null, tl.history.length);
  out.push(writes.length, writes.slice(0, 6), writes.slice(-4));
  return JSON.parse(JSON.stringify(out, (k, v) => (v === undefined ? '__undef' : v)));
}
if (process.argv[2]) writeFileSync(new URL('./media-golden.json', import.meta.url), JSON.stringify(await script(await import(process.argv[2]))));
