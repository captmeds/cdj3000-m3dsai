// Copyright (c) 2026 M3DS AI. Original stable browser-decoder feedback.
export function trackLoadError(error) {
 const detail=String(error?.message||error||'The audio file could not be read.');
 const decode=error?.name==='EncodingError'||/decod|encod|unknown content type|unsupported audio|invalid audio/i.test(detail);
 if(!decode||error?.tooLong)return error instanceof Error?error:new Error(detail);
 return Object.assign(new Error(`DECODE FAILED: ${detail}`,{cause:error}),{code:'DECODE_FAILED'});
}
