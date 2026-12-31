// Works on a sung recording: finds its pitch, matches it to the written notes, and plays it back
// at any speed and key with as much pitch and timing correction as asked for.
// No page or audio code here, so it can be tested on its own.
(root=>{
const HOP=.01,VERSION=4; // a new version number makes the app look at older recordings again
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
// Where new sounds begin: how much each part of the voice's colour grows within a few hundredths of a second, 0 to 1.
// Loudness alone misses soft beginnings such as n, l and m, sung on the same note as before.
async function risings(x,sr,n){
 const N=2**Math.round(Math.log2(sr*.032)),re=new Float64Array(N),im=new Float64Array(N),edge=[];for(let f=200;f<5200;f*=1.17)edge.push(Math.round(f/sr*N));
 const M=edge.length-1,L=new Float32Array(n*M),win=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*(i+.5)/N));let top=0;
 for(let t=0;t<n;t++){const a=Math.round(t*HOP*sr)-N/2;for(let i=0;i<N;i++){re[i]=(x[a+i]||0)*win[i];im[i]=0}fft(re,im);
  for(let k=0;k<M;k++){let e=0;const z=Math.max(edge[k]+1,edge[k+1]);for(let b=edge[k];b<z;b++)e+=re[b]*re[b]+im[b]*im[b];e/=z-edge[k];L[t*M+k]=e;if(e>top)top=e}
  if(t%400===0)await pause()}
 const all=Float32Array.from(L).sort(),ref=all[Math.floor(all.length*.9)]*.004+1e-12;for(let i=0;i<L.length;i++)L[i]=Math.log(L[i]+ref);
 const raw=new Float32Array(n),out=new Float32Array(n);for(let t=3;t<n-3;t++){let s=0;for(let k=0;k<M;k++)s+=Math.max(0,L[(t+3)*M+k]-L[(t-3)*M+k]);raw[t]=s/M}
 for(let t=2;t<n-2;t++)out[t]=(raw[t-2]+2*raw[t-1]+3*raw[t]+2*raw[t+1]+raw[t+2])/9;
 const o=Float32Array.from(out).sort(),hi=o[Math.floor(n*.97)]||1;for(let t=0;t<n;t++)out[t]=clamp(out[t]/hi,0,1);return out}

