// Public API observations only. Baseline c576e76; no implementation source inspected.
export function script({CueBank,HotCueBankStore,memoryBankStore}){
 const log=[],clean=v=>v===undefined?{$undefined:true}:typeof v==='number'&&!Number.isFinite(v)?{$number:String(v)}:Array.isArray(v)?v.map(clean):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>typeof x!=='function').map(([k,x])=>[k,clean(x)])):v;
 let b=new CueBank();const run=(name,fn,state=()=>({...b}))=>{let result;try{result={value:clean(fn())};}catch(e){result={error:e.name,message:e.message};}log.push({name,...result,state:clean(state())});};
 for(const count of [undefined,0,1,3,8,12,-2,2.7]){run('constructor '+count,()=>{b=new CueBank(count);return b.toJSON();});}
 b=new CueBank();run('initial',()=>b.snapshot());
 for(const i of [-1,0,7,8,1.5,'2',NaN]){for(const name of ['at','recall','clear','isLoop','lightFor','colorFor','nameFor'])run(name+' '+i,()=>b[name](i));run('set '+i,()=>b.set(i,4.5));}
 b=new CueBank();
 for(const value of [0,1.25,-2,Infinity,NaN,null,undefined,'4',{in:2,out:8},{at:2},{position:3},{}]){run('set value',()=>b.set(0,value));run('read value',()=>[b.at(0),b.recall(0),b.isLoop(0),b.lightFor(0),b.nameFor(0)]);}
 for(const loop of [undefined,null,{},2,{in:2,out:8},{in:-2,out:0},{in:3,out:3},{in:8,out:2},{in:1,out:4,active:true,name:'Loop',color:'#123456'}])run('set loop',()=>b.setLoop(1,loop));
 for(const args of [[2,0],[2,9],[2,12,true],[2,13,false],[-1,4]])run('toggle '+JSON.stringify(args),()=>b.toggle(...args));
 run('begin call',()=>b.beginCall());run('begin call twice',()=>b.beginCall());run('end call',()=>b.endCall());run('end call twice',()=>b.endCall());
 for(const color of ['ON','OFF','on',1,null,'BLUE']){run('color setting '+color,()=>b.setColorSetting(color));run('colors',()=>Array.from({length:8},(_,i)=>[b.lightFor(i),b.colorFor(i),b.nameFor(i)]));}
 b=new CueBank();for(const x of [8,4,8,0,-1,NaN,Infinity,3.0001,3.0002,1,2,5,6,7,9,10,11,12])run('memory '+x,()=>b.saveMemory(x));
 for(const loop of [null,{}, {in:2,out:4},{in:2,out:8},{in:9,out:4},{in:0,out:1,active:true}])run('memory loop',()=>b.saveMemoryLoop(loop));
 for(const entry of [null,{}, {at:3},{at:3,loop:{in:3,out:6}},{at:2,name:'Cue',color:'#123456'},{at:-2},{at:'4'},{at:0,loop:{in:0,out:2},active:true}])run('entry',()=>b.saveEntry(entry));
 for(const i of [-1,0,1,9,10,1.5,'2']){run('call memory '+i,()=>b.callMemory(i));run('delete memory '+i,()=>b.deleteMemory(i));}
 run('clear memory',()=>b.clearMemory());run('clear all',()=>b.clearAll());
 for(const data of [null,{},[1,2],{values:[1,2]},{values:[0,1,{in:2,out:4}],memory:[{at:4,loop:null}],colorSetting:'ON'},{values:[-1,NaN,Infinity,{},null,'3',{in:5,out:2}],memory:[{at:-1},{at:2},{at:3,loop:{in:3,out:4}}],colorSetting:'OFF'}])run('restore',()=>b.restore(data));
 for(const bank of [null,{}, {id:'one',name:'First',cues:[1,2,{in:4,out:8},null]}, {id:'two',name:'Second',cues:[{at:2,name:'AT',color:'#112233'},{position:3,name:'POS',color:'#123456'},{seconds:4,name:'SEC',color:2},0]}, {id:'three',name:'Third',cues:Array.from({length:12},(_,i)=>i)}]){run('apply bank',()=>b.applyBank(bank));run('bank decorations',()=>Array.from({length:8},(_,i)=>[b.at(i),b.nameFor(i),b.colorFor(i),b.lightFor(i)]));run('release bank',()=>b.releaseBank());}
 b=new CueBank();let seed=123456789;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};for(let n=0;n<600;n++){const i=Math.floor(random()*8),at=Math.floor(random()*1000)/4,op=Math.floor(random()*8);run('mixed '+n,()=>op===0?b.set(i,at):op===1?b.setLoop(i,{in:at,out:at+.5}):op===2?b.recall(i):op===3?b.clear(i):op===4?b.toggle(i,at):op===5?b.saveMemory(at):op===6?b.saveMemoryLoop({in:at,out:at+2}):b.callMemory(Math.floor(random()*10)));}

 b=new CueBank();for(const gap of [.0001,.001,.005,.009,.01,.02,.1]){b.clearMemory();run('memory tolerance '+gap,()=>{b.saveMemory(1);return b.saveMemory(1+gap);});}
 b.clearMemory();b.saveMemory(2);b.saveMemory(4);b.saveMemory(8);for(const x of [-1,0,1,2,3,4,8,10])for(const direction of [-1,0,1])run('call direction '+x+' '+direction,()=>b.callMemory(x,direction));
 b.clearMemory();for(const entry of [{at:3,name:'Cue',color:'#123456'},{at:3,loop:{in:3,out:6}},{at:3,loop:{in:3,out:8}},{at:1},{at:1,loop:{in:1,out:2}},{at:0,loop:{in:0,out:1},active:true}])run('memory replacement',()=>b.saveEntry(entry));
 run('bank metadata',()=>b.applyBank({id:'col',name:'Colours',cues:[2,{in:4,out:8}],colors:['#123456','#aBcDeF','red'],names:['Intro','Loop','']}));run('decorations off',()=>[b.snapshot(),b.toJSON(),Array.from({length:3},(_,i)=>[b.nameFor(i),b.colorFor(i),b.lightFor(i)])]);run('decorations on',()=>{b.setColorSetting('ON');return Array.from({length:3},(_,i)=>[b.nameFor(i),b.colorFor(i),b.lightFor(i)]);});run('release metadata',()=>b.releaseBank());
 const backing=memoryBankStore(),store=new HotCueBankStore(backing);const state=()=>({banks:store.banks,restoring:store.restoring,saved:backing.read('hotCueBanks')});
 run('store initial',()=>store.list(),state);
 for(const bank of [null,{}, {id:'a',name:'First',cues:[1,2,{in:3,out:5}]},{id:'b',name:'Second',cues:[{at:2,name:'Intro',color:'#123456'},{position:4,loop:{in:4,out:8}},null]},{id:'a',name:'Replace',cues:[6]}, {id:'c',name:'Invalid slots',cues:[-2,Infinity,NaN,'3',{},null]}, {id:'d',name:'Long',cues:Array.from({length:12},(_,i)=>i)}])run('store save',()=>store.save(bank),state);
 for(const id of ['a','b','missing',null,0]){run('store load '+id,()=>store.load(id),state);run('applyTo bank '+id,()=>store.applyTo(b,id),state);}
 run('store reload nonempty',()=>new HotCueBankStore(backing).list(),state);
 run('store copied list',()=>{const list=store.list();if(list[0])list[0].name='Mutation';return store.list();},state);
 for(const data of [null,{},[],[{id:'x',name:'X',cues:[0]}],{banks:[{id:'x',name:'X',cues:[0]}]}])run('load banks',()=>store.loadBanks(data),state);
 for(const id of ['a','x','missing',null])run('store delete '+id,()=>store.delete(id),state);
 run('save/read banks',()=>{store.saveBanks();store.readBanks();return store.list();},state);
 run('many stored banks',()=>{for(let i=0;i<150;i++)store.save({id:'n'+i,name:'Bank '+i,cues:[i]});return [store.list().length,store.list()[0],store.list().at(-1)];},()=>({restoring:store.restoring}));
 run('store persistence roundtrip',()=>new HotCueBankStore(backing).list(),state);
 b=new CueBank(3);run('short bank',()=>b.applyBank({id:'short',cues:[1,2,3,4,5]}));b.names=['Intro',null];b.colors=['#123456',null];run('direct decorations',()=>[b.toJSON(),b.snapshot(),b.nameFor(0),b.colorFor(0)]);b.saveMemory(1);run('clear all retains memory',()=>b.clearAll());
 return log;
}
