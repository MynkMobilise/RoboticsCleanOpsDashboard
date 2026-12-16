// Lets any API helper report "the server says this session is no longer valid" (HTTP 401),
// so the auth layer can sign the user out in one place.

const EVENT = 'cleanops:unauthorized';

export function notifyUnauthorized(message) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { message } }));
}

export function onUnauthorized(cb) {
  const h = (e) => cb(e.detail?.message);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