// Which moment of the recording belongs to which written note.
// notes: [start, length, MIDI] in song seconds. Recording second 0 is `pre` seconds before the song starts;
// one recorded second covers `rate` song seconds; tr = half steps the song was moved while recording.
function align({f0,rms,rise},notes,o){
 const n=f0.length,seg=[{s:-o.pre*o.rate,e:0}];let end=0;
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
 // How each note could be placed: its sound has to fit the pitch, its beginning should be where a new sound begins, and its
 // length should be near the written one. Being early or late as such costs little: a singer who is late stays late for a while.
 const cost=(t,s)=>{const v=st[t]===st[t];return s.m===undefined?(v?.6:0):v?Math.min(Math.abs(st[t]-oct-s.m),3)/3:.35};
 const onset=t=>Math.max(rise[t],.6*rise[Math.max(0,t-1)],.6*rise[Math.min(n-1,t+1)]);
 const K=seg.length,B=Math.round(1.3/HOP),W=2*B+1,exp=seg.map(s=>src(s.s)+lag),mid=exp.map(e=>Math.round(e/HOP)),at=new Array(K).fill(null);
 {const best=[],back=[];best[0]=new Float64Array(W).fill(1/0);best[0][clamp(B-mid[0],0,W-1)]=0;let top=0;
  for(let k=1;k<K;k++){const p=seg[k-1],sum=new Float64Array(n+1);for(let t=0;t<n;t++)sum[t+1]=sum[t]+cost(t,p);
   const want=(p.e-p.s)/o.rate/HOP,least=Math.max(5,want*.2),D=best[k]=new Float64Array(W).fill(1/0),F=back[k]=new Int16Array(W).fill(-1),loose=k===1?1e9:12+want*.3;let any=false;
   for(let b=0;b<W;b++){const t=mid[k]-B+b;if(t<=0||t>=n)continue;const x=(b-B)*HOP;let m=1/0,f=-1;
    for(let a=0;a<W;a++){const q=best[k-1][a];if(q===1/0)continue;const u=mid[k-1]-B+a,L=t-u;if(L<(k===1?0:least))break;
     const z=Math.abs(L-want)/loose,c=q+sum[t]-sum[Math.max(0,u)]+1.5*(z<1.5?z*z:3*z-2.25);if(c<m){m=c;f=a}}
    if(f<0)continue;D[b]=m+2*x*x-(seg[k].m===undefined?0:9*onset(t));F[b]=f;any=true}
   if(!any)break;top=k}
  // the end of the recording: what is left belongs to the last note that was reached
  const p=seg[top],sum=new Float64Array(n+1);for(let t=n-1;t>=0;t--)sum[t]=sum[t+1]+cost(t,p);
  let b=-1,m=1/0;for(let a=0;a<W;a++){const c=best[top][a]+sum[clamp(mid[top]-B+a,0,n)];if(c<m){m=c;b=a}}
  for(let k=top;k>0&&b>=0;k--){at[k]=(mid[k]-B+b)*HOP;b=back[k][b]}}
 // anchors: recorded second -> song second as sung -> song second as written
 const A=[],idx=new Int16Array(n).fill(-1);
 seg.forEach((s,i)=>{const w=at[i];if(!i||w===null)return;A.push([w,(w-o.pre-lag)*o.rate,s.s])});
 for(let i=0;i<K;i++)if(seg[i].m!==undefined){const a=i?at[i]:0,b=i+1<K&&at[i+1]!==null?at[i+1]:last;if(a!==null)for(let t=Math.round(a/HOP);t<Math.min(n,b/HOP);t++)idx[t]=i}
 // a moment heard an octave off, while its note is heard right, is a slip of the pitch finder and not of the singer
 for(let t=0;t<n;t++){if(idx[t]<0||st[t]!==st[t])continue;const e=st[t]-oct-seg[idx[t]].m,k=Math.round(e/12);if(k&&Math.abs(e-12*k)<2.5){st[t]-=12*k;f0[t]*=2**-k}}
 // How far each moment is from its note, leaving vibrato alone. Each note gets one correction from its steady middle, plus a
 // little for drifting. Slides between notes keep their shape: pulling them to the nearest note is what makes a voice jump.
 const sh=new Float32Array(n),raw=new Float32Array(n).fill(NaN);
 for(let a=0;a<n;){if(idx[a]<0){a++;continue}let b=a;while(b<n&&idx[b]===idx[a])b++;
  const e=[],mid=[],goal=seg[idx[a]].m+oct;for(let t=a;t<b;t++)if(st[t]===st[t]){const v=goal-st[t];if(Math.abs(v)<4){e.push(v);if(t>=a+(b-a)*.25&&t<b-(b-a)*.12)mid.push(v)}}
  if(e.length>3){const whole=median(mid.length>3?mid:e);
   for(let t=a;t<b;t++){if(st[t]!==st[t])continue;let q=0,c=0,Q=0,C=0;for(let j=-10;j<=10;j++){const u=t+j;if(u>=a&&u<b&&st[u]===st[u]){const v=goal-st[u]-whole;Q+=v;C++;if(Math.abs(v)<.9){q+=v;c++}}}
    const own=Math.abs(goal-st[t]-whole),steady=clamp((1.3-own)/.6,0,1)*Math.min(1,c/12);
    // a slide may last a moment; after that the note has to be there, or it is heard as late
    const due=clamp((t-a-4)/6,0,1)*clamp((b-t-2)/6,0,1),soft=steady*(c?q/c:0);raw[t]=clamp(whole+soft+due*(Q/C-soft),-7,7)}}
  a=b}
 // carried across the gaps, so a consonant doesn't bend back and forth, then rounded off
 {let p=-1;for(let t=0;t<n;t++)if(raw[t]===raw[t]){if(p>=0&&t-p>1&&t-p<=30)for(let u=p+1;u<t;u++)raw[u]=raw[p]+(raw[t]-raw[p])*(u-p)/(t-p);p=t}}
 for(let t=0;t<n;t++){let q=0,c=0;for(let j=-7;j<=7;j++){const u=t+j,w=8-Math.abs(j);if(u>=0&&u<n&&raw[u]===raw[u]){q+=w*raw[u];c+=w}}sh[t]=c?q/c:0}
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
 tr.rise=await risings(x,sr,tr.f0.length);const a=align(tr,notes,o);await pause();const m=marks(x,sr,tr.f0);
 let e=0,c=0;tr.rms.forEach((r,i)=>{if(tr.f0[i]){e+=r*r;c++}});
 return{...a,v:VERSION,marks:m,level:c?Math.sqrt(e/c):0,heard:c*HOP}}

