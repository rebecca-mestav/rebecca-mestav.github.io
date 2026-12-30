// Turns a corrected recording into a small file the toys can sing from (format: vox.h in the toys' code).
(function(root){
const RATE=16000,BLOCK=512,BYTES=260,HEAD=64;
const STEP=[7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767];
const MOVE=[-1,-1,-1,-1,2,4,6,8];
const T=new Uint32Array(256);for(let i=0;i<256;i++){let c=i;for(let k=0;k<8;k++)c=c&1?c>>>1^0xEDB88320:c>>>1;T[i]=c}
function crc(b){let c=~0;for(let i=0;i<b.length;i++)c=T[(c^b[i])&255]^(c>>>8);return(~c)>>>0}
const breathe=()=>new Promise(r=>setTimeout(r,0));

// a gentle high-pass: the toys' small speakers can't play the rumble below it
function highpass(x,sr,f){const w=2*Math.PI*f/sr,a=Math.sin(w)/Math.SQRT2,c=Math.cos(w),n=1+a,b0=(1+c)/2/n,b1=-(1+c)/n,a1=-2*c/n,a2=(1-a)/n;let p=0,q=0,u=0,v=0;
 for(let i=0;i<x.length;i++){const y=b0*x[i]+b1*p+b0*q-a1*u-a2*v;q=p;p=x[i];v=u;u=y;x[i]=y}}
async function resample(x,sr){const k=sr/RATE,cut=Math.min(1,1/k)*.92,H=Math.ceil(16/cut),n=Math.floor(x.length/k),y=new Float32Array(n),F=512,W=[];
 for(let p=0;p<=F;p++){const w=new Float32Array(2*H);let s=0;for(let j=0;j<2*H;j++){const d=j-H+1-p/F,z=Math.PI*d*cut;w[j]=Math.abs(d)>=H?0:(Math.abs(z)<1e-9?1:Math.sin(z)/z)*(.5+.5*Math.cos(Math.PI*d/H));s+=w[j]}for(let j=0;j<2*H;j++)w[j]/=s;W.push(w)}
 for(let i=0;i<n;i++){const u=i*k,b=Math.floor(u),w=W[Math.round((u-b)*F)],o=b-H+1;let s=0;for(let j=0;j<2*H;j++)s+=w[j]*(x[o+j]||0);y[i]=s;if(i%80000===0)await breathe()}
 return y}
// Only single peaks far above the average are turned down, for a few thousandths of a second, so crescendos stay.
function limit(x,top){const B=32,n=Math.ceil(x.length/B),g=new Float32Array(n+2).fill(1);
 for(let i=0;i<x.length;i++){const a=Math.abs(x[i]);if(a>top){const b=Math.floor(i/B),w=top/a;if(w<g[b])g[b]=w}}
 const m=g.map((_,i)=>{let v=1;for(let j=-4;j<=4;j++)v=Math.min(v,g[i+j]??1);return v}),s=m.map((_,i)=>{let v=0;for(let j=-3;j<=3;j++)v+=m[i+j]??1;return v/7});
 for(let i=0;i<x.length;i++){const p=i/B-.5,b=Math.floor(p),f=p-b;x[i]*=(s[Math.max(0,b)])*(1-f)+(s[b+1]??1)*f}}
function pack(x,h){const blocks=Math.ceil(x.length/BLOCK),out=new Uint8Array(HEAD+blocks*BYTES),d=new DataView(out.buffer);
 out.set([86,79,88,49]);d.setUint32(4,h.songId,true);out[8]=h.part;d.setInt8(9,h.semis);d.setUint32(12,RATE,true);d.setUint32(16,x.length,true);d.setFloat32(20,h.tempo,true);d.setUint32(24,h.lead,true);d.setFloat32(28,h.gain,true);d.setFloat32(32,h.level,true);
 let k=0;const at=i=>i<x.length?Math.max(-32767,Math.min(32767,Math.round(x[i]*32767))):0;
 for(let b=0;b<blocks;b++){const o=HEAD+b*BYTES,i0=b*BLOCK;let v=at(i0);d.setInt16(o,v,true);out[o+2]=k;
  for(let i=0;i<BLOCK;i++){const s=STEP[k];let e=at(i0+i)-v,c=0,q=s>>3;if(e<0){c=8;e=-e}
   if(e>=s){c|=4;e-=s;q+=s}if(e>=s>>1){c|=2;e-=s>>1;q+=s>>1}if(e>=s>>2){c|=1;q+=s>>2}
   v=Math.max(-32768,Math.min(32767,c&8?v-q:v+q));k=Math.max(0,Math.min(88,k+MOVE[c&7]));out[o+4+(i>>1)]|=i&1?c<<4:c}}
 return out}
// o: the take's {pre, rate}, and songId, part, semis (the key change to put in the file), shift (what the recording still needs),
// cp, ct (0-1), tempo (song seconds per second), len (song seconds), loud (how loud the toy's own voice is, unscaled)
async function bake(x,sr,an,o){
 const LEAD=.1,chunk=root.Voice.player(x,sr,an,{pre:o.pre,rate:o.rate}),n=Math.round(sr*.1),N=Math.ceil(((o.len+.4)/o.tempo+LEAD)*10),y=new Float32Array(N*n);
 for(let k=0;k<N;k++){y.set(chunk(k*n,n,s=>(s/sr-LEAD)*o.tempo,o.shift,o.cp,o.ct),k*n);if(k%50===49)await breathe()}
 highpass(y,sr,100);const z=await resample(y,sr);
 const usual=()=>{let e=[];for(let i=0;i+800<=z.length;i+=800){let s=0;for(let j=0;j<800;j++)s+=z[i+j]**2;e.push(s/800)}const mean=a=>a.length?a.reduce((p,q)=>p+q,0)/a.length:0,m=mean(e);return Math.sqrt(mean(e.filter(v=>v>m*.1)))};
 limit(z,usual()*6||1);let p=1e-6;for(const v of z)p=Math.max(p,Math.abs(v));for(let i=0;i<z.length;i++)z[i]*=.9/p;
 const edge=Math.round(RATE*.02);for(let i=0;i<edge&&i<z.length;i++){z[i]*=i/edge;z[z.length-1-i]*=i/edge}
 const gain=Math.min(12,o.loud/(root.Voice.loudness(z,RATE)||1));
 const bytes=pack(z,{songId:o.songId,part:o.part,semis:o.semis,tempo:o.tempo,lead:Math.round(LEAD*RATE),gain,level:usual()});
 return{bytes,id:crc(bytes).toString(16).padStart(8,'0'),gain}}
root.Vox={bake,pack,crc,resample,limit,RATE};
})(typeof window==='undefined'?globalThis:window);
