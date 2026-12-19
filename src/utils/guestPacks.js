// Guest draws stay on this browser and never grant cards to a signed-in account.
const storageKey = 'gx.guestPacks.v1';
export const weights = [45,28,16,8,2.5,0.5];
const refill = 480000;
let memory;

export function guestState() {
  let saved = memory;
  if (!saved) {
    try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch { /* Storage disabled */ }
  }
  const now = Date.now();
  const fullAt = saved?.fullAt ?? (saved?.recent || []).filter(t=>t>now-3600000)
    .reduce((end,t)=>Math.max(end,t)+refill,0);
  const used = Math.max(0,Math.ceil((fullAt-now)/refill));
  return {
    fullAt, remaining:Math.max(0,10-used), refill:refill/1000,
    wait:used ? Math.ceil((fullAt-now-(used-1)*refill)/1000) : 0,
    album:saved?.album || [], pity:saved?.pity || [0,0], temporary:!!memory
  };
}

function drawOne(state, catalog, ranks) {
    const pool = weights.map(()=>[]);
    for (const [key,rank] of ranks) if (catalog.has(key) && pool[rank]) pool[rank].push(key);
    const cards = [];
    while (cards.length < 5) {
      const available = weights.map((w,i)=>pool[i].length ? w : 0);
      const total = available.reduce((a,b)=>a+b,0);
      if (!total) break;
      let roll = Math.random()*total;
      const rank = state.pity[1]>=149 && available[5] ? 5 :
        state.pity[0]>=49 && available[4] ? 4 : available.findIndex(w=>(roll-=w)<0);
      const choices = pool[rank];
      const [key] = choices.splice(Math.floor(Math.random()*choices.length),1);
      const card = { key,rank,holo:Math.random()<0.08 };
      cards.push(card);
      if (rank>=4) state.pity[rank-4] = 0;
      const index = state.album.findIndex(c=>c.key===key && c.rank===rank && c.holo===card.holo);
      const copies = index<0 ? 1 : state.album.splice(index,1)[0].copies+1;
      state.album.unshift({...card,copies});
    }
    if (cards.length) {
      const pity = [49,149].map((limit,i)=>cards.some(c=>c.rank===i+4) ? 0 : Math.min(limit,state.pity[i]+1));
      state.pity = pity;
      state.fullAt = Math.max(state.fullAt,Date.now()) + refill;
    }
    return cards;
}

export function guestDraw(catalog, ranks, quantity = 1) {
  function draw() {
    const state = guestState();
    if (![1,5,10].includes(quantity) || state.remaining < quantity) return state;
    const cards = [];
    for (let i=0;i<quantity;i++) cards.push(...drawOne(state,catalog,ranks));
    if (cards.length) {
      const {fullAt,album,pity} = state;
      const saved = {fullAt,album,pity};
      try { localStorage.setItem(storageKey,JSON.stringify(saved)); memory = null; }
      catch { memory = saved; }
    }
    return {...guestState(),cards};
  }
  return globalThis.navigator?.locks ? navigator.locks.request(storageKey,draw) : draw();
}
