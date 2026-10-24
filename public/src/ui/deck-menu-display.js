// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original menu renderer. Screen hierarchy follows CDJ-3000 manual pp.18–20, 73, 79–80.
// Device choices describe the browser's actual library, not emulated physical USB/LINK.
import {formatBpm,formatClock} from '../core/units.js';

export const SEARCH_INPUT_BOX={x:120,y:446,w:600,h:33};
const SEARCH_LIST_BOTTOM=421;

const color={bg:'#08090b',panel:'#181a1e',line:'#42464d',text:'#edf1f7',muted:'#9aabb9',blue:'#176ab8',green:'#52d780'};
const font='Arial, sans-serif';
function text(c,value,x,y,width=900,size=20,ink=color.text){
 c.fillStyle=ink;c.font=`${size}px ${font}`;let s=String(value??'');
 while(s.length>1&&c.measureText(s).width>width)s=s.slice(0,-1);
 c.fillText(s,x,y);
}
function box(c,x,y,w,h,fill=color.panel){c.fillStyle=fill;c.fillRect(x,y,w,h);c.strokeStyle=color.line;c.strokeRect(x+.5,y+.5,w-1,h-1);}
function button(p,label,x,y,w,h,run,selected=false){box(p.displayCtx,x,y,w,h,selected?color.blue:color.panel);text(p.displayCtx,label,x+9,y+h/2+7,w-18,18);p.region('menu-command',x,y,w,h,run);p.regions.at(-1).label=label;}
function footer(p){
 const c=p.displayCtx,d=p.deck;box(c,0,485,960,55,'#0a0d12');
 text(c,'DECK '+d.id,12,505,80,14,color.muted);text(c,d.playing?'PLAYING':'PAUSED',12,527,80,13,d.playing?color.green:color.muted);
 text(c,p.messageUntil>performance.now()?p.message:(d.track?.name||'NO TRACK LOADED'),110,508,440,18);
 text(c,formatClock(d.position||0),110,533,180,21);
 text(c,d.track?.key||'—',615,522,85,22);text(c,formatBpm(d.bpm||d.track?.bpm||0)+' BPM',730,523,210,26,'#ffa735');
}
function source(p){
 const c=p.displayCtx;
 p.sourceItems().forEach((item,i)=>{
  const y=84+i*100;box(c,18,y,390,78,p.cursor===i?color.blue:color.panel);
  text(c,i===0?'▤':'＋',38,y+46,50,36);text(c,item.name,95,y+47,300,24);
  p.region('row',18,y,390,78,{list:'SOURCE',index:i});
 });
 text(c,'LOCAL FILES',440,108,490,25);text(c,p.sourceItems()[p.cursor]?.detail||'',440,148,490,21);
 text(c,'Choose a source, then press the rotary selector.',440,206,490,19,color.muted);
 text(c,'USB / SD buttons open your file picker.',440,252,490,19,color.muted);
 text(c,'Physical PRO DJ LINK sources are unavailable.',440,285,490,19,color.muted);
 button(p,'MY SETTINGS LOAD',440,338,260,48,()=>{p.note(p.loadMySettings()?'Loaded browser My Settings':'No My Settings saved in this browser');});
}
function utility(p){
 const c=p.displayCtx,cat=p.utilityCursor[0],selected=p.utilityCursor[1],items=p.utilityItems(),item=items[selected];
 const columns=[{x:8,w:208,rows:p.utilityCategories(),cursor:cat},{x:222,w:468,rows:items,cursor:selected},{x:696,w:256,rows:item?.values||[],cursor:p.utilityCursor[2]}];
 for(let column=0;column<columns.length;column++){
  const {x,w,rows,cursor}=columns[column],first=Math.max(0,Math.min(rows.length-9,cursor-4));
  for(let i=first;i<Math.min(rows.length,first+9);i++){
   const y=65+(i-first)*45,active=i===cursor&&(column<2||p.utilityLevel===2);
   box(c,x,y,w,44,active?color.blue:(i%2?'#16181b':'#202226'));
   const label=column===1?rows[i].label:String(rows[i]);text(c,label,x+9,y+27,column===1?w-130:w-18,column===0?16:18);
   if(column===1)text(c,rows[i].current,x+w-120,y+27,110,16,color.muted);
   p.region('utility-column',x,y,w,44,{column,index:i});
  }
 }
 text(c,'Select a category → setting → value. MENU closes Utility.',16,477,920,17,color.muted);
}
function shortcut(p){
 const c=p.displayCtx,items=p.shortcutItems();
 // Player settings on the left; device and saved settings on the right (manual p.79).
 const positions=[[15,72,280],[310,72,280],[15,153,280],[310,153,280],[15,234,575],[15,315,575],[615,163,330],[615,265,330]];
 items.forEach((item,index)=>{
  const [x,y,w]=positions[index];text(c,item.label,x,y,w,17,color.muted);
  const values=item.values,count=values.length,columns=index===5?4:count,bw=(w-6*(columns-1))/columns;
  values.forEach((value,n)=>{
   const bx=x+(n%columns)*(bw+6),by=y+12+Math.floor(n/columns)*46,active=String(item.current)===String(value);
   box(c,bx,by,bw,40,active?color.blue:color.panel);text(c,index===5&&value==='0.5'?'1/2':value,bx+6,by+26,bw-12,index===1?13:17);
   p.region('menu-setting',bx,by,bw,40,{item:index,value});
  });
 });
 box(c,615,65,330,65);text(c,'LOCAL LIBRARY',629,92,300,23);text(c,p.deck.media.entries.length+' tracks · browser storage',629,116,300,17,color.muted);
 text(c,'MY SETTINGS · THIS BROWSER',615,369,330,17,color.muted);
 button(p,'LOAD',615,386,158,46,()=>{p.note(p.loadMySettings()?'Loaded browser My Settings':'No My Settings saved in this browser');});
 button(p,'SAVE',787,386,158,46,()=>{p.note(p.saveMySettings()?'Saved My Settings in this browser':'Could not save My Settings');});
 text(c,'Press SHORT CUT again to return.',20,472,900,17,color.muted);
}
function browse(p){
 const c=p.displayCtx,rows=p.activeList(),side=100,infoWidth=p.infoVisible?225:0,right=960-infoWidth;
 const categories=[['TRACKS','BROWSE'],['PLAYLIST','PLAYLIST'],['TAG LIST','TAG LIST'],['HISTORY','HISTORY'],['SEARCH','SEARCH']];
 categories.forEach(([label,screen],i)=>button(p,label,0,66+i*68,94,62,()=>{p.recentList=false;screen==='SEARCH'?p.openSearchScreen():p.openScreen(screen);},p.screen===screen));
 const title=p.screen==='PLAYLIST'&&p.playlistLevel?p.currentPlaylist()?.name:p.recentList?'RECENT TRACKS':p.screen;
 text(c,title||p.screen,112,35,370,23);
 button(p,'A / A',600,7,90,42,()=>p.browseFontSize=p.browseFontSize==='LARGE'?'MEDIUM':'LARGE');
 button(p,'INFO',698,7,90,42,()=>p.infoVisible=!p.infoVisible,p.infoVisible);
 button(p,p.screen==='PLAYLIST'&&!p.playlistLevel?'OPEN':'LOAD',796,7,153,42,()=>p.confirmBrowse(),p.loadConfirm);
 const rowSize=p.browseFontSize==='LARGE'?52:43,visible=Math.floor(((p.screen==='SEARCH'?SEARCH_LIST_BOTTOM:482)-94)/rowSize),first=Math.max(0,Math.min(rows.length-visible,p.cursor-Math.floor(visible/2)));
 box(c,side,58,right-side,35,'#303239');
 const cols={TITLE:side+10,BPM:right-157,KEY:right-77};
 for(const [key,x] of Object.entries(cols)){text(c,key+(p.browseSort===key?' ▲':''),x,82,key==='TITLE'?right-side-180:72,16);p.region('menu-command',x-5,58,key==='TITLE'?right-side-175:75,35,()=>{p.browseSort=key;p.cursor=0;});}
 if(!rows.length)text(c,p.screen==='SEARCH'?'Enter a keyword below.':'No tracks in this list.',side+18,144,right-side-25,24,color.muted);
 for(let i=first;i<Math.min(rows.length,first+visible);i++){
  const e=rows[i],y=94+(i-first)*rowSize;
  box(c,side,y,right-side,rowSize-1,i===p.cursor?color.blue:(i%2?'#101113':'#1d1f22'));
  text(c,(p.isTagged(e)?'✓ ':'')+(e.name||e.title||'Untitled'),side+10,y+29,right-side-190,p.browseFontSize==='LARGE'?24:21,p.isPlayed(e)?color.green:color.text);
  text(c,e.bpm?Number(e.bpm).toFixed(1):'—',right-157,y+29,75,19);text(c,e.key||'—',right-77,y+29,68,19);
  p.region('row',side,y,right-side,rowSize-1,{list:p.screen,index:i});
 }
 if(p.infoVisible){const e=p.highlightedEntry();box(c,right,58,infoWidth,420);text(c,'TRACK INFO',right+12,88,200,18,color.muted);for(const [i,value] of [e?.name,e?.artist,e?.bpm?e.bpm+' BPM':'',e?.key].entries())text(c,value||'—',right+12,140+i*46,200,21);}
 if(p.screen==='SEARCH'){box(c,100,421,850,62,'#10151c');text(c,'SEARCH',115,442,200,15,color.muted);}
 if(p.deck.filterOn)text(c,'FILTER ON',830,479,120,14,color.green);
}
function context(p){
 const c=p.displayCtx,items=p.menuItems(),cursor=p.historyMenu?p.historyMenuCursor:p.contextCursor;
 box(c,300,116,560,60+items.length*54,'#101419');text(c,p.screen==='TAG LIST'?'TAG LIST MENU':'MENU',317,151,510,23);
 items.forEach((item,i)=>{box(c,311,168+i*54,538,50,i===cursor?color.blue:color.panel);text(c,item.label,328,201+i*54,500,22);p.region('menu-action',311,168+i*54,538,50,i);});
}
function filterEditor(p){
 const c=p.displayCtx,d=p.deck,f=d.filterConditions;
 button(p,'BPM / KEY',15,69,220,48,()=>p.filterTab='BPM/KEY',p.filterTab!=='MY TAG');
 button(p,'MY TAG',245,69,220,48,()=>p.filterTab='MY TAG',p.filterTab==='MY TAG');
 button(p,'RESET',610,69,150,48,()=>p.resetFilterConditions());
 button(p,'DONE',775,69,170,48,()=>p.back());
 if(p.filterTab==='MY TAG'){
  const tags=[...new Set(d.media.entries.flatMap(e=>e.myTags||[]))].sort();
  text(c,'Imported My Tags',20,155,700,24);
  button(p,'AND',610,132,150,38,()=>d.setFilter({myTagMatch:'AND'}),f.myTagMatch!=='OR');
  button(p,'OR',775,132,170,38,()=>d.setFilter({myTagMatch:'OR'}),f.myTagMatch==='OR');
  if(!tags.length)text(c,'No My Tags in this browser library.',20,211,900,22,color.muted);
  const pages=Math.max(1,Math.ceil(tags.length/12));p.filterTagPage=Math.min(p.filterTagPage||0,pages-1);
  tags.slice(p.filterTagPage*12,(p.filterTagPage+1)*12).forEach((tag,index)=>button(p,tag,20+(index%3)*310,178+Math.floor(index/3)*56,295,48,()=>{const values=new Set(d.filterConditions.myTags||[]);values.has(tag)?values.delete(tag):values.add(tag);d.setFilter({myTags:[...values]});},(f.myTags||[]).includes(tag)));
  if(pages>1){button(p,'PREVIOUS',20,426,220,42,()=>p.filterTagPage=Math.max(0,p.filterTagPage-1));button(p,'NEXT',250,426,220,42,()=>p.filterTagPage=Math.min(pages-1,p.filterTagPage+1));text(c,(p.filterTagPage+1)+' / '+pages,500,454,200,20);}
  return;
 }
 button(p,'MASTER PLAYER',20,142,260,50,()=>p.filterFromMaster());
 text(c,'Use master BPM and key',300,175,600,20,color.muted);
 text(c,'BPM',20,228,150,22);text(c,f.bpm??'OFF',164,228,150,25);
 [-10,-1,1,10].forEach((value,i)=>button(p,(value>0?'+':'')+value,300+i*120,199,110,47,()=>p.nudgeFilterBpm(value)));
 button(p,f.bpm?'ON':'OFF',800,199,140,47,()=>d.setFilter({bpm:f.bpm?null:130}),!!f.bpm);
 text(c,'RANGE',20,285,150,22);text(c,(f.range??6)+'%',164,285,120,25);
 [0,1,2,3,4,5,6].forEach((v,i)=>button(p,String(v),300+i*91,256,83,47,()=>p.setFilterRange(v),Number(f.range??6)===v));
 text(c,'KEY',20,342,150,22);text(c,f.key||'OFF',164,342,120,25);
 button(p,'MASTER KEY',300,313,250,47,()=>d.setFilter({key:p.masterTrack()?.key||null}));
 button(p,'OFF',565,313,140,47,()=>d.setFilter({key:null}),!f.key);
 text(c,'RATING',20,399,150,22);
 [0,1,2,3,4,5].forEach((v,i)=>button(p,v?String(v)+' ★':'OFF',164+i*129,370,120,47,()=>d.setFilter({rating:v||null}),Number(f.rating||0)===v));
 text(c,'COLOR',20,456,130,22);
 ['OFF','PINK','RED','ORANGE','YELLOW','GREEN','AQUA','BLUE','PURPLE'].forEach((value,i)=>button(p,value,164+i*87,429,82,40,()=>d.setFilter({color:value==='OFF'?null:value}),(f.color||'OFF')===value));
}
export function paintDeckMenu(p){
 const c=p.displayCtx;c.setTransform(p.display.width/960,0,0,p.display.height/540,0,0);c.clearRect(0,0,960,540);c.fillStyle=color.bg;c.fillRect(0,0,960,540);
 box(c,0,0,960,56,'#17191d');text(c,['UTILITY','SHORTCUT','SOURCE','FILTER EDIT'].includes(p.screen)?p.screen:'FILE',16,36,530,25);
 if(p.screen==='UTILITY')utility(p);else if(p.screen==='SHORTCUT')shortcut(p);else if(p.screen==='SOURCE')source(p);else if(p.screen==='FILTER EDIT')filterEditor(p);else browse(p);
 if(p.screen==='FILTER EDIT'){const controls=p.filterControls();p.filterControlCursor=Math.min(p.filterControlCursor||0,Math.max(0,controls.length-1));const focus=controls[p.filterControlCursor];if(focus){c.strokeStyle='#e6f4ff';c.lineWidth=3;c.strokeRect(focus.x+2,focus.y+2,focus.w-4,focus.h-4);c.lineWidth=1;}}
 footer(p);if(p.contextMenu||p.historyMenu)context(p);const dim=Math.max(0,(5-Number(p.lcdBrightness||3))*.08);if(dim){c.fillStyle=`rgba(0,0,0,${dim})`;c.fillRect(0,0,960,540);}
}
