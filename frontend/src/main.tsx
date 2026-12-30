import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Client } from '@stomp/stompjs';
import './style.css';
import Welcome, { type Session } from './Welcome';

type Group = { id: string; name: string; members: string[] };
type Msg = { id: string; sender: string; recipient: string; content: string; file?: { name: string; type: string; size: number } | null; sentAt: string; replyTo?: string | null; recalled?: boolean; reactions?: Record<string, string> | null };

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

function Chat({ me, logout }: { me: Session; logout: () => void }) {
  const [friends, setFriends] = useState<{ username: string; online: boolean }[]>([]), [peer, setPeer] = useState('');
  const [requests, setRequests] = useState<string[]>([]), [name, setName] = useState(''), [notice, setNotice] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]), [text, setText] = useState(''), [online, setOnline] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]), [groupName, setGroupName] = useState(''), [picked, setPicked] = useState<string[]>([]);
  const [reply, setReply] = useState<Msg | null>(null), [typing, setTyping] = useState<{ chat: string; from: string } | null>(null);
  const typingTimer = useRef(0), lastTyped = useRef(0);
  const [older, setOlder] = useState<Record<string, string | null>>({}), [loading, setLoading] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const stick = useRef(true), shownPeer = useRef('');
  const [tab, setTab] = useState<'chats' | 'friends'>('chats'), [query, setQuery] = useState('');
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

  async function loadPage(chat: string, before?: string) {
    const page: Msg[] = await get(`/api/messages/${chat}${before ? `?before=${before}` : ''}`);
    const el = list.current;
    const fromBottom = before && el ? el.scrollHeight - el.scrollTop : 0;
    merge(page);
    setOlder(o => ({ ...o, [chat]: page.length === 50 ? page[0].id : null }));
    if (fromBottom) requestAnimationFrame(() => { el!.scrollTop = el!.scrollHeight - fromBottom; });
  }

  async function loadOlder() {
    setLoading(true);
    try { await loadPage(peer, older[peer]!); } finally { setLoading(false); }
  }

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

  useEffect(() => { if (peer && online) loadPage(peer); }, [peer, online]);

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

  const toBottom = () => { if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight; };
  const last = shown[shown.length - 1];
  // Follow new messages unless the reader has scrolled up; my own message always scrolls down.
  useLayoutEffect(() => {
    if (shownPeer.current !== peer || last?.sender === me.username) stick.current = true;
    shownPeer.current = peer;
    toBottom();
  }, [peer, last?.id]);
  useLayoutEffect(toBottom, [typing, reply]);

  return (
    <div className={peer ? 'app chatting' : 'app'}>
      <nav className="rail">
        <i className="avatar" title={me.username}>{me.username[0].toUpperCase()}</i>
        <button className={tab === 'chats' ? 'on' : ''} onClick={() => setTab('chats')} title="Tin nhắn" aria-label="Tin nhắn">💬</button>
        <button className={tab === 'friends' ? 'on' : ''} onClick={() => setTab('friends')} title="Bạn bè" aria-label="Bạn bè">👥{requests.length > 0 && <b>{requests.length}</b>}</button>
        <button className="out" onClick={logout} title="Đăng xuất" aria-label="Đăng xuất">⏻</button>
      </nav>
      <aside>
        <h2>{tab === 'chats' ? 'Tin nhắn' : 'Bạn bè'}</h2>
        {tab === 'chats' ? <>
          <input className="search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm kiếm" />
          {[...groups.map(g => ({ id: g.id, name: g.name, sub: `${g.members.length} thành viên`, live: false })),
            ...friends.map(f => ({ id: f.username, name: f.username, sub: f.online ? 'Đang hoạt động' : 'Ngoại tuyến', live: f.online }))]
            .filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase()))
            .map(c => <button key={c.id} className={c.id === peer ? 'item on' : 'item'} onClick={() => setPeer(c.id)}>
              <i className={c.live ? 'avatar live' : 'avatar'}>{c.name[0].toUpperCase()}</i>
              <span>{c.name}<small>{c.sub}</small></span>
            </button>)}
          {friends.length + groups.length === 0 && <p className="empty">Chưa có cuộc trò chuyện. Hãy thêm bạn ở mục 👥.</p>}
        </> : <>
          <form className="add" onSubmit={e => { e.preventDefault(); if (name.trim()) addFriend(name.trim()); }}>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Thêm bạn theo tên" />
            <button>Thêm</button>
          </form>
          {notice && <p className="empty">{notice}</p>}
          {requests.map(u => <div className="add" key={u}>
            <button onClick={() => addFriend(u)}>Chấp nhận {u}</button>
            <button onClick={() => remove(`/api/friends/${u}`, `Từ chối lời mời của ${u}?`)}>Từ chối</button>
          </div>)}
          {friends.length > 0 && <details><summary>+ Tạo nhóm mới</summary><form className="add" onSubmit={createGroup}>
            <input value={groupName} maxLength={50} onChange={e => setGroupName(e.target.value)} placeholder="Tên nhóm mới" />
            {friends.map(f => <label key={f.username}><input type="checkbox" checked={picked.includes(f.username)} onChange={e => setPicked(e.target.checked ? [...picked, f.username] : picked.filter(x => x !== f.username))} /> {f.username}</label>)}
            <button>Tạo nhóm</button>
          </form></details>}
        </>}
      </aside>
      <main>
        <header>
          {peer && <button type="button" className="back" aria-label="Quay lại danh sách" onClick={() => setPeer('')}>←</button>}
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
        <ul ref={list} onLoad={toBottom} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
          {older[peer] && <button disabled={loading} onClick={loadOlder}>{loading ? 'Đang tải…' : 'Tải tin cũ hơn'}</button>}
          {shown.map(m => <li key={m.id} tabIndex={0} className={m.sender === me.username ? 'mine' : ''}>
          {group && m.sender !== me.username && <small><b>{m.sender}</b><br /></small>}
          {m.recalled ? <i>Tin nhắn đã thu hồi</i> : <>
            {m.replyTo && <blockquote>{preview(msgs.find(x => x.id === m.replyTo))}</blockquote>}
            {m.content}
            {m.file && <FileView m={m} token={me.token} />}
            {Object.keys(m.reactions ?? {}).length > 0 && <div title={Object.entries(m.reactions!).map(([u, e]) => `${u} ${e}`).join(', ')}>{Object.values(m.reactions!).join(' ')}</div>}
            <time>{new Date(m.sentAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</time>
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
  return me ? <Chat me={me} logout={() => save(null)} /> : <Welcome onDone={save} />;
}
document.documentElement.dataset.theme = localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
createRoot(document.getElementById('root')!).render(<App />);
