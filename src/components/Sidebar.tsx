import type { Thread } from '../api';
import { strings, type Lang } from '../i18n';

export default function Sidebar(props: {
  lang: Lang;
  threads: Thread[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  isOwner: boolean;
  adminOpen: boolean;
  onAdmin: () => void;
  onLogout: () => void;
}) {
  const t = strings[props.lang];

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="logo">سند</div>
        <button className="ghost small" onClick={props.onClose} aria-label="close">
          ✕
        </button>
      </div>

      <button className="primary new" onClick={props.onNew}>
        + {t.newChat}
      </button>

      <div className="thread-list">
        {props.threads.length === 0 && <div className="thread-empty">{t.noThreads}</div>}
        {props.threads.map((thread) => (
          <div
            key={thread.id}
            className={`thread ${thread.id === props.activeId ? 'active' : ''}`}
            onClick={() => props.onSelect(thread.id)}
          >
            <span className="thread-title">{thread.title}</span>
            <button
              className="thread-delete"
              title={t.delete}
              onClick={(event) => {
                event.stopPropagation();
                props.onDelete(thread.id);
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <div className="sidebar-foot">
        {props.isOwner && (
          <button className={`ghost ${props.adminOpen ? 'on' : ''}`} onClick={props.onAdmin}>
            {t.admin}
          </button>
        )}
        <button className="ghost" onClick={props.onLogout}>
          {t.logout}
        </button>
      </div>
    </aside>
  );
}
