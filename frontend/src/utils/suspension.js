// The business a request names, or null. Used when the server answers that a business is suspended.
export const businessInUrl = (args) => {
  const url = typeof args === 'string' ? args : args?.url;
  const m = /^\/(?:organizations|brand-profile)\/(\d+)/.exec(String(url || ''));
  return m ? Number(m[1]) : null;
};
