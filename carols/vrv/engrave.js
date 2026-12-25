// Draws a carol's sheet music in the browser with Verovio, in any key and with any mix of parts.
// The music for each carol is in vrv/<carol id>.xml (MEI, made from the book's notes by tomei.py).
// Needs vrv/parts.js. Usage: Engrave.svgs(carol, {mask:'SATB', lyrics:true, tr:0, width:800}) -> Promise<[svg text]>
//   width: draw one tall page that fits that many CSS pixels; omit for US letter pages (for printing).
window.Engrave=(()=>{
  let tkP=null;const mei={};
  const VRV=['C','Db','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
  function load(){
    if(tkP)return tkP;
    tkP=new Promise((res,rej)=>{
      const ready=()=>{try{res(new verovio.toolkit())}catch(e){rej(e)}};
      const s=document.createElement('script');s.src='vrv/verovio-toolkit-wasm.js';
      s.onload=()=>{if(!window.verovio)return rej(new Error('no verovio'));
        if(verovio.module.calledRun)ready();else verovio.module.onRuntimeInitialized=ready};
      s.onerror=()=>rej(new Error('could not load verovio'));
      document.head.appendChild(s);
    });
    tkP.catch(()=>{tkP=null});
    return tkP;
  }
  const getMei=id=>mei[id]||(mei[id]=fetch('vrv/'+id+'.xml').then(r=>{if(!r.ok)throw new Error('no music');return r.text()}).catch(e=>{delete mei[id];throw e}));
  function rootOf(key){ // "fis major" -> 6
    const n=key.split(' ')[0];let r={c:0,d:2,e:4,f:5,g:7,a:9,b:11}[n[0]];
    if(n.endsWith('is'))r+=1;else if(n.length>1&&n.endsWith('s'))r-=1;
    return r;
  }
  function transposeTo(carol,tr){if(!tr)return '';return (tr<0?'-':'')+VRV[((rootOf(carol.key)+tr)%12+12)%12]}
  let queue=Promise.resolve();
  function svgs(carol,o){
    // one toolkit draws one thing at a time
    const job=queue.then(async()=>{
      const [tk,text]=await Promise.all([load(),getMei(carol.id)]);
      const screen=!!o.width,data=meiParts(text.replace(/<verse [^>]*type="echo"[^>]*>.*?<\/verse>/g,''),o.mask||'SATB',o.lyrics!==false,DOMParser,XMLSerializer);
      // on paper: if a song spills onto a second page by a little, draw it smaller so it fits on one
      // first close up the space between lines, then shrink a little; words keep room between them
      const tries=screen?[[o.width<600?31:40,12,50]]:[[100,14,130],[100,8,100],[100,4,80],[94,4,80],[88,4,80],[82,4,80],[76,4,80]];
      for(const [scale,gap,mv] of tries){
        const k=screen?1:100/scale; // paper sizes stay a letter page whatever the scale
        tk.setOptions({
          scale,breaks:'auto',footer:'none',header:'auto',mnumInterval:1,lyricSize:4.2,
          pageWidth:screen?Math.round(o.width*100/scale):Math.round(2159*k),pageHeight:screen?60000:Math.round(2794*k),adjustPageHeight:screen,
          pageMarginLeft:screen?50:Math.round(150*k),pageMarginRight:screen?50:Math.round(150*k),pageMarginTop:screen?50:Math.round(mv*k),pageMarginBottom:screen?50:Math.round(mv*k),
          spacingSystem:gap,lyricWordSpace:screen?1.2:2,transpose:transposeTo(carol,o.tr|0)
        });
        tk.loadData(data);
        if(screen||tk.getPageCount()===1)break;
      }
      if(!screen&&tk.getPageCount()>1){tk.setOptions({scale:100,pageWidth:2159,pageHeight:2794,pageMarginLeft:150,pageMarginRight:150,pageMarginTop:130,pageMarginBottom:130,spacingSystem:14});tk.loadData(data)}
      const out=[];for(let p=1,n=tk.getPageCount();p<=n;p++)out.push(tk.renderToSVG(p));
      // the pickup bar is bar 0 in the book, which prints no number for it
      return out.map(s=>s.replace(/<g [^>]*class="mNum[^"]*"[^>]*>\s*<text[^>]*>\s*(<tspan[^>]*>\s*)*0\s*(<\/tspan>\s*)*<\/text>\s*<\/g>/,''));
    });
    queue=job.catch(()=>{});
    return job;
  }
  // Keep one verse's words: a note with that verse keeps only it; a note with a single verse
  // (a refrain everyone sings) keeps it; others lose their words.
  function oneVerse(text,v){
    const doc=new DOMParser().parseFromString(text,'text/xml'),NS='http://www.music-encoding.org/ns/mei';
    for(const n of Array.from(doc.getElementsByTagNameNS(NS,'note'))){
      const vs=Array.from(n.childNodes).filter(c=>c.localName==='verse');if(!vs.length)continue;
      const keep=vs.find(x=>x.getAttribute('n')===String(v))||(vs.length===1?vs[0]:null);
      vs.forEach(x=>{if(x!==keep)n.removeChild(x)});
      if(keep){keep.setAttribute('n','1');for(const l of Array.from(keep.getElementsByTagNameNS(NS,'label')))l.parentNode.removeChild(l)}
    }
    return new XMLSerializer().serializeToString(doc);
  }

  // A count-in bar in front: one x note per click, labelled with the beat numbers.
  function addCount(text,c){
    const doc=new DOMParser().parseFromString(text,'text/xml'),NS='http://www.music-encoding.org/ns/mei';
    const first=doc.getElementsByTagNameNS(NS,'measure')[0];if(!first)return text;
    const m=first.cloneNode(true);m.setAttribute('n','0');m.setAttribute('metcon','false');m.removeAttribute('xml:id');
    for(const e of Array.from(m.childNodes))if(e.nodeType===1&&e.localName!=='staff')m.removeChild(e);
    let done=false;
    for(const st of Array.from(m.getElementsByTagNameNS(NS,'staff'))){
      st.removeAttribute('xml:id');
      const layers=Array.from(st.childNodes).filter(e=>e.localName==='layer');
      for(const l of layers){
        const real=!done&&Array.from(l.getElementsByTagNameNS(NS,'note')).some(n=>n.getAttribute('type')!=='lyrcarrier');
        if(!real){st.removeChild(l);continue}
        done=true;l.removeAttribute('xml:id');while(l.firstChild)l.removeChild(l.firstChild);
        const treble=st.getAttribute('n')==='1';
        c.labels.forEach((lab,i)=>{const n=doc.createElementNS(NS,'note');n.setAttribute('xml:id','cnt'+i);n.setAttribute('dur',c.dur);
          n.setAttribute('pname',treble?'b':'d');n.setAttribute('oct',treble?'4':'3');n.setAttribute('head.shape','x');n.setAttribute('stem.len','0');
          const v=doc.createElementNS(NS,'verse');v.setAttribute('n','1');const y=doc.createElementNS(NS,'syl');y.textContent=lab;v.appendChild(y);n.appendChild(v);l.appendChild(n)});
      }
      if(!st.getElementsByTagNameNS(NS,'layer').length)m.removeChild(st);
    }
    first.parentNode.insertBefore(m,first);
    return new XMLSerializer().serializeToString(doc);
  }

  // All verses one after another on one line, each with only its own words. Copies get ids ending _v2, _v3...
  function allVerses(text,n){
    const NS='http://www.music-encoding.org/ns/mei',P=new DOMParser();
    const doc=P.parseFromString(oneVerse(text,1),'text/xml'),ms=()=>Array.from(doc.getElementsByTagNameNS(NS,'measure'));
    const parent=ms()[0].parentNode;
    const dbl=()=>{const all=ms(),last=all[all.length-1];last.setAttribute('right','dbl')};
    for(let v=2;v<=n;v++){
      dbl();
      const d2=P.parseFromString(oneVerse(text,v),'text/xml');
      for(const m of Array.from(d2.getElementsByTagNameNS(NS,'measure'))){
        for(const e of [m,...m.getElementsByTagName('*')]){
          const id=e.getAttribute('xml:id');if(id)e.setAttribute('xml:id',id+'_v'+v);
          for(const a of ['startid','endid'])if(e.getAttribute(a))e.setAttribute(a,e.getAttribute(a)+'_v'+v);
        }
        parent.appendChild(doc.importNode(m,true));
      }
    }
    return new XMLSerializer().serializeToString(doc);
  }
  // One part on a single endless line, one verse of words, plus when each note starts.
  // -> {svg, times:[{q (quarter beats from the first note), on:[ids]}]}
  function line(carol,o){
    const job=queue.then(async()=>{
      const [tk,text]=await Promise.all([load(),getMei(carol.id)]);
      tk.setOptions({scale:40,breaks:'none',spacingLinear:.6,lyricWordSpace:3.2,footer:'none',header:'none',mnumInterval:1,lyricSize:4.6,
        pageWidth:60000,pageHeight:3000,adjustPageHeight:true,adjustPageWidth:true,
        pageMarginLeft:40,pageMarginRight:400,pageMarginTop:20,pageMarginBottom:20,transpose:transposeTo(carol,o.tr|0)});
      const n=o.verses||1,base=meiParts(text,o.part||'S',true,DOMParser,XMLSerializer);let mei=n>1?allVerses(base,n):oneVerse(base,o.verse||1);if(o.count)mei=addCount(mei,o.count);tk.loadData(mei);
      // notes that only continue a tie: the singer keeps holding, so they are not new notes
      const tied=[...mei.matchAll(/<note\b[^>]*>/g)].map(m=>m[0]).filter(t=>/\stie="[mt]"/.test(t)).map(t=>(t.match(/xml:id="([^"]+)"/)||[])[1]).filter(Boolean);
      const svg=tk.renderToSVG(1).replace(/<g [^>]*class="mNum[^"]*"[^>]*>\s*<text[^>]*>\s*(<tspan[^>]*>\s*)*0\s*(<\/tspan>\s*)*<\/text>\s*<\/g>/g,'');
      let tm=tk.renderToTimemap();if(typeof tm==='string')tm=JSON.parse(tm);
      const times=tm.filter(e=>e.on&&e.on.length).map(e=>({q:e.qstamp,on:e.on}));
      // where each verse starts on the line
      const starts=[];for(let v=1;v<=n;v++){const t=times.find(t=>t.on.some(id=>v>1?id.endsWith('_v'+v):!/^cnt/.test(id)&&!/_v\d+$/.test(id)));starts.push(t?t.q:0)}
      // the notes and rests of the part the ball follows (o.ball: S, A, T or B)
      const mine=[];if(o.ball){const NS='http://www.music-encoding.org/ns/mei',d=new DOMParser().parseFromString(text,'text/xml');
        const [sn,ln]={S:['1','1'],A:['1','2'],T:['2','1'],B:['2','2']}[o.ball];
        for(const st of Array.from(d.getElementsByTagNameNS(NS,'staff')))if(st.getAttribute('n')===sn)
          for(const l of Array.from(st.childNodes))if(l.localName==='layer'&&l.getAttribute('n')===ln)
            for(const e of Array.from(l.getElementsByTagName('*')))if(/^(note|rest|chord)$/.test(e.localName)&&e.getAttribute('xml:id')){
              const id=e.getAttribute('xml:id');mine.push(id);for(let v=2;v<=n;v++)mine.push(id+'_v'+v)}}
      return {svg,tied,times,starts,mine};
    });
    queue=job.catch(()=>{});
    return job;
  }
  return {load,svgs,line};
})();
