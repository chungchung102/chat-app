import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Client } from '@stomp/stompjs';
import './style.css';

type Session = { username: string; token: string };
type Msg = { id: string; sender: string; recipient: string; content: string };

function Login({ onDone }: { onDone: (s: Session) => void }) {
  const [username, setU] = useState(''), [password, setP] = useState(''), [error, setE] = useState('');
  async function go(path: 'login' | 'register') {
    const res = await fetch(`/api/auth/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
    if (res.ok) onDone(await res.json());
    else setE(path === 'login' ? 'Sai tên đăng nhập hoặc mật khẩu.' : 'Không đăng ký được. Tên gồm 3–20 ký tự a–z, 0–9, _ và chưa ai dùng; mật khẩu từ 6 ký tự.');
  }
  return (
    <form className="login" onSubmit={e => { e.preventDefault(); go('login'); }}>
      <h1>Đăng nhập</h1>
      <input placeholder="Tên đăng nhập" value={username} onChange={e => setU(e.target.value)} />
      <input type="password" placeholder="Mật khẩu" value={password} onChange={e => setP(e.target.value)} />
      <p role="alert">{error}</p>
      <button>Đăng nhập</button>
      <button type="button" onClick={() => go('register')}>Đăng ký</button>
    </form>
  );
}

function Chat({ me, logout }: { me: Session; logout: () => void }) {
  const [users, setUsers] = useState<string[]>([]), [peer, setPeer] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]), [text, setText] = useState(''), [online, setOnline] = useState(false);
  const client = useRef<Client | null>(null);
  const get = async (url: string) => {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${me.token}` } });
    if (!r.ok) { logout(); return []; }
    return r.json();
  };
  const merge = (list: Msg[]) => setMsgs(old => [...new Map([...old, ...list].map(m => [m.id, m])).values()].sort((a, b) => a.id.localeCompare(b.id)));

  useEffect(() => {
    const c = new Client({
      brokerURL: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
      connectHeaders: { token: me.token },
      onConnect: () => { setOnline(true); c.subscribe('/user/queue/messages', f => merge([JSON.parse(f.body)])); },
      onWebSocketClose: () => setOnline(false),
    });
    client.current = c; c.activate();
    const load = () => get('/api/users').then(setUsers);
    load(); const timer = setInterval(load, 5000);
    return () => { clearInterval(timer); c.deactivate(); };
  }, []);

  useEffect(() => { if (peer && online) get(`/api/messages/${peer}`).then(merge); }, [peer, online]);

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !client.current?.connected) return;
    client.current.publish({ destination: '/app/chat', body: JSON.stringify({ recipient: peer, content: text }) });
    setText('');
  }
  const shown = msgs.filter(m => m.sender === peer || m.recipient === peer);

  return (
    <div className="app">
      <aside>
        <header><b>{me.username}</b><button onClick={logout}>Đăng xuất</button></header>
        {users.map(u => <button key={u} className={u === peer ? 'on' : ''} onClick={() => setPeer(u)}>{u}</button>)}
      </aside>
      <main>
        <header>{peer || 'Chọn một người để bắt đầu nhắn'} {!online && '(đang kết nối…)'}</header>
        <ul>{shown.map(m => <li key={m.id} className={m.sender === me.username ? 'mine' : ''}>{m.content}</li>)}</ul>
        {peer && <form onSubmit={send}><input value={text} maxLength={2000} onChange={e => setText(e.target.value)} placeholder="Nhập tin nhắn" /><button disabled={!online}>Gửi</button></form>}
      </main>
    </div>
  );
}

function App() {
  const [me, setMe] = useState<Session | null>(() => JSON.parse(sessionStorage.getItem('session') || 'null'));
  const save = (s: Session | null) => { s ? sessionStorage.setItem('session', JSON.stringify(s)) : sessionStorage.removeItem('session'); setMe(s); };
  return me ? <Chat me={me} logout={() => save(null)} /> : <Login onDone={save} />;
}
createRoot(document.getElementById('root')!).render(<App />);
