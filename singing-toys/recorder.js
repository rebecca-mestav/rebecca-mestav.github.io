// Passes microphone samples to the page with the exact time each block was heard.
registerProcessor('recorder',class extends AudioWorkletProcessor{
 process(inputs){const c=inputs[0][0];if(c)this.port.postMessage({t:currentTime,x:c.slice()});return true}});
