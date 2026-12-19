import { supabase } from './supabaseClient.js';

export async function loadRarities() {
  const values = new Map();
  let after;
  while (true) {
    let query = supabase.from('gx_rarities').select('entry_key,rarity').order('entry_key').limit(1000);
    if (after) query = query.gt('entry_key', after);
    const { data, error } = await query;
    if (error) throw error;
    if (!data.length) return values;
    for (const row of data) values.set(row.entry_key, row.rarity);
    after = data.at(-1).entry_key;
  }
}
