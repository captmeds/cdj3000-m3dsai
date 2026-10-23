import fs from 'node:fs';import vm from 'node:vm';
import {AudioEngine} from '../../../public/src/audio/engine.js';

const summarize=(v,depth=0)=>{if(v===null||typeof v!=='object')return typeof v==='function'?'function':v;if(depth>2)return v.constructor?.name; if(v instanceof Map)return {map:[...v.keys()]};if(ArrayBuffer.isView(v))return {type:v.constructor.name,length:v.length};if(Array.isArray(v))return v.map(x=>summarize(x,depth+1));return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,summarize(x,depth+1)]));};
const engine=new AudioEngine({decks:[],mixer:{}});let Deck;
const sandbox={sampleRate:44100,currentTime:0,currentFrame:0,Float32Array,Int16Array,Map,Math,AudioWorkletProcessor:class{constructor(){this.port={postMessage(){},start(){}};}},registerProcessor:(name,cls)=>Deck=cls};
vm.runInNewContext(fs.readFileSync(new URL('../../../public/src/audio/worklet/deck-processor.js',import.meta.url),'utf8'),sandbox);
const processor=new Deck({processorOptions:{}});
const report={engine:summarize(engine),processor:summarize(processor),parameters:Deck.parameterDescriptors};
fs.writeFileSync(new URL('contracts.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
