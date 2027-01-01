import http from 'k6/http';

export const BASE = __ENV.BASE || 'http://localhost:8080';
const json = token => ({ headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });

export function account(username) {
  const password = 'loadtest123';
  let res = http.post(`${BASE}/api/auth/register`, JSON.stringify({ username, password, email: `${username}@test.local` }),
    { ...json(), responseCallback: http.expectedStatuses(200, 409) });
  if (res.status === 409) res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ username, password }), json());
  if (res.status !== 200) throw new Error(`cannot sign in ${username}: ${res.status}`);
  return { username, token: res.json('token') };
}

export function friends(a, b) {
  http.post(`${BASE}/api/friends/${b.username}`, null, json(a.token));
  http.post(`${BASE}/api/friends/${a.username}`, null, json(b.token));
}
