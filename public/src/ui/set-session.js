// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Versioned browser-local metadata only. File handles, PCM and transport state
// are deliberately excluded; recalling a set cannot start or route audio.
import { momentBrand } from '../audio/moment-video.js';
import { cleanFxPads } from './performance-fx.js';
import {cleanPlan,cleanPlanningAnalysis,cleanPlanner} from '../core/set-planner.js';
export const SET_SESSION_KEY = 'djpro3000:performance-set:v1';
const limit = 500;
const string = value => typeof value === 'string' ? value.slice(0, 300) : '';
const number = value => Number.isFinite(value) && value >= 0 ? value : null;
const descriptor = row => ({
  rowId: string(row.rowId),fileName:string(row.fileName), name: string(row.name), title: string(row.title), artist: string(row.artist),
  duration:number(row.duration),offset:Number.isFinite(row.offset)?row.offset:null,energy:number(row.energy),tempoConfidence:number(row.tempoConfidence),keyConfidence:number(row.keyConfidence),variableTempo:row.variableTempo===true,manual:row.manual===true,plan:cleanPlan(row.plan),planningAnalysis:cleanPlanningAnalysis(row.planningAnalysis),
  bpm: number(row.bpm), key: string(row.key), keyName: string(row.keyName),
  bytes: number(row.bytes), modified: number(row.modified), preparedId: string(row.preparedId),
});
export function filterSet(rows, filters) {
  const query = string(filters.query).trim().toLocaleLowerCase();
  const filtered = rows.filter(row => (!query || `${row.title || row.name} ${row.artist || ''} ${row.bpm || ''} ${row.key || ''} ${row.keyName || ''}`.toLocaleLowerCase().includes(query))
    && (filters.min === '' || (row.bpm > 0 && row.bpm >= Number(filters.min)))
    && (filters.max === '' || (row.bpm > 0 && row.bpm <= Number(filters.max)))
    && (!filters.key || row.key === filters.key));
  if (filters.sort === 'BPM') filtered.sort((a, b) => (a.bpm || Infinity) - (b.bpm || Infinity));
  if (filters.sort === 'Title' || filters.sort === 'Key') {
    const prop = filters.sort === 'Title' ? 'title' : 'key';
    filtered.sort((a, b) => String(a[prop] || (prop === 'title' ? a.name : '') || '').localeCompare(String(b[prop] || (prop === 'title' ? b.name : '') || '')));
  }
  return filtered;
}
export class SetSession {
  constructor(storage) {
    this.storage = storage; this.warning = ''; this.catalog = []; this.queue = [];
    this.settings = { query: '', min: '', max: '', key: '', sort: 'Added', tab: 'tracks', view: 'rig', planner:cleanPlanner(),fxPads: cleanFxPads(), momentBrand: momentBrand() };
    if (!storage) this.warning = 'Session recall is unavailable in this browser. Keep this tab open to retain your set.';
    try {
      const saved = JSON.parse(storage?.getItem(SET_SESSION_KEY) || 'null');
      if (saved?.version !== 1) return;
      this.catalog = (Array.isArray(saved.catalog) ? saved.catalog : []).slice(0, limit).map(descriptor).filter(row => row.rowId);
      this.catalog = this.catalog.filter((row, i, all) => all.findIndex(r => r.rowId === row.rowId) === i);
      this.queue = [...new Set((Array.isArray(saved.queue) ? saved.queue : []).filter(id => this.catalog.some(row => row.rowId === id)))].slice(0, limit);
      const s = saved.settings || {};
      this.settings.planner=cleanPlanner(s.planner);
      this.settings.fxPads = cleanFxPads(s.fxPads);
      this.settings.momentBrand = momentBrand(s.momentBrand);
      for (const key of ['query', 'min', 'max', 'key']) this.settings[key] = string(s[key]);
      for (const key of ['min', 'max']) if (!Number.isFinite(Number(this.settings[key]))) this.settings[key] = '';
      if (['Added', 'Title', 'BPM', 'Key'].includes(s.sort)) this.settings.sort = s.sort;
      if (['queue','plan'].includes(s.tab)) this.settings.tab = s.tab;
      if (s.view === 'performance') this.settings.view = s.view;
      for (const key of ['dockCompact', 'dockWide','boothFocus']) if (typeof s[key] === 'boolean') this.settings[key] = s[key];
    } catch { this.warning = 'Session recall is unavailable in this browser. You can still prepare this set.'; }
  }
  snapshot(){return JSON.parse(JSON.stringify({version:1,catalog:this.catalog.map(descriptor),queue:this.queue,settings:this.settings}));}
  restore(value){if(!value||value.version!==1||!Array.isArray(value.catalog)||!Array.isArray(value.queue))throw Error('Invalid set metadata');const text=JSON.stringify(value);if(text.length>1000000)throw Error('Set metadata exceeds 1 MB');const safe=new SetSession({getItem:()=>text});this.catalog=safe.catalog;this.queue=safe.queue;this.settings=safe.settings;this.save();}
  save() {
    try {
      this.storage?.setItem(SET_SESSION_KEY, JSON.stringify({ version: 1, catalog: this.catalog.map(descriptor), queue: this.queue, settings: { ...this.settings, momentBrand: momentBrand(this.settings.momentBrand) } }));
    } catch { this.warning = 'Session could not be saved. Keep this tab open to retain your set.'; }
  }
  remember(rows) {
    const live = new Map(rows.map(row => [row.rowId, descriptor(row)]));
    this.catalog = [...this.catalog.map(row => live.get(row.rowId) || row), ...[...live.values()].filter(row => !this.catalog.some(old => old.rowId === row.rowId))];
    // Keep queued records first if the collection reaches the metadata limit.
    if (this.catalog.length > limit) this.catalog = [...this.catalog.filter(row => this.queue.includes(row.rowId)), ...this.catalog.filter(row => !this.queue.includes(row.rowId))].slice(0, limit);
    this.save();
  }
  update(values) { Object.assign(this.settings, values); this.save(); }
  setPlanning(id,value){const row=this.catalog.find(r=>r.rowId===id);if(!row)throw Error('Track is missing from this set');row.plan=cleanPlan(value);this.save();}
  setPlanningAnalysis(id,value){const row=this.catalog.find(r=>r.rowId===id);if(!row)throw Error('Track is missing from this set');row.planningAnalysis=cleanPlanningAnalysis(value);this.save();}
  enqueue(id) { if (this.catalog.some(row => row.rowId === id) && !this.queue.includes(id) && this.queue.length < limit) { this.queue.push(id); this.save(); } }
  remove(id) { this.queue = this.queue.filter(value => value !== id); this.save(); }
  move(id, delta) {
    const i = this.queue.indexOf(id), next = i + delta;
    if (i < 0 || next < 0 || next >= this.queue.length) return;
    [this.queue[i], this.queue[next]] = [this.queue[next], this.queue[i]]; this.save();
  }
}
