// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original CSS/DOM chassis artwork; all interactive controls stay in their panels.
import {el} from './controls.js';
export function samplerHardware(root,model,kind){
 root.classList.add('sampler-hardware',kind+'-hardware');
 const plate=el('header','sampler-model-plate');
 plate.append(el('span','sampler-maker','m3DS ai'),el('span','sampler-instrument',kind==='djs'?'PERFORMANCE DJ SAMPLER':'REMIX EFFECTOR'),el('strong','sampler-model',model));
 root.prepend(plate);
 for(const corner of ['tl','tr','bl','br']){const screw=el('i','sampler-screw '+corner);screw.setAttribute('aria-hidden','true');root.append(screw);}
}
