export const DATA_CHANGED_EVENT = 'portal:data-changed';
export const AUTH_UNAUTHORIZED_EVENT = 'portal:auth-unauthorized';

export function notifyDataChanged() {
  window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT));
}

export function notifyUnauthorized() {
  window.dispatchEvent(new CustomEvent(AUTH_UNAUTHORIZED_EVENT));
}
