import type { Reading } from './hydrophone';

export type Cue='fissure'|'choke'|'whale'|'collect'|'release'|'tick';

// A separate stream for the hydrophone. No simulation state, samples,
// decoding, fetches or timers are involved in generating the waveform.
function noise(context:AudioContext,brown:boolean) {
  const rate=context.sampleRate;
  const n=Math.round(rate*(brown ? 8.74 : 5.29)),seam=Math.round(rate*0.16);
  const buffer=context.createBuffer(brown ? 2 : 1,n,rate);
  let seed=brown ? 0x77617465 : 0x76656e74;
  const inertia=Math.exp(-2*Math.PI*25/rate);
  const step=Math.sqrt(1-inertia*inertia)*0.34;
  for (let channel=0;channel<buffer.numberOfChannels;channel++) {
    const data=buffer.getChannelData(channel);
    let a=0,b=0,c=0,d=0;
    for (let i=0;i<n+seam;i++) {
      seed^=seed<<13; seed^=seed>>>17; seed^=seed<<5;
      const white=seed/2147483648;
      let sample:number;
      if (brown) {
        a=inertia*a+step*white;
        sample=a;
      } else {
        // Four octave-spaced corners approximate pink noise in the
        // audible plume band. A little white retains the fine spray.
        a=0.55*a+0.45*white; b=0.88*b+0.24*white;
        c=0.97*c+0.12*white; d=0.992*d+0.061*white;
        sample=(a+b+c+d+0.23*white)*0.2;
      }
      if (i<n) data[i]=sample;
      else {
        const t=(i-n)/seam*Math.PI*0.5;
        data[i-n]=sample*Math.cos(t)+data[i-n]*Math.sin(t);
      }
    }
  }
  const source=context.createBufferSource();
  source.buffer=buffer;
  source.loop=true;
  source.start();
  return source;
}

function volume(output:AudioNode,value:number) {
  const node=output.context.createGain();
  node.gain.value=value;
  node.connect(output);
  return node;
}

function filter(output:AudioNode,type:BiquadFilterType,hz:number,q:number) {
  const node=output.context.createBiquadFilter();
  node.type=type;
  node.frequency.value=hz;
  node.Q.value=q;
  node.connect(output);
  return node;
}

function stereo(output:AudioNode,pan:number) {
  const node=output.context.createStereoPanner();
  node.pan.value=pan;
  node.connect(output);
  return node;
}

function oscillator(context:BaseAudioContext,hz:number) {
  const wave=context.createOscillator();
  wave.frequency.value=hz;
  return wave;
}

function modulate(context:AudioContext,parameter:AudioParam,hz:number,depth:number) {
  const wave=oscillator(context,hz),gain=context.createGain();
  gain.gain.value=depth;
  gain.connect(parameter);
  wave.connect(gain);
  wave.start();
}

// A continuous bed, a bus for moving water and small animals, and dry
// tactile sounds. All three converge before the final mute envelope.
export class Score {
  readonly master:GainNode;
  readonly motion:GainNode;
  readonly thermal:GainNode;
  readonly position:StereoPannerNode;
  readonly counts={tick:0,fissure:0,choke:0,whale:0,collect:0,release:0,bubble:0,shell:0,shimmer:0};
  private readonly ocean:GainNode;
  private readonly color:BiquadFilterNode;
  private readonly chord:OscillatorNode[];
  private readonly effects:GainNode;
  private bubbleAt=0;
  private shellAt=0;
  private shimmerAt=0;
  private tickAt=0;
  private voices=0;
  get sounding() { return this.voices; }

  constructor(readonly context:AudioContext) {
    const master=this.master=volume(context.destination,0);
    this.motion=volume(master,0);
    this.effects=volume(master,1);
    const swell=volume(master,1);
    modulate(context,swell.gain,0.057,0.16);
    modulate(context,swell.gain,0.093,0.09);
    this.ocean=volume(swell,0);
    const water=noise(context,true);
    water.connect(filter(filter(this.ocean,'lowpass',186,-3),'highpass',26,-1));

    // A low fundamental, a slow beating fifth and a faint third partial
    // that can still be heard on speakers with little bass extension.
    this.chord=[0.029,0.016,0.009].map((amplitude,i)=>{
      const tone=oscillator(context,49*[1,1.503,3.001][i]);
      const voice=volume(stereo(swell,[0,-0.27,0.32][i]),amplitude);
      modulate(context,voice.gain,[0.046,0.027,0.038][i],amplitude*0.48);
      tone.connect(voice);
      tone.start();
      return tone;
    });

    this.position=stereo(this.motion,0);
    const vent=this.thermal=volume(this.position,0);
    const mist=volume(vent,0.26);
    modulate(context,mist.gain,0.21,0.048);
    this.color=filter(mist,'lowpass',910,-3);
    const pink=noise(context,false);
    pink.connect(filter(this.color,'highpass',440,-3));
    const rumble=volume(vent,0.47);
    modulate(context,rumble.gain,1.13,0.083);
    modulate(context,rumble.gain,0.31,0.14);
    const throat=filter(rumble,'bandpass',101,1.08);
    modulate(context,throat.frequency,0.18,26);
    pink.connect(throat);
  }

