import { useEffect, useRef, useState } from 'react';
import type { Message } from '../api';
import { strings, type Lang } from '../i18n';
import SanaAvatar from './SanaAvatar';

// One row of the conversation. There are three kinds:
// a message from the person, a tool call, and a reply from Sana.

function ToolRow({ message, lang }: { message: Message; lang: Lang }) {
  const [open, setOpen] = useState(false);
  const t = strings[lang];

  let pretty = message.tool_output ?? '';
  let downloadUrl: string | null = null;
  try {
    const parsed = JSON.parse(pretty);
    pretty = JSON.stringify(parsed, null, 2);
    if (parsed && typeof parsed.download_url === 'string') downloadUrl = parsed.download_url;
  } catch {
    // keep the raw text
  }

  return (
    <div className={`tool ${open ? 'open' : ''}`}>
      <button className="tool-head" onClick={() => setOpen(!open)}>
        <span className="tool-dot" />
        <span className="tool-name">{message.tool_name}</span>
        <span className="tool-hint">{t.usedTool}</span>
        <span className="tool-caret">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="tool-body">
          {message.tool_input && (
            <div className="tool-block">
              <div className="tool-label">input</div>
              <pre>{JSON.stringify(message.tool_input, null, 2)}</pre>
            </div>
          )}
          <div className="tool-block">
            <div className="tool-label">result</div>
            <pre>{pretty}</pre>
            {downloadUrl && (
              <a className="download" href={downloadUrl}>
                download file
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Reveals a reply letter by letter, so the avatar can "speak" while it appears.
function useTypewriter(text: string, active: boolean, onDone: () => void) {
  const [shown, setShown] = useState(active ? '' : text);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!active) {
      setShown(text);
      return;
    }

    let index = 0;
    const step = Math.max(2, Math.round(text.length / 120));
    const timer = window.setInterval(() => {
      index += step;
      setShown(text.slice(0, index));
      if (index >= text.length) {
        window.clearInterval(timer);
        done.current();
      }
    }, 24);

    return () => window.clearInterval(timer);
  }, [text, active]);

  return shown;
}

function AssistantBubble(props: {
  message: Message;
  lang: Lang;
  streaming: boolean;
  onStreamDone: () => void;
}) {
  const text = useTypewriter(props.message.content, props.streaming, props.onStreamDone);

  return (
    <div className="bubble-row theirs">
      <div className="bubble theirs">
        <div className="bubble-head">
          <SanaAvatar state={props.streaming ? 'speaking' : 'idle'} size={22} />
          <div className="who">سند</div>
        </div>
        <div className="text">{text}</div>
      </div>
    </div>
  );
}

export default function MessageList(props: {
  messages: Message[];
  lang: Lang;
  busy: boolean;
  streamingId: number | null;
  onStreamDone: () => void;
}) {
  const t = strings[props.lang];

  if (props.messages.length === 0 && !props.busy) {
    return (
      <div className="empty">
        <div className="hero-avatar">
          <SanaAvatar state="idle" size={84} />
        </div>
        <p>{t.empty}</p>
        <ul className="capabilities">
          <li>fetch_web_page</li>
          <li>save_memory</li>
          <li>search_memory</li>
          <li>create_reminder</li>
          <li>write_file</li>
        </ul>
      </div>
    );
  }

  return (
    <div className="messages">
      {props.messages.map((message) => {
        if (message.role === 'tool') {
          return <ToolRow key={message.id} message={message} lang={props.lang} />;
        }

        if (message.role === 'user') {
          return (
            <div key={message.id} className="bubble-row mine">
              <div className="bubble mine">
                <div className="text">{message.content}</div>
              </div>
            </div>
          );
        }

        return (
          <AssistantBubble
            key={message.id}
            message={message}
            lang={props.lang}
            streaming={message.id === props.streamingId}
            onStreamDone={props.onStreamDone}
          />
        );
      })}

      {props.busy && (
        <div className="bubble-row theirs">
          <div className="bubble theirs typing">
            <div className="bubble-head">
              <SanaAvatar state="thinking" size={22} />
              <div className="who">سند</div>
            </div>
            <div className="dots">
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
