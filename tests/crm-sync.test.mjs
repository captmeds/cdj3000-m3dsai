import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {crmContactBody, crmConsentBody, pushToCrm, retryCrmSync} from '../worker/crm.js';

const id='usr_11111111-1111-4111-8111-111111111111';
function fixture(t,{optedIn=0,verified=true,pending=1}={}) {
  const db=new DatabaseSync(':memory:'); t.after(()=>db.close());
  for(const file of ['schema.sql','migrate-004.sql','migrate-006.sql','migrate-008.sql']) db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
  db.prepare(`INSERT INTO users (id,email,full_name,phone,pw_hash,pw_salt,pw_iter,email_verified_at,created_at,marketing_opt_in,opt_in_at,crm_sync_pending)
    VALUES (?,'signup@example.test','Signup','+628123456789','h','s',1,?,'2026-10-20 00:00:00',?,?,?)`)
    .run(id,verified?'2026-10-20 00:00:01':null,optedIn,optedIn?'2026-10-20T01:00:00Z':null,pending);
  const env={CRM_API_KEY:'contact-fixture',CRM_CONSENT_KEY:'consent-fixture',CRM_BASE:'https://crm.example',CRM_BUSINESS_ID:'workspace',DB:{prepare(sql){return {bind(...values){this.values=values;return this;},async first(){return db.prepare(sql).get(...this.values)||null;},async all(){return {results:db.prepare(sql).all()};},async run(){const r=db.prepare(sql).run(...this.values);return {meta:{changes:Number(r.changes)}};}};}}};
  const calls=[], remote=new Map();
  const network=async(url,init)=>{
    calls.push({url,init}); const body=JSON.parse(init.body),email=body.email.toLowerCase();
    assert.ok(url.endsWith('/contacts')||url.endsWith('/consent'),'sync must never call an email endpoint');
    if(url.endsWith('/contacts')){
      assert.equal(init.headers.authorization,'Bearer contact-fixture');
      assert.equal(init.headers['x-m3dsai-contact-sync'],'cdj3000');
      assert.equal(Object.hasOwn(body,'whatsapp'),false);
      if(!remote.has(email)) remote.set(email,{id:'crm-1',tags:['existing-tag']});
      const row=remote.get(email); Object.assign(row,{phone:body.phone,name:body.displayName});
      row.tags=[...new Set([...row.tags,'cdj3000'])];
      return Response.json({data:{id:row.id,state:'synced'}});
    }
    assert.equal(init.headers.authorization,'Bearer consent-fixture');
    const row=remote.get(email); row.optedIn=body.optedIn;
    row.tags=row.tags.filter(tag=>tag!=='djpro3000-updates');
    if(body.optedIn) row.tags.push('djpro3000-updates');
    return Response.json({data:{contactId:row.id,state:body.optedIn?'opted_in':'opted_out'}});
  };
  t.mock.method(globalThis,'fetch',network);
  const user=()=>db.prepare('SELECT * FROM users WHERE id=?').get(id);
  return {db,env,calls,remote,network,user};
}

test('signup sync carries phone, tags and explicit opt-in; duplicate replay reuses a contact',async t=>{
  const f=fixture(t,{optedIn:1});
  await pushToCrm(f.env,{id}); await pushToCrm(f.env,{id});
  assert.equal(f.remote.size,1);
  assert.equal(f.user().crm_contact_id,'crm-1'); assert.equal(f.user().crm_sync_pending,0);
  const row=f.remote.get('signup@example.test');
  assert.equal(row.phone,'+628123456789'); assert.equal(row.optedIn,true);
  assert.deepEqual(row.tags.sort(),['existing-tag','cdj3000','djpro3000-updates'].sort());
  const body=crmConsentBody(f.user()); assert.equal(body.at,'2026-10-20T01:00:00.000Z');
  assert.equal(body.sourceVersion,1); assert.equal(f.db.prepare('SELECT COUNT(*) n FROM mail_log').get().n,0);
});

test('a lost create response leaves durable pending work and retry does not create a second contact',async t=>{
  const f=fixture(t); let lost=true;
  t.mock.method(globalThis,'fetch',async(...args)=>{const r=await f.network(...args);if(lost){lost=false;throw new Error('response lost');}return r;});
  assert.equal(await pushToCrm(f.env,{id}),false);
  assert.equal(f.remote.size,1); assert.equal(f.user().crm_contact_id,null);assert.equal(f.user().crm_sync_pending,1);
  assert.equal(f.user().crm_sync_lease_until,0);
  await retryCrmSync(f.env);
  assert.equal(f.remote.size,1); assert.equal(f.user().crm_sync_pending,0); assert.equal(f.user().crm_contact_id,'crm-1');
  assert.equal(f.remote.get('signup@example.test').optedIn,false);
});

