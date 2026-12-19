// Singing room over Firebase Realtime Database: one shared "state" plus a list of singers.
import {initializeApp,getApps} from './firebase-app.js';
import {getDatabase,ref,onValue,set,get,update,remove,onDisconnect,serverTimestamp} from './firebase-database.js';
export async function connect(config,code,me){
  const app=getApps().find(a=>a.name==='carols')||initializeApp(config,'carols'),db=getDatabase(app);
  let offset=0;onValue(ref(db,'.info/serverTimeOffset'),s=>{offset=s.val()||0});
  const base='rooms/'+code,id=Math.random().toString(36).slice(2,10);
  const mine=ref(db,`${base}/singers/${id}`);
  const subs=[];
  // Firebase's own offset ignores network delay, which on phones can be a few hundred ms.
  // Measure it ourselves: write the server's time, read it back, and keep the quickest round trip.
  // Keep the last dozen samples and trust the one with the quickest round trip. Phones often answer
  // slowly at first (radio waking up), so sample often for the first half minute, then every 20 s.
  const clk=ref(db,`${base}/clock/${id}`);let best=null,left=true,busy=false;const samples=[];
  async function sample(){const t0=Date.now();await set(clk,serverTimestamp());const t1=Date.now();const v=(await get(clk)).val();
    if(typeof v!=='number')return;samples.push({rtt:t1-t0,o:v-(t0+t1)/2});if(samples.length>12)samples.shift();
    best=samples.reduce((a,b)=>b.rtt<a.rtt?b:a)}
  async function burst(n){if(busy)return;busy=true;for(let i=0;i<n&&!left;i++){try{await sample()}catch(e){}}busy=false}
  (async()=>{left=false;await burst(8);let k=0;
    const again=async()=>{if(left)return;await burst(1);k++;setTimeout(again,k<10?3000:20000)};setTimeout(again,3000)})();
  onValue(ref(db,'.info/connected'),s=>{if(s.val()){onDisconnect(mine).remove();onDisconnect(clk).remove();set(mine,{...me,t:serverTimestamp()})}});
  return {
    id,
    serverNow:()=>Date.now()+(best?best.o:offset),
    clock:()=>best&&{rtt:best.rtt,offset:Math.round(best.o),firebase:offset,n:samples.length},
    resync:()=>burst(4),
    setState:st=>set(ref(db,base+'/state'),st),
    onState:cb=>subs.push(onValue(ref(db,base+'/state'),s=>cb(s.val()))),
    setMe:p=>update(mine,p),
    onSingers:cb=>subs.push(onValue(ref(db,base+'/singers'),s=>cb(s.val()||{}))),
    leave:()=>{left=true;subs.forEach(u=>u());remove(mine);remove(clk)}
  };
}
