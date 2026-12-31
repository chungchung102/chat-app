import { useEffect, useRef, useState } from 'react';
import type { Client } from '@stomp/stompjs';

export type Signal = { from: string; to: string; type: 'offer' | 'answer' | 'end'; callId: string; sdp?: string };
type Call = { id: string; peer: string; phase: 'calling' | 'ringing' | 'connecting' | 'active'; offer?: string; pc?: RTCPeerConnection; local?: MediaStream; remote?: MediaStream; timer?: number };

// Waits for all network candidates so that one offer and one answer are enough.
const gathered = (pc: RTCPeerConnection) => new Promise<void>(done => {
  if (pc.iceGatheringState === 'complete') return done();
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') done(); });
  setTimeout(done, 3000);
});
const play = (stream?: MediaStream) => (el: HTMLVideoElement | null) => { if (el && stream && el.srcObject !== stream) el.srcObject = stream; };

export function useVideoCall(me: string, client: React.RefObject<Client | null>) {
  const call = useRef<Call | null>(null);
  const [, setVersion] = useState(0);
  const render = () => setVersion(v => v + 1);
  const publish = (to: string, type: Signal['type'], callId: string, sdp?: string) => {
    if (client.current?.connected) client.current.publish({ destination: '/app/call', body: JSON.stringify({ to, type, callId, sdp }) });
  };
  function close() {
    const c = call.current;
    if (!c) return;
    call.current = null;
    clearTimeout(c.timer);
    c.pc?.close();
    c.local?.getTracks().forEach(t => t.stop());
    render();
  }
  function hangUp() {
    if (call.current) publish(call.current.peer, 'end', call.current.id);
    close();
  }
  const expire = (c: Call) => { c.timer = window.setTimeout(() => { if (call.current === c) { hangUp(); alert('Không kết nối được cuộc gọi.'); } }, 45000); };

  /** Opens camera and microphone, then returns a connection, or null if the call ended meanwhile. */
  async function connect(c: Call) {
    const local = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    if (call.current !== c) { local.getTracks().forEach(t => t.stop()); return null; }
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    c.local = local; c.pc = pc;
    local.getTracks().forEach(t => pc.addTrack(t, local));
    pc.ontrack = e => { c.remote = e.streams[0]; render(); };
    pc.onconnectionstatechange = () => {
      if (call.current !== c) return;
      if (pc.connectionState === 'connected') { clearTimeout(c.timer); c.phase = 'active'; render(); }
      if (pc.connectionState === 'failed') { hangUp(); alert('Mất kết nối cuộc gọi.'); }
    };
    render();
    return pc;
  }
  function fail(c: Call) {
    if (call.current !== c) return;
    hangUp();
    alert('Không mở được camera/micro hoặc không kết nối được.');
  }

  async function start(peer: string) {
    if (call.current) return;
    const c: Call = { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, peer, phase: 'calling' };
    call.current = c; expire(c); render();
    try {
      const pc = await connect(c);
      if (!pc) return;
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (call.current === c) publish(peer, 'offer', c.id, pc.localDescription!.sdp);
    } catch { fail(c); }
  }

  async function accept() {
    const c = call.current;
    if (!c || c.phase !== 'ringing') return;
    c.phase = 'connecting'; render();
    try {
      const pc = await connect(c);
      if (!pc) return;
      await pc.setRemoteDescription({ type: 'offer', sdp: c.offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (call.current === c) publish(c.peer, 'answer', c.id, pc.localDescription!.sdp);
    } catch { fail(c); }
  }

  function receive(s: Signal) {
    const c = call.current;
    if (s.from === me) { if (c?.id === s.callId && c.phase === 'ringing') close(); return; }
    if (s.type === 'offer') {
      if (c) return publish(s.from, 'end', s.callId);
      const next: Call = { id: s.callId, peer: s.from, phase: 'ringing', offer: s.sdp };
      call.current = next; expire(next); render();
    } else if (c && c.id === s.callId && c.peer === s.from) {
      if (s.type === 'end') close();
      else if (c.phase === 'calling' && c.pc) {
        c.phase = 'connecting'; render();
        c.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }).catch(() => fail(c));
      }
    }
  }

  useEffect(() => hangUp, []);

  function toggle(kind: 'audio' | 'video') {
    call.current?.local?.getTracks().filter(t => t.kind === kind).forEach(t => { t.enabled = !t.enabled; });
    render();
  }
  const c = call.current;
  const off = (kind: string) => c?.local?.getTracks().some(t => t.kind === kind && !t.enabled);
  const view = c && <div className="call" role="dialog" aria-label="Cuộc gọi video">
    <p>{c.phase === 'ringing' ? `${c.peer} đang gọi video…` : c.phase === 'calling' ? `Đang gọi ${c.peer}…` : c.phase === 'connecting' ? 'Đang kết nối…' : c.peer}</p>
    <div className="screens">
      {c.remote && <video ref={play(c.remote)} autoPlay playsInline />}
      {c.local && <video className="self" ref={play(c.local)} autoPlay playsInline muted />}
    </div>
    <div>
      {c.phase === 'ringing' && <button onClick={accept}>Nghe</button>}
      {c.local && <><button onClick={() => toggle('audio')}>{off('audio') ? 'Bật mic' : 'Tắt mic'}</button><button onClick={() => toggle('video')}>{off('video') ? 'Bật camera' : 'Tắt camera'}</button></>}
      <button className="end" onClick={hangUp}>{c.phase === 'ringing' ? 'Từ chối' : 'Kết thúc'}</button>
    </div>
  </div>;

  return { start, receive, view };
}
