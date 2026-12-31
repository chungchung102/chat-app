import { useEffect, useRef, useState } from 'react';
import './welcome.css';

export type Session = { username: string; token: string };
type View = 'home' | 'login' | 'register';
const BRAND = 'ChatNow'; // đổi tên ứng dụng ở đây

const FEATURES = [
  ['💬', 'Nhắn tin tức thì', 'Gửi chữ, ảnh, tệp và cảm xúc, người nhận thấy ngay.'],
  ['👥', 'Nhóm bạn bè', 'Gom mọi người vào một chỗ để bàn việc hay tán gẫu.'],
  ['↩️', 'Trao đổi rõ ràng', 'Trả lời đúng tin cần nói, thu hồi khi gửi nhầm.'],
  ['🔒', 'Bạn chủ động', 'Chỉ bạn bè mới nhắn được cho bạn.'],
];

export function ThemeButton() {
  const toggle = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
  };
  return <button type="button" className="ghost theme" onClick={toggle} aria-label="Đổi giao diện sáng tối">🌓</button>;
}

function GoogleButton({ onDone, onError }: { onDone: (s: Session) => void; onError: (message: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let gone = false;
    const signIn = async ({ credential }: { credential: string }) => {
      onError('');
      try {
        const res = await fetch('/api/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential }) });
        if (res.ok) return onDone(await res.json());
        onError(res.status === 409 ? 'Email này đã có tài khoản. Hãy đăng nhập bằng mật khẩu.' : 'Không đăng nhập được bằng Google.');
      } catch {
        onError('Không kết nối được máy chủ.');
      }
    };
    fetch('/api/auth/google').then(r => r.json()).then(({ clientId }) => {
      if (gone || !clientId) return;
      const render = () => {
        const id = (window as any).google?.accounts.id;
        if (gone || !id || !box.current) return;
        id.initialize({ client_id: clientId, callback: signIn });
        id.renderButton(box.current, { theme: document.documentElement.dataset.theme === 'dark' ? 'filled_black' : 'outline', width: 260, text: 'continue_with', locale: 'vi' });
      };
      if ((window as any).google) return render();
      const script = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true, onload: render });
      document.head.append(script);
    }).catch(() => {});
    return () => { gone = true; };
  }, []);
  return <div ref={box} style={{ alignSelf: 'center' }} />;
}

export default function Welcome({ onDone }: { onDone: (s: Session) => void }) {
  const [view, setView] = useState<View>('home');
  const [username, setU] = useState(''), [password, setP] = useState(''), [show, setShow] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setE] = useState(''), [busy, setBusy] = useState(false);
  const open = (v: View) => { setE(''); setView(v); };
  const register = view === 'register';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setE('');
    try {
      const res = await fetch(`/api/auth/${view}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password, email }) });
      if (res.ok) return onDone(await res.json());
      setE(register ? 'Không đăng ký được. Tên gồm 3–20 ký tự a–z, 0–9, _ và chưa ai dùng; email hợp lệ, chưa đăng ký; mật khẩu từ 6 ký tự.' : 'Sai thông tin đăng nhập.');
    } catch {
      setE('Không kết nối được máy chủ.');
    } finally { setBusy(false); }
  }

  if (view !== 'home') return (
    <div className="welcome auth">
      <div className="corner"><ThemeButton /></div>
      <button type="button" className="logo" onClick={() => open('home')} aria-label="Về trang chủ">{BRAND[0]}</button>
      <h1>{register ? 'Tạo tài khoản' : 'Chào bạn quay lại!'}</h1>
      <p className="sub">{register ? 'Chỉ mất một phút.' : 'Đăng nhập để tiếp tục trò chuyện.'}</p>
      <form className="card" onSubmit={submit}>
        {register && <label>EMAIL<input type="email" autoComplete="email" placeholder="ten@example.com" value={email} onChange={e => setEmail(e.target.value)} /></label>}
        <label>{register ? 'TÊN ĐĂNG NHẬP' : 'EMAIL HOẶC TÊN ĐĂNG NHẬP'}<input autoFocus autoComplete="username" placeholder="ten_cua_ban" value={username} onChange={e => setU(e.target.value)} /></label>
        <label>MẬT KHẨU
          <span className="pass">
            <input type={show ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} placeholder="••••••••" value={password} onChange={e => setP(e.target.value)} />
            <button type="button" className="ghost" onClick={() => setShow(!show)}>{show ? 'Ẩn' : 'Hiện'}</button>
          </span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{register ? 'Đăng ký' : 'Đăng nhập'}</button>
        <GoogleButton onDone={onDone} onError={setE} />
        <p className="switch">{register ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'} <button type="button" className="link" onClick={() => open(register ? 'login' : 'register')}>{register ? 'Đăng nhập' : 'Đăng ký ngay'}</button></p>
      </form>
    </div>
  );

  return (
    <div className="welcome home">
      <nav>
        <b className="brand"><i>{BRAND[0]}</i>{BRAND}</b>
        <span><ThemeButton /><button className="ghost" onClick={() => open('login')}>Đăng nhập</button><button onClick={() => open('register')}>Bắt đầu</button></span>
      </nav>
      <section className="hero">
        <div>
          <span className="pill">✨ Trò chuyện thật thoải mái</span>
          <h1>Bạn bè ở đâu,<br /><em>câu chuyện ở đó.</em></h1>
          <p>{BRAND} giúp bạn nhắn tin riêng và theo nhóm, nhanh và gọn trên cả máy tính lẫn điện thoại.</p>
          <div className="cta">
            <button className="primary" onClick={() => open('register')}>Tạo tài khoản miễn phí →</button>
            <button className="ghost" onClick={() => open('login')}>Tôi đã có tài khoản</button>
          </div>
        </div>
        <div className="mock" aria-hidden="true">
          <div className="mock-list"><b>Tin nhắn</b><span>🟣 Minh Anh</span><span>🔵 Nhóm học tập</span><span>🟠 Quốc Huy</span></div>
          <div className="mock-chat"><span>Tối nay học nhóm không?</span><span className="me">Có, 8 giờ nhé!</span><span>Chốt 👍</span></div>
        </div>
      </section>
      <section>
        <small className="kicker">MỌI THỨ Ở MỘT NƠI</small>
        <h2>Đủ dùng cho những cuộc trò chuyện hằng ngày.</h2>
        <div className="grid">{FEATURES.map(([icon, title, text]) => <article key={title}><i>{icon}</i><h3>{title}</h3><p>{text}</p></article>)}</div>
      </section>
      <footer>© {new Date().getFullYear()} {BRAND}</footer>
    </div>
  );
}
