// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// A fitted two-player/mixer view of the same live units, without recreating audio state.
export function createClassicBooth(stage){
 const frame=document.createElement('div');frame.className='classic-booth-frame';frame.setAttribute('aria-hidden','true');stage.append(frame);
 const all=document.querySelector('.view-switch [data-view=all]');const button=document.createElement('button');button.type='button';button.dataset.view='booth';button.textContent='DECKS';button.setAttribute('aria-pressed','false');button.title='Original two-deck and mixer layout';all.before(button);
 return {frame,setActive(active){button.setAttribute('aria-pressed',String(active));if(active)all.setAttribute('aria-pressed','false');stage.classList.toggle('classic-booth',active);document.body.classList.toggle('classic-booth-active',active);}};
}
