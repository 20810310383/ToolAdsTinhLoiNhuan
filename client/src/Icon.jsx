const PATHS = {
  logo: 'M4 19V11M10 19V5M16 19v-6M22 19H2M16 7l4-4',
  setup: 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4M16 4v4M8 10v4M14 16v4',
  report: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  advisor: 'M12 3a6 6 0 00-4 10.5V16h8v-2.5A6 6 0 0012 3zM9 20h6M10 22h4',
  trend: 'M3 17l5-6 4 3 8-9M16 5h4v4M3 21h18',
  grid: 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16M15 4v16',
  care: 'M3 12h4l3-8 4 16 3-8h4',
  pricesheet: 'M4 5h16v14H4zM4 10h16M9 10v9M14 14l2 2 3-4',
  accounts: 'M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 10h18',
  products: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01',
  campaigns: 'M3 10v4h4l8 5V5L7 10zM19 9a4 4 0 010 6',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 4a4 4 0 010 7M18 15a7 7 0 014 6',
  guide: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9a2.5 2.5 0 115 0c0 2-2.5 2-2.5 4M12 17h.01',
  key: 'M8 19a4 4 0 100-8 4 4 0 000 8zM11 12l9-9M16 7l3 3',
  exit: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
};

export default function Icon({ name }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
