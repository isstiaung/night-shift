/** The file name of a recorded radio line: a hash of who says it and what they say. */
export function voiceKey(label: string, text: string): string {
  const s = `${label}|${text}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}
