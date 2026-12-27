/**
 * The Last Hand button ON the table for a phone or tablet (2026-12-27): touch
 * screens only had the row inside the Options menu (the desktop rail button is
 * hidden on `hover: none`). It sits beside the chat bubble in the logo row, so
 * it never covers a card, a seat or the action buttons, upright or sideways
 * (LastHandButton.css; the skin's `app-h-lh` flag makes the room for it).
 */
import './LastHandButton.css';

export default function LastHandButton({ onOpen }) {
  return (
    <button type="button" className="last-hand-btn" onClick={onOpen} aria-label="Last hand" title="Last hand">
      <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
        {/* two cards, and the arrow that turns back */}
        <rect x="4.2" y="10.2" width="11" height="15.6" rx="2" transform="rotate(-14 9.7 18)" fill="#dfe9f6" stroke="#0a1d36" strokeWidth="1" />
        <rect x="10.6" y="10.4" width="11.6" height="16.4" rx="2" transform="rotate(6 16.4 18.6)" fill="#ffffff" stroke="#0a1d36" strokeWidth="1" />
        <path d="M16.3 14.6c-1.9 2.2-3.6 3.6-3.6 5.4a1.9 1.9 0 0 0 3 1.5c-.1.9-.4 1.5-.9 2h3.2c-.5-.5-.8-1.1-.9-2a1.9 1.9 0 0 0 3-1.5c0-1.8-1.9-3.2-3.8-5.4z" fill="#14305a" />
        <path d="M27.6 14.8a8.6 8.6 0 0 0-13-8.6" fill="none" stroke="#ffd24a" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M17.9 2.3l-4.3 3.9 5.3 2.1z" fill="#ffd24a" />
      </svg>
    </button>
  );
}
