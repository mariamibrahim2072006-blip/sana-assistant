import { useEffect, useState } from 'react';
import { api, type Message, type Thread, type User } from './api';
import { strings, type Lang } from './i18n';
import AuthScreen from './components/AuthScreen';
import Sidebar from './components/Sidebar';
import MessageList from './components/MessageList';
import Composer from './components/Composer';
import Admin from './components/Admin';
import SanaAvatar from './components/SanaAvatar';

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('sana_lang');
    return saved === 'en' || saved === 'ar' ? saved : 'ar';
  });

  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [streamingId, setStreamingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [view, setView] = useState<'chat' | 'admin'>(
    window.location.hash === '#/admin' ? 'admin' : 'chat'
  );

  const t = strings[lang];

  function changeLang(next: Lang) {
    setLang(next);
    localStorage.setItem('sana_lang', next);
  }

  // Who is signed in?
  useEffect(() => {
    api
      .me()
      .then((result) => setUser(result.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);

  // Load the conversation list once we know the user, and open the newest one.
  useEffect(() => {
    if (!user) return;
    api
      .threads()
      .then((result) => {
        setThreads(result.threads);
        const first = result.threads[0];
        if (first) {
          setActiveId(first.id);
          api
            .messages(first.id)
            .then((loaded) => setMessages(loaded.messages))
            .catch(() => setMessages([]));
        }
      })
      .catch(() => setThreads([]));
  }, [user]);

  // Keep the URL and the view in sync for the owner dashboard.
  useEffect(() => {
    const onHash = () => setView(window.location.hash === '#/admin' ? 'admin' : 'chat');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  async function openThread(id: string) {
    setActiveId(id);
    setDrawer(false);
    setError('');
    try {
      const result = await api.messages(id);
      setMessages(result.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  }

  async function newThread() {
    setActiveId(null);
    setMessages([]);
    setDrawer(false);
    setError('');
  }

  async function removeThread(id: string) {
    await api.deleteThread(id).catch(() => null);
    setThreads((current) => current.filter((thread) => thread.id !== id));
    if (id === activeId) {
      setActiveId(null);
      setMessages([]);
    }
  }

  async function send(text: string) {
    setBusy(true);
    setError('');

    // Show the message right away; the server adds the real row.
    const optimistic: Message = {
      id: Date.now(),
      thread_id: activeId ?? '',
      role: 'user',
      content: text,
      tool_name: null,
      tool_input: null,
      tool_output: null,
      created_at: new Date().toISOString(),
    };
    setMessages((current) => [...current, optimistic]);

    try {
      const result = await api.chat({ threadId: activeId, text, language: lang });
      setActiveId(result.threadId);
      const [loaded, list] = await Promise.all([api.messages(result.threadId), api.threads()]);
      setMessages(loaded.messages);
      setThreads(list.threads);

      // Let the newest reply type itself out while the avatar speaks.
      const last = [...loaded.messages].reverse().find((message) => message.role === 'assistant');
      if (last) setStreamingId(last.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
      setMessages((current) => current.filter((message) => message.id !== optimistic.id));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api.logout().catch(() => null);
    setUser(null);
    setThreads([]);
    setMessages([]);
    setActiveId(null);
    window.location.hash = '';
  }

  if (!ready) {
    return <div className="boot">{t.loading}</div>;
  }

  if (!user) {
    return <AuthScreen lang={lang} onAuth={setUser} />;
  }

  const activeThread = threads.find((thread) => thread.id === activeId);

  return (
    <div className="shell" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className={`drawer-backdrop ${drawer ? 'show' : ''}`} onClick={() => setDrawer(false)} />

      <div className={`sidebar-wrap ${drawer ? 'open' : ''}`}>
        <Sidebar
          lang={lang}
          threads={threads}
          activeId={activeId}
          onSelect={openThread}
          onNew={newThread}
          onDelete={removeThread}
          onClose={() => setDrawer(false)}
          isOwner={user.is_owner}
          adminOpen={view === 'admin'}
          onAdmin={() => {
            setDrawer(false);
            window.location.hash = view === 'admin' ? '' : '#/admin';
            setView(view === 'admin' ? 'chat' : 'admin');
          }}
          onLogout={logout}
        />
      </div>

      <main className="main">
        <header className="topbar">
          <button className="ghost small menu" onClick={() => setDrawer(true)}>
            ☰
          </button>

          <SanaAvatar state={busy ? 'thinking' : streamingId ? 'speaking' : 'idle'} size={30} />

          <div className="topbar-title">
            {view === 'admin' ? t.admin : activeThread?.title ?? t.newChat}
          </div>

          <div className="topbar-actions">
            <div className="lang-switch">
              <button className={lang === 'ar' ? 'on' : ''} onClick={() => changeLang('ar')}>
                ع
              </button>
              <button className={lang === 'en' ? 'on' : ''} onClick={() => changeLang('en')}>
                EN
              </button>
            </div>

          </div>
        </header>

        {view === 'admin' ? (
          <Admin lang={lang} onBack={() => {
            window.location.hash = '';
            setView('chat');
          }} />
        ) : (
          <>
            <div className="conversation">
              <MessageList
                messages={messages}
                lang={lang}
                busy={busy}
                streamingId={streamingId}
                onStreamDone={() => setStreamingId(null)}
              />
            </div>

            {error && <div className="error bar">{error}</div>}

            <Composer lang={lang} disabled={busy} onSend={send} />
          </>
        )}
      </main>
    </div>
  );
}
