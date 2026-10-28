/* Moved from gebeya/src/lib/utils.ts; imports adapted to AppCore. Scoring rules are evaluated by
   the backend only (loans/domain/scoring-rules.ts; the Scoring Engine previews through it). */

// One class-name merger for the whole UI (AppCore's).
export { cn } from '@/shared/lib/cn';

// Helper to convert strings to camelCase
export const toCamelCase = (str: string) => {
  if (!str) return '';
  // This regex handles various separators (space, underscore, hyphen) and capitalizes the next letter.
  return str
    .replace(/[^a-zA-Z0-9]+(.)?/g, (match, chr) => (chr ? chr.toUpperCase() : ''))
    .replace(/^./, (match) => match.toLowerCase());
};
