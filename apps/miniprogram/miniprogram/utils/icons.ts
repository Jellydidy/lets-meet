function svgUri(inner: string, stroke = '#111827', fill = 'none'): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ` +
    `fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    `${inner}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const ICONS = {
  chevronDown: svgUri('<path d="m6 9 6 6 6-6"/>', '#71717A'),
  chevronUp: svgUri('<path d="m18 15-6-6-6 6"/>', '#71717A'),
  chevronLeft: svgUri('<path d="m15 18-6-6 6-6"/>', '#111827'),
  chevronRight: svgUri('<path d="m9 18 6-6-6-6"/>', '#9CA3AF'),
  arrowRightWhite: svgUri('<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>', '#FFFFFF'),
  arrowUpRight: svgUri('<path d="M7 17 17 7"/><path d="M7 7h10v10"/>', '#111827'),
  locate: svgUri(
    '<circle cx="12" cy="12" r="7"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/>',
    '#111827',
  ),
  plus: svgUri('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', '#111827'),
  plusMuted: svgUri('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', '#71717A'),
  poster: svgUri(
    '<rect width="18" height="18" x="3" y="3" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    '#111827',
  ),
  search: svgUri('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', '#9CA3AF'),
  close: svgUri('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', '#71717A'),
  pinEmerald: svgUri(
    '<path d="M20 10c0 5.5-8 12-8 12s-8-6.5-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    '#059669',
  ),
  pinDark: svgUri(
    '<path d="M20 10c0 5.5-8 12-8 12s-8-6.5-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    '#111827',
  ),
  subway: svgUri(
    '<rect width="16" height="16" x="4" y="3" rx="4"/><path d="M4 11h16"/><path d="M12 3v8"/><circle cx="8" cy="15" r="1"/><circle cx="16" cy="15" r="1"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>',
    '#111827',
  ),
  subwayWhite: svgUri(
    '<rect width="16" height="16" x="4" y="3" rx="4"/><path d="M4 11h16"/><path d="M12 3v8"/><circle cx="8" cy="15" r="1"/><circle cx="16" cy="15" r="1"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>',
    '#FFFFFF',
  ),
  car: svgUri(
    '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2-4H8L6 10l-2.5 1.1C2.7 11.3 2 12.1 2 13v3c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    '#111827',
  ),
  carWhite: svgUri(
    '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2-4H8L6 10l-2.5 1.1C2.7 11.3 2 12.1 2 13v3c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    '#FFFFFF',
  ),
  bike: svgUri(
    '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
    '#111827',
  ),
  bikeWhite: svgUri(
    '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
    '#FFFFFF',
  ),
  heartOutline: svgUri(
    '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    '#111827',
  ),
  heartWhiteFilled: svgUri(
    '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    '#FFFFFF',
    '#FFFFFF',
  ),
  heartEmeraldFilled: svgUri(
    '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    '#059669',
    '#059669',
  ),
  copy: svgUri(
    '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    '#71717A',
  ),
  refresh: svgUri(
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    '#111827',
  ),
  trash: svgUri(
    '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    '#DC2626',
  ),
  checkEmerald: svgUri('<path d="M20 6 9 17l-5-5"/>', '#059669'),
  info: svgUri('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>', '#71717A'),
};
