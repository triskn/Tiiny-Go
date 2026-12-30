(() => {
  'use strict';

  const RATE = 16000;
  const SECONDS = 18;
  const Context = window.AudioContext || window.webkitAudioContext;

  function supported() {
    return Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia && Context);
  }

  // A short windowed-sinc low-pass, precomputed for fractional input phases.
  // Use the actual graph rate (commonly 44.1 or 48 kHz), not the mic's settings.
  function pcm16(source, rate) {
    const ratio = rate / RATE;
    const count = Math.min(SECONDS * RATE, Math.floor(source.length * RATE / rate));
    const view = new DataView(new ArrayBuffer(count * 2));
    const radius = Math.ceil(12 * Math.max(1, ratio));
    const cutoff = 0.86 / Math.max(1, ratio);
    const filters = [];
    function filter(phase) {
      const taps = new Float32Array(2 * radius);
      let sum = 0;
      for (let i = 0; i < taps.length; i++) {
        const t = i - radius + 1 - phase / 128;
        const x = Math.PI * cutoff * t;
        const window = 0.5 + 0.5 * Math.cos(Math.PI * t / radius);
        sum += taps[i] = window * (x ? Math.sin(x) / x : 1);
      }
      for (let i = 0; i < taps.length; i++) taps[i] /= sum;
      return taps;
    }
    for (let i = 0; i < count; i++) {
      let sample;
      if (rate === RATE) {
        sample = source[i];
      } else {
        const pos = i * ratio;
        const frame = Math.floor(pos);
        const phase = Math.round((pos - frame) * 128);
        const taps = filters[phase] || (filters[phase] = filter(phase));
        const start = frame - radius + 1;
        const end = Math.min(taps.length, source.length - start);
        sample = 0;
        for (let j = Math.max(0, -start); j < end; j++) sample += source[start + j] * taps[j];
      }
      view.setInt16(2 * i, Math.max(-32768, Math.min(32767, Math.round(sample * 32768))), true);
    }
    return new Uint8Array(view.buffer);
  }

  function start({onReady, onMeter, onLimit, onError}) {
    let context, stream, source, node, samples, rate;
    let length = 0, last = 0, energy = 0;
    let stopped = false;

    function release() {
      stopped = true;
      stream?.getTracks().forEach(track => track.stop());
      if (node?.port) {
        node.port.onmessage = null;
        node.port.close();
      } else if (node) {
        node.onaudioprocess = null;
      }
      source?.disconnect();
      node?.disconnect();
      if (context) {
        context.onstatechange = null;
        context.close().catch(() => {});
      }
      source = node = stream = context = null;
    }
    function cancel() {
      if (!stopped) release();
      samples?.fill(0);
      samples = null;
    }
    function fail(message, reason) {
      if (stopped) return;
      cancel();
      onError(message, reason);
    }
    async function finish() {
      if (!stopped) release();
      try {
        const data = samples?.subarray(0, length);
        if (!data || data.length < rate * 0.3) throw new Error('Recording too short. Try again.');
        return pcm16(data, rate);
      } finally {
        cancel();
      }
    }
    function receive(block) {
      if (stopped || !block.length) return;
      const first = !length;
      const used = Math.min(block.length, samples.length - length);
      samples.set(block.subarray(0, used), length);
      for (let i = 0; i < used; i++) energy += block[i] * block[i];
      length += used;
      if (first) onReady();
      if (stopped) return;
      if (length - last >= rate / 20 || length === samples.length) {
        const rms = Math.sqrt(energy / (length - last));
        onMeter(Math.min(1, Math.sqrt(5 * rms)), length / rate);
        last = length;
        energy = 0;
      }
      if (!stopped && length === samples.length) {
        release();
        onLimit();
      }
    }
    const interrupted = () => fail('Recording interrupted. Check the microphone and try again.');
    async function open() {
      if (!supported()) throw new Error('unsupported');
      // Start both operations inside the tap handler, before any permission wait.
      context = new Context();
      // An initial resume may reject or remain pending until iOS grants audio.
      // After the permission sheet closes, the current state is authoritative.
      context.resume().catch(() => {});
      const input = await navigator.mediaDevices.getUserMedia({audio: {channelCount: {ideal: 1}}});
      if (stopped) {
        input.getTracks().forEach(track => track.stop());
        return;
      }
      stream = input;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') return interrupted();
      track.addEventListener('ended', interrupted);
      track.addEventListener('mute', () => { if (length) interrupted(); });
      if (context.state !== 'running') await context.resume();
      if (stopped) return;
      if (context.state !== 'running') return interrupted();
      rate = context.sampleRate;
      samples = new Float32Array(rate * SECONDS);
      source = context.createMediaStreamSource(stream);
      if (context.audioWorklet && window.AudioWorkletNode) {
        try {
          await context.audioWorklet.addModule('/capture.js');
          if (stopped) return;
          node = new AudioWorkletNode(context, 'pocket-capture', {
            channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1]
          });
          node.port.onmessage = event => receive(event.data);
          node.onprocessorerror = interrupted;
        } catch {
          if (stopped) return;
          // Some mobile WebViews expose AudioWorklet but cannot load its module.
        }
      }
      if (!node) {
        node = context.createScriptProcessor(1024, 1, 1);
        node.onaudioprocess = event => {
          event.outputBuffer.getChannelData(0).fill(0);
          receive(event.inputBuffer.getChannelData(0));
        };
      }
      context.onstatechange = () => {
        if (!stopped && context.state !== 'running') interrupted();
      };
      // Both processors explicitly emit silence, keeping the graph active without monitoring.
      source.connect(node);
      node.connect(context.destination);
    }
    open().catch(error => {
      if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
        fail('Allow microphone access in your browser settings and try again.', 'denied');
      } else if (error.name === 'NotFoundError' || error.name === 'NotReadableError') {
        fail('Microphone unavailable. Check your device or close other recording apps.', 'input');
      } else {
        fail('Can’t start recording. Check your HTTPS connection and microphone permissions.');
      }
    });
    return {finish, cancel};
  }

  window.TiinyVoice = Object.freeze({supported, start});
})();