  fade(on:boolean) {
    const now=this.context.currentTime, gain=this.master.gain;
    // Reversing a fade continues at the current envelope level, even
    // when a rapid second tap cancels a pending transition to silence.
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(on ? 0.82 : 0,now,on ? 0.095 : 0.026);
    if (!on) gain.setValueAtTime(0,now+0.24);
  }

  update(r:Reading,paused:boolean,scrub:boolean) {
    const now=this.context.currentTime;
    this.ocean.gain.setTargetAtTime(r.swell,now,0.6);
    this.chord.forEach((wave,i)=>wave.frequency.setTargetAtTime(r.root*[1,1.503,3.001][i],now,1.8));
    this.motion.gain.setTargetAtTime(scrub ? 0.04 : paused ? 0.24 : 1,now,scrub ? 0.025 : 0.15);
    this.effects.gain.setTargetAtTime(scrub ? 0 : 1,now,0.018);
    this.thermal.gain.setTargetAtTime(r.plume,now,0.17);
    this.position.pan.setTargetAtTime(r.pan,now,0.14);
    this.color.frequency.setTargetAtTime(830+1830*r.plume,now,0.22);
    if (paused || scrub) return;

    // Schedule from audio time, never the tape tick. A long seek, a slow
    // frame or a 16x dive must not release a backlog of transients.
    if (r.plume>0.16 && now>=this.bubbleAt) {
      this.bubbleAt=now+(0.22+Math.random()*0.89)/r.plume;
      this.counts.bubble++;
      const hz=84+Math.random()*95;
      this.note(this.position,hz,hz*1.77,0.024*r.plume,0.004,0.13);
    }
    if (r.life>0.05 && now>=this.shellAt) {
      this.shellAt=now+(0.34+Math.random()*1.14)/r.life;
      this.counts.shell++;
      const hz=1410+Math.random()*1080, side=Math.random()*1.5-0.75;
      this.note(this.motion,hz,hz*0.54,0.018*r.life,0.0016,0.034,side);
      this.note(this.motion,hz*1.21,hz*0.78,0.008*r.life,0.001,0.026,side,0.042);
    }
    if (r.shimmer>0.02 && now>=this.shimmerAt) {
      this.shimmerAt=now+2.8+Math.random()*3.9;
      this.counts.shimmer++;
      const hz=r.root*(Math.random()<0.5 ? 12 : 16),scale=Math.sqrt(r.shimmer);
      this.note(this.motion,hz,hz*1.003,0.012*scale,0.22,1.48,-0.33);
      this.note(this.motion,hz*1.5,hz*1.504,0.006*scale,0.33,1.8,0.34,0.1);
    }
  }

  cue(kind:Cue,pan=0) {
    const fx=this.effects;
    const now=this.context.currentTime;
    if (kind==='tick') {
      if (now<this.tickAt) return;
      this.tickAt=now+0.048;
      const pitch=this.counts.tick%5 ? 1420 : 1730;
      this.note(this.master,pitch,pitch*0.63,0.031,0.0014,0.028);
      this.note(this.master,590,425,0.017,0.001,0.04);
    } else if (kind==='fissure' || kind==='choke') {
      const opening=kind==='fissure';
      this.note(fx,opening ? 175 : 111,49,0.094,0.008,0.58,pan);
      this.note(fx,opening ? 711 : 312,138,0.028,0.003,0.12,pan,0.018);
    } else if (kind==='whale') {
      this.note(fx,112,42,0.115,0.048,1.1,pan);
      this.note(fx,217,74,0.035,0.045,0.68,pan,0.083);
    } else {
      const up=kind==='release';
      this.note(fx,up ? 341 : 515,up ? 365 : 487,0.041,0.008,0.22,pan);
      this.note(fx,up ? 514 : 342,up ? 552 : 326,0.029,0.013,0.29,pan,0.079);
    }
    this.counts[kind]++;
  }

  private note(bus:AudioNode,hz:number,end:number,level:number,attack:number,duration:number,pan=0,delay=0) {
    if (this.voices>=24) return;
    const now=this.context.currentTime+delay;
    const wave=oscillator(this.context,hz),place=pan ? stereo(bus,pan) : undefined;
    const envelope=volume(place??bus,0);
    wave.connect(envelope);
    wave.frequency.setValueAtTime(hz,now);
    wave.frequency.exponentialRampToValueAtTime(end,now+duration);
    envelope.gain.setValueAtTime(0,now);
    envelope.gain.linearRampToValueAtTime(level,now+attack);
    envelope.gain.exponentialRampToValueAtTime(0.00001,now+duration);
    this.voices++;
    wave.onended=()=>{
      wave.disconnect();
      envelope.disconnect();
      place?.disconnect();
      this.voices--;
    };
    wave.start(now);
    wave.stop(now+duration+0.002);
  }
}
