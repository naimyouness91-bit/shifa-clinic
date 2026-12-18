// Tiny class-name combiner (no extra dependency needed).
export function cn(...parts) {
  return parts.filter(Boolean).join(' ');
}
