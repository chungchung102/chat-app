import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Client } from '@stomp/stompjs';
import './style.css';
import { useVideoCall } from './call';
import { unsubscribe, usePush } from './push';
import { useAssistant } from './assistant';
import Welcome, { ThemeButton, type Session } from './Welcome';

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
  const [sent, setSent] = useState<string[]>([]), [section, setSection] = useState('friends');
  const [tab, setTab] = useState<'chats' | 'friends' | 'ai' | 'profile'>('chats'), [query, setQuery] = useState('');
  const client = useRef<Client | null>(null);
  const video = useVideoCall(me.username, client);
  const push = usePush(me.token);
  const assistant = useAssistant(me.token);
  const get = async (url: string) => {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${me.token}` } });
    if (!r.ok) { logout(); return []; }
    return r.json();
  };
  const merge = (list: Msg[]) => setMsgs(old => [...new Map([...old, ...list].map(m => [m.id, m])).values()].sort((a, b) => a.id.localeCompare(b.id)));

  const loadFriends = () => get('/api/friends').then(d => { setFriends(d.friends ?? []); setRequests(d.requests ?? []); setSent(d.sent ?? []); });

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
        c.subscribe('/user/queue/call', f => video.receive(JSON.parse(f.body)));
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
  }, [peer, last?.id, tab]);
  useLayoutEffect(toBottom, [typing, reply]);

  const sections: [string, string, string][] = [['friends', 'Bạn bè', 'Danh sách kết nối'], ['groups', 'Nhóm', 'Những nhóm đang tham gia'], ['requests', 'Lời mời', 'Đang chờ bạn xử lý'], ['sent', 'Đã gửi', 'Đang chờ phản hồi'], ['explore', 'Khám phá', 'Tìm thêm bạn mới']];
  const talk = (id: string) => { setPeer(id); setTab('chats'); };
  const contacts = (s: string) => { setSection(s); setNotice(''); setTab('friends'); };
  const card = (key: string, title: string, sub: string, actions?: React.ReactNode) =>
    <div className="row" key={key}><i className="avatar">{title[0].toUpperCase()}</i><span>{title}<small>{sub}</small></span>{actions}</div>;
  const rows = section === 'friends' ? friends.map(f => card(f.username, f.username, f.online ? 'Đang hoạt động' : 'Ngoại tuyến', <button onClick={() => talk(f.username)}>Nhắn tin</button>))
    : section === 'groups' ? groups.map(g => card(g.id, g.name, `${g.members.length} thành viên`, <button onClick={() => talk(g.id)}>Mở</button>))
    : section === 'requests' ? requests.map(u => card(u, u, 'Muốn kết bạn', <><button onClick={() => addFriend(u)}>Chấp nhận</button><button className="soft" onClick={() => remove(`/api/friends/${u}`, `Từ chối lời mời của ${u}?`)}>Từ chối</button></>))
    : section === 'sent' ? sent.map(u => card(u, u, 'Chờ phản hồi', <button className="soft" onClick={() => remove(`/api/friends/${u}`, `Thu hồi lời mời gửi ${u}?`)}>Thu hồi</button>))
    : [];
  const items = [...groups.map(g => ({ id: g.id, name: g.name, sub: `${g.members.length} thành viên`, live: false })),
    ...friends.map(f => ({ id: f.username, name: f.username, sub: f.online ? 'Đang hoạt động' : 'Ngoại tuyến', live: f.online }))]
    .filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className={tab !== 'chats' ? 'app contacts' : peer ? 'app chatting' : 'app'}>
      <nav className="rail">
        {([['chats', 'Tin nhắn', 'M4 5h16v11H9l-5 4z'], ['friends', 'Bạn bè', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21c0-8 14-8 14 0M17 4a4 4 0 0 1 0 7M18 15c3 0 4 3 4 6'], ['ai', 'Trợ lý AI', 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z'], ['profile', 'Hồ sơ', 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 19c1-5 11-5 12 0']] as const).map(([id, label, path]) =>
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} title={label} aria-label={label}>
            <svg viewBox="0 0 24 24"><path d={path} /></svg>{id === 'friends' && requests.length > 0 && <b>{requests.length}</b>}
          </button>)}
        <div className="bottom">
          <ThemeButton />
          <button onClick={logout} title="Đăng xuất" aria-label="Đăng xuất"><svg viewBox="0 0 24 24"><path d="M10 3H4v18h6M15 8l5 4-5 4M20 12H9" /></svg></button>
        </div>
      </nav>
      <aside>
        {tab === 'chats' ? <>
          <div className="top"><h2>Tin nhắn</h2><button className="soft" title="Tạo nhóm mới" aria-label="Tạo nhóm mới" onClick={() => contacts('groups')}>+</button></div>
          <input className="search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm người, nhóm…" />
          <small className="label">TRÒ CHUYỆN</small>
          {items.map(c => <button key={c.id} className={c.id === peer ? 'item on' : 'item'} onClick={() => setPeer(c.id)}>
            <i className={c.live ? 'avatar live' : 'avatar'}>{c.name[0].toUpperCase()}</i><span>{c.name}<small>{c.sub}</small></span>
          </button>)}
          {items.length === 0 && <p className="empty">Chưa có cuộc trò chuyện nào.</p>}
        </> : tab === 'friends' ? <>
          <div className="top"><h2>Kết nối</h2></div>
          {sections.map(([id, label, hint]) => <button key={id} className={section === id ? 'item on' : 'item'} onClick={() => contacts(id)}><span>{label}<small>{hint}</small></span></button>)}
        </> : <div className="top"><h2>{tab === 'ai' ? 'Trợ lý AI' : 'Hồ sơ'}</h2></div>}
        <div className="me"><i className="avatar live">{me.username[0].toUpperCase()}</i><span>{me.username}<small>{online ? 'Đang hoạt động' : 'Đang kết nối…'}</small></span></div>
      </aside>
      {tab === 'chats' ? (peer ? <main>
        <header>
          {peer && <button type="button" className="back" aria-label="Quay lại danh sách" onClick={() => setPeer('')}>←</button>}
          <span>{group ? `# ${group.name} (${group.members.join(', ')})` : peer || 'Chọn một người để bắt đầu nhắn'} {!online && '(đang kết nối…)'}</span>
          {group && group.members[0] === me.username && group.members.length > 1 && <select value="" onChange={e => remove(`/api/groups/${group.id}/members/${e.target.value}`, `Xoá ${e.target.value} khỏi nhóm?`)}>
            <option value="" disabled>Xoá thành viên</option>
            {group.members.slice(1).map(m => <option key={m}>{m}</option>)}
          </select>}
          {group && <button onClick={() => remove(`/api/groups/${group.id}/members/${me.username}`, `Rời nhóm ${group.name}?`)}>Rời nhóm</button>}
          {peer && !group && <button disabled={!online} onClick={() => video.start(peer)}>📹 Gọi video</button>}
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
      </main> : <main className="blank">
        <i>💬</i><h3>Chưa chọn đoạn hội thoại</h3>
        <p>Chọn một cuộc trò chuyện ở bên trái, hoặc vào mục Bạn bè để bắt đầu.</p>
        <div><button onClick={() => contacts('friends')}>Bạn bè</button> <button className="soft" onClick={() => contacts('groups')}>+ Tạo nhóm mới</button></div>
      </main>) : tab === 'friends' ? <main className="page">
        <h3>{sections.find(x => x[0] === section)![1]}</h3>
        {notice && <p className="empty">{notice}</p>}
        {section === 'explore' && <form className="add" onSubmit={e => { e.preventDefault(); if (name.trim()) addFriend(name.trim()); }}>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Nhập tên đăng nhập của bạn bè" />
          <button>Gửi lời mời</button>
        </form>}
        {section === 'groups' && friends.length > 0 && <details><summary>+ Tạo nhóm mới</summary><form className="add" onSubmit={createGroup}>
          <input value={groupName} maxLength={50} onChange={e => setGroupName(e.target.value)} placeholder="Tên nhóm mới" />
          {friends.map(f => <label key={f.username}><input type="checkbox" checked={picked.includes(f.username)} onChange={e => setPicked(e.target.checked ? [...picked, f.username] : picked.filter(x => x !== f.username))} /> {f.username}</label>)}
          <button>Tạo nhóm</button>
        </form></details>}
        {rows}
        {section !== 'explore' && rows.length === 0 && <p className="blankbox">Chưa có gì ở đây.</p>}
      </main> : tab === 'ai' ? assistant.view : <main className="page">
        <h3>Thông tin của bạn</h3>
        {card('me', me.username, `${friends.length} bạn bè · ${groups.length} nhóm`)}
        {push.supported && <div><button onClick={push.toggle}>{push.on ? 'Tắt thông báo' : 'Bật thông báo'}</button></div>}
      </main>}
      {video.view}
    </div>
  );
}

function App() {
  const [me, setMe] = useState<Session | null>(() => JSON.parse(sessionStorage.getItem('session') || 'null'));
  const save = (s: Session | null) => { s ? sessionStorage.setItem('session', JSON.stringify(s)) : sessionStorage.removeItem('session'); setMe(s); };
  return me ? <Chat me={me} logout={() => { unsubscribe().catch(() => {}); save(null); }} /> : <Welcome onDone={save} />;
}
document.documentElement.dataset.theme = localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
createRoot(document.getElementById('root')!).render(<App />);
