// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import {cleanPlan,cleanPlanner,planningTrack,suggestTracks,phrasePlan} from '../core/set-planner.js';
const el=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const put=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
export function createSetPlanner({session,getDeck,available,analyse,cancelAnalysis,onChange,onPreview,previewAllowed=()=>true}) {
  const root=el('section','','set-planner');root.setAttribute('aria-label','Smart set planner');root.hidden=true;
  let rows=[],optionsSignature='',resultSignature='',busy=false,generation=0,selection='',cardResults=[],editorDirty=false;
  const status=el('p','','planner-status');status.setAttribute('role','status');
  const say=message=>put(status,message);
  const button=(name,fn)=>{const b=el('button',name);b.type='button';b.addEventListener('click',async()=>{try{await fn();}catch(e){say(e.message);}});return b;};
  root.append(el('h3','SMART SET PLANNER'),el('p','Choose a reference and a direction. Fit scores are explanations to audition, not guarantees. Nothing loads, plays or joins Up Next until you choose it.'));
  const controls=el('div','','planner-controls');root.append(controls);
  const select=(label,values)=>{const wrap=el('label',label),input=el('select');input.setAttribute('aria-label',label);for(const [value,title] of values)input.append(new Option(title,value));wrap.append(input);controls.append(wrap);return input;};
  const reference=select('Plan from',[['deck:A','Deck 1'],['deck:B','Deck 2'],['queue','Last in Up Next']]);
  const direction=select('Energy direction',[['steady','Keep steady'],['build','Build +1'],['ease','Ease down −1'],['any','Ignore energy']]);
  const tolerance=select('Maximum tempo change',[1,2,4,6,8,10,16].map(n=>[String(n),`±${n}%`]));
  const check=(label)=>{const wrap=el('label','','planner-check'),input=el('input');input.type='checkbox';input.setAttribute('aria-label',label);wrap.append(input,el('span',label));controls.append(wrap);return input;};
  const harmonic=check('Compatible keys only'),halfDouble=check('Allow half/double BPM');
  controls.append(button('RESTORE DISMISSED',()=>update({dismissed:[]})));
  const summary=el('p','','planner-summary'),notes=el('p','Phrase timings assume four beats per bar. Grid estimates do not detect intros, drops or breakdowns. Energy estimates use sampled audio level/density; rate energy yourself when needed. Browser search and filters do not restrict these suggestions.');root.append(summary,notes,status);
  const cards=el('div','','planner-results');root.append(cards);
  const editor=el('details','','planner-editor');editor.append(el('summary','EDIT TRACK PLANNING'));root.append(editor);
  editor.append(el('p','Energy is rated from 1 to 10. Planning notes affect suggestions only. They do not move deck cues, alter beatgrids, change pitch or start playback. Blank values use available analysis.'));
  const fields=el('div','','planner-fields');editor.append(fields);
  const trackWrap=el('label','Track to edit'),track=el('select');track.setAttribute('aria-label','Track to edit');trackWrap.append(track);fields.append(trackWrap);
  const field=(label,min,max,step)=>{const wrap=el('label',label),input=el('input');input.type='number';input.min=min;input.max=max;input.step=step;input.setAttribute('aria-label',label);wrap.append(input);fields.append(wrap);return input;};
  const bpm=field('Planning BPM',20,300,.001),energy=field('Planning energy',1,10,.1);
  const keyWrap=el('label','Planning key'),key=el('select');key.setAttribute('aria-label','Planning key');key.append(new Option('Use analysis',''));for(let i=1;i<=12;i++)for(const m of ['A','B'])key.append(new Option(`${i}${m}`,`${i}${m}`));keyWrap.append(key);fields.append(keyWrap);
  const mixIn=field('Mix-in marker (seconds)',0,86400,.001),mixOut=field('Mix-out marker (seconds)',0,86400,.001);
  const barsWrap=el('label','Blend phrase length'),bars=el('select');bars.setAttribute('aria-label','Blend phrase length');for(const n of [8,16,32])bars.append(new Option(`${n} bars`,String(n)));barsWrap.append(bars);fields.append(barsWrap);
  const actions=el('div','','planner-actions');editor.append(actions);
  actions.append(button('SAVE PLANNING NOTES',()=>{const row=rows.find(r=>r.rowId===track.value);if(!row)throw Error('Choose a track first.');const inputs=[bpm,energy,mixIn,mixOut];if(inputs.some(n=>n.value!==''&&!n.checkValidity()))throw Error('Use BPM 20–300, energy 1–10 and markers within the track.');const duration=planningTrack(row).duration;for(const n of [mixIn,mixOut])if(n.value!==''&&(!duration||Number(n.value)>=duration))throw Error('Analyse duration first and keep markers inside the track.');if(mixIn.value!==''&&mixOut.value!==''&&Number(mixIn.value)>=Number(mixOut.value))throw Error('Mix-out must follow mix-in.');session.setPlanning(row.rowId,{bpm:bpm.value===''?null:Number(bpm.value),key:key.value,energy:energy.value===''?null:Number(energy.value),mixIn:mixIn.value===''?null:Number(mixIn.value),mixOut:mixOut.value===''?null:Number(mixOut.value),phraseBars:Number(bars.value)});say(session.warning||'Planning notes saved. Playback and deck cues are unchanged.');editorDirty=false;onChange();loadEditor();}),button('CLEAR TRACK OVERRIDES',()=>{if(!track.value)return;session.setPlanning(track.value,{});onChange();loadEditor();say('Track overrides cleared; available analysis is used.');}));
  for(const [label,input]of [['USE DECK POSITION AS MIX IN',mixIn],['USE DECK POSITION AS MIX OUT',mixOut]])actions.append(button(label,()=>{const d=['A','B'].map(getDeck).find(d=>d?.rowId===track.value);if(!d)throw Error('Load this exact track on a deck first.');input.value=d.position.toFixed(3);editorDirty=true;say('Position copied. SAVE PLANNING NOTES to keep it; deck cues are unchanged.');}));
  const analyseButton=button('ANALYSE SELECTED TRACK',async()=>{
    if(busy)return;const row=rows.find(r=>r.rowId===track.value);if(!row||!available(row))throw Error('Reconnect this track’s audio before analysis.');
    const token=++generation;busy=true;analyseButton.disabled=true;cancel.hidden=false;say('Analysing '+title(row)+' locally…');
    try{const result=await analyse(row);if(token!==generation)return;session.setPlanningAnalysis(row.rowId,result);say(session.warning||'Analysis saved for '+title(row)+'. Review BPM/key and the estimated energy; playback is unchanged.');onChange();if(track.value===row.rowId&&!editorDirty)loadEditor();}catch(e){if(token===generation)say(e.message);}finally{if(token===generation){busy=false;analyseButton.disabled=false;cancel.hidden=true;}}
  });
  const cancel=button('CANCEL PLANNING ANALYSIS',()=>stop());cancel.hidden=true;actions.append(analyseButton,cancel);
  function stop(){generation++;cancelAnalysis();if(busy)say('Planning analysis cancelled.');busy=false;analyseButton.disabled=false;cancel.hidden=true;}
  function title(row){return `${row.title||row.name||'Untitled'}${row.artist?' · '+row.artist:''}`;}
  function update(value){session.update({planner:cleanPlanner({...session.settings.planner,...value})});resultSignature='';onChange();}
  function currentReference(){const value=session.settings.planner.reference;if(value==='queue')return rows.find(r=>r.rowId===session.queue.at(-1));if(value.startsWith('deck:'))return getDeck(value.slice(5));return rows.find(r=>r.rowId===value.slice(6));}
  for(const input of [reference,direction,tolerance,harmonic,halfDouble])input.addEventListener('change',()=>update({reference:reference.value,energy:direction.value,tempoLimit:Number(tolerance.value),harmonicOnly:harmonic.checked,halfDouble:halfDouble.checked}));
  function loadEditor(){const row=rows.find(r=>r.rowId===track.value);if(!row)return;selection=row.rowId;editorDirty=false;const value=cleanPlan(row.plan),effective=planningTrack(row);for(const [input,v]of [[bpm,value.bpm],[energy,value.energy],[mixIn,value.mixIn],[mixOut,value.mixOut]])input.value=v??'';key.value=value.key;bars.value=String(value.phraseBars);bpm.placeholder=effective.bpm?`Auto ${effective.bpm}`:'Unknown';energy.placeholder=effective.energy?`Estimate ${effective.energy}`:'Unknown';analyseButton.disabled=busy||!available(row);}
  for(const input of [bpm,energy,key,mixIn,mixOut,bars])input.addEventListener('input',()=>{editorDirty=true;});
  track.addEventListener('change',loadEditor);
  function render(nextRows){
    rows=nextRows;if(root.hidden)return;
    const config=cleanPlanner(session.settings.planner),sig=JSON.stringify(rows.map(r=>[r.rowId,title(r)]));
    if(sig!==optionsSignature){optionsSignature=sig;const old=track.value||selection;reference.replaceChildren(new Option('Deck 1','deck:A'),new Option('Deck 2','deck:B'),new Option('Last in Up Next','queue'),...rows.map(r=>new Option(title(r),'track:'+r.rowId)));track.replaceChildren(...rows.map(r=>new Option(title(r),r.rowId)));track.value=rows.some(r=>r.rowId===old)?old:rows[0]?.rowId||'';if(!editorDirty||track.value!==old)loadEditor();}
    if(document.activeElement!==reference)reference.value=config.reference;if(document.activeElement!==direction)direction.value=config.energy;if(![...tolerance.options].some(o=>o.value===String(config.tempoLimit)))tolerance.append(new Option(`±${config.tempoLimit}%`,String(config.tempoLimit)));if(document.activeElement!==tolerance)tolerance.value=String(config.tempoLimit);harmonic.checked=config.harmonicOnly;halfDouble.checked=config.halfDouble;
    const ref=currentReference();if(!ref){put(summary,'Choose a loaded deck, a track, or a non-empty Up Next queue as the reference.');if(resultSignature!=='empty'){cards.replaceChildren();resultSignature='empty';}return;}
    const {reference:r,results,skipped}=suggestTracks(ref,rows,config,{queued:session.queue});
    put(summary,`${title(r)} · ${r.effectiveBpm?Number(r.effectiveBpm).toFixed(1)+' BPM':'BPM unknown'} · ${r.key||'key unknown'} · energy ${r.energy??'unknown'} · ${Math.min(10,results.length)} of ${results.length} matches shown; excluded: ${skipped.tempo} tempo, ${skipped.key} key, ${skipped.queued} queued, ${skipped.dismissed} dismissed.`);
    const resultSig=JSON.stringify([config,results.slice(0,10).map(x=>[x.item.rowId,title(x.item),x.score,x.coverage,x.pitch,x.multiplier,x.item.plan,x.item.planningAnalysis,x.item.energy,x.item.key,x.item.bpm,x.phrase.score,available(x.item),previewAllowed(),x.warnings])]);
    if(resultSig!==resultSignature){resultSignature=resultSig;cards.replaceChildren();cardResults=[];if(!results.length)cards.append(el('p','No matches. Widen the tempo limit, allow more keys, restore dismissed tracks, or add music.'));
      for(const x of results.slice(0,10)){const card=el('article','','planner-card');card.dataset.planId=x.item.rowId;card.setAttribute('aria-label',title(x.item));card.append(el('h4',title(x.item)),el('p',`Fit ${x.score}/100 · ${x.coverage} · heuristic`));const why=el('ul');for(const reason of x.reasons.slice(0,-1))why.append(el('li',reason));const phrase=el('li',x.phrase.label);why.append(phrase);card.append(why);cardResults.push({phrase,item:x.item});for(const warning of x.warnings)card.append(el('p',warning,'planner-warning'));if(!available(x.item))card.append(el('p','Audio unavailable — reconnect before auditioning.'));const actions=el('div','','planner-actions');const queue=button('＋ NEXT',()=>{session.enqueue(x.item.rowId);say(title(x.item)+' added to Up Next. Nothing starts playing.');onChange();});queue.setAttribute('aria-label','Plan next: '+title(x.item));actions.append(queue);const preview=button('PREVIEW',()=>onPreview(x.item));preview.disabled=!available(x.item)||!previewAllowed();preview.setAttribute('aria-label','Planner headphone preview: '+title(x.item));actions.append(preview,button('DISMISS',()=>update({dismissed:[...config.dismissed,x.item.rowId]})),button('EDIT NOTES',()=>{editor.open=true;track.value=x.item.rowId;loadEditor();editor.scrollIntoView({block:'start'});track.focus();}));card.append(actions);cards.append(card);}
    }
    for(const entry of cardResults)put(entry.phrase,phrasePlan(r,entry.item).label);
  }
  return {root,render,stop,loadEditor,reset(){stop();optionsSignature='';resultSignature='';editorDirty=false;editor.open=false;}};
}
