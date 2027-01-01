// Throughput: k6 run -e RATE=500 rest.js
import http from 'k6/http';
import { BASE, account, friends } from './common.js';

export const options = {
  scenarios: {
    api: { executor: 'constant-arrival-rate', rate: Number(__ENV.RATE || 500), timeUnit: '1s',
      duration: __ENV.DURATION || '1m', preAllocatedVUs: 200, maxVUs: 2000 },
  },
  // 100% success: no failed request and no request that k6 could not start in time.
  thresholds: { http_req_failed: ['rate==0'], dropped_iterations: ['count==0'], http_req_duration: ['p(95)<200'] },
};

export function setup() {
  const a = account('k6a'), b = account('k6b');
  friends(a, b);
  return a;
}

export default function (a) {
  const path = Math.random() < 0.7 ? '/api/messages/k6b' : '/api/friends';
  http.get(`${BASE}${path}`, { headers: { Authorization: `Bearer ${a.token}` } });
}
