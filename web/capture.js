// Downmix is configured on the node. Pass the whole render quantum to the
// recorder so stopping does not discard the tail of a partially filled chunk.
class PocketCapture extends AudioWorkletProcessor {
  process(inputs, outputs) {
    outputs[0][0].fill(0);
    const mono = inputs[0][0];
    if (mono?.length) {
      const block = mono.slice();
      this.port.postMessage(block, [block.buffer]);
    }
    return true;
  }
}

registerProcessor('pocket-capture', PocketCapture);