test('overlapping requests use one lease and an in-flight phone or consent change remains pending',async t=>{
  const f=fixture(t); let entered,release;
  const arrived=new Promise(resolve=>entered=resolve), wait=new Promise(resolve=>release=resolve);
  let first=true;
  t.mock.method(globalThis,'fetch',async(...args)=>{if(first){first=false;entered();await wait;}return f.network(...args);});
  const running=pushToCrm(f.env,{id}); await arrived;
  assert.equal(await pushToCrm(f.env,{id}),false);
  f.db.prepare(`UPDATE users SET phone='+628999999999',marketing_opt_in=1,opt_in_at='2026-10-21T01:00:00Z',crm_sync_version=2,crm_sync_pending=1 WHERE id=?`).run(id);
  release(); await running;
  assert.equal(f.user().crm_sync_pending,1);
  await retryCrmSync(f.env);
  assert.equal(f.user().crm_sync_pending,0); assert.equal(f.user().crm_consent_pending,0);
  const row=f.remote.get('signup@example.test');assert.equal(row.phone,'+628999999999');assert.equal(row.optedIn,true);
  assert.equal(f.remote.size,1);
});

test('consent outage retries the same contact, and opt-out removes only the updates tag',async t=>{
  const f=fixture(t,{optedIn:1}); let fail=true;
  t.mock.method(globalThis,'fetch',async(url,init)=>url.endsWith('/consent')&&fail?Response.json({}, {status:503}):f.network(url,init));
  await pushToCrm(f.env,{id});
  assert.equal(f.user().crm_contact_id,'crm-1');assert.equal(f.user().crm_sync_pending,1);
  fail=false;await retryCrmSync(f.env);
  f.db.prepare(`UPDATE users SET marketing_opt_in=0,opt_out_at='2026-10-21T02:00:00Z',crm_sync_version=2,crm_sync_pending=1 WHERE id=?`).run(id);
  await retryCrmSync(f.env);
  const row=f.remote.get('signup@example.test'); assert.equal(row.optedIn,false);
  assert.deepEqual(row.tags.sort(),['existing-tag','cdj3000'].sort()); assert.equal(f.remote.size,1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM mail_log').get().n,0);
});

test('new unverified signups retry, historical unverified tests stay excluded, and leases recover after expiry',async t=>{
  const f=fixture(t,{verified:false,pending:0});
  await retryCrmSync(f.env); assert.equal(f.calls.length,0);
  f.db.prepare('UPDATE users SET crm_sync_pending=1,crm_sync_lease_until=unixepoch()+60 WHERE id=?').run(id);
  await retryCrmSync(f.env);assert.equal(f.calls.length,0);
  f.db.prepare('UPDATE users SET crm_sync_lease_until=unixepoch()-1 WHERE id=?').run(id);
  await retryCrmSync(f.env);assert.equal(f.user().crm_sync_pending,0);assert.equal(f.remote.size,1);
});

test('missing credentials never clear pending work and profile keys cannot encode opt-in',async t=>{
  const f=fixture(t,{optedIn:1});delete f.env.CRM_CONSENT_KEY;
  await retryCrmSync(f.env);assert.equal(await pushToCrm(f.env,{id}),false);
  assert.equal(f.user().crm_sync_pending,1);assert.equal(f.calls.length,0);
  const profile=crmContactBody(f.user());assert.deepEqual(profile.tags,['cdj3000']);
  assert.equal(Object.hasOwn(profile.metadata,'djpro3000_updates'),false);
});

test('a success status without matching consent acknowledgement does not clear pending work',async t=>{
  const f=fixture(t);
  t.mock.method(globalThis,'fetch',async(url,init)=>url.endsWith('/consent')?Response.json({data:{state:'no_contact'}}):f.network(url,init));
  assert.equal(await pushToCrm(f.env,{id}),false);
  assert.equal(f.user().crm_sync_pending,1);assert.equal(f.user().crm_consent_pending,1);
});

test('paid membership status and renewal accompany signup sync without opting into marketing; expiry is reconciled',async t=>{
 const f=fixture(t),end=Math.floor(Date.now()/1000)+86400;
 f.db.prepare("INSERT INTO app_subscriptions(user_id,status,paid_until,renews_at,updated_at) VALUES(?,'active',?,?,1)").run(id,end,end);
 await pushToCrm(f.env,{id});
 let body=JSON.parse(f.calls.find(v=>v.url.endsWith('/contacts')).init.body);
 assert.equal(body.metadata.cdj3000_profile.subscription.paid,true);assert.equal(body.metadata.cdj3000_profile.subscription.renews_at,end);
 assert.equal(f.remote.get('signup@example.test').optedIn,false);
 f.db.prepare('UPDATE app_subscriptions SET paid_until=1 WHERE user_id=?').run(id);
 await retryCrmSync(f.env);
 body=JSON.parse(f.calls.filter(v=>v.url.endsWith('/contacts')).at(-1).init.body);
 assert.equal(body.metadata.cdj3000_profile.subscription.paid,false);assert.equal(f.user().crm_sync_version,2);
 assert.equal(f.db.prepare('SELECT crm_synced_paid FROM app_subscriptions WHERE user_id=?').get(id).crm_synced_paid,0);
});
