// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// WhatsApp number normalisation to E.164 (libphonenumber-style rules, no dependency).
// Indonesia (+62) and Australia (+61) get full mobile-number rules (WhatsApp needs a mobile);
// "Other" accepts any plausible E.164 number (ITU: country code 1-3 digits, 8-15 digits total).
export const PHONE_COUNTRIES = [
  { cc: '62', label: 'Indonesia +62', example: '812 3456 7890' },
  { cc: '61', label: 'Australia +61', example: '412 345 678' },
  { cc: 'other', label: 'Other (+ country code)', example: '+44 7911 123456' },
];
const RULES = {
  // ID mobile: 08xx… nationally, 8[1-9] + 7..10 more digits (total 9-12 national digits)
  62: { mobile: /^8[1-9]\d{7,10}$/, msg: 'Indonesian WhatsApp numbers start with 8 (or 08) and have 9–12 digits, e.g. 812 3456 7890.' },
  // AU mobile: 04xx xxx xxx → 4 + 8 digits
  61: { mobile: /^4\d{8}$/, msg: 'Australian mobile numbers start with 4 (or 04) and have 9 digits, e.g. 412 345 678.' },
};
function junk(d) {
  if (/^(\d)\1+$/.test(d.slice(-8))) return true; // 00000000, 88888888…
  const t = d; let up = true, down = true;
  for (let i = 1; i < t.length; i++) { if (+t[i] !== (+t[i - 1] + 1) % 10) up = false; if (+t[i] !== (+t[i - 1] + 9) % 10) down = false; }
  return up || down; // whole number 123456789 / 987654321
}
/** @returns {{ e164: string } | { error: string }} */
export function normalizePhone(ccIn, rawIn) {
  const raw = String(rawIn || '').trim();
  let cc = String(ccIn || '62').replace(/^\+/, '');
  if (!raw) return { error: 'Please enter your WhatsApp number.' };
  if (raw.length > 32 || !/^[+0-9 ()\-.]+$/.test(raw)) return { error: 'The WhatsApp number can only contain digits, spaces and + ( ) - .' };
  let d = raw.replace(/\D/g, '');
  if (raw.startsWith('+') || raw.startsWith('00')) {
    if (raw.startsWith('00')) d = d.slice(2);
    if (d.startsWith('62')) { cc = '62'; d = d.slice(2); } else if (d.startsWith('61')) { cc = '61'; d = d.slice(2); } else cc = 'other';
  } else if (cc === 'other') return { error: 'For other countries, start the number with + and the country code.' };
  if (cc === 'other') {
    if (!/^[1-9]\d{7,14}$/.test(d) || junk(d)) return { error: 'That does not look like a valid international number (+ country code, 8–15 digits).' };
    return { e164: `+${d}` };
  }
  const rule = RULES[cc]; if (!rule) return { error: 'Please choose a country code.' };
  d = d.replace(/^0/, ''); // national trunk prefix
  if (!rule.mobile.test(d) || junk(d)) return { error: rule.msg };
  return { e164: `+${cc}${d}` };
}
export function phoneFields(v = {}, err = false) {
  const cc = v.phone_cc || '62';
  const opts = PHONE_COUNTRIES.map((c) => `<option value="${c.cc}"${c.cc === cc ? ' selected' : ''}>${c.label}</option>`).join('');
  const val = String(v.phone || '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  return `<label for="phone">WhatsApp number *</label><div style="display:flex;gap:6px"><select id="phone_cc" name="phone_cc" aria-label="Country code" style="flex:0 0 auto;max-width:44%;background:inherit;color:inherit;border:1px solid #3a3a48;border-radius:8px;padding:0 8px;min-height:40px;font:inherit">${opts}</select><input id="phone" name="phone" type="tel" inputmode="tel" required maxlength="32" autocomplete="tel-national" placeholder="812 3456 7890" aria-describedby="phone-hint"${err ? ' aria-invalid="true"' : ''} value="${val}" style="flex:1;min-width:0"></div><p id="phone-hint" class="alt" style="font-size:12px;margin-top:2px">Required for every account. We never send codes by WhatsApp; verification and password resets stay on email.</p>`;
}
