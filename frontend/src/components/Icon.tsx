import type { ReactNode } from 'react'

const artwork = {
  dashboard: <><rect x="3.5" y="3.5" width="7" height="7" rx="1" /><rect x="13.5" y="3.5" width="7" height="7" rx="1" /><rect x="3.5" y="13.5" width="7" height="7" rx="1" /><rect x="13.5" y="13.5" width="7" height="7" rx="1" /></>,
  crop: <><path d="M12 21v-9m0 3c-4.5 0-8-3.5-8-8 4.5 0 8 3.5 8 8Zm0-2c0-5 3.5-8 8-8 0 4.5-3.5 8-8 8ZM8 21h8" /></>,
  weather: <><path d="M13.5 7a4 4 0 0 0-6.7 3M8 4l.5-1m5.5 2 1-1m1.5 4H18M4 7 3 6m15.5 13.5H7a4 4 0 1 1 .8-7.9 5.5 5.5 0 0 1 10.4.9 3.5 3.5 0 1 1 .3 7Z" /></>,
  market: <><path d="M4 4v16h16M8 15l4-4 3 2 5-6m-5 0h5v5" /></>,
  schemes: <><path d="m3 8 9-5 9 5v2H3V8Zm2 12h14M7 10v7m5-7v7m5-7v7M4 17h16v3H4z" /></>,
  assistant: <><path d="M12.5 5H6a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h1v3l4-3h4a3 3 0 0 0 3-3v-2m0-10 1.2 3.8L23 8l-3.8 1.2L18 13l-1.2-3.8L13 8l3.8-1.2L18 3ZM7 13h5" /></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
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
