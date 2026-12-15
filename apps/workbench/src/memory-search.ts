// Keep numbers with their units: 450 V and 450WV match, 400V does not.
function terms(text: string) {
  const words =
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/μ/g, 'u')
      .replace(
        /(\d)\s*(wv|v|uf|mf|mm|khz|hz|ma|a|h)(?![a-z])/g,
        (_, digit, unit) => digit + (unit === 'wv' ? 'v' : unit),
      )
      .match(/\d+(?:\.\d+)?[a-z]*|[a-z]+[\w-]*|[\p{Script=Han}]+/gu) ?? [];
  const result = new Set<string>();
  for (const word of words) {
    if (!/\p{Script=Han}/u.test(word)) {
      result.add(word);
      continue;
    }
    for (let i = 1; i < word.length; i++) result.add(word.slice(i - 1, i + 1));
  }
  return result;
}
export function memoryIndex<T extends { body: string }>(items: T[]) {
  const index = items.map((item) => ({ item, tokens: terms(item.body) }));
  return (query: string) => {
    const wanted = [...terms(query)].slice(0, 120);
    const specs = wanted.filter((t) => /^\d+(?:\.\d+)?(?:v|uf|mf|mm)$/.test(t));
    return index
      .map(({ item, tokens }) => {
        if (specs.some((t) => !tokens.has(t))) return { item, score: 0 };
        const score = wanted.reduce((n, t) => n + (tokens.has(t) ? (/^\d/.test(t) ? 4 : 1) : 0), 0);
        return { item, score };
      })
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((row) => row.item);
  };
}
