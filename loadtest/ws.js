// Message latency from sender to receiver over STOMP: k6 run -e VUS=50 ws.js
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { WebSocket } from 'k6/websockets';
import { BASE, account, friends } from './common.js';

const VUS = Number(__ENV.VUS || 20);
const latency = new Trend('message_latency', true);
const sent = new Counter('messages_sent'), received = new Counter('messages_received');

export const options = {
  scenarios: { chat: { executor: 'per-vu-iterations', vus: VUS, iterations: 1 } },
  thresholds: { message_latency: ['p(95)<100'], checks: ['rate==1'] },
  setupTimeout: '5m',
};

export function setup() {
  return Array.from({ length: VUS }, (_, i) => {
    const a = account(`k6s${i}`), b = account(`k6r${i}`);
    friends(a, b);
    return [a, b];
  });
}

const frame = (command, headers, body = '') =>
  `${command}\n${Object.entries(headers).map(([k, v]) => `${k}:${v}`).join('\n')}\n\n${body}\0`;

function stomp(user, onReady, onMessage) {
  // The server only accepts this origin.
  const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws`, null, { headers: { Origin: 'http://localhost:3000' } });
  ws.onopen = () => ws.send(frame('CONNECT', { 'accept-version': '1.2', 'heart-beat': '0,0', token: user.token }));
  ws.onmessage = e => {
    if (e.data.startsWith('CONNECTED')) {
      ws.send(frame('SUBSCRIBE', { id: '0', destination: '/user/queue/messages' }));
      onReady();
    } else if (e.data.startsWith('MESSAGE')) onMessage(JSON.parse(e.data.slice(e.data.indexOf('\n\n') + 2, -1)));
  };
  return ws;
}

export default function (pairs) {
  const [a, b] = pairs[__VU - 1];
  const count = 30;
  let got = 0, sender;
  const receiver = stomp(b, () => {
    sender = stomp(a, () => {
      let n = 0;
      // Waits a moment so both subscriptions are registered, then sends one message per second.
      setTimeout(() => {
        const timer = setInterval(() => {
          sender.send(frame('SEND', { destination: '/app/chat' }, JSON.stringify({ recipient: b.username, content: `t:${Date.now()}` })));
          sent.add(1);
          if (++n === count) clearInterval(timer);
        }, 1000);
      }, 1000);
    }, () => {});
  }, m => {
    latency.add(Date.now() - Number(m.content.slice(2)));
    received.add(1);
    got++;
  });
  setTimeout(() => {
    check(got, { 'every message arrived': g => g === count });
    sender?.close();
    receiver.close();
  }, (count + 5) * 1000);
}