// Song second -> recorded second, with timing correction c (0 = as sung, 1 = exactly as written).
// Time is won or lost in the held vowels. Consonants keep almost their own length, and the speed changes gently.
function warp(an,o,c){
 const A=an.anchors,out=A.map(a=>a[1]+c*(a[2]-a[1]));if(!A.length)return s=>o.pre+an.lag+s/o.rate;
 const z=A.length-1,t0=A[0][0],D=.005,n=Math.max(1,Math.ceil((A[z][0]-t0)/D)),vow=new Float32Array(n+1),{pos,voiced}=an.marks,sr=an.marks.sr;
 // how freely each moment may be stretched
 if(sr){let k=0;const v=new Uint8Array(n+1);for(let i=0;i<=n;i++){const p=(t0+i*D)*sr;while(k<pos.length-1&&pos[k+1]<=p)k++;v[i]=voiced[k]}
  let r=0;const G=9;for(let i=0;i<=n;i++){r=v[i]?r+1:0;vow[i]=Math.min(1,r/G)}r=0;for(let i=n;i>=0;i--){r=v[i]?r+1:0;vow[i]=Math.min(vow[i],Math.min(1,r/G))}for(let i=0;i<=n;i++)vow[i]=.12+.88*vow[i]}else vow.fill(1);
 const S=new Float64Array(n+1);S[0]=out[0];const own=D*o.rate;
 for(let q=0;q<z;q++){const a=Math.round((A[q][0]-t0)/D),b=Math.max(a+1,Math.min(n,Math.round((A[q+1][0]-t0)/D))),m=b-a,want=out[q+1]-S[a];
  // The letters at both ends of a note keep almost their own length; its steady middle takes the change.
  const len=m*D,head=Math.min(.14,len*.35),foot=Math.min(.11,len*.28),w=new Float64Array(m);let sum=0;
  for(let i=0;i<m;i++){const x=(i+.5)*D,e=Math.min(1,Math.max(0,x-head*.6)/(head*.8),Math.max(0,len-x-foot*.6)/(foot*.8));w[i]=vow[Math.min(n,a+i)]*(.04+.96*e);sum+=w[i]}
  // When the middle is too short to lose that much, the rest waits for the next note instead of eating letters.
  let top=0;for(const v of w)top=Math.max(top,v);const g=Math.min(3.5,Math.max(-.72,(want/own-m)/(sum||1)*top))/(top||1);
  for(let i=0;i<m&&a+i<n;i++)S[a+i+1]=S[a+i]+(1+g*w[i])*own}
 for(let i=1;i<=n;i++)if(S[i]<=S[i-1])S[i]=S[i-1]+own;
 let k=0;const last=S[n];
 return s=>{if(s<=S[0])return t0+(s-S[0])/o.rate;if(s>=last)return t0+n*D+(s-last)/o.rate;
  if(S[k]>s)k=0;if(S[Math.min(n,k+400)]<=s){let a=k,b=n;while(b-a>1){const m=(a+b)>>1;S[m]<=s?a=m:b=m}k=a}while(k<n-1&&S[k+1]<=s)k++;
  const w=S[k+1]-S[k];return t0+(k+(w>1e-9?(s-S[k])/w:0))*D}}

