import test from 'node:test';
import assert from 'node:assert/strict';
import { crmContactBody, pushToCrm, syncConsent, retryCrmSync } from '../worker/crm.js';

const user = {id:'u1',email:'signup@example.test',full_name:'New signup',phone:'+628123456789',marketing_opt_in:0,opt_in_at:null};
function fixture() {
  const records=[], calls=[];
  const env={CRM_API_KEY:'contacts-fixture',CRM_CONSENT_KEY:'consent-fixture',CRM_BASE:'https://crm.example',CRM_BUSINESS_ID:'workspace',DB:{prepare(sql){return {bind(...args){this.args=args;return this;},async run(){records.push({sql,args:this.args});return {};},async all(){return {results:sql.includes('crm_contact_id IS NULL')?[user]:[]};}};}}};
  return {env,records,calls};
}
test('signup payload keeps phone and WhatsApp metadata within the accepted CRM contract',()=>{
  const body=crmContactBody(user);
  assert.equal(Object.hasOwn(body,'whatsapp'),false);
  assert.equal(body.phone,user.phone); assert.equal(body.metadata.whatsapp,user.phone);
  assert.deepEqual(body.tags,['cdj3000']); assert.equal(body.metadata.djpro3000_updates.opted_in,false);
  const on=crmContactBody({...user,marketing_opt_in:1,opt_in_at:'2026-10-21T01:00:00Z'});
  assert.deepEqual(on.tags,['cdj3000','djpro3000-updates']);
  assert.equal(on.metadata.djpro3000_updates.consent_at,'2026-10-21T01:00:00Z');
});
test('failed verified signups retry through contacts endpoint and save the returned CRM id',async t=>{
  const f=fixture();
  t.mock.method(globalThis,'fetch',async(url,init)=>{f.calls.push({url,init});return Response.json({data:{id:'crm1'}});});
  await retryCrmSync(f.env);
  assert.equal(f.calls.length,1); assert.match(f.calls[0].url,/\/contacts$/);
  assert.equal(f.calls[0].init.headers.authorization,'Bearer contacts-fixture');
  assert.equal(Object.hasOwn(JSON.parse(f.calls[0].init.body),'whatsapp'),false);
  assert.ok(f.records.some(r=>r.sql.includes('crm_contact_id = ?')&&r.args[0]==='crm1'));
  assert.equal(f.records.some(r=>/mail|marketing_opt_in\s*=/.test(r.sql)),false);
});
test('failed CRM requests remain unsynced for another retry',async t=>{
  const f=fixture();
  t.mock.method(globalThis,'fetch',async()=>Response.json({error:'temporary'}, {status:503}));
  await pushToCrm(f.env,user);
  assert.equal(f.records.some(r=>r.sql.includes('crm_contact_id = ?')),false);
  assert.ok(f.records.some(r=>r.args?.[1]==='failed'));
});
test('consent sync works with the consent-only key and no contact-create key',async t=>{
  const f=fixture(); delete f.env.CRM_API_KEY;
  t.mock.method(globalThis,'fetch',async(url,init)=>{f.calls.push({url,init});return Response.json({data:{state:'opted_out'}});});
  await syncConsent(f.env,user);
  assert.match(f.calls[0].url,/\/consent$/);
  assert.equal(f.calls[0].init.headers.authorization,'Bearer consent-fixture');
  assert.ok(f.records.some(r=>r.sql.includes('crm_consent_pending = ?')&&r.args[0]===0));
});
