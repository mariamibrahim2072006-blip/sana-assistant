import { useState } from 'react';
import { strings, type Lang } from '../i18n';

export default function Composer(props: {
  lang: Lang;
  disabled: boolean;
  onSend: (text: string) => void;
}) {
  const t = strings[props.lang];
  const [text, setText] = useState('');

  function send() {
    const value = text.trim();
    if (!value || props.disabled) return;
    props.onSend(value);
    setText('');
  }

  return (
    <div className="composer">
      <textarea
        value={text}
        placeholder={t.placeholder}
        rows={1}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      />
      <button className="send" onClick={send} disabled={props.disabled || !text.trim()}>
        {t.send}
      </button>
    </div>
  );
}
