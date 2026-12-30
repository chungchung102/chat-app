import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Client } from '@stomp/stompjs';
import './style.css';

type Session = { username: string; token: string };
type Group = { id: string; name: string; members: string[] };
type Msg = { id: string; sender: string; recipient: string; content: string; file?: { name: string; type: string; size: number } | null; replyTo?: string | null; recalled?: boolean; reactions?: Record<string, string> | null };

function FileView({ m, token }: { m: Msg; token: string }) {
  const [url, setUrl] = useState('');
  const image = /^image\/(png|jpeg|gif|webp)$/.test(m.file!.type);
  const load = async () => {
    const r = await fetch(`/api/files/${m.id}`, { headers: { Authorization: `Bearer ${token}` } });
    return r.ok ? URL.createObjectURL(new Blob([await r.blob()], { type: image ? m.file!.type : 'application/octet-stream' })) : '';
  };
  useEffect(() => {
    if (!image) return;
    let made = '', gone = false;
    load().then(u => { if (gone) URL.revokeObjectURL(u); else setUrl(made = u); });
    return () => { gone = true; URL.revokeObjectURL(made); };
  }, [m.id]);
  async function download() {
    const href = await load();
    if (!href) return alert('Không tải được file.');
    Object.assign(document.createElement('a'), { href, download: m.file!.name }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  return <>
    {url && <img src={url} alt={m.file!.name} />}
    <button className="file" onClick={download}>⬇ {m.file!.name} ({Math.ceil(m.file!.size / 1024)} KB)</button>
  </>;
}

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
  const [friends, setFriends] = useState<{ username: string; online: boolean }[]>([]), [peer, setPeer] = useState('');
  const [requests, setRequests] = useState<string[]>([]), [name, setName] = useState(''), [notice, setNotice] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]), [text, setText] = useState(''), [online, setOnline] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]), [groupName, setGroupName] = useState(''), [picked, setPicked] = useState<string[]>([]);
  const [reply, setReply] = useState<Msg | null>(null), [typing, setTyping] = useState<{ chat: string; from: string } | null>(null);
  const typingTimer = useRef(0), lastTyped = useRef(0);
  const client = useRef<Client | null>(null);
  const get = async (url: string) => {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${me.token}` } });
    if (!r.ok) { logout(); return []; }
    return r.json();
  };
  const merge = (list: Msg[]) => setMsgs(old => [...new Map([...old, ...list].map(m => [m.id, m])).values()].sort((a, b) => a.id.localeCompare(b.id)));

  const loadFriends = () => get('/api/friends').then(d => { setFriends(d.friends ?? []); setRequests(d.requests ?? []); });

  async function addFriend(other: string) {
    const r = await fetch(`/api/friends/${encodeURIComponent(other)}`, { method: 'POST', headers: { Authorization: `Bearer ${me.token}` } });
    setNotice(r.ok ? 'Đã xong.' : r.status === 404 ? 'Không tìm thấy người này.' : 'Không gửi được lời mời.');
    if (r.ok) { setName(''); loadFriends(); }
  }

  const loadGroups = () => get('/api/groups').then(setGroups);
  const post = (url: string, body?: object) => fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${me.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

  async function createGroup(e: React.FormEvent) {
    e.preventDefault();
    const r = await post('/api/groups', { name: groupName, members: picked });
    setNotice(r.ok ? 'Đã tạo nhóm.' : 'Cần tên nhóm và ít nhất một người bạn.');
    if (r.ok) { setGroupName(''); setPicked([]); loadGroups(); }
  }

  async function remove(url: string, question: string) {
    if (!confirm(question)) return;
    const r = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${me.token}` } });
    setNotice(r.ok ? 'Đã xong.' : 'Không thực hiện được.');
    loadFriends(); loadGroups();
  }

  useEffect(() => {
    if (peer && !friends.some(f => f.username === peer) && !groups.some(g => g.id === peer)) setPeer('');
  }, [friends, groups]);

  useEffect(() => { setReply(null); lastTyped.current = 0; }, [peer]);

  function type(value: string) {
    setText(value);
    if (!value || !client.current?.connected || Date.now() - lastTyped.current < 2000) return;
    lastTyped.current = Date.now();
    client.current.publish({ destination: '/app/typing', body: JSON.stringify({ recipient: peer }) });
  }

  async function act(path: string) {
    const r = await post(`/api/messages/${path}`);
    if (!r.ok) alert('Không thực hiện được.');
  }
  const preview = (m?: Msg) => !m ? 'Tin nhắn cũ' : m.recalled ? 'Tin nhắn đã thu hồi' : `${m.sender}: ${m.file?.name ?? m.content.slice(0, 60)}`;

  async function addMember(other: string) {
    const r = await post(`/api/groups/${peer}/members/${other}`);
    if (r.ok) loadGroups();
  }

  async function sendFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return alert('File tối đa 10 MB.');
    const body = new FormData();
    body.append('file', file);
    const r = await fetch(`/api/messages/${peer}/files`, { method: 'POST', headers: { Authorization: `Bearer ${me.token}` }, body });
    if (!r.ok) alert('Không gửi được file.');
  }

  useEffect(() => {
    const c = new Client({
      brokerURL: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
      connectHeaders: { token: me.token },
      onConnect: () => { setOnline(true); c.subscribe('/user/queue/messages', f => { const m: Msg = JSON.parse(f.body); merge([m]); setTyping(t => t?.from === m.sender ? null : t); });
        c.subscribe('/user/queue/typing', f => {
          const t = JSON.parse(f.body);
          setTyping({ from: t.from, chat: t.recipient.startsWith('g-') ? t.recipient : t.from });
          clearTimeout(typingTimer.current);
          typingTimer.current = window.setTimeout(() => setTyping(null), 3000);
        });
      },
      onWebSocketClose: () => setOnline(false),
    });
    client.current = c; c.activate();
    const load = () => { loadFriends(); loadGroups(); };
    load(); const timer = setInterval(load, 5000);
    return () => { clearInterval(timer); c.deactivate(); };
  }, []);

  useEffect(() => { if (peer && online) get(`/api/messages/${peer}`).then(merge); }, [peer, online]);

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !client.current?.connected) return;
    client.current.publish({ destination: '/app/chat', body: JSON.stringify({ recipient: peer, content: text, replyTo: reply?.id }) });
    setText('');
    setReply(null);
    lastTyped.current = 0;
  }
  const group = groups.find(g => g.id === peer);
  const shown = msgs.filter(m => m.recipient === peer || (!group && m.sender === peer && m.recipient === me.username));
  const addable = group ? friends.filter(f => !group.members.includes(f.username)) : [];

  return (
    <div className="app">
      <aside>
        <header><b>{me.username}</b><button onClick={logout}>Đăng xuất</button></header>
        <form className="add" onSubmit={e => { e.preventDefault(); if (name.trim()) addFriend(name.trim()); }}>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Thêm bạn theo tên" />
          <button>Thêm</button>
        </form>
        {notice && <small>{notice}</small>}
        {requests.map(u => <div className="add" key={u}>
          <button onClick={() => addFriend(u)}>Chấp nhận {u}</button>
          <button onClick={() => remove(`/api/friends/${u}`, `Từ chối lời mời của ${u}?`)}>Từ chối</button>
        </div>)}
        {friends.map(f => <button key={f.username} className={f.username === peer ? 'on' : ''} onClick={() => setPeer(f.username)}>{f.username} · {f.online ? 'online' : 'offline'}</button>)}
        {groups.map(g => <button key={g.id} className={g.id === peer ? 'on' : ''} onClick={() => setPeer(g.id)}># {g.name}</button>)}
        {friends.length > 0 && <form className="add" onSubmit={createGroup}>
          <input value={groupName} maxLength={50} onChange={e => setGroupName(e.target.value)} placeholder="Tên nhóm mới" />
          {friends.map(f => <label key={f.username}><input type="checkbox" checked={picked.includes(f.username)} onChange={e => setPicked(e.target.checked ? [...picked, f.username] : picked.filter(x => x !== f.username))} /> {f.username}</label>)}
          <button>Tạo nhóm</button>
        </form>}
      </aside>
      <main>
        <header>
          <span>{group ? `# ${group.name} (${group.members.join(', ')})` : peer || 'Chọn một người để bắt đầu nhắn'} {!online && '(đang kết nối…)'}</span>
          {group && group.members[0] === me.username && group.members.length > 1 && <select value="" onChange={e => remove(`/api/groups/${group.id}/members/${e.target.value}`, `Xoá ${e.target.value} khỏi nhóm?`)}>
            <option value="" disabled>Xoá thành viên</option>
            {group.members.slice(1).map(m => <option key={m}>{m}</option>)}
          </select>}
          {group && <button onClick={() => remove(`/api/groups/${group.id}/members/${me.username}`, `Rời nhóm ${group.name}?`)}>Rời nhóm</button>}
          {peer && !group && <button onClick={() => remove(`/api/friends/${peer}`, `Huỷ kết bạn với ${peer}?`)}>Huỷ kết bạn</button>}
          {addable.length > 0 && <select value="" onChange={e => addMember(e.target.value)}>
            <option value="" disabled>Thêm thành viên</option>
            {addable.map(f => <option key={f.username}>{f.username}</option>)}
          </select>}
        </header>
        <ul>{shown.map(m => <li key={m.id} className={m.sender === me.username ? 'mine' : ''}>
          {group && m.sender !== me.username && <small><b>{m.sender}</b><br /></small>}
          {m.recalled ? <i>Tin nhắn đã thu hồi</i> : <>
            {m.replyTo && <blockquote>{preview(msgs.find(x => x.id === m.replyTo))}</blockquote>}
            {m.content}
            {m.file && <FileView m={m} token={me.token} />}
            {Object.keys(m.reactions ?? {}).length > 0 && <div title={Object.entries(m.reactions!).map(([u, e]) => `${u} ${e}`).join(', ')}>{Object.values(m.reactions!).join(' ')}</div>}
            <div className="acts">
              <button onClick={() => setReply(m)}>Trả lời</button>
              {['👍', '❤️', '😂', '😮', '😢'].map(e => <button key={e} onClick={() => act(`${m.id}/reaction?emoji=${encodeURIComponent(e)}`)}>{e}</button>)}
              {m.sender === me.username && <button onClick={() => confirm('Thu hồi tin nhắn này?') && act(`${m.id}/recall`)}>Thu hồi</button>}
            </div>
          </>}
        </li>)}</ul>
        {typing?.chat === peer && <small className="note">{typing.from} đang nhập…</small>}
        {reply && <small className="note">Trả lời {preview(msgs.find(x => x.id === reply.id))} <button type="button" onClick={() => setReply(null)}>✕</button></small>}
        {peer && <form onSubmit={send}><label className="attach" title="Gửi ảnh hoặc file">📎<input type="file" hidden onChange={e => sendFile(e.target)} /></label><input value={text} maxLength={2000} onChange={e => type(e.target.value)} placeholder="Nhập tin nhắn" /><button disabled={!online}>Gửi</button></form>}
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
