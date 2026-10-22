// Same-origin destinations after sign-in. Only these two account screens may bypass the auth-path loop guard.
export const nextParam = (n) => {
  if (n === '/auth/subscription' || n === '/auth/account') return n;
  return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/auth/') && !/[\\\x00-\x1f]/.test(n) ? n : '/';
};
