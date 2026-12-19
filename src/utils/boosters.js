export const ranks = ['Commune', 'Peu commune', 'Rare', 'Épique', 'Légendaire', 'Mythique'];

// Mirrors gx_artist_cards. Keep the original item for navigation to the artist.
// Library.entries() replaces the array whenever any source catalog changes.
const snapshots = new WeakMap();
export function cardEntries(entries) {
  if (!snapshots.has(entries)) {
    snapshots.set(entries, buildCards(entries).catch(error => {
      snapshots.delete(entries);
      throw error;
    }));
  }
  return snapshots.get(entries);
}

function buildCards(entries) {
  const encoder = new TextEncoder();
  const cards = entries.flatMap(entry => {
    if (entry.entity.key !== 'artists') return [entry];
    const urls = [...new Set((entry.item.images || []).filter(url =>
      typeof url === 'string' && url.trim() && !url.startsWith('data:image/svg+xml')))];
    return urls.map(async (url, index) => {
      const digest = await crypto.subtle.digest('SHA-256', encoder.encode(entry.key + '\n' + url));
      const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
      return {...entry, key:'artists:img:' + hash, artistKey:entry.key,
        series:entry.item.name, number:index+1, total:urls.length,
        original:entry.item, item:{...entry.item, images:[url]}};
    });
  });
  return Promise.all(cards);
}
