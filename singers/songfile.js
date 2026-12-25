// Turns a MIDI file into a singing-toy song file (see songs.h in the sketch for the format).
// Parts: the first four tracks with notes are soprano, alto, tenor, bass. A single-track MIDI
// file is split by channel instead.
(function (root) {
  function readMidi(bytes) {
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let p = 0;
    const str = (n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); return s; };
    if (str(4) !== 'MThd') throw new Error('This is not a MIDI file.');
    const hlen = d.getUint32(4);
    const ntracks = d.getUint16(10), division = d.getUint16(12);
    if (division & 0x8000) throw new Error('This MIDI file uses a timing format the toys do not support.');
    p = 8 + hlen;
    const tracks = [], tempos = [];
    let title = '';
    for (let t = 0; t < ntracks && p < d.byteLength; t++) {
      if (str(4) !== 'MTrk') throw new Error('Damaged MIDI file.');
      const len = d.getUint32(p + 4);
      let q = p + 8;
      const end = q + len;
      let tick = 0, status = 0, name = '';
      const events = [];
      const vlq = () => { let v = 0, b; do { b = d.getUint8(q++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
      while (q < end) {
        tick += vlq();
        let b = d.getUint8(q);
        if (b & 0x80) { status = b; q++; }
        if (status === 0xff) {
          const type = d.getUint8(q++), l = vlq();
          if (type === 0x51) tempos.push({ tick, us: (d.getUint8(q) << 16) | (d.getUint8(q + 1) << 8) | d.getUint8(q + 2) });
          if (type === 0x03) { name = ''; for (let i = 0; i < l; i++) name += String.fromCharCode(d.getUint8(q + i)); }
          q += l;
          status = 0;
        } else if (status === 0xf0 || status === 0xf7) {
          q += vlq();
          status = 0;
        } else {
          const kind = status & 0xf0, ch = status & 0x0f;
          const a = d.getUint8(q++);
          const v = (kind === 0xc0 || kind === 0xd0) ? 0 : d.getUint8(q++);
          if (kind === 0x90 && v > 0) events.push({ tick, on: true, note: a, ch });
          else if (kind === 0x80 || kind === 0x90) events.push({ tick, on: false, note: a, ch });
        }
      }
      if (t === 0 && name) title = name;
      tracks.push(events);
      p = end;
    }
    tempos.sort((a, b) => a.tick - b.tick);
    if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, us: 500000 });
    const ms = (tick) => {  // ticks to milliseconds, following every tempo change
      let t = 0, last = 0, us = tempos[0].us;
      for (const c of tempos) {
        if (c.tick >= tick) break;
        t += (c.tick - last) * us / division;
        last = c.tick; us = c.us;
      }
      return Math.round((t + (tick - last) * us / division) / 1000);
    };
    return { tracks, ms, title };
  }

  function notesOf(events, ms) {
    const on = {}, out = [];
    for (const e of events) {
      if (e.on) on[e.note] = e.tick;
      else if (e.note in on) {
        const s = ms(on[e.note]), dur = ms(e.tick) - s;
        if (dur > 0) out.push([s, Math.min(dur, 65535), e.note]);
        delete on[e.note];
      }
    }
    return out.sort((a, b) => a[0] - b[0]);
  }

  // Returns { bytes, name, counts } or throws an Error with a message for the person.
  function midiToSong(bytes, name, tempo) {
    const m = readMidi(bytes);
    let groups = m.tracks.filter((ev) => ev.some((e) => e.on));
    if (groups.length === 1) {  // one track: split it by MIDI channel
      const byCh = {};
      for (const e of groups[0]) (byCh[e.ch] = byCh[e.ch] || []).push(e);
      groups = Object.keys(byCh).sort((a, b) => a - b).map((k) => byCh[k]).filter((ev) => ev.some((e) => e.on));
    }
    if (!groups.length) throw new Error('No notes found in this MIDI file.');
    const parts = [0, 1, 2, 3].map((i) => (groups[i] ? notesOf(groups[i], m.ms) : []));
    const total = parts.reduce((n, p) => n + p.length, 0);
    if (parts.some((p) => p.length > 65535)) throw new Error('This song is too long for the toys.');
    const size = 56 + total * 8;
    if (size > 65536) throw new Error('This song is too long for the toys (about 8000 notes at most).');
    const title = (name || m.title || 'New song').trim();
    const buf = new Uint8Array(size), d = new DataView(buf.buffer);
    buf.set([83, 78, 71, 49], 0);  // "SNG1"
    const nameBytes = new TextEncoder().encode(title).slice(0, 39);
    buf.set(nameBytes, 4);
    d.setFloat32(44, tempo || 1, true);
    parts.forEach((p, i) => d.setUint16(48 + 2 * i, p.length, true));
    let o = 56;
    for (const p of parts) for (const [s, dur, note] of p) {
      d.setUint32(o, s, true); d.setUint16(o + 4, dur, true); d.setUint8(o + 6, note); o += 8;
    }
    return { bytes: buf, name: new TextDecoder().decode(nameBytes), counts: parts.map((p) => p.length), title: m.title };
  }

  root.midiToSong = midiToSong;
})(typeof window !== 'undefined' ? window : globalThis);
