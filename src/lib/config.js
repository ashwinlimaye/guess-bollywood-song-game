// Public, non-secret configuration served to the browser. A Cast receiver
// application ID is a public identifier (it ships in every sender), never a
// credential. An empty value disables the Cast SDK so the TV link/QR flow is
// used instead.
export function publicConfig(env) {
  const raw = typeof env?.CAST_APP_ID === 'string' ? env.CAST_APP_ID.trim() : '';
  return { castAppId: /^[A-Za-z0-9]{4,32}$/.test(raw) ? raw : '' };
}
