// Test stand-in for room.js: tabs of one browser share a room through BroadcastChannel.
// ?skew=ms pretends this device's clock is off by that much.
export async function connect(config,code,me){
  const skew=+(new URLSearchParams(location.search).get('skew')||0);
  const bc=new BroadcastChannel('room-'+code),id=Math.random().toString(36).slice(2,10);
  let state=JSON.parse(localStorage.getItem('fake-state-'+code)||'null'),singers={},sc=[],ss=[];
  const fire=()=>{ss.forEach(f=>f(state))},fireS=()=>sc.forEach(f=>f({...singers}));
  singers[id]=me;
  bc.onmessage=e=>{const m=e.data;
    if(m.t==='state'){state=m.v;fire()}
    if(m.t==='me'){if(m.v)singers[m.id]=m.v;else delete singers[m.id];fireS();if(m.hello)bc.postMessage({t:'me',id,v:singers[id]})}};
  bc.postMessage({t:'me',id,v:me,hello:1});
  addEventListener('pagehide',()=>bc.postMessage({t:'me',id,v:null}));
  return {id,resync:()=>{},serverNow:()=>Date.now()-skew,
    setState:v=>{state=v;localStorage.setItem('fake-state-'+code,JSON.stringify(v));bc.postMessage({t:'state',v});setTimeout(fire,30)},
    onState:f=>{ss.push(f);setTimeout(()=>f(state),10)},
    setMe:p=>{Object.assign(singers[id],p);bc.postMessage({t:'me',id,v:singers[id]});fireS()},
    onSingers:f=>{sc.push(f);setTimeout(()=>f({...singers}),10)},
    leave:()=>{bc.postMessage({t:'me',id,v:null});bc.close()}};
}
