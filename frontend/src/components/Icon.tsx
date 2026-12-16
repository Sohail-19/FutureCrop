import type { ReactNode } from 'react'

const artwork = {
  dashboard: <><rect x="3.5" y="3.5" width="7" height="7" rx="1" /><rect x="13.5" y="3.5" width="7" height="7" rx="1" /><rect x="3.5" y="13.5" width="7" height="7" rx="1" /><rect x="13.5" y="13.5" width="7" height="7" rx="1" /></>,
  crop: <><path d="M12 21v-9m0 3c-4.5 0-8-3.5-8-8 4.5 0 8 3.5 8 8Zm0-2c0-5 3.5-8 8-8 0 4.5-3.5 8-8 8ZM8 21h8" /></>,
  weather: <><path d="M13.5 7a4 4 0 0 0-6.7 3M8 4l.5-1m5.5 2 1-1m1.5 4H18M4 7 3 6m15.5 13.5H7a4 4 0 1 1 .8-7.9 5.5 5.5 0 0 1 10.4.9 3.5 3.5 0 1 1 .3 7Z" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  pin: <><path d="M18 10c0 4-6 10-6 10S6 14 6 10a6 6 0 0 1 12 0Z" /><circle cx="12" cy="10" r="2" /></>,
  account: <><circle cx="12" cy="8" r="3.5" /><path d="M4.5 21v-2a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v2" /></>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" /></>,
  eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="2.5" /></>,
  eyeOff: <><path d="m3 3 18 18M8 7a10 10 0 0 1 4-1c6.5 0 10 6 10 6a14 14 0 0 1-3 3.5M6 8.8A15 15 0 0 0 2 12s3.5 6 10 6a9.9 9.9 0 0 0 4.1-.9" /></>,
  logout: <path d="M11 4H5v16h6m-1-8h11m-4-4 4 4-4 4" />,
  soil: <path d="m3 8 9-4 9 4-9 4-9-4Zm0 4 9 4 9-4m-18 4 9 4 9-4" />,
  area: <path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M8 16l8-8m-4 0h4v4" />,
  language: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c4 4.5 4 13.5 0 18-4-4.5-4-13.5 0-18Z" /></>,
  wind: <path d="M3 8h12a2.5 2.5 0 1 0-2.5-2.5M3 12h16a2 2 0 1 1-2 2M3 16h9a2 2 0 1 1-2 2" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
  moon: <path d="M20.6 15.6A9 9 0 0 1 8.4 3.4 9 9 0 1 0 20.6 15.6Z" />,
  cloud: <path d="M6 18h12a4 4 0 1 0-.8-7.9A5.5 5.5 0 0 0 6.6 9.5 4.3 4.3 0 1 0 6 18Z" />,
  rain: <path d="M7 15a3.5 3.5 0 1 1 .5-7 4.8 4.8 0 0 1 9.1.4A3.4 3.4 0 1 1 18 15H7Zm1 3-1 3m5-3-1 3m5-3-1 3" />,
  fog: <path d="M6 12a3 3 0 1 1 1-5.8 4.5 4.5 0 0 1 8.5.9 2.6 2.6 0 1 1 1.4 4.9H6Zm-2 4h16m-13 4h10" />,
  snow: <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9 4.5l3 3 3-3M9 19.5l3-3 3 3" />,
  thunder: <path d="M8 15H6a3.5 3.5 0 1 1 .8-6.9 5 5 0 0 1 9.5.1 3.4 3.4 0 1 1 1 6.8H16m-3-2-3 5h3l-2 4" />,
  market: <><path d="M4 4v16h16M8 15l4-4 3 2 5-6m-5 0h5v5" /></>,
  schemes: <><path d="m3 8 9-5 9 5v2H3V8Zm2 12h14M7 10v7m5-7v7m5-7v7M4 17h16v3H4z" /></>,
  assistant: <><path d="M12.5 5H6a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h1v3l4-3h4a3 3 0 0 0 3-3v-2m0-10 1.2 3.8L23 8l-3.8 1.2L18 13l-1.2-3.8L13 8l3.8-1.2L18 3ZM7 13h5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 5 5" /></>,
  moreVertical: <><circle cx="12" cy="5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="19" r="1" /></>,
  microphone: <><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 10v1.5a7 7 0 0 0 14 0V10m-7 8.5v3m-3 0h6" /></>,
  speaker: <path d="M11 5 6 9H3v6h3l5 4V5Zm4 4a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12" />,
  pause: <path d="M9 5v14m6-14v14" />,
  play: <path d="m8 5 11 7-11 7V5Z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  send: <path d="m3 3 18 9-18 9 4-9-4-9Zm4 9h14" />,
  forward: <path d="M5 12h14m-6-6 6 6-6 6" />,
  down: <path d="M12 5v14m-6-6 6 6 6-6" />,
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></>,
  success: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>,
  warning: <path d="M12 3 2.5 20h19L12 3Zm0 7v4m0 3h.01" />,
  error: <><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6m0-6-6 6" /></>,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof artwork

export function Icon({ name, className = 'size-5' }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" className={`shrink-0 ${className}`} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {artwork[name]}
    </svg>
  )
}
