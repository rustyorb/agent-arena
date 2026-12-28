// Models rate a name they know differently from a stranger, so whoever scores
// or labels a chat sees stand-ins for the names.
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const swapper = (pairs: Array<[from: string, to: string]>) => {
  const known = new Map(pairs.filter(([from]) => from.trim()));
  if (!known.size) return (text: string) => text;
  // Longest first, so Ann doesn't get to eat half of Ann Lee
  const names = [...known.keys()].sort((a, b) => b.length - a.length).map(escape).join("|");
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])(${names})(?![\\p{L}\\p{N}])`, "gu");
  return (text: string) => text.replace(whole, (name) => known.get(name)!);
};

export const blind = (aliases: Array<[name: string, alias: string]>) => ({
  hide: swapper(aliases),
  reveal: swapper(aliases.map(([name, alias]) => [alias, name])),
});
