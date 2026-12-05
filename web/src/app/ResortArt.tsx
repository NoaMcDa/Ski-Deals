/** A drawn mountain scene in the resort's colour, standing in for a photo. */
export function ResortArt({ color, name }: { color: string; name: string }) {
  return (
    <div className="photo" style={{ background: color }}>
      <svg viewBox="0 0 360 150" preserveAspectRatio="none" aria-hidden="true">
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
