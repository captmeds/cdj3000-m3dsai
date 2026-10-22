// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// OFF must settle an obsolete caller even when the browser leaves resume pending.
export function awaitPowerStep(patch,current,operation,onCancel) {
  if(!current()){onCancel();return Promise.resolve(false);}
  let unsubscribe=()=>{};
  const cancelled=new Promise(resolve=>{unsubscribe=patch?.watchPower?.(()=>{if(!current()){onCancel();resolve(false);}})||unsubscribe;});
  let started;try{started=operation();}catch(error){started=Promise.reject(error);}
  const completed=Promise.resolve(started).then(()=>{if(current())return true;onCancel();return false;},error=>{if(current())throw error;onCancel();return false;});
  return Promise.race([completed,cancelled]).finally(()=>unsubscribe());
}