// Makes the sound in pieces, so speed, key and correction can change while it plays.
// chunk(start, n, song, semis, c, t): n samples from sample `start`; song(sample) gives the song second there.
function player(x,sr,an,o){
 an.marks.sr=sr;const {pos,per,voiced}=an.marks,M=Math.ceil(sr/50);let to=null,tail=new Float32Array(0),j=0,w=null,wc=-1,gap=0,was=-1;
 // breath and consonants: a repeated piece would buzz, so each repeat starts somewhere else nearby
 let seed=1;const rnd=()=>(seed=seed*16807%2147483647)/2147483647-.5;
 return function chunk(start,n,song,semi,c,t){
  if(wc!==t){w=warp(an,o,t);wc=t}
  if(to===null||to<start){to=start+M;tail=new Float32Array(0);gap=0;was=-1} // a fresh start or a skipped piece: fade in, never cut in
  const acc=new Float32Array(n+3*M);acc.set(tail);
  while(to<start+n+M){
   const u=w(song(to))*sr;
   if(!(u>0&&u<x.length)){to+=sr*.005;gap=0;was=-1;continue}
   while(j&&pos[j]>u)j--;while(j<pos.length-1&&pos[j+1]<=u)j++;if(j<pos.length-1&&pos[j+1]-u<u-pos[j])j++;
   const P=per[j],q=pos[j]/sr/HOP,q0=Math.min(an.shift.length-1,Math.floor(q)),q1=Math.min(an.shift.length-1,q0+1),sh=(an.shift[q0]||0)+((an.shift[q1]||0)-(an.shift[q0]||0))*(q-q0),f=voiced[j]?2**((semi+c*sh)/12):1;
   // each side of the piece reaches to its neighbour, so together they always add up to the same loudness
   const step=P/f,lim=v=>Math.min(M,Math.max(.75*P,Math.min(1.2*P,v))),L=lim(gap||step),R=lim(step),g=Math.sqrt(Math.min(1.4,step/P));
   const m=Math.round(pos[j]+(voiced[j]?0:j===was?rnd()*2*P:u-pos[j])),a=Math.round(to-start);was=j;
   for(let i=-Math.floor(L);i<=R;i++){const k=a+i;if(k>=0&&k<acc.length)acc[k]+=(x[m+i]||0)*g*(.5+.5*Math.cos(Math.PI*i/(i<0?L:R)))}
   to+=step;gap=step}
  tail=acc.slice(n);return acc.subarray(0,n)}}

// ---- taking the room out of a recording: rumble below the voice, and steady noise such as a fan ----
function fft(re,im,back){const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t}}
 for(let L=2;L<=n;L*=2){const h=L/2,s=n/L,T=twiddle(n);for(let i=0;i<n;i+=L)for(let k=0;k<h;k++){const c=T[0][k*s],d=back?T[1][k*s]:-T[1][k*s],p=i+k,q=p+h,a=re[q]*c-im[q]*d,b=re[q]*d+im[q]*c;re[q]=re[p]-a;im[q]=im[p]-b;re[p]+=a;im[p]+=b}}
 if(back)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n}}
