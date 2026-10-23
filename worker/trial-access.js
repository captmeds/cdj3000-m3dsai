// Copyright (c) 2026 M3DS AI. All rights reserved.
import { readSubscription } from './subscription.js';
export const TRIAL_SECONDS = 3 * 86400;
export const FREE_SESSION_SECONDS = 30 * 60;
export const trialEnabled = env => env.APP_TRIAL_ENABLED === '1';
export function accessSummary({ paid = false, trialEndsAt = 0, freeEndsAt = 0, at = Math.floor(Date.now()/1000) }) {
  const mode = paid ? 'paid' : trialEndsAt > at ? 'trial' : 'free';
  const full = mode === 'paid';
  return { mode, full, allowed: full || mode === 'trial' || freeEndsAt > at, trialEndsAt, freeEndsAt: full ? 0 : freeEndsAt,
    expiresAt: mode === 'paid' ? 0 : mode === 'trial' ? trialEndsAt : freeEndsAt,
    serverNow: at, amount: 300, currency: 'USD', interval: 'month' };
}
export async function trialAccess(env, uid, sessionHash, at = Math.floor(Date.now()/1000)) {
  if (await env.DB.prepare('SELECT user_id FROM app_free_accounts WHERE user_id=?').bind(uid).first()) return {...accessSummary({paid:true,at}),mode:'legacy',grandfathered:true};
  const [sub, trial] = await Promise.all([readSubscription(env, uid, at), env.DB.prepare('SELECT ends_at FROM app_trials WHERE user_id=?').bind(uid).first()]);
  // The once-only trial begins when an account first enters the app, after verification.
  if (!trial) await env.DB.prepare('INSERT INTO app_trials(user_id,ends_at) VALUES(?,?) ON CONFLICT(user_id) DO NOTHING').bind(uid,at+TRIAL_SECONDS).run();
  const stored = trial || await env.DB.prepare('SELECT ends_at FROM app_trials WHERE user_id=?').bind(uid).first();
  const trialEndsAt = Number(stored?.ends_at)||0;
  let freeEndsAt = 0;
  if (!sub.paid && trialEndsAt <= at && sessionHash) {
    // One immutable deadline per login cookie. Reloads and tabs cannot extend it.
    await env.DB.prepare('INSERT INTO app_free_sessions(session_hash,user_id,ends_at) VALUES(?,?,?) ON CONFLICT(session_hash) DO NOTHING').bind(sessionHash,uid,at+FREE_SESSION_SECONDS).run();
    const session = await env.DB.prepare('SELECT ends_at FROM app_free_sessions WHERE session_hash=? AND user_id=?').bind(sessionHash,uid).first();
    freeEndsAt=Number(session?.ends_at)||0;
  }
  const result=accessSummary({paid:sub.paid,trialEndsAt,freeEndsAt,at});
  if(sub.paid)result.expiresAt=sub.cancelAt?Math.min(sub.cancelAt,sub.paidUntil):sub.paidUntil;
  return result;
}
export const freeApiAllowed = path => ['/api/boot','/api/access','/api/flags'].includes(path);

export const paidToolAsset = path => /^\/src\/ui\/(?:app|sampler-rack|cloud-music|preparation-library|cue-setup|performance-view|performance-tools|performance-fx|mix-moments|mp-panel|rec-dialog|midi-map-mode|rekordbox-import)\.js$/.test(path) || /^\/src\/audio\/(?:stream-recorder|moment[^/]*)\.js$/.test(path);
