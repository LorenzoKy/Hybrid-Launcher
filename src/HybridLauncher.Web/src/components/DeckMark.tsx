// A small Steam Deck status mark (3.0.0-rc.9): the handheld drawn as a rounded body with its screen, coloured by the
// rating through the .deck-pill classes (verified, playable, unsupported, unknown). Drawn here, not Valve's own badge.
import "./runcheck.css";

export function DeckMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <rect x="1.5" y="6.5" width="21" height="11" rx="4" />
      <rect x="7" y="9" width="10" height="6" rx="1" />
      <path d="M4.2 11.2h1.2M4.8 10.6v1.2" />
      <circle cx="19.4" cy="11" r=".5" fill="currentColor" />
      <circle cx="19.4" cy="13.4" r=".5" fill="currentColor" />
    </svg>
  );
}
