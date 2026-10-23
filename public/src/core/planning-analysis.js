// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// A bounded sampled signal estimate, not a calibrated loudness or musical-intensity classifier.
export function estimatePlanningEnergy(windows,rate) {
  if(!(rate>0))return {energy:null,energyConfidence:0};
  let sum=0,count=0,active=0,frames=0;
  for(const {samples} of windows){const hop=Math.max(1,Math.round(rate*.25));for(let start=0;start<samples.length;start+=hop){let power=0,n=0;for(let i=start;i<Math.min(samples.length,start+hop);i++){const v=Number.isFinite(samples[i])?samples[i]:0;power+=v*v;n++;}sum+=power;count+=n;frames++;if(n&&power/n>.0025)active++;}}
  if(!count||sum/count<1e-8)return {energy:null,energyConfidence:0};
  const db=10*Math.log10(sum/count),level=Math.max(0,Math.min(1,(db+40)/32)),density=active/Math.max(1,frames);
  return {energy:Math.round((1+9*(.75*level+.25*density))*10)/10,energyConfidence:Math.min(.6,count/rate/120),energyMethod:'sampled-level-density-v1'};
}
