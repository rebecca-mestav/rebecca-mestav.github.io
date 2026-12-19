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
  const clk=ref(db,`${base}/clock/${id}`);let best=null,left=true;
  async function sample(){const t0=Date.now();await set(clk,serverTimestamp());const t1=Date.now();const v=(await get(clk)).val();
    if(typeof v!=='number')return;const rtt=t1-t0,o=v-(t0+t1)/2;
    if(!best||rtt<=best.rtt||Date.now()-best.at>120000)best={rtt,o,at:Date.now()}}
  (async()=>{left=false;for(let i=0;i<6&&!left;i++){try{await sample()}catch(e){}}
    const again=async()=>{if(left)return;for(let i=0;i<3&&!left;i++){try{await sample()}catch(e){}}setTimeout(again,45000)};setTimeout(again,45000)})();
  onValue(ref(db,'.info/connected'),s=>{if(s.val()){onDisconnect(mine).remove();onDisconnect(clk).remove();set(mine,{...me,t:serverTimestamp()})}});
  return {
    id,
    serverNow:()=>Date.now()+(best?best.o:offset),
    clock:()=>best&&{rtt:best.rtt,offset:Math.round(best.o),firebase:offset},
    setState:st=>set(ref(db,base+'/state'),st),
    onState:cb=>subs.push(onValue(ref(db,base+'/state'),s=>cb(s.val()))),
    setMe:p=>update(mine,p),
    onSingers:cb=>subs.push(onValue(ref(db,base+'/singers'),s=>cb(s.val()||{}))),
    leave:()=>{left=true;subs.forEach(u=>u());remove(mine);remove(clk)}
  };
}
