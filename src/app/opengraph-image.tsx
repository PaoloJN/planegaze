import { ImageResponse } from 'next/og';

export const alt = 'Planegaze — live 3D flight tracker';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#0a0a0a',
          color: '#ffffff',
          padding: 80,
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        <div style={{ fontSize: 28, opacity: 0.5 }}>planegaze.com</div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 32 }}>
          <svg
            width="160"
            height="160"
            viewBox="0 0 240 240"
            fill="#ffffff"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path d="M120 18 L146 108 L226 150 L226 174 L148 152 L141 200 L166 218 L166 232 L120 221 L74 232 L74 218 L99 200 L92 152 L14 174 L14 150 L94 108 Z" />
          </svg>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontSize: 128, fontWeight: 700, letterSpacing: -3, lineHeight: 1 }}>
              Planegaze
            </div>
            <div style={{ fontSize: 32, opacity: 0.7, marginTop: 12 }}>
              Every aircraft in the air, in real time.
            </div>
          </div>
        </div>

        <div style={{ fontSize: 22, opacity: 0.45 }}>
          ~10,000 aircraft · military and emergencies included · in your browser
        </div>
      </div>
    ),
    { ...size }
  );
}
