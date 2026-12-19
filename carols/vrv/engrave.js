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
      const screen=!!o.width,scale=screen?(o.width<600?31:40):100;
      tk.setOptions({
        scale,breaks:'auto',footer:'none',header:'auto',mnumInterval:1,lyricSize:4.2,
        pageWidth:screen?Math.round(o.width*100/scale):2159,pageHeight:screen?60000:2794,adjustPageHeight:screen,
        pageMarginLeft:screen?50:150,pageMarginRight:screen?50:150,pageMarginTop:screen?50:130,pageMarginBottom:screen?50:130,
        spacingSystem:screen?12:14,transpose:transposeTo(carol,o.tr|0)
      });
      tk.loadData(meiParts(text,o.mask||'SATB',o.lyrics!==false,DOMParser,XMLSerializer));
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
  // One part on a single endless line, one verse of words, plus when each note starts.
  // -> {svg, times:[{q (quarter beats from the first note), on:[ids]}]}
  function line(carol,o){
    const job=queue.then(async()=>{
      const [tk,text]=await Promise.all([load(),getMei(carol.id)]);
      tk.setOptions({scale:40,breaks:'none',spacingLinear:.45,lyricWordSpace:2.4,footer:'none',header:'none',mnumInterval:1,lyricSize:4.6,
        pageWidth:60000,pageHeight:3000,adjustPageHeight:true,adjustPageWidth:true,
        pageMarginLeft:40,pageMarginRight:400,pageMarginTop:20,pageMarginBottom:20,transpose:transposeTo(carol,o.tr|0)});
      tk.loadData(oneVerse(meiParts(text,o.part||'S',true,DOMParser,XMLSerializer),o.verse||1));
      const svg=tk.renderToSVG(1).replace(/<g [^>]*class="mNum[^"]*"[^>]*>\s*<text[^>]*>\s*(<tspan[^>]*>\s*)*0\s*(<\/tspan>\s*)*<\/text>\s*<\/g>/,'');
      let tm=tk.renderToTimemap();if(typeof tm==='string')tm=JSON.parse(tm);
      return {svg,times:tm.filter(e=>e.on&&e.on.length).map(e=>({q:e.qstamp,on:e.on}))};
    });
    queue=job.catch(()=>{});
    return job;
  }
  return {load,svgs,line};
})();
