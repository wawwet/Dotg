import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createSound } from '../starter/sound.mjs';
import { clamp, rng } from '../starter/motion.mjs';

const template = readFileSync(new URL('../templates/quick/film.html',import.meta.url),'utf8');
const init = fileURLToPath(new URL('../scripts/init_film.py',import.meta.url));
const generated = execFileSync('python3',['-B','-c',
  "import runpy, sys; sys.stdout.buffer.write(runpy.run_path(sys.argv[1])['quick_source']().encode('utf-8'))",init],
  {encoding:'utf8',maxBuffer:2*1024*1024});
const arrangement = [{section:'a',from:0,to:4,parts:['bass','drums']},{section:'b',from:4,to:8,parts:['drums']}];
const room = {secs:0.12,decay:3.2,tone:5000};
const config = {duration:8,bpm:120,beat0:0.25,arrangement,room,seed:123,instruments:['piano']};
const keys = Object.keys(createSound()).filter(k=>!['beat','bar','setRoomIn'].includes(k)).join(', ');
const plain = x => JSON.parse(JSON.stringify(x));
function env(request) {
  const beat = n => config.beat0+n*60/config.bpm;
  return {clamp,rng:s=>rng(s,config.seed),SEED:config.seed,DURATION:config.duration,BPM:config.bpm,
    BEAT0:config.beat0,beat,bar:n=>beat(n*4),ARRANGEMENT:arrangement,ROOM:room,
    INSTRUMENTS:config.instruments,XMLHttpRequest:request};
}
function reference(request) {
  const a = template.indexOf('// ============================== HELPERS (sound)');
  const b = template.indexOf('window.renderAudio = async');
  return vm.runInNewContext(template.slice(a,b)+'\n;({'+keys+',setRoomIn:(ctx,input)=>{ROOM_IN=input}})',env(request));
}
function inline(request) {
  const a = generated.indexOf('// ---- SOUND RUNTIME:');
  const b = generated.indexOf('window.renderAudio = async');
  return vm.runInNewContext(generated.slice(a,b)+'\n;({'+keys+',setRoomIn})',env(request));
}
function audio() {
  const events = []; let id = 0;
  const serial = value => value && typeof value === 'object' && 'id' in value ? value.id :
    ArrayBuffer.isView(value) ? Array.from(value) : value;
  const param = (name) => new Proxy({}, {
    get(obj,k) { return k in obj ? obj[k] : (...args)=>events.push([name,k,...args]); },
    set(obj,k,v) { obj[k]=v;events.push([name,k,serial(v)]);return true; }
  });
  const makeNode = kind => {
    const n = ++id; events.push(['create',kind,n]);
    const target = {id:n,connect(other){events.push([n,'connect',other.id]);return other;},
      start(...a){events.push([n,'start',...a]);},stop(...a){events.push([n,'stop',...a]);}};
    for(const key of ['gain','frequency','detune','pan','Q','playbackRate']) target[key]=param(n+':'+key);
    return new Proxy(target,{set(o,k,v){o[k]=v;events.push([n,k,serial(v)]);return true;}});
  };
  const ctx = {sampleRate:100,createBuffer(ch,n,rate){
    const data=Array.from({length:ch},()=>new Float32Array(n)); const bid=++id;
    events.push(['buffer',bid,ch,n,rate]); return {id:bid,getChannelData:i=>data[i],data};
  },decodeAudioData:async()=>({id:'decoded'})};
  for(const k of ['Gain','BiquadFilter','Oscillator','StereoPanner','BufferSource','Convolver','WaveShaper'])
    ctx['create'+k]=()=>makeNode(k);
  const out=makeNode('out');
  return {ctx,out,events};
}
test('Quick sound helper embedding preserves classic script and audio orchestration',()=>{
  assert.match(generated,/SOUND RUNTIME: inlined from starter\/sound\.mjs/);
  assert.doesNotThrow(()=>new vm.Script(generated.slice(generated.indexOf('<script>')+8,generated.lastIndexOf('</script>'))));
  assert.equal(generated.slice(generated.indexOf('window.renderAudio = async')),
    template.slice(template.indexOf('window.renderAudio = async')).replace('ROOM_IN = makeRoom(ctx, bus);','setRoomIn(ctx, makeRoom(ctx, bus));'));
});
test('notes, chords, arrangement, rhythm and seeded noise match original',()=>{
  const old=reference();
  for(const next of [createSound(config),inline()]){
    for(const n of ['A4','C#3','Eb2',69]) assert.equal(next.hz(n),old.hz(n));
    for(const c of ['Am7','C/E','Gadd9']) assert.deepEqual(plain(next.chord(c,3,{open:true})),plain(old.chord(c,3,{open:true})));
    for(const part of ['bass','drums','missing']){
      assert.deepEqual(plain(next.spans(part)),plain(old.spans(part)));
      assert.deepEqual(plain(next.beats(part)),plain(old.beats(part)));
      assert.deepEqual(plain(next.grid(part,'X.x.x..x',{swing:0.2})),plain(old.grid(part,'X.x.x..x',{swing:0.2})));
    }
    for(const t of [0,2,4,7]) assert.equal(next.chordAt(['Am','C','G'],t),old.chordAt(['Am','C','G'],t));
    assert.deepEqual(Array.from(next.noiseBuffer(audio().ctx,0.5,42).data[0]),Array.from(old.noiseBuffer(audio().ctx,0.5,42).data[0]));
    next.checkArrangement();
  }
});
test('synths, percussion, effects, reverb and ducking preserve Web Audio scheduling',()=>{
  function run(api){
    const {ctx,out,events}=audio();
    api.setRoomIn(ctx,api.makeRoom(ctx,out)); const bus=api.wet(ctx,out,0.3);
    api.pad(ctx,bus,0,2,[220,330],0.2);api.pluck(ctx,bus,0,440,0.1);api.lead(ctx,bus,0,440,1,0.1);
    api.kick(ctx,bus,0,0.3);api.tick(ctx,bus,0,0.1);api.snare(ctx,bus,0,0.1);api.hat(ctx,bus,0,0.1);api.clap(ctx,bus,0,0.1);
    api.sub808(ctx,bus,0,1,55,0.2);api.bass(ctx,bus,0,1,110,0.2);api.stab(ctx,bus,0,1,[220,330],0.2);
    api.hit(ctx,bus,1,0.2);api.riser(ctx,bus,1,2,0.2);api.whoosh(ctx,bus,1,1,0.2);api.air(ctx,bus,1,1,0.2);
    api.foley(ctx,bus,0,'step',0.2);api.ambience(ctx,bus,0,3,'room',0.2,42);
    api.sfx(ctx,bus,{voice:'tick',at:2,gain:0.2});api.duck(bus.gain,0.8,[{at:1,dur:0.5},{at:1.6,dur:1}]);
    return plain(events);
  }
  const expected=run(reference());
  assert.deepEqual(run(createSound(config)),expected);
  assert.deepEqual(run(inline()),expected);
});
function requests(log){
  return class XHR {
    open(method,url){this.url=url;log.push([method,url]);}
    send(){this.status=200;this.responseText=JSON.stringify({piano:[{file:'c#4.wav',midi:60,peak:0.5,rms:0.1}]});
      this.response=new ArrayBuffer(4);this.onload();}
  };
}
test('samples, pitch checks and context isolation',async()=>{
  const run=async(api)=>{
    const {ctx,out,events}=audio(); await api.loadSamples(ctx);
    api.sample(ctx,out,'piano',0,{note:'C4',vel:0.7,pan:0.2});
    assert.throws(()=>api.sample(ctx,out,'piano',0,{note:'C6'}),/semitones/);
    return plain(events);
  };
  const l1=[],l2=[],l3=[];
  const expected=await run(reference(requests(l1)));
  const X=requests(l2), api=createSound({...config,request:()=>new X()});
  assert.deepEqual(await run(api),expected);
  assert.deepEqual(await run(inline(requests(l3))),expected);
  assert.deepEqual(l2,l1);assert.deepEqual(l3,l1);
  const {ctx,out,events}=audio();
  assert.throws(()=>api.sample(ctx,out,'piano',0),/not in INSTRUMENTS/);
  const other=audio();api.setRoomIn(other.ctx,api.makeRoom(other.ctx,other.out));
  api.wet(ctx,out,0.3);
  assert.equal(events.filter(e=>e[1]==='connect').length,1);
});
