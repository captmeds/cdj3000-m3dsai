// Payment actions require an explicit click; the browser never submits card details to this app.
const status = document.querySelector('#subscription-message');
for (const button of document.querySelectorAll('[data-billing-action]')) button.addEventListener('click', async () => {
  button.disabled = true; status.textContent = 'Opening secure billing…';
  try {
    const r = await fetch('/api/subscription/' + button.dataset.billingAction, { method: 'POST', credentials: 'same-origin' });
    const data = await r.json(); if (!r.ok) throw new Error(data.error || 'Billing is unavailable.');
    if (data.grandfathered) { location.assign('/'); return; }
    const u = new URL(data.url); if (u.protocol !== 'https:' || !['checkout.stripe.com','billing.stripe.com'].includes(u.hostname)) throw new Error('Unexpected billing destination.');
    location.assign(u.href);
  } catch (e) { status.textContent = e.message; button.disabled = false; }
});

for (const time of document.querySelectorAll('time[datetime]')) {
  const d = new Date(time.dateTime);
  if (!Number.isNaN(d.getTime())) time.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d) + ' (' + Intl.DateTimeFormat().resolvedOptions().timeZone + ')';
}
