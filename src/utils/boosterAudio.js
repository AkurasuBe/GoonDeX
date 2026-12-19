export function boosterAudio(button) {
  let context, output, noise;
  let enabled = true;
  try { enabled = localStorage.getItem('gx-pack-muted') !== '1'; } catch {}
  function update() {
    button.textContent = enabled ? 'Son activé' : 'Son coupé';
    button.setAttribute('aria-pressed', String(enabled));
    if (output) output.gain.value = enabled ? 0.18 : 0;
  }
  function unlock() {
    if (!enabled || !window.AudioContext) return;
    try {
      if (!context) {
        context = new AudioContext();
        output = context.createGain();
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 6;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.15;
        output.connect(compressor).connect(context.destination);
        noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2-1;
        update();
      }
      context.resume().catch(() => {});
    } catch { enabled = false; update(); }
  }
  // Filtered paper and air sounds, with a controllable peak during the flip.
  function sweep(from, to, delay, duration, peak, volume) {
    if (!enabled || !output || !noise) return;
    const t = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(from,t);
    filter.frequency.exponentialRampToValueAtTime(to,t+duration);
    const env = context.createGain();
    env.gain.setValueAtTime(0,t);
    env.gain.linearRampToValueAtTime(volume,t+peak);
    env.gain.exponentialRampToValueAtTime(0.0001,t+duration);
    source.connect(filter).connect(env).connect(output);
    source.start(t);
    source.stop(t+duration);
  }
  button.onclick = () => {
    enabled = !enabled;
    unlock();
    update();
    try { localStorage.setItem('gx-pack-muted', enabled ? '0' : '1'); } catch {}
  };
  update();
  function tone(start, end, delay, duration, volume, type = 'sine') {
    if (!enabled || !output) return;
    const t = context.currentTime + delay;
    const osc = context.createOscillator();
    const env = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(start,t);
    osc.frequency.exponentialRampToValueAtTime(end,t+duration);
    env.gain.setValueAtTime(0,t);
    env.gain.linearRampToValueAtTime(volume,t+0.024);
    env.gain.exponentialRampToValueAtTime(0.0001,t+duration);
    osc.connect(env).connect(output);
    osc.start(t);
    osc.stop(t+duration);
  }
  // Cristal : cloche de verre, harmonique et écho.
  const root = 440, gap = 0.115, tail = 1.25, bass = 165, air = 4600, level = 0.5;
  const steps = [0,7,12,9,16,19];
  function note(hz, t, length, gain) {
    tone(hz*.994,hz,t,length,gain);
    tone(hz*2.003,hz*2,t,length*.42,gain*.11);
    tone(hz,hz*1.003,t+.23,length*.8,gain*.18);
  }
  return {
    unlock,
    stop() {
      context?.close().catch(() => {});
      context = output = noise = null;
    },
    tear() {
      sweep(air*.35,air,.27,.39,.27,.51);
      note(root/2,.27,.4,level*.8);
      sweep(air,220,.61,.41,.015,.85);
      tone(bass*2.7,bass*.62,.61,.55,.74);
      note(root,.66,Math.min(tail,.7),level);
      note(root*1.5,.66+gap,Math.min(tail,.65),level*.65);
    },
    slide() {
      sweep(air*.54,310,0,.18,.025,.75);
      tone(bass*2,bass,0,.11,.38);
    },
    tease(rank) {
      sweep(170,air,0,.92,.6,.36);
      note(root/2,.04,.68,level);
      note(root*.75,.47,.77,level*.83);
      if (rank===5) note(root*1.5,.82,.95,level*.78);
    },
    flip() {
      sweep(air,620,0,.18,.025,.5);
      note(root*1.5,0,.19,level*.5);
    },
    reveal(rank) {
      const count = Math.min(steps.length,2+rank);
      const base = root * 2 ** (rank/24);
      if (rank>=3) tone(base/2,base/2,0,.68,.38);
      steps.slice(0,count).forEach((step,i) => {
        note(base*2**(step/12),i*gap,tail*(.75+rank*.07),level*(1-.055*i));
      });
      if (rank===5) {
        note(base*2,count*gap+.06,tail*1.3,level);
        sweep(air,1000,count*gap,.52,.025,.42);
      }
    }
  };
}
