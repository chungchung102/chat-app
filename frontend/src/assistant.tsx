import { useEffect, useRef, useState } from 'react';

type Turn = { role: 'user' | 'model'; text: string };

/** Kept in the chat screen's state, so switching tabs does not lose the conversation. */
export function useAssistant(token: string) {
  const [turns, setTurns] = useState<Turn[]>([]), [text, setText] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const list = useRef<HTMLUListElement | null>(null);
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [turns, busy]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    const history: Turn[] = [...turns, { role: 'user', text: question }];
    setTurns(history); setText(''); setBusy(true); setError('');
    try {
      // The newest 19 turns always start with a question, within the server's limit of 20.
      const res = await fetch('/api/ai', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ history: history.slice(-19).map(t => ({ ...t, text: t.text.slice(0, 8000) })) }) });
      if (!res.ok) throw new Error(res.status === 503 ? 'Máy chủ chưa cấu hình trợ lý AI.' : res.status === 429 ? 'Bạn hỏi nhanh quá, thử lại sau 1 phút.' : 'Trợ lý chưa trả lời được.');
      const { text: answer } = await res.json();
      setTurns([...history, { role: 'model', text: answer }]);
    } catch (err) {
      // Puts the question back so it can be sent again.
      setTurns(turns); setText(question);
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : 'Không kết nối được máy chủ.');
    } finally { setBusy(false); }
  }

  const view = <main>
    <header><span>✨ Trợ lý AI</span>{turns.length > 0 && <button disabled={busy} onClick={() => setTurns([])}>Cuộc mới</button>}</header>
    <ul ref={el => { list.current = el; }}>
      {turns.length === 0 && <p className="empty">Hỏi tôi bất cứ điều gì. Câu hỏi được gửi tới Google Gemini.</p>}
      {turns.map((t, i) => <li key={i} className={t.role === 'user' ? 'mine' : ''} style={{ whiteSpace: 'pre-wrap' }}>{t.text}</li>)}
    </ul>
    {busy && <small className="note">Trợ lý đang trả lời…</small>}
    {error && <small className="note" role="alert">{error}</small>}
    <form onSubmit={send}><input value={text} maxLength={2000} onChange={e => setText(e.target.value)} placeholder="Nhập câu hỏi" /><button disabled={busy}>Gửi</button></form>
  </main>;

  return { view };
}
