// Filter an MEI score (2 staves: S/A layers 1/2 on staff 1, T/B on staff 2) to the chosen parts.
// mask: string of S,A,T,B; lyrics: bool. Returns MEI text.
function meiParts(meiText, mask, lyrics, DOMParserImpl, XMLSerializerImpl){
  const doc=new DOMParserImpl().parseFromString(meiText,'text/xml');
  const NS='http://www.music-encoding.org/ns/mei';
  const kids=el=>Array.from(el.childNodes).filter(n=>n.nodeType===1);
  const all=(el,tag)=>Array.from(el.getElementsByTagNameNS(NS,tag));
  const up=['S','A'].filter(p=>mask.includes(p)), lo=['T','B'].filter(p=>mask.includes(p));
  const want={1:{1:mask.includes('S'),2:mask.includes('A')},2:{1:mask.includes('T'),2:mask.includes('B')}};
  const lyrStaff=up.length?'1':'2';
  const removed=new Set();
  const drop=el=>{all(el,'*').forEach(e=>{const id=e.getAttribute('xml:id');if(id)removed.add(id)});el.parentNode.removeChild(el)};
  for(const m of all(doc,'measure')){
    const staves=all(m,'staff');
    const st={};staves.forEach(s=>st[s.getAttribute('n')]=s);
    const sop=kids(st['1']).find(l=>l.getAttribute('n')==='1');
    let carrier=null;
    if(lyrics && !want[1][1]){
      // keep soprano rhythm as an invisible lyric carrier
      carrier=sop;
      for(const n of all(carrier,'note')){n.setAttribute('type','lyrcarrier');n.setAttribute('stem.dir','up');n.removeAttribute('tie');n.removeAttribute('accid')}
      for(const r of all(carrier,'rest')){const sp=doc.createElementNS(NS,'space');sp.setAttribute('dur',r.getAttribute('dur'));if(r.getAttribute('dots'))sp.setAttribute('dots',r.getAttribute('dots'));r.parentNode.replaceChild(sp,r)}
      for(const b of all(carrier,'beam')){while(b.firstChild)b.parentNode.insertBefore(b.firstChild,b);b.parentNode.removeChild(b)}
      all(carrier,'note').forEach(n=>removed.add(n.getAttribute('xml:id')));
      if(lyrStaff==='2') st['2'].appendChild(carrier);
      // park the hidden notes on the middle line so they add no ledger lines
      for(const n of all(carrier,'note')){n.setAttribute('pname',lyrStaff==='1'?'b':'d');n.setAttribute('oct',lyrStaff==='1'?'4':'3');n.removeAttribute('accid.ges')}
    }
    if(!lyrics) all(m,'verse').forEach(v=>v.parentNode.removeChild(v));
    for(const sn of ['1','2']) for(const l of kids(st[sn])){
      if(l===carrier) continue;
      const ln=l.getAttribute('n'); if(!want[sn][ln]) drop(l);
    }
    for(const c of all(m,'slur').concat(all(m,'tie'))){
      const s=c.getAttribute('startid').slice(1),e=c.getAttribute('endid').slice(1);
      if(removed.has(s)||removed.has(e)) c.parentNode.removeChild(c);
    }
    if(carrier){const used=kids(carrier.parentNode).filter(l=>l!==carrier).map(l=>l.getAttribute('n'));carrier.setAttribute('n',used.includes('1')?'3':'1')}
    if(!up.length) drop(st['1']);
    if(!lo.length) drop(st['2']);
  }
  for(const sd of all(doc,'staffDef')){
    const n=sd.getAttribute('n');
    if(n==='1'&&!up.length || n==='2'&&!lo.length) sd.parentNode.removeChild(sd);
    else { const lab=all(sd,'label')[0]; if(lab) lab.textContent=(n==='1'?up:lo).join(' '); }
  }
  return new XMLSerializerImpl().serializeToString(doc);
}
if(typeof module!=='undefined') module.exports={meiParts};
