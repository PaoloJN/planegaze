import { ImageResponse } from 'next/og';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default async function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#0a0a0a',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg
          width="120"
          height="120"
          viewBox="0 0 240 240"
          fill="#ffffff"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M120 18 L146 108 L226 150 L226 174 L148 152 L141 200 L166 218 L166 232 L120 221 L74 232 L74 218 L99 200 L92 152 L14 174 L14 150 L94 108 Z" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