const tw={},twiddle=n=>tw[n]||(tw[n]=[Float64Array.from({length:n/2},(_,k)=>Math.cos(2*Math.PI*k/n)),Float64Array.from({length:n/2},(_,k)=>Math.sin(2*Math.PI*k/n))]);
// Some computers lose a block of microphone sound now and then (128 samples, about 3 ms) and leave silence there, which pops.
// The missing piece is worked out from the sound on both sides: each sample is predicted from its neighbours (linear prediction, least squares).
function holes(x,sr,quiet=1.6/32767,least=60){
 const out=[],W=Math.round(sr*.006),rms=(a,b)=>{let s=0,c=0;for(let i=Math.max(0,a);i<Math.min(x.length,b);i++){s+=x[i]*x[i];c++}return c?Math.sqrt(s/c):0};
 for(let i=0;i<x.length;i++){if(Math.abs(x[i])>quiet)continue;let e=i;while(e<x.length&&Math.abs(x[e])<=quiet)e++;
  if(e-i>=least&&e-i<sr*.06&&Math.min(rms(i-W,i),rms(e,e+W))>Math.max(.004,quiet*8)){
   // a longer silence counts only when the sound is cut off; before a t or a p it dies away
   const far=Math.round(sr*.03),cut=e-i<sr*.02||(rms(i-W/2|0,i)>.4*rms(i-far,i-W)&&rms(e,e+(W/2|0))>.4*rms(e+W,e+far));if(cut)out.push([i,e])};i=e}
 return out}
// A held note repeats itself with every swing of the vocal cords. So the sound before the hole is carried on, swing by swing, at the
// pace that fits the sound after it, the same is done backwards, and one fades into the other. Says no if there is no steady tone.
function carry(y,sr,a,b){
 const n=b-a,look=Math.round(sr*.02);if(a<look*2||b+look*2>y.length)return false;
 const like=(p,q,L)=>{let s=0,u=0,v=0;for(let i=0;i<L;i++){const f=y[p+i],g=y[q+i];s+=f*g;u+=f*f;v+=g*g}return u*v?s/Math.sqrt(u*v):0};
 const swing=(from,way)=>{let top=0,all=[];for(let P=Math.round(sr*.0009);P<sr*.0145;P++){const L=Math.max(P,Math.round(sr*.006)),c=way<0?like(from-L,from-L-P,L):like(from,from+P,L);all.push([P,c]);if(c>top)top=c}
  if(top<.6)return 0;const i=all.findIndex((v,i)=>v[1]>top*.93&&(!i||v[1]>=all[i-1][1])&&(i+1>=all.length||v[1]>=all[i+1][1]));return i<0?0:all[i][0]};
 const Pl=swing(a,-1),Pr=swing(b,1);if(!Pl||!Pr)return false;
 // sound i samples past the edge, if each swing took Q samples instead of P
 const at=t=>{const i=Math.floor(t),f=t-i;return y[i]+(y[i+1]-y[i])*f};
 const on=(i,P,Q)=>{const w=i*P/Q;return at(a-P+((w%P)+P)%P)},back=(i,P,Q)=>{const w=i*P/Q;return at(b+P-1-((w%P)+P)%P)}; // i counts from the edge
 const fit=(P,other,f)=>{const W=Math.round(Math.max(P,sr*.004)),turns=(n+W/2)/P,room=Math.min(.12,.55/turns);let best=P,top=-2;
  for(let k=-40;k<=40;k++){const Q=P*(1+room*k/40);let s=0,u=0,v=0;for(let i=0;i<W;i+=2){const g=f(n+i,P,Q),h=other(i);s+=g*h;u+=g*g;v+=h*h}const c=(u*v?s/Math.sqrt(u*v):0)-.04*Math.abs(k/40);if(c>top){top=c;best=Q}}return[best,top]};
 const[Ql,cl]=fit(Pl,i=>y[b+i],on),[Qr,cr]=fit(Pr,i=>y[a-1-i],back);if(Math.max(cl,cr)<.3)return false;
 const z=new Float32Array(n);for(let i=0;i<n;i++){const w=.5-.5*Math.cos(Math.PI*(i+.5)/n),l=on(i,Pl,Ql),r=back(n-1-i,Pr,Qr);z[i]=cl<.3?r:cr<.3?l:l*(1-w)+r*w}
 // no step at the edges
 const e=Math.min(24,n>>2),dl=y[a-1]+(y[a-1]-y[a-2])-z[0],dr=y[b]-(y[b+1]-y[b])-z[n-1];for(let i=0;i<e;i++){z[i]+=dl*(1-i/e)**2;z[n-1-i]+=dr*(1-i/e)**2}
 y.set(z,a);return true}
