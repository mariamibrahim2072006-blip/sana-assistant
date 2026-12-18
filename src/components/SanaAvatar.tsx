// Sana's face. One small SVG whose parts move with the assistant's state:
//   idle     - gentle breathing, blinking eyes
//   thinking - a gold arc turns around the head
//   speaking - the mouth opens and closes
// Everything is CSS animation, so it stays light and is easy to restyle.
export type AvatarState = 'idle' | 'thinking' | 'speaking';

export default function SanaAvatar(props: { state: AvatarState; size?: number }) {
  const size = props.size ?? 36;

  return (
    <div className={`avatar ${props.state}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 48 48" role="img" aria-label="Sana">
        <defs>
          <linearGradient id="sana-face" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#22375c" />
            <stop offset="100%" stopColor="#16243c" />
          </linearGradient>
        </defs>

        {props.state === 'thinking' && (
          <circle className="orbit" cx="24" cy="24" r="22" fill="none" stroke="#c6a15b" strokeWidth="1.6" />
        )}

        <g className="head">
          <rect x="6" y="6" width="36" height="36" rx="14" fill="url(#sana-face)" />
          <rect x="6.8" y="6.8" width="34.4" height="34.4" rx="13.2" fill="none" stroke="#c6a15b" strokeWidth="0.9" opacity="0.55" />

          <g className="eyes" fill="#f6ecd8">
            <rect x="15.5" y="20" width="5" height="4.6" rx="2.3" />
            <rect x="27.5" y="20" width="5" height="4.6" rx="2.3" />
          </g>

          <rect className="mouth" x="19" y="30" width="10" height="2.6" rx="1.3" fill="#c6a15b" />
        </g>
      </svg>
    </div>
  );
}
