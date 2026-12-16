import { useEffect, useRef, useState } from 'react';
import './mail.css';
type Header = { uid: number; subject: string; from: string; date: string; size: number };
type List = {
  session: string;
  messages: Header[];
  page: number;
  more: boolean;
  host: string;
  user: string;
};
type Message = Header & {
  token: string;
  text: string;
  attachments: { name: string; size: number; ok: boolean }[];
};
const mail = <T,>(input: object) => window.desk!.assistant('mail', input) as Promise<T>;
export function Mail({ close, ask }: { close: () => void; ask: (text: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<List>(),
    [msg, read] = useState<Message>(),
    [sel, choose] = useState<number[]>([]);
  const [host, setHost] = useState(''),
    [user, setUser] = useState(''),
    [pass, setPass] = useState(''),
    [saved, connect] = useState(false);
  const [config, setup] = useState(false),
    [busy, wait] = useState(true),
    [error, fail] = useState(''),
    [selection, select] = useState(''),
    [notice, notify] = useState('');
  const [ai, setAI] = useState({ base: '', model: '' });
  async function run(fn: () => Promise<void>) {
    wait(true);
    fail('');
    notify('');
    try {
      await fn();
    } catch (e) {
      fail(String(e).split('Error: ').pop()!);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    dialog.current?.showModal();
    void run(async () => {
      const s = await mail<List>({ action: 'state' });
      setUser(s.user);
      setHost(s.host);
      connect(!!s.host);
      setup(!s.host);
      setAI((await window.desk!.assistant('state')) as typeof ai);
    });
    return () => {
      void mail({ action: 'release' }).catch(() => {});
    };
  }, []);
  function load(page = 0, login = false) {
    void run(async () => {
      const next = await mail<List>(
        login ? { action: 'connect', host, user, pass } : { action: 'list', page },
      );
      setPass('');
      connect(true);
      setup(false);
      setList(next);
      read(undefined);
      select('');
      choose([]);
    });
  }
  function archive(analyze: boolean) {
    void run(async () => {
      const r = await mail<{ added: number; duplicates: number; failed: number; queued: number }>({
        action: 'archive',
        token: msg!.token,
        indexes: sel,
        analyze,
        base: ai.base,
        model: ai.model,
      });
      notify(
        '已保存 ' +
          r.added +
          ' 份 · 重复 ' +
          r.duplicates +
          ' · 失败 ' +
          r.failed +
          (analyze ? ' · 已排队分析 ' + r.queued + ' 份，可在智能收件箱查看' : ''),
      );
      choose([]);
    });
  }
  function selected() {
    const s = window.getSelection();
    const value =
      s?.rangeCount && body.current?.contains(s.getRangeAt(0).commonAncestorContainer)
        ? s.toString().trim()
        : '';
    select(value);
    return value;
  }
  return (
    <dialog
      className="dossiers trials mail"
      ref={dialog}
      aria-label="工作邮箱"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <b>工作邮箱</b>
        <small>IMAP · 只读收件箱</small>
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            setup(!config);
            setPass('');
            fail('');
          }}
        >
          {config ? '返回' : '邮箱设置'}
        </button>
        <button className="btn" disabled={busy} onClick={close}>
          关闭 ×
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {config ? (
        <section className="mail-config">
          <h2>连接企业邮箱</h2>
          <p>
            填写公司提供的 IMAP 地址。使用 993 端口和
            TLS，授权码由系统加密保存在本机。只在你请求时读取邮件。
          </p>
          <label>
            IMAP 服务器
            <input
              disabled={busy}
              value={host}
              onChange={(e) => {
                setHost(e.target.value);
                setPass('');
              }}
              placeholder="imap.example.com"
            />
          </label>
          <label>
            邮箱账号
            <input
              disabled={busy}
              value={user}
              onChange={(e) => {
                setUser(e.target.value);
                setPass('');
              }}
            />
          </label>
          <label>
            客户端授权码
            <input
              disabled={busy}
              type="password"
              autoComplete="off"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </label>
          <button
            className="btn"
            disabled={busy || !user || !host || !pass}
            onClick={() => load(0, true)}
          >
            连接并保存
          </button>
          {saved && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (confirm('移除本机邮箱配置和授权码？已入库附件保留。'))
                  void run(async () => {
                    await mail({ action: 'disconnect' });
                    setHost('');
                    setUser('');
                    setPass('');
                    connect(false);
                    setList(undefined);
                    read(undefined);
                    select('');
                    choose([]);
                  });
              }}
            >
              断开并移除配置
            </button>
          )}
        </section>
      ) : (
        <div className="dossier-grid">
          <section>
            <small>{list?.user || user}</small>
            <button disabled={busy} className="btn" onClick={() => (saved ? load() : setup(true))}>
              {saved ? '刷新收件箱' : '连接邮箱'}
            </button>
            {list && (
              <>
                <button disabled={busy || !list.page} onClick={() => load(list.page - 1)}>
                  上一页
                </button>
                <button disabled={busy || !list.more} onClick={() => load(list.page + 1)}>
                  下一页
                </button>
              </>
            )}
            {list?.messages.map((h) => (
              <button
                key={h.uid}
                disabled={busy}
                className="dossier-row"
                aria-pressed={msg?.uid === h.uid}
                onClick={() =>
                  void run(async () => {
                    const result = await mail<Message>({
                      action: 'read',
                      uid: h.uid,
                      session: list.session,
                    });
                    read({ ...result, uid: h.uid });
                    select('');
                    choose([]);
                  })
                }
              >
                <small>
                  {h.date.slice(0, 10)} · {h.from}
                </small>
                <strong>{h.subject}</strong>
              </button>
            ))}
            {list && !list.messages.length && <p>没有邮件</p>}
          </section>
          <section key={msg?.token}>
            {busy && <small>正在处理…</small>}
            {!msg ? (
              <p>刷新后选择一封邮件。选中正文后可交给助手，附件可以单独保存或分析。</p>
            ) : (
              <>
                <h2>{msg.subject}</h2>
                <small>
                  {msg.from}　{msg.date.slice(0, 10)}
                </small>
                {!!msg.attachments.length && (
                  <details open>
                    <summary>附件 · {msg.attachments.length}</summary>
                    {msg.attachments.map((f, i) => (
                      <label key={i}>
                        <input
                          type="checkbox"
                          disabled={busy || !f.ok}
                          checked={sel.includes(i)}
                          onChange={(e) =>
                            choose(e.target.checked ? [...sel, i] : sel.filter((v) => v !== i))
                          }
                        />
                        {f.name} · {Math.ceil(f.size / 1024)} KB {!f.ok && ' · 暂不支持'}
                      </label>
                    ))}
                    <button
                      className="btn"
                      disabled={busy || !sel.length}
                      onClick={() => archive(false)}
                    >
                      仅保存到本地
                    </button>
                    <button
                      className="btn"
                      disabled={busy || !sel.length || !ai.base}
                      onClick={() => archive(true)}
                    >
                      保存并 AI 分类
                    </button>
                    <small>
                      {ai.base
                        ? '分类会向 ' + ai.base + ' 的 ' + ai.model + ' 发送每份前 12000 字正文。'
                        : '分类需先配置 FAE 助手。'}
                    </small>
                  </details>
                )}
                {notice && <p role="status">{notice}</p>}
                <div className="mail-toolbar">
                  <button
                    className="btn"
                    disabled={busy || !msg.text}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => ask((selection || msg.text).slice(0, 12000))}
                  >
                    {selection ? '分析选中文字' : '分析邮件正文'}
                    {(selection || msg.text).length > 12000 ? '（前 12000 字）' : ''}
                  </button>
                  <small>在独立对话中核对后再发送</small>
                </div>
                <div
                  className="mail-body"
                  ref={body}
                  onMouseUp={selected}
                  onKeyUp={selected}
                  onContextMenu={(e) => {
                    const text = selected();
                    if (text && !busy) {
                      e.preventDefault();
                      ask(text.slice(0, 12000));
                    }
                  }}
                >
                  {msg.text || '无可读正文'}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </dialog>
  );
}
