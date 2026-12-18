import { useEffect, useState } from 'react';
import { api, type AdminOverview, type AdminUserDetail } from '../api';
import { strings, type Lang } from '../i18n';

// Owner-only page: who signed up, when they were last active, and what they
// talked about. The server refuses this data to anyone who is not the owner.
export default function Admin(props: { lang: Lang; onBack: () => void }) {
  const t = strings[props.lang];
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .adminOverview()
      .then(setOverview)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed'));
  }, []);

  function when(value: string | null) {
    if (!value) return '—';
    return new Date(value).toLocaleString(props.lang === 'ar' ? 'ar-EG' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }

  if (error) return <div className="panel error">{error}</div>;
  if (!overview) return <div className="panel">{t.loading}</div>;

  if (detail) {
    return (
      <div className="panel admin">
        <button className="link" onClick={() => setDetail(null)}>
          ← {t.users}
        </button>

        <h2>{detail.user?.email}</h2>
        <p className="meta">
          {t.joined}: {when(detail.user?.created_at ?? null)} · {t.lastSeen}:{' '}
          {when(detail.user?.last_seen_at ?? null)}
        </p>

        <h3>{t.facts}</h3>
        {detail.memories.length === 0 && <p className="meta">—</p>}
        <ul className="fact-list">
          {detail.memories.map((memory) => (
            <li key={memory.id}>
              <span>{memory.fact}</span>
              <span className="meta">{when(memory.created_at)}</span>
            </li>
          ))}
        </ul>

        <h3>{t.conversations}</h3>
        {detail.threads.map((thread) => (
          <div key={thread.id} className="detail-thread">
            <div className="detail-thread-head">
              <strong>{thread.title}</strong>
              <span className="meta">
                {thread.message_count} {t.messages}
              </span>
            </div>
          </div>
        ))}

        <h3>{t.messages}</h3>
        <div className="detail-messages">
          {detail.messages.map((message) => (
            <div key={message.id} className={`detail-msg ${message.role}`}>
              <span className="role">{message.role}</span>
              <span className="detail-text">
                {message.role === 'tool'
                  ? `${message.tool_name}: ${(message.tool_output ?? '').slice(0, 160)}`
                  : message.content.slice(0, 400)}
              </span>
              <span className="meta">{when(message.created_at)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="panel admin">
      <button className="link" onClick={props.onBack}>
        ← {t.backToChat}
      </button>

      <h2>{t.admin}</h2>

      <div className="stat-row">
        <div className="stat">
          <div className="stat-number">{overview.totals.users}</div>
          <div className="stat-label">{t.users}</div>
        </div>
        <div className="stat">
          <div className="stat-number">{overview.totals.threads}</div>
          <div className="stat-label">{t.conversations}</div>
        </div>
        <div className="stat">
          <div className="stat-number">{overview.totals.messages}</div>
          <div className="stat-label">{t.messages}</div>
        </div>
        <div className="stat">
          <div className="stat-number">{overview.totals.memories}</div>
          <div className="stat-label">{t.facts}</div>
        </div>
      </div>

      <div className="table">
        <div className="table-head">
          <span>{t.email}</span>
          <span>{t.joined}</span>
          <span>{t.lastSeen}</span>
          <span>{t.messages}</span>
          <span>{t.facts}</span>
          <span />
        </div>
        {overview.users.map((row) => (
          <div className="table-row" key={row.id}>
            <span>
              {row.email}
              {row.is_owner && <em className="owner">owner</em>}
            </span>
            <span className="meta">{when(row.created_at)}</span>
            <span className="meta">{when(row.last_seen_at)}</span>
            <span>{row.messages}</span>
            <span>{row.memories}</span>
            <button
              className="ghost small"
              onClick={() =>
                api
                  .adminUser(row.id)
                  .then(setDetail)
                  .catch((err) => setError(err instanceof Error ? err.message : 'Failed'))
              }
            >
              {t.open}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
