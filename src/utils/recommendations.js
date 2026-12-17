// Stable pour une même journée locale, indépendamment de l'ordre renvoyé par Supabase.
export function dailyRank(key, date = new Date()) {
  let hash = 2166136261;
  for (const c of date.toDateString() + ':' + key) {
    hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  return (hash ^ (hash >>> 13)) >>> 0;
}

export function recommend(entries, pool, { favorites, recent, paused }, includeFavorites = false) {
  const liked = new Set(favorites);
  const visits = new Set(paused ? [] : recent.slice(0, 20));
  const tags = new Map();
  const categories = new Map();
  function add(map, key, weight) {
    map.set(key, (map.get(key) || 0) + weight);
  }
  for (const entry of entries) {
    const weight = liked.has(entry.key) ? 4 : visits.has(entry.key) ? 1 : 0;
    if (!weight) continue;
    add(categories, entry.entity.key, weight);
    for (const tag of new Set(entry.item.tags)) add(tags, tag, weight);
  }
  return pool.filter(e => includeFavorites || !liked.has(e.key)).map(entry => {
    const matches = [...new Set(entry.item.tags)].filter(t => tags.has(t))
      .sort((a,b) => tags.get(b) - tags.get(a)).slice(0, 3);
    const category = categories.get(entry.entity.key) || 0;
    const score = category + matches.reduce((sum,t) => sum + tags.get(t) * 2, 0);
    return {entry, matches, score, seen: visits.has(entry.key), rank: dailyRank(entry.key)};
  }).sort((a,b) => a.seen - b.seen || b.score - a.score || a.rank - b.rank);
}
