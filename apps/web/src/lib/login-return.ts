const origin = 'https://devtrace.invalid';
const routes = /^(?:\/|\/explore|\/projects(?:\/new|\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?)$/i;

export function loginReturn(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 1500 || !value.startsWith('/') ||
    value.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(value)) return;
  try {
    const url = new URL(value, origin);
    if (url.origin === origin && routes.test(url.pathname)) return url.pathname + url.search + url.hash;
  } catch { return; }
}

export function loginHref(returnTo?: string) {
  const target = loginReturn(returnTo);
  return target ? `/auth/login?${new URLSearchParams({ returnTo: target })}` : '/auth/login';
}
