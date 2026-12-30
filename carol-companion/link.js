// Talks to a singing toy over Bluetooth (Web Bluetooth: Chrome on Android, ChromeOS, Windows, Mac).
(function () {
  const SERVICE = '5a1e0001-6b8f-4c3e-9d2a-51c0a7f3e001';
  const COMMAND = '5a1e0002-6b8f-4c3e-9d2a-51c0a7f3e001';
  const REPLY = '5a1e0003-6b8f-4c3e-9d2a-51c0a7f3e001';
  const DATA = '5a1e0004-6b8f-4c3e-9d2a-51c0a7f3e001';
  const enc = new TextEncoder(), dec = new TextDecoder();
  let device, cmdChar, dataChar, buffer = '', waiting = [], chain = Promise.resolve();

  function onReply(e) {
    buffer += dec.decode(e.target.value);
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      const w = waiting.shift();
      if (w) { try { w.resolve(JSON.parse(line)); } catch (err) { w.reject(new Error('Garbled reply from the toy.')); } }
    }
  }

  // Send one command and wait for its reply line. Commands go one at a time.
  function request(text, timeoutMs = 5000) {
    const run = () => new Promise((resolve, reject) => {
      if (!cmdChar) return reject(new Error('Not connected.'));
      buffer = '';  // whatever is left of an earlier reply is of no use now
      const w = { resolve, reject };
      waiting.push(w);
      const timer = setTimeout(() => {
        const k = waiting.indexOf(w);
        if (k >= 0) waiting.splice(k, 1);
        reject(new Error('The toy did not answer.'));
      }, timeoutMs);
      w.resolve = (v) => { clearTimeout(timer); resolve(v); };
      w.reject = (e) => { clearTimeout(timer); reject(e); };
      cmdChar.writeValueWithResponse(enc.encode(text)).catch(w.reject);
    });
    const p = chain.then(run, run);
    chain = p.catch(() => {});
    return p;
  }

  async function check(text, timeoutMs) {
    const r = await request(text, timeoutMs);
    if (r && r.ok === false) throw new Error(r.error || 'The toy said no.');
    return r;
  }

  async function sendData(bytes, onProgress) {
    const piece = 500;
    for (let off = 0; off < bytes.length; off += piece) {
      await dataChar.writeValueWithResponse(bytes.slice(off, off + piece));
      if (onProgress) onProgress(Math.min(1, (off + piece) / bytes.length));
    }
  }

  // Larger files: a few pieces without waiting, then one that waits, so the toy can keep up.
  async function sendFast(bytes, onProgress, still) {
    const piece = 480;
    for (let off = 0, k = 1; off < bytes.length; off += piece, k++) {
      const d = bytes.slice(off, off + piece);
      if (k % 4 && dataChar.writeValueWithoutResponse) await dataChar.writeValueWithoutResponse(d);
      else {
        await dataChar.writeValueWithResponse(d);
        if (!still()) throw new Error('Cancelled.');
        if (onProgress) onProgress(Math.min(1, (off + piece) / bytes.length));
      }
    }
  }

  window.link = {
    async connect(onDisconnect) {
      if (!navigator.bluetooth) throw new Error('This browser cannot use Bluetooth. Open this page in Chrome on Android or a Chromebook.');
      device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
      device.addEventListener('gattserverdisconnected', () => { cmdChar = null; buffer = ''; waiting.forEach((w) => w.reject(new Error('Disconnected.'))); waiting = []; onDisconnect && onDisconnect(); });
      const server = await device.gatt.connect();
      const svc = await server.getPrimaryService(SERVICE);
      cmdChar = await svc.getCharacteristic(COMMAND);
      dataChar = await svc.getCharacteristic(DATA);
      const rep = await svc.getCharacteristic(REPLY);
      rep.addEventListener('characteristicvaluechanged', onReply);
      await rep.startNotifications();
      buffer = '';
    },
    close() { if (device && device.gatt.connected) device.gatt.disconnect(); },
    name() { return device ? device.name : ''; },
    async status() {
      const old = () => new Error('The toy’s answer was garbled. Its code is probably older than version 3.2.');
      let s;
      try { s = await request('status'); } catch (e) { throw /Garbled/.test(e.message) ? old() : e; }
      if (!s || !s.songs || !s.toys) throw old();
      return s;
    },
    cmd(name, a) {
      const map = {
        play: () => 'play ' + a.id, stop: () => 'stop', select: () => 'select ' + a.id, delete: () => 'delete ' + a.id,
        share: () => 'share', volume: () => 'volume ' + a.volume, tempo: () => 'tempo ' + a.id + ' ' + a.tempo, part: () => 'part ' + a.part,
        mask: () => 'mask ' + a.mask, cast: () => ['cast', a.id, a.tempo, a.mask, a.semis, ...a.voices].join(' '),
      };
      return check(map[name]());
    },
    async uploadSong(bytes) {
      await check('song ' + bytes.length);
      await sendData(bytes);
      await check('songend');
    },
    // A recorded voice for the toy that sings this part. The connected toy passes it on if that is another toy.
    async uploadVoice(part, bytes, onProgress, still) {
      await check('voice ' + part + ' ' + bytes.length, 15000);
      try { await sendFast(bytes, onProgress, still); } catch (e) { request('voiceend', 8000).catch(() => {}); throw e; }
      return check('voiceend', 15000);
    },
    async uploadFirmware(bytes, onProgress) {
      await check('fw ' + bytes.length, 15000);  // making room for the new code takes a few seconds
      await sendData(bytes, onProgress);
      await check('fwend', 20000);
    },
  };
})();