function mend(x,sr,quiet,least){
 const list=holes(x,sr,quiet,least);if(!list.length)return x;const y=x.slice(),O=60;
 for(const[a0,b0]of list){
  const a=Math.max(O,a0-4),b=Math.min(x.length-O,b0+4),n=b-a;if(n<1||carry(y,sr,a,b))continue;const side=Math.round(sr*.02),lo=Math.max(0,a-side),hi=Math.min(x.length,b+side);
  for(let i=a;i<b;i++)y[i]=0;
  for(let turn=0;turn<4;turn++){
   // how this voice moves from sample to sample, first from the two sides only, then with the filled piece as well
   const R=new Float64Array(O+1),c=new Float64Array(O+1);c[0]=1;
   const parts=turn?[[lo,hi]]:[[lo,a],[b,hi]];
   for(const[p,q]of parts){const L=q-p,w=i=>.5-.5*Math.cos(2*Math.PI*(i-p+.5)/L);for(let k=0;k<=O;k++)for(let i=p+k;i<q;i++)R[k]+=y[i]*w(i)*y[i-k]*w(i-k)}
   R[0]=R[0]*(1+1e-7)+1e-12;let E=R[0];
   for(let m=1;m<=O;m++){let r=R[m];for(let k=1;k<m;k++)r+=c[k]*R[m-k];r=-r/E;const old=c.slice();for(let k=1;k<m;k++)c[k]=old[k]+r*old[m-k];c[m]=r;E*=1-r*r}
   const r=new Float64Array(O+1);for(let k=0;k<=O;k++)for(let i=0;i+k<=O;i++)r[k]+=c[i]*c[i+k];
   // solve for the missing samples (banded, positive)
   const L=[],z=new Float64Array(n);
   for(let i=0;i<n;i++){let s=0;for(let k=-O;k<=O;k++){const p=a+i+k;if(p<a||p>=b)s-=r[Math.abs(k)]*(y[p]||0)}
    const row=L[i]=new Float64Array(O+1),from=Math.max(0,i-O); // row[k] = L(i,i-k)
    for(let j=from;j<=i;j++){let v=r[i-j]+(i===j?r[0]*1e-9:0);for(let k=Math.max(from,j-O);k<j;k++)v-=row[i-k]*L[j][j-k];if(i===j)row[0]=Math.sqrt(Math.max(v,1e-15));else row[i-j]=v/L[j][0]}
    for(let j=from;j<i;j++)s-=row[i-j]*z[j];z[i]=s/row[0]}
   for(let i=n-1;i>=0;i--){let s=z[i];for(let j=i+1;j<Math.min(n,i+O+1);j++)s-=L[j][j-i]*z[j];z[i]=s/L[i][0]}
   for(let i=0;i<n;i++)y[a+i]=z[i]}}
 return y}

