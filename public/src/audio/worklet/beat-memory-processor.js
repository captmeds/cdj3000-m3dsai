// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import {BeatMemoryDsp} from '../beat-memory.js';
class BeatMemoryProcessor extends AudioWorkletProcessor {
  constructor(options){super();this.dsp=new BeatMemoryDsp(sampleRate);this.dsp.configure(options.processorOptions||{});this.port.onmessage=event=>this.dsp.configure(event.data);}
  process(inputs,outputs) {
    const input=inputs[0]||[],output=outputs[0];if(!output?.length)return true;
    for(let i=0;i<output[0].length;i++) {
      const pair=this.dsp.process(input[0]?.[i]||0,input[1]?.[i]??input[0]?.[i]??0);
      output[0][i]=pair[0];if(output[1])output[1][i]=pair[1];
    }
    return true;
  }
}
registerProcessor('m3ds-beat-memory',BeatMemoryProcessor);
