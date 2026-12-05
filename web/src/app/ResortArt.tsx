/** A drawn mountain scene in the resort's colour, standing in for a photo. */
export function ResortArt({ color, name }: { color: string; name: string }) {
  return (
    <div className="photo" style={{ background: color }}>
      <svg viewBox="0 0 360 150" preserveAspectRatio="none" aria-hidden="true">
        <circle cx="292" cy="38" r="17" fill="#FFE3C2" opacity=".9" />
        <path d="M0 150 L0 90 L70 30 L120 75 L185 10 L250 80 L300 45 L360 95 L360 150 Z" fill="#D9E3EC" />
        <path d="M70 30 L88 46 L78 50 L64 40 Z M185 10 L205 32 L190 36 L172 26 Z" fill="#FFFFFF" />
        <path d="M0 150 L0 115 L90 70 L160 110 L230 60 L300 105 L360 85 L360 150 Z" fill="#FFFFFF" />
      </svg>
      <span className="label-on">{name}</span>
    </div>
  );
}

export function Check({ size = 16, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

export function Cross({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** Line icons, drawn on a 24 by 24 grid. */
const ICONS = {
  mountain: <><path d="M3 20l6-11 4 6 3-4 5 9z" /><path d="M8 11l1.5 2 1.5-1.5" /></>,
  plane: <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />,
  bed: <><path d="M2 4v16" /><path d="M2 8h18a2 2 0 0 1 2 2v10" /><path d="M2 17h20" /><path d="M6 8v9" /></>,
  bus: <><path d="M8 6v6" /><path d="M15 6v6" /><path d="M2 12h19.6" /><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3" /><circle cx="7" cy="18" r="2" /><path d="M9 18h5" /><circle cx="16" cy="18" r="2" /></>,
  ticket: <><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" /><path d="M13 5v2" /><path d="M13 17v2" /><path d="M13 11v2" /></>,
  skis: <><path d="M4 21 15 3" /><path d="M9 21 20 3" /><path d="M3.5 15.5l4 2" /><path d="M8.5 15.5l4 2" /></>,
  food: <><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" /><path d="M7 2v20" /><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" /></>,
  lift: <><path d="M2 5.5 22 2.5" /><path d="M12 4v4" /><path d="M7.5 8h9A2.5 2.5 0 0 1 19 10.5V17a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-6.5A2.5 2.5 0 0 1 7.5 8Z" /><path d="M5 13.5h14" /><path d="M12 8v5.5" /></>,
  out: <><path d="M7 17 17 7" /><path d="M8 7h9v9" /></>,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}
