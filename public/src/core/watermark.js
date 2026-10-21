// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/** Non-functional watermark constants. Build embeds BUILD_ID; boot embeds hashed user id. */
export const WM_BUILD = typeof globalThis.__DJ_BUILD_ID === 'string' ? globalThis.__DJ_BUILD_ID : 'dev';
export const WM_USER = () => (typeof globalThis.__DJ_USER_HASH === 'string' ? globalThis.__DJ_USER_HASH : '');
/** Opaque decoy string so a leaked copy can be grepped for the build id. */
export const WM_MARK = 'M3DS-WM:' + WM_BUILD;
export function wmProbe() { return { build: WM_BUILD, user: WM_USER(), mark: WM_MARK }; }
