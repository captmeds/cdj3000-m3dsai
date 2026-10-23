// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Deterministic planning aids. Scores are heuristics, never probabilities or DJ actions.
const bounded=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi?n:null;
export const cleanKey=value=>/^(?:[1-9]|1[0-2])[AB]$/.test(String(value||'').trim().toUpperCase())?String(value).trim().toUpperCase():'';
export function cleanPlan(value={}) {
  return {bpm:bounded(value?.bpm,20,300),key:cleanKey(value?.key),energy:bounded(value?.energy,1,10),mixIn:bounded(value?.mixIn,0,86400),mixOut:bounded(value?.mixOut,0,86400),phraseBars:[8,16,32].includes(value?.phraseBars)?value.phraseBars:16};
}
export function cleanPlanningAnalysis(value={}) {
  return {bpm:bounded(value?.bpm,20,300),key:cleanKey(value?.key),duration:bounded(value?.duration,0,86400),offset:bounded(value?.offset,-86400,86400),energy:bounded(value?.energy,1,10),energyConfidence:bounded(value?.energyConfidence,0,1),tempoConfidence:bounded(value?.tempoConfidence,0,1),keyConfidence:bounded(value?.keyConfidence,0,1),variableTempo:value?.variableTempo===true};
}
export const DEFAULT_PLANNER={reference:'deck:A',tempoLimit:6,energy:'steady',harmonicOnly:false,halfDouble:false,dismissed:[]};
export function cleanPlanner(value={}) {
  return {reference:typeof value?.reference==='string'?value.reference.slice(0,320):DEFAULT_PLANNER.reference,tempoLimit:bounded(value?.tempoLimit,1,16)??6,energy:['steady','build','ease','any'].includes(value?.energy)?value.energy:'steady',harmonicOnly:value?.harmonicOnly===true,halfDouble:value?.halfDouble===true,dismissed:[...new Set((Array.isArray(value?.dismissed)?value.dismissed:[]).filter(v=>typeof v==='string').map(v=>v.slice(0,300)))].slice(0,500)};
}
export function planningTrack(row) {
  const p=cleanPlan(row?.plan),a=cleanPlanningAnalysis(row?.planningAnalysis);
  return {...row,plan:p,bpm:p.bpm??bounded(row?.bpm,20,300)??a.bpm,key:p.key||cleanKey(row?.key)||a.key,energy:p.energy??a.energy??bounded(row?.energy,1,10),energyManual:p.energy!==null,duration:bounded(row?.duration,0,86400)??a.duration,offset:Number.isFinite(row?.offset)?row.offset:a.offset??0,variableTempo:row?.variableTempo===true||a.variableTempo,tempoConfidence:row?.manual||p.bpm!==null?1:bounded(row?.tempoConfidence,0,1)??a.tempoConfidence,keyConfidence:row?.manual||p.key?1:bounded(row?.keyConfidence,0,1)??a.keyConfidence};
}
export function keyRelation(from,to) {
  const a=cleanKey(from),b=cleanKey(to);if(!a||!b)return {score:null,label:'Key unknown — analyse or enter it'};
  if(a===b)return {score:1,label:`Same key ${a}`};
  const an=Number(a.slice(0,-1)),bn=Number(b.slice(0,-1));
  if(an===bn)return {score:.92,label:`Relative major/minor ${a} → ${b}`};
  if(a.at(-1)===b.at(-1)&&[1,11].includes(Math.abs(an-bn)))return {score:.88,label:`Neighbouring keys ${a} → ${b}`};
  return {score:0,label:`Key contrast ${a} → ${b} — check the blend by ear`};
}
// Four beats/bar is an explicit planning assumption. No structural phrase detection is claimed.
export function phrasePlan(reference,candidate) {
  const bars=candidate.plan?.phraseBars||16,beats=bars*4;
  if([reference,candidate].some(r=>r.plan?.mixIn!=null&&r.plan?.mixOut!=null&&r.plan.mixOut<=r.plan.mixIn))return {score:0,label:'Mix-out must follow mix-in — review planning notes'};
  if(reference.effectiveBpm===null||!reference.bpm||!candidate.bpm||!reference.duration||!candidate.duration)return {score:null,label:'Phrase timing unavailable — add BPM and duration'};
  const inAt=candidate.plan?.mixIn??Math.max(0,candidate.offset||0),position=Math.max(0,reference.position||0),outManual=reference.plan?.mixOut;
  const period=60/reference.bpm,step=beats*period,offset=reference.offset||0;
  const outAt=outManual??offset+Math.ceil((position+period*4-offset)/step)*step;
  if(inAt>=candidate.duration||outAt>=reference.duration||outAt<position)return {score:0,label:'Mix marker/boundary is outside the remaining track — review it'};
  const incomingRoom=(candidate.duration-inAt)*(candidate.interpretedBpm||candidate.bpm)/60,outgoingRoom=(reference.duration-outAt)*reference.bpm/60;
  const enough=incomingRoom>=beats&&outgoingRoom>=beats;
  const incomingManual=candidate.plan?.mixIn!=null;
  return {score:enough?(outManual!=null&&incomingManual?1:.65):.2,inAt,outAt,bars,seconds:beats*60/(reference.effectiveBpm||reference.bpm),label:`${bars}-bar / 4-beat blend: out ${outAt.toFixed(1)}s (${outManual!=null?'your marker':'grid estimate'}), in ${inAt.toFixed(1)}s (${incomingManual?'your marker':'grid estimate'})${enough?'':' — not enough track remaining for the full blend'}`};
}
export function suggestTracks(referenceRow,rows,options={},{queued=[]}={}) {
  const config=cleanPlanner(options),reference=planningTrack(referenceRow),target=referenceRow?.effectiveBpm!=null?bounded(referenceRow.effectiveBpm,20,600):reference.bpm;
  reference.effectiveBpm=target;
  const skipped={queued:0,dismissed:0,tempo:0,key:0};const results=[];
  for(const row of rows){if(row.rowId===reference.rowId)continue;if(queued.includes(row.rowId)){skipped.queued++;continue;}if(config.dismissed.includes(row.rowId)){skipped.dismissed++;continue;}
    const item=planningTrack(row),reasons=[],warnings=[];let points=0,weight=0,known=0,total=0;
    const add=(score,w)=>{weight+=w;total++;if(score!==null){known++;points+=score*w;}else points+=.15*w;};
    let pitch=null,multiplier=1;
    if(target&&item.bpm){const choices=(config.halfDouble?[1,.5,2]:[1]).map(m=>({m,p:(target/(item.bpm*m)-1)*100})).sort((a,b)=>Math.abs(a.p)-Math.abs(b.p));({m:multiplier,p:pitch}=choices[0]);if(Math.abs(pitch)>config.tempoLimit+1e-9){skipped.tempo++;continue;}add(1-Math.abs(pitch)/(config.tempoLimit*1.25),30);reasons.push(`${item.bpm.toFixed(1)} BPM${multiplier!==1?` × ${multiplier}`:''} → ${target.toFixed(1)} BPM; pitch ${pitch>=0?'+':''}${pitch.toFixed(2)}%`);if(multiplier!==1)warnings.push('Half/double tempo interpretation — verify the beatgrid');}
    else{add(null,30);reasons.push('BPM unknown — analyse or enter it');}
    const key=keyRelation(reference.key,item.key);if(config.harmonicOnly&&(key.score===null||key.score===0)){skipped.key++;continue;}add(key.score,30);reasons.push(key.label);
    if(referenceRow?.pitchWarning||pitch!==null&&Math.abs(pitch)>.05)warnings.push('Key comparison uses the original keys; use key lock or check pitch changes by ear');
    if(config.energy!=='any'){const desired=reference.energy==null?null:Math.max(1,Math.min(10,reference.energy+(config.energy==='build'?1:config.energy==='ease'?-1:0)));const delta=desired==null||item.energy==null?null:Math.abs(item.energy-desired);add(delta===null?null:Math.max(0,1-delta/4),25);reasons.push(item.energy==null||desired==null?'Energy unknown — analyse or rate it yourself':`Energy ${item.energy.toFixed(1)}/10; target ${desired.toFixed(1)} (${config.energy})`);if(!item.energyManual||!reference.energyManual)warnings.push('Automatic energy is a sampled level/dynamics estimate, not genre or crowd intensity');}
    item.interpretedBpm=item.bpm?item.bpm*multiplier:null;const phrase=phrasePlan(reference,item);add(phrase.score,15);reasons.push(phrase.label);
    if(reference.variableTempo||item.variableTempo)warnings.push('Variable tempo detected — check grids before blending');
    if((item.tempoConfidence!=null&&item.tempoConfidence<.65)||(item.keyConfidence!=null&&item.keyConfidence<.35))warnings.push('Low-confidence analysis — review BPM/key');
    results.push({item,score:Math.round(points/weight*100),coverage:`${known}/${total} criteria known`,reasons,warnings:[...new Set(warnings)],pitch,multiplier,phrase});
  }
  results.sort((a,b)=>b.score-a.score||String(a.item.rowId).localeCompare(String(b.item.rowId)));
  return {reference,results,skipped};
}