// low: the lowest note sung (Hz). The recording itself is kept; this makes a cleaned copy.
async function clean(x,sr,low){
 x=mend(x,sr);
 const N=2**Math.round(Math.log2(sr*.043)),H=N/4,B=N/2+1,F=Math.floor((x.length+N)/H),win=Float64Array.from({length:N},(_,i)=>Math.sin(Math.PI*(i+.5)/N)),P=new Float32Array(F*B),re=new Float64Array(N),im=new Float64Array(N);
 const load=f=>{const a=f*H-N+H;for(let i=0;i<N;i++){re[i]=(x[a+i]||0)*win[i];im[i]=0}fft(re,im)};
 const loud=new Float32Array(F),from=Math.max(1,Math.floor(low*.7/sr*N));
 for(let f=0;f<F;f++){load(f);let e=0;for(let b=0;b<B;b++){const p=re[b]*re[b]+im[b]*im[b];P[f*B+b]=p;if(b>=from)e+=p}loud[f]=e;if(f%200===0)await pause()}
 // the noise: what is left in the quietest moments that aren't pure silence
 const order=[...loud.keys()].filter(f=>f>4&&f<F-5&&loud[f]>1e-9).sort((a,b)=>loud[a]-loud[b]),quiet=order.slice(0,Math.max(12,Math.round(order.length*.06)));if(quiet.length<12)return x.slice();
 const noise=new Float64Array(B),raw=new Float64Array(B);for(let b=0;b<B;b++){let s=0;for(const f of quiet)s+=P[f*B+b];raw[b]=s/quiet.length}
 for(let b=0;b<B;b++){let s=0,c=0;for(let k=-3;k<=3;k++)if(raw[b+k]!==undefined){s+=raw[b+k];c++}noise[b]=s/c}
 // a recording that never goes quiet gives no picture of its noise; then only the rumble goes
 const mid=loud[order[order.length>>1]],q=quiet.reduce((s,f)=>s+loud[f],0)/quiet.length,depth=q<mid*.06?1:q<mid*.2?.5:0;
 const out=new Float32Array(x.length+2*N),g=new Float64Array(B).fill(1),G=new Float64Array(B),FLOOR=.1,cut=low*.72/sr*N;
 for(let f=0;f<F;f++){
  for(let b=0;b<B;b++){let p=0,c=0;for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++){const ff=f+u,bb=b+v;if(ff>=0&&ff<F&&bb>=0&&bb<B){p+=P[ff*B+bb];c++}}p/=c;
   const s=Math.max(0,1-(2.2*noise[b]/(p+1e-20)));let k=Math.max(FLOOR,Math.sqrt(s));k=1-depth*(1-k);
   G[b]=k*(1/Math.sqrt(1+(cut/Math.max(b,.3))**8))}
  for(let b=0;b<B;b++)g[b]=G[b]>g[b]?g[b]+(G[b]-g[b])*.75:g[b]+(G[b]-g[b])*.35; // opens quickly for a consonant, closes gently
  load(f);for(let b=0;b<B;b++){re[b]*=g[b];im[b]*=g[b];if(b&&b<B-1){re[N-b]=re[b];im[N-b]=-im[b]}}
  fft(re,im,true);const a=f*H-N+H;for(let i=0;i<N;i++){const p=a+i;if(p>=0&&p<x.length)out[p]+=re[i]*win[i]*.5}
  if(f%100===0)await pause()}
 return out.slice(0,x.length)}

// How loud it seems to the ear (A-weighting), on average over the singing and not the rests.
const EAR=[20.6,20.6,107.7,737.9],ear=f=>EAR.reduce((g,c)=>g*f/Math.hypot(f,c),1);
function loudness(x,sr){const z=EAR.map(c=>[0,0,1/(1+2*Math.PI*c/sr)]),B=Math.round(sr*.1),e=[];let s=0;
 for(let i=0;i<x.length;i++){let v=x[i];for(const q of z){const y=q[2]*(q[1]+v-q[0]);q[0]=v;q[1]=y;v=y}s+=v*v;if((i+1)%B===0){e.push(s/B);s=0}}
 const mean=a=>a.length?a.reduce((p,q)=>p+q,0)/a.length:0,m=mean(e.filter(v=>v>1e-9));return Math.sqrt(mean(e.filter(v=>v>m*.1)))}
root.Voice={VERSION,clean,mend,holes,ear,loudness,analyse,player,warp,track,HOP};
})(typeof window==='undefined'?globalThis:window);
