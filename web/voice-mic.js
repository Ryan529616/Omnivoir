// 32 ms mono frames. The capture graph is silent, including during playback.
class LessonMicrophone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame=new Int16Array(512);
    this.used=0;
  }
  process(inputs) {
    const input=inputs[0]?.[0];
    if(input) for(const x of input) {
      this.frame[this.used++]=Math.round(Math.max(-1,Math.min(1,x))*32767);
      if(this.used===this.frame.length) {
        this.port.postMessage(this.frame,[this.frame.buffer]);
        this.frame=new Int16Array(512); this.used=0;
      }
    }
    return true;
  }
}
registerProcessor('lesson-microphone',LessonMicrophone);
