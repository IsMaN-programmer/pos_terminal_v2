const drawings = {
  fiscal: <>
    <rect x="3" y="4" width="26" height="24" rx="4" />
    <rect x="11" y="11" width="10" height="10" rx="2" />
    <path d="M4 12h3m-3 8h3m18-8h3m-3 8h3M12 5v3m8-3v3m-8 16v3m8-3v3" />
  </>,
  report: <>
    <path d="M8 4h11l6 6v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
    <path d="M18 4v7h7M10 23h11m-10-3v-3m4 3v-6m4 6v-4" />
  </>,
  kitchen: <>
    <path d="M4 23h24M6 22a10 10 0 0 1 20 0M15 9h2m-1 0v3M6 27h20" />
    <path d="M10 19c.5-1 1.1-1.7 2-2.2" />
  </>,
} as const

export default function PosNavIcon({ name }: { name: keyof typeof drawings }) {
  return <svg className="pos-nav-glyph" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {drawings[name]}
  </svg>
}
