// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Retain synchronous gesture dispatch while avoiding redundant native starts.
export function resumeContext(ctx){return ctx.state==='running'?Promise.resolve():ctx.resume();}
