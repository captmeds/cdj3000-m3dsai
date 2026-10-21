// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { IgniteDsp } from '../ignite-dsp.js';
class IgniteProcessor extends AudioWorkletProcessor {
 constructor(){super();this.dsp=new IgniteDsp(sampleRate);this.port.onmessage=({data})=>this.dsp.setState(data);}
 process(inputs,outputs){this.dsp.process(inputs[0]||[],inputs[1]||[],outputs[0],currentFrame);return true;}
}
registerProcessor('m3ds-ignite-processor',IgniteProcessor);
