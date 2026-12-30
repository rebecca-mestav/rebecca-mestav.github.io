// Works on a sung recording: finds its pitch, matches it to the written notes, and plays it back
// at any speed and key with as much pitch and timing correction as asked for.
// No page or audio code here, so it can be tested on its own.
(root=>{
const HOP=.01;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const pause=()=>new Promise(r=>setTimeout(r));
const median=a=>{const b=[...a].sort((x,y)=>x-y);return b.length?b[b.length>>1]:0};
const semis=f=>69+12*Math.log2(f/440);

// Pitch (Hz, 0 = no clear pitch) and loudness every 10 ms.
async function track(x,sr,fmin,fmax,progress){
 const k=Math.max(1,Math.round(sr/12000)),r=sr/k,y=new Float32Array(Math.floor(x.length/k));
 for(let i=0;i<y.length;i++){let s=0;for(let j=0;j<k;j++)s+=x[i*k+j];y[i]=s/k}
 const lo=Math.max(2,Math.floor(r/fmax)),hi=Math.ceil(r/fmin)+1,W=Math.max(hi,Math.round(r*.02)),n=Math.floor(x.length/sr/HOP);
 const f0=new Float32Array(n),rms=new Float32Array(n),d=new Float32Array(hi+2);
 for(let t=0;t<n;t++){
  const c=Math.round(t*HOP*r),a=c-((W+hi)>>1);let e=0;
  const w=Math.round(r*.01);for(let i=Math.max(0,c-w);i<Math.min(y.length,c+w);i++)e+=y[i]*y[i];rms[t]=Math.sqrt(e/(2*w))}
 const loud=[...rms].sort((a,b)=>a-b)[Math.floor(n*.9)]||0,floor=Math.max(2e-4,loud*.05);
 for(let t=0;t<n;t++){
  if(t%150===0){progress&&progress(t/n);await pause()}
  if(rms[t]<floor)continue;
  const a=Math.round(t*HOP*r)-((W+hi)>>1);if(a<0||a+W+hi+1>=y.length)continue;
  let sum=0,best=0,bv=1;
  for(let L=1;L<=hi;L++){let s=0;for(let i=a,z=a+W;i<z;i++){const q=y[i]-y[i+L];s+=q*q}sum+=s;d[L]=sum?s*L/sum:1}
  for(let L=lo;L<hi;L++){if(d[L]<.15&&d[L]<=d[L+1]){best=L;bv=d[L];break}}
  if(!best)for(let L=lo;L<hi;L++)if(d[L]<bv){bv=d[L];best=L}
  if(bv>.35||best<=lo)continue;
  const p=d[best-1],q=d[best],u=d[best+1],den=p-2*q+u;f0[t]=r/(best+(den?clamp(.5*(p-u)/den,-1,1):0))}
 // drop one-frame slips
 const g=f0.slice();for(let t=2;t<n-2;t++){const m=median([f0[t-2],f0[t-1],f0[t],f0[t+1],f0[t+2]]);if(f0[t]&&m&&Math.abs(12*Math.log2(f0[t]/m))>3)g[t]=m;else if(!m)g[t]=0}
 return{f0:g,rms}}

// Which moment of the recording belongs to which written note.
// notes: [start, length, MIDI] in song seconds. Recording second 0 is `pre` seconds before the song starts;
// one recorded second covers `rate` song seconds; tr = half steps the song was moved while recording.
function align({f0,rms},notes,o){
 const n=f0.length,seg=[];let end=0;
 const last=n*HOP;notes=notes.filter(x=>o.pre+x[0]/o.rate<last-.1);
 for(const[s,d,m]of notes){if(s-end>.05)seg.push({s:end,e:s});seg.push({s,e:s+d,m});end=s+d}
 seg.push({s:end,e:1e9});
 const st=new Float32Array(n);for(let t=0;t<n;t++)st[t]=f0[t]?semis(f0[t])-o.tr:NaN;
 const src=s=>o.pre+s/o.rate,near=(p,m)=>{let d=((p-m)%12+12)%12;return d>6?12-d:d};
 // the whole take is late by the headphone and microphone delay
 const fit=lag=>{let c=0,k=0;for(let t=0;t<n;t+=2){const s=(t*HOP-o.pre-lag)*o.rate;while(k<seg.length-1&&seg[k].e<=s)k++;while(k&&seg[k].s>s)k--;
  const m=s<0?undefined:seg[k].m,v=st[t]===st[t];c+=m===undefined?(v?.7:0):v?Math.min(near(st[t],m),2)/2:.5}return c};
 let lag=o.lag||0,bc=1/0;for(let l=-.1;l<=.6;l+=.01){const c=fit(l)*(1+.04*Math.abs(l-(o.lag||0)));if(c<bc){bc=c;lag=l}}
 // sung an octave away? then stay there
 const off=[];{let k=0;for(let t=0;t<n;t++){const s=(t*HOP-o.pre-lag)*o.rate;while(k<seg.length-1&&seg[k].e<=s)k++;if(s>=0&&seg[k].m!==undefined&&st[t]===st[t])off.push(st[t]-seg[k].m)}}
 const oct=12*Math.round(median(off)/12);
 const db=new Float32Array(n);for(let t=0;t<n;t++)db[t]=20*Math.log10((rms[Math.max(0,t-1)]+rms[t]+rms[Math.min(n-1,t+1)])/3+1e-5);
 const onset=t=>{const rise=db[Math.min(n-1,t+3)]-db[Math.max(0,t-3)],voice=t>1&&t<n-2&&!f0[t-2]&&f0[t+2]?.5:0;return clamp(rise/12,0,1)+voice};
 const cost=(t,s)=>{const v=st[t]===st[t];return s.m===undefined?(v?.6:0):v?Math.min(Math.abs(st[t]-oct-s.m),3)/3:.35};
 const K=seg.length,B=.45,exp=seg.map(s=>src(s.s)+lag),from=new Uint8Array(n*K);
 let D=new Float64Array(K).fill(1/0);D[0]=0;let acc=0;
 for(let t=0;t<n;t++){const N=new Float64Array(K).fill(1/0),T=t*HOP;
  for(let k=0;k<K;k++){let a=D[k],b=1/0;
   if(k&&D[k-1]<1/0&&Math.abs(T-exp[k])<B){const x=T-exp[k];b=D[k-1]+30*x*x-(seg[k].m===undefined?0:1.5*onset(t))}
   if(k+1<K&&T>exp[k+1]+B)a=1/0;
   if(b<a){from[t*K+k]=1;a=b}
   if(a<1/0)N[k]=a+cost(t,seg[k])}
  D=N}
 let k=K-1;while(k&&D[k]===1/0)k--;
 const at=new Array(K).fill(null);for(let t=n-1;t>=0&&k>0;t--)if(from[t*K+k]){at[k]=t*HOP;k--}
 // anchors: recorded second -> song second as sung -> song second as written
 const A=[],idx=new Int16Array(n).fill(-1);
 seg.forEach((s,i)=>{const w=i?at[i]:exp[0];if(w===null)return;A.push([w,(w-o.pre-lag)*o.rate,s.s])});
 for(let i=0;i<K;i++)if(seg[i].m!==undefined){const a=i?at[i]:0,b=i+1<K&&at[i+1]!==null?at[i+1]:last;if(a!==null)for(let t=Math.round(a/HOP);t<Math.min(n,b/HOP);t++)idx[t]=i}
 // a moment heard an octave off, while its note is heard right, is a slip of the pitch finder and not of the singer
 for(let t=0;t<n;t++){if(idx[t]<0||st[t]!==st[t])continue;const e=st[t]-oct-seg[idx[t]].m,k=Math.round(e/12);if(k&&Math.abs(e-12*k)<2.5){st[t]-=12*k;f0[t]*=2**-k}}
 // how far each moment is from its note, leaving vibrato alone
 const sh=new Float32Array(n),raw=new Float32Array(n);
 for(let t=0;t<n;t++){if(idx[t]<0||st[t]!==st[t])continue;let s=0,c=0;for(let j=-9;j<=9;j++){const u=t+j;if(u>=0&&u<n&&idx[u]===idx[t]&&st[u]===st[u]){s+=st[u];c++}}raw[t]=clamp(seg[idx[t]].m+oct-s/c,-7,7)}
 for(let t=0;t<n;t++){let s=0,c=0;for(let j=-6;j<=6;j++){const u=t+j,w=7-Math.abs(j);if(u>=0&&u<n&&st[u]===st[u]&&idx[u]>=0){s+=w*raw[u];c+=w}}sh[t]=c?s/c:0}
 return{lag,oct,anchors:A,shift:sh}}

// One mark per vocal cord pulse, so pieces can be moved without changing the voice's own colour.
function marks(x,sr,f0){
 const pos=[],per=[],voiced=[],N=x.length,step=sr*.005;let p=0,on=false;
 const f=s=>f0[Math.min(f0.length-1,Math.round(s/sr/HOP))]||0;
 f0=f0.slice();for(let t=1;t<f0.length;t++)if(!f0[t]&&f0[t-1]){let e=t;while(e<f0.length&&!f0[e])e++;if(e<f0.length&&e-t<=5&&Math.abs(Math.log2(f0[e]/f0[t-1]))<.12)for(let j=t;j<e;j++)f0[j]=f0[t-1]*(f0[e]/f0[t-1])**((j-t+1)/(e-t+1))}
 while(p<N){const h=f(p);
  if(!h){pos.push(p);per.push(step);voiced.push(0);p+=step;on=false;continue}
  const P=sr/h;
  if(!on){let b=p,m=-1;for(let i=Math.round(p);i<Math.min(N,p+P);i++)if(Math.abs(x[i])>m){m=Math.abs(x[i]);b=i}p=b;on=true}
  pos.push(p);per.push(P);voiced.push(1);
  let best=P,bv=-2;const H=P*.5,q=Math.max(1,Math.round(P/60));
  for(let L=Math.round(P*.85);L<=P*1.15;L+=1){let s=0,a=0,b=0;for(let i=-H;i<H;i+=q){const u=x[Math.round(p+i)]||0,v=x[Math.round(p+i)+L]||0;s+=u*v;a+=u*u;b+=v*v}
   const c=a*b?s/Math.sqrt(a*b):0;if(c>bv){bv=c;best=L}}
  p+=best}
 return{pos:Float32Array.from(pos),per:Float32Array.from(per),voiced:Uint8Array.from(voiced)}}

async function analyse(x,sr,notes,o,progress){
 const ms=notes.map(n=>n[2]+o.tr),hz=m=>440*2**((m-69)/12);
 const tr=await track(x,sr,Math.max(55,hz(Math.min(...ms)-14)),Math.min(1400,hz(Math.max(...ms)+14)),progress);
 const a=align(tr,notes,o);await pause();const m=marks(x,sr,tr.f0);
 let e=0,c=0;tr.rms.forEach((r,i)=>{if(tr.f0[i]){e+=r*r;c++}});
 return{...a,marks:m,level:c?Math.sqrt(e/c):0,heard:c*HOP}}

// Song second -> recorded second, with timing correction c (0 = as sung, 1 = exactly as written)
function warp(an,o,c){
 const A=an.anchors,out=A.map(a=>a[1]+c*(a[2]-a[1]));let k=0;
 return s=>{if(!A.length)return o.pre+an.lag+s/o.rate;
  if(s<=out[0])return A[0][0]+(s-out[0])/o.rate;const z=A.length-1;if(s>=out[z])return A[z][0]+(s-out[z])/o.rate;
  if(out[k]>s)k=0;while(k<z-1&&out[k+1]<=s)k++;
  const w=out[k+1]-out[k];return A[k][0]+(w>1e-6?(s-out[k])/w:0)*(A[k+1][0]-A[k][0])}}

// Makes the sound in pieces, so speed, key and correction can change while it plays.
// chunk(start, n, song, semis, c, t): n samples from sample `start`; song(sample) gives the song second there.
function player(x,sr,an,o){
 const {pos,per,voiced}=an.marks,M=Math.ceil(sr/50);let to=null,tail=new Float32Array(0),j=0,w=null,wc=-1;
 return function chunk(start,n,song,semi,c,t){
  if(wc!==t){w=warp(an,o,t);wc=t}
  if(to===null||to<start){to=start+M;tail=new Float32Array(0)} // a fresh start or a skipped piece: fade in, never cut in
  const acc=new Float32Array(n+3*M);acc.set(tail);
  while(to<start+n+M){
   const u=w(song(to))*sr;
   if(!(u>0&&u<x.length)){to+=sr*.005;continue}
   while(j&&pos[j]>u)j--;while(j<pos.length-1&&pos[j+1]<=u)j++;if(j<pos.length-1&&pos[j+1]-u<u-pos[j])j++;
   const P=per[j],f=voiced[j]?2**((semi+c*(an.shift[Math.min(an.shift.length-1,Math.round(pos[j]/sr/HOP))]||0))/12):1;
   const g=Math.sqrt(1/f),h=Math.floor(P),m=Math.round(pos[j]),a=Math.round(to-start);
   for(let i=-h;i<=h;i++){const q=a+i;if(q>=0&&q<acc.length)acc[q]+=(x[m+i]||0)*g*(.5+.5*Math.cos(Math.PI*i/P))}
   to+=P/f}
  tail=acc.slice(n);return acc.subarray(0,n)}}

// How loud it seems to the ear (A-weighting), on average over the singing and not the rests.
const EAR=[20.6,20.6,107.7,737.9],ear=f=>EAR.reduce((g,c)=>g*f/Math.hypot(f,c),1);
function loudness(x,sr){const z=EAR.map(c=>[0,0,1/(1+2*Math.PI*c/sr)]),B=Math.round(sr*.1),e=[];let s=0;
 for(let i=0;i<x.length;i++){let v=x[i];for(const q of z){const y=q[2]*(q[1]+v-q[0]);q[0]=v;q[1]=y;v=y}s+=v*v;if((i+1)%B===0){e.push(s/B);s=0}}
 const mean=a=>a.length?a.reduce((p,q)=>p+q,0)/a.length:0,m=mean(e.filter(v=>v>1e-9));return Math.sqrt(mean(e.filter(v=>v>m*.1)))}
root.Voice={ear,loudness,analyse,player,warp,track,HOP};
})(typeof window==='undefined'?globalThis:window);
