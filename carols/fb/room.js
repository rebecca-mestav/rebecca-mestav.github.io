// Singing room over Firebase Realtime Database: one shared "state" plus a list of singers.
import {initializeApp} from './firebase-app.js';
import {getDatabase,ref,onValue,set,update,remove,onDisconnect,serverTimestamp} from './firebase-database.js';
export async function connect(config,code,me){
  const app=initializeApp(config,'carols'),db=getDatabase(app);
  let offset=0;onValue(ref(db,'.info/serverTimeOffset'),s=>{offset=s.val()||0});
  const base='rooms/'+code,id=Math.random().toString(36).slice(2,10);
  const mine=ref(db,`${base}/singers/${id}`);
  const subs=[];
  onValue(ref(db,'.info/connected'),s=>{if(s.val()){onDisconnect(mine).remove();set(mine,{...me,t:serverTimestamp()})}});
  return {
    id,
    serverNow:()=>Date.now()+offset,
    setState:st=>set(ref(db,base+'/state'),st),
    onState:cb=>subs.push(onValue(ref(db,base+'/state'),s=>cb(s.val()))),
    setMe:p=>update(mine,p),
    onSingers:cb=>subs.push(onValue(ref(db,base+'/singers'),s=>cb(s.val()||{}))),
    leave:()=>{subs.forEach(u=>u());remove(mine)}
  };
}
