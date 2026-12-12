'use strict';
/* ---------- XML des documents bureautiques ---------- */
const GROUPS=new Set(['p','si','is','comment','h']);
const LEAVES=new Set(['t','delText','instrText','v','f','author','oddHeader','oddFooter','evenHeader','evenFooter','firstHeader','firstFooter','creator','initial-creator']);
const ATTRS=new Set(['author','initials','userId','displayName','descr','title','tooltip','display','string-value']);
const BLANK_PNG=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4//8/AwAI/AL+p5qgoAAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
const parseXml=s=>new DOMParser().parseFromString(s,'application/xml');
function serialize(doc){ let s=new XMLSerializer().serializeToString(doc); if(!s.startsWith('<?xml')) s='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'+s; return s; }
const all=(d,ln)=>[...d.getElementsByTagName('*')].filter(e=>e.localName===ln);

function xmlGroups(doc,odf){
  const groups=new Map();
  const push=(g,part)=>{ if(!groups.has(g)) groups.set(g,[]); groups.get(g).push(part); };
  if(odf){
    const walk=(node,g)=>{
      for(const c of node.childNodes){
        if(c.nodeType===3){ if(g||c.textContent.trim()) push(g||c.parentNode,{el:c,text:c.textContent}); }
        else if(c.nodeType===1){
          const ln=c.localName;
          if(g&&(ln==='tab'||ln==='line-break'||ln==='s')) push(g,{virtual:true,text:ln==='tab'?'\t':ln==='s'?' ':'\n'});
          else walk(c,(ln==='p'||ln==='h')?c:g);
        }
      }
    };
    walk(doc.documentElement,null);
    return [...groups.values()];
  }
  for(const el of doc.getElementsByTagName('*')){
    const ln=el.localName;
    const virtual=(ln==='tab'||ln==='br'||ln==='cr')&&el.parentNode.localName==='r';
    if(!virtual){
      if(!LEAVES.has(ln)||el.children.length) continue;
      if(ln==='v'&&el.parentNode.getAttribute('t')!=='str') continue;
      if(ln==='f'&&el.textContent.includes('!')) continue;
    }
    let g=el.parentNode; while(g&&g.nodeType===1&&!GROUPS.has(g.localName)) g=g.parentNode;
    if(!g||g.nodeType!==1) g=el;
    push(g,virtual?{virtual:true,text:ln==='tab'?'\t':'\n'}:{el,text:el.textContent});
  }
  return [...groups.values()];
}
function patchGroup(parts,rangesFn){
  const full=parts.map(p=>p.text).join('');
  const ranges=rangesFn(full); if(!ranges.length) return false;
  let pos=0;
  for(const p of parts){
    const a=pos,b=pos+p.text.length; pos=b;
    if(p.virtual) continue;
    let out='',cur=a;
    for(const r of ranges){
      if(r.e<=a||r.s>=b) continue;
      if(r.s>cur) out+=full.slice(cur,r.s);
      if(r.s>=a) out+=r.r;
      cur=Math.min(r.e,b);
    }
    out+=full.slice(cur,b);
    if(out!==p.text){ p.el.textContent=out; if(p.el.localName==='t') p.el.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve'); }
  }
  return true;
}
const officeText=(d,odf)=>xmlGroups(d,odf).map(g=>g.map(p=>p.text).join('')).join('\n');
const CONTENT=/^(word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)|xl\/(sharedStrings|comments\d*|worksheets\/sheet\d+)|ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+|comments\/[^/]+)|content|styles)\.xml$/;
const SKIPCHECK=/(styles|numbering|fontTable|theme|settings|Content_Types|slideMaster|slideLayout|manifest)/i;

/* Excel : dates et numéros saisis comme nombres */
async function xlsxNumbers(zip){
  const read=async n=>zip.file(n)?parseXml(await zip.file(n).async('string')):null;
  const st=await read('xl/styles.xml'), dateStyle=new Set();
  if(st){
    const custom=new Set(all(st,'numFmt').filter(f=>/[yd]/i.test((f.getAttribute('formatCode')||'').replace(/\[[^\]]*\]|"[^"]*"/g,''))).map(f=>+f.getAttribute('numFmtId')));
    const xfs=all(st,'cellXfs')[0];
    if(xfs) all(xfs,'xf').forEach((x,i)=>{ const id=+x.getAttribute('numFmtId'); if((id>=14&&id<=17)||id===22||custom.has(id)) dateStyle.add(String(i)); });
  }
  const sst=await read('xl/sharedStrings.xml');
  const strings=sst?all(sst,'si').map(si=>all(si,'t').map(t=>t.textContent).join('')):[];
  let count=0; const now=new Date().getFullYear();
  for(const n of Object.keys(zip.files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n))){
    const d=await read(n), heads={}; let ch=false, first=true;
    for(const row of all(d,'row')){
      for(const c of all(row,'c')){
        const col=(c.getAttribute('r')||'').replace(/\d/g,''), v=all(c,'v')[0];
        if(first){ heads[col]=c.getAttribute('t')==='s'&&v?strings[+v.textContent]||'':c.textContent; continue; }
        if(!v) continue;
        if(c.getAttribute('t')&&c.getAttribute('t')!=='n') continue;
        const num=+v.textContent, h=norm(heads[col]||''); let kind=null;
        if(dateStyle.has(c.getAttribute('s'))){
          const y=new Date(Date.UTC(1899,11,30)+num*864e5).getUTCFullYear();
          if(OPT.allDates||/naiss|^ne|ddn/.test(h)||(y>=now-20&&y<=now-9)) kind='DATE';
        } else if(/\btel|portable|mobile/.test(h)&&num>1e7) kind='TEL';
        else if(/\bine\b|secu|allocataire|identifiant|\bnir\b/.test(h)&&num>1e4) kind='NUM';
        if(!kind) continue;
        const raw='#XLNUM:'+v.textContent;
        v.textContent='[['+tokenFor(codeFor(kind+':'+raw,kind),raw)+']]'; c.setAttribute('t','str'); ch=true; count++;
      }
      first=false;
    }
    if(ch) zip.file(n,serialize(d));
  }
  return count;
}

async function processOffice(buf,mode){
  const zip=await JSZip.loadAsync(buf);
  const names=Object.keys(zip.files).filter(n=>!zip.files[n].dir);
  const odf=names.includes('content.xml')&&names.includes('mimetype');
  const rep={warnings:[],leaks:[],unknown:new Set(),found:new Set(),text:'',count:0};
  const warn=m=>{ if(!rep.warnings.includes(m)) rep.warnings.push(m); };
  const mask=mode==='mask';
  if(mask&&names.includes('xl/workbook.xml')){ const k=await xlsxNumbers(zip); if(k) warn(k+' date(s) ou numéro(s) saisis comme nombres dans Excel ont été masqués.'); }
  const xmls=[];
  for(const n of names) if(/\.(xml|rels|vml)$/i.test(n)) xmls.push([n,await zip.file(n).async('string')]);
  const ix=mask?buildIndex():null, seen=new Set();
  if(mask) for(const [n,s] of xmls) if(n.endsWith('.xml')&&CONTENT.test(n)) findSpans(officeText(parseXml(s),odf),ix,seen);
  const fn=mask?(t=>{const r=maskRanges(t,ix,seen); rep.count+=r.length; return r;}):(t=>restoreRanges(t,rep));
  const renamed=[];
  for(const [n,s] of xmls){
    if(n.endsWith('.rels')){
      if(mask){
        const d=parseXml(s); let ch=false;
        for(const r of all(d,'Relationship')) if(r.getAttribute('TargetMode')==='External'){ r.setAttribute('Target',/^mailto:/i.test(r.getAttribute('Target'))?'mailto:masque@invalid':'https://lien-masque.invalid/'); ch=true; }
        if(ch){ zip.file(n,serialize(d)); warn('Les liens externes du document ont été neutralisés.'); }
      }
      continue;
    }
    const d=parseXml(s);
    if(d.getElementsByTagName('parsererror').length){ warn('⚠ Partie illisible non traitée : '+n); continue; }
    let ch=false;
    if(mask&&OPT.revisions){
      for(const el of [...all(d,'del'),...all(d,'moveFrom'),...all(d,'tracked-changes')]) if(el.prefix==='w'||el.localName==='tracked-changes'){ if(el.textContent.trim()) warn('L’historique des modifications (texte supprimé) a été effacé.'); el.remove(); ch=true; }
      for(const el of [...all(d,'ins'),...all(d,'moveTo')]) if(el.prefix==='w'){ while(el.firstChild) el.parentNode.insertBefore(el.firstChild,el); el.remove(); ch=true; }
    }
    if(mask&&OPT.comments&&(/comments\d*\.xml$/.test(n))){ for(const t of all(d,'t')) t.textContent=''; ch=true; warn('Le texte des commentaires a été vidé.'); }
    if(mask&&OPT.comments&&odf) for(const el of all(d,'annotation')){ el.remove(); ch=true; }
    if(mask&&all(d,'vanish').length&&/^word\/document/.test(n)) warn('⚠ Le document contient du texte masqué (police « caché ») : il est envoyé, pseudonymisé.');
    if(mask&&/^xl\//.test(n)&&[...d.getElementsByTagName('*')].some(e=>e.getAttribute('state')==='hidden'||e.getAttribute('state')==='veryHidden'||(['row','col'].includes(e.localName)&&e.getAttribute('hidden')==='1'))) warn('⚠ Le classeur contient des lignes, colonnes ou onglets cachés : ils partent aussi.');
    if(mask&&/pivotCache/.test(n)) warn('⚠ Tableau croisé dynamique : son cache peut contenir des données. Préférez un classeur sans TCD.');
    if(mask&&(/^docProps\/(core|app|custom)\.xml$/.test(n)||n==='meta.xml')){
      for(const el of d.getElementsByTagName('*')){
        if(['creator','lastModifiedBy','title','subject','keywords','description','category','Company','Manager','lpwstr','initial-creator','printed-by','user-defined'].includes(el.localName)&&!el.children.length&&el.textContent){ el.textContent=''; ch=true; }
        if(el.localName==='lpstr'&&el.textContent){ const r=fn(el.textContent); if(r.length){ el.textContent=applyRanges(el.textContent,r).replace(/[\[\]]/g,''); ch=true; } }
      }
    } else {
      if(!mask&&/^xl\/worksheets\//.test(n)){
        for(const c of all(d,'c')){
          const v=all(c,'v')[0]; if(!v||c.getAttribute('t')!=='str') continue;
          const r=restoreRanges(v.textContent,rep); if(!r.length) continue;
          const out=applyRanges(v.textContent,r);
          if(out.startsWith('#XLNUM:')){ v.textContent=out.slice(7); c.removeAttribute('t'); ch=true; }
        }
      }
      for(const g of xmlGroups(d,odf)) if(patchGroup(g,fn)) ch=true;
      for(const el of d.getElementsByTagName('*')){
        for(const a of [...el.attributes]){
          const sheet=a.localName==='name'&&((el.localName==='sheet'&&n==='xl/workbook.xml')||el.localName==='table'&&odf);
          if(sheet){
            const r=fn(a.value);
            if(r.length){ const nv=applyRanges(a.value,r).replace(/[\[\]:*?\/\\]/g,'').slice(0,31); renamed.push([a.value,nv]); a.value=nv; ch=true; }
          } else if(ATTRS.has(a.localName)||(a.localName==='v'&&el.localName==='s')){
            const r=fn(a.value); if(r.length){ a.value=applyRanges(a.value,r); ch=true; }
          }
        }
      }
    }
    if(ch) zip.file(n,serialize(d));
  }
  if(renamed.length){
    for(const n of Object.keys(zip.files).filter(n=>/^xl\/(workbook|worksheets\/sheet\d+)\.xml$/.test(n))){
      let s=await zip.file(n).async('string');
      for(const [a,b] of renamed) s=s.split("'"+a+"'!").join("'"+b+"'!").split('>'+a+'!').join(">'"+b+"'!");
      zip.file(n,s);
    }
  }
  if(mask){
    let imgs=0;
    for(const n of names){
      if(/(^|\/)(media|Pictures)\/|thumbnail/i.test(n)){ const th=/thumbnail/i.test(n); if(OPT.images||th) zip.file(n,BLANK_PNG); if(!th) imgs++; }
      if(/\/embeddings\/|^Object /.test(n)) warn('⛔ Objet incorporé non traité ('+n.split('/').pop()+') : supprimez-le du document d’origine.'), rep.leaks.push('objet incorporé '+n.split('/').pop());
      if(/vbaProject|^Basic\//.test(n)) warn('⚠ Macros présentes, non traitées.');
    }
    if(imgs) warn(OPT.images?imgs+' image(s) remplacée(s) par un carré blanc.':'⚠ '+imgs+' image(s) conservée(s) : vérifiez qu’aucune ne montre un élève, une signature ou un nom.');
    const leaks=new Set();
    for(const n of Object.keys(zip.files)){
      if(!/\.(xml|rels|vml)$/i.test(n)||SKIPCHECK.test(n)&&!(odf&&n==='styles.xml')) continue;
      const d=parseXml(await zip.file(n).async('string'));
      const bits=[officeText(d,odf)];
      for(const el of d.getElementsByTagName('*')){
        if(!el.children.length&&el.textContent&&!['v','f'].includes(el.localName)) bits.push(el.textContent);
        for(const a of el.attributes) if(ATTRS.has(a.localName)||a.localName==='name'&&['sheet','table','definedName'].includes(el.localName)||a.localName==='v'&&el.localName==='s') bits.push(a.value);
      }
      const prev=OPT.unknown; OPT.unknown=false;
      for(const b of bits) for(const sp of findSpans(b,ix,null)){
        const v=b.slice(sp.s,sp.e);
        if(['CP','DATE','URL'].includes(sp.base.kind)||v.endsWith('@invalid')) continue;
        leaks.add(v);
      }
      OPT.unknown=prev;
    }
    rep.leaks.push(...leaks);
  }
  const txt=[];
  for(const n of Object.keys(zip.files).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))) if(CONTENT.test(n)&&!(n==='styles.xml'&&!odf)) txt.push(officeText(parseXml(await zip.file(n).async('string')),odf));
  rep.text=txt.join('\n').replace(/\n{3,}/g,'\n\n').trim();
  rep.blob=await zip.generateAsync({type:'blob',compression:'DEFLATE'});
  return rep;
}

/* ---------- texte, courriels, PDF ---------- */
function decodeText(buf){
  const u=new Uint8Array(buf);
  if(u[0]===0xFF&&u[1]===0xFE) return new TextDecoder('utf-16le').decode(u);
  if(u[0]===0xFE&&u[1]===0xFF) return new TextDecoder('utf-16be').decode(u);
  if(u.length>3&&u[1]===0&&u[3]===0) return new TextDecoder('utf-16le').decode(u);
  try{ return new TextDecoder('utf-8',{fatal:true}).decode(u); }catch(e){ return new TextDecoder('windows-1252').decode(u); }
}
function emlText(raw){
  const bytes=(s,cs)=>{ const u=Uint8Array.from(s,c=>c.charCodeAt(0)&255); try{return new TextDecoder(cs||'utf-8').decode(u);}catch(e){return new TextDecoder().decode(u);} };
  const qp=s=>s.replace(/=\r?\n/g,'').replace(/=([0-9A-F]{2})/gi,(m,h)=>String.fromCharCode(parseInt(h,16)));
  const words_=s=>s.replace(/\?=\s+=\?/g,'?==?').replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi,(m,cs,t,d)=>bytes(t.toUpperCase()==='B'?atob(d):qp(d.replace(/_/g,' ')),cs));
  const heads=[],bodies=[],html=[],skipped=[];
  const part=(p,top)=>{
    const cut=p.search(/\r?\n\r?\n/); if(cut<0) return;
    const h=p.slice(0,cut).replace(/\r?\n[ \t]+/g,' '), body=p.slice(cut).replace(/^\r?\n\r?\n/,'');
    const get=n=>(h.match(new RegExp('^'+n+':[ \\t]*(.*)$','im'))||[])[1]||'';
    if(top) for(const n of ['From','To','Cc','Date','Subject']) if(get(n)) heads.push(n+' : '+words_(bytes(get(n))));
    const ct=get('Content-Type'), b=ct.match(/boundary="?([^";]+)/i);
    if(/multipart/i.test(ct)&&b){ body.split('--'+b[1]).slice(1,-1).forEach(x=>part(x.replace(/^\r?\n/,''))); return; }
    if(/message\/rfc822/i.test(ct)){ part(body,true); return; }
    if(/attachment/i.test(get('Content-Disposition'))||(ct&&!/^text\//i.test(ct))){ skipped.push(1); return; }
    const enc=get('Content-Transfer-Encoding').toLowerCase().trim();
    let s=enc==='base64'?atob(body.replace(/\s/g,'')):enc==='quoted-printable'?qp(body):body;
    s=bytes(s,(ct.match(/charset="?([^";]+)/i)||[])[1]);
    if(/text\/html/i.test(ct)){ const d=new DOMParser().parseFromString(s.replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi,'$&\n'),'text/html'); d.querySelectorAll('style,script').forEach(x=>x.remove()); html.push(d.body.textContent.trim()); }
    else bodies.push(s.trim());
  };
  part(Array.from(new Uint8Array(raw),c=>String.fromCharCode(c)).join(''),true);
  return {text:heads.join('\n')+'\n\n'+(bodies.length?bodies:html).join('\n\n'), skipped:skipped.length};
}
async function pdfText(buf){
  const pdf=await pdfjsLib.getDocument({data:new Uint8Array(buf),isEvalSupported:false,disableFontFace:true}).promise;
  let out='',empty=0;
  for(let i=1;i<=pdf.numPages;i++){
    const c=await(await pdf.getPage(i)).getTextContent();
    if(!c.items.some(x=>x.str.trim())) empty++;
    let y=null;
    for(const it of c.items){
      const ny=Math.round(it.transform[5]);
      if(y!==null&&Math.abs(ny-y)>2&&!out.endsWith('\n')) out+='\n';
      out+=it.str+(it.hasEOL?'\n':''); y=ny;
    }
    out+='\n\n';
  }
  return {text:out.trim(),empty,pages:pdf.numPages};
}

/* ---------- référentiel : CSV / Excel ---------- */
function parseCSV(t){
  t=t.replace(/^﻿/,'');
  const first=t.split(/\r?\n/).slice(0,8);
  const d=['\t',';',',','|'].map(c=>[c,Math.max(...first.map(l=>l.split(c).length))]).sort((a,b)=>b[1]-a[1])[0][0];
  const rows=[]; let row=[],cell='',q=false;
  for(let i=0;i<t.length;i++){
    const c=t[i];
    if(q){ if(c==='"'){ if(t[i+1]==='"'){cell+='"';i++;} else q=false; } else cell+=c; }
    else if(c==='"'&&!cell) q=true;
    else if(c===d){ row.push(cell); cell=''; }
    else if(c==='\n'){ row.push(cell); rows.push(row); row=[]; cell=''; }
    else if(c!=='\r') cell+=c;
  }
  if(cell||row.length){ row.push(cell); rows.push(row); }
  return rows.filter(r=>r.some(x=>x.trim()));
}
async function xlsxRows(buf){
  const zip=await JSZip.loadAsync(buf);
  const get=async n=>zip.file(n)?parseXml(await zip.file(n).async('string')):null;
  const sst=await get('xl/sharedStrings.xml');
  const strings=sst?all(sst,'si').map(si=>all(si,'t').filter(t=>t.parentNode.localName!=='rPh').map(t=>t.textContent).join('')):[];
  const first=Object.keys(zip.files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))[0];
  const sh=await get(first);
  return all(sh,'row').map(r=>{
    const row=[];
    for(const c of all(r,'c')){
      const ref=c.getAttribute('r'); let col=row.length;
      if(ref){ col=0; for(const ch of ref.replace(/\d/g,'')) col=col*26+ch.charCodeAt(0)-64; col--; }
      const v=all(c,'v')[0],t=c.getAttribute('t');
      row[col]=t==='s'?strings[+v.textContent]:t==='inlineStr'?c.textContent:v?v.textContent:'';
    }
    return Array.from(row,x=>x||'');
  }).filter(r=>r.some(x=>x.trim()));
}
function splitFull(s){
  s=s.trim().replace(/\s+/g,' ');
  if(s.includes(',')){ const [a,...b]=s.split(','); return {nom:a.trim(),prenom:b.join(' ').trim()}; }
  const parts=s.split(' '); if(parts.length<2) return {nom:s,prenom:''};
  const up=parts.filter(p=>isUpper(p));
  if(up.length&&up.length<parts.length) return {nom:up.join(' '),prenom:parts.filter(p=>!up.includes(p)).join(' ')};
  return {prenom:parts[0],nom:parts.slice(1).join(' ')};
}

/* ---------- chiffrement et stockage local ---------- */
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s);};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function deriveKey(pw,salt){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:310000,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
let KEY=null,SALT=null;
async function usePassword(pw,salt){ SALT=salt||crypto.getRandomValues(new Uint8Array(16)); KEY=await deriveKey(pw,SALT); }
async function seal(){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},KEY,new TextEncoder().encode(JSON.stringify(V)));
  return JSON.stringify({format:'masque-coffre-2',salt:b64(SALT),iv:b64(iv),data:b64(new Uint8Array(ct))});
}
async function unseal(txt,pw){
  const j=JSON.parse(txt);
  if(!['masque-coffre-2','cle-pseudo-1'].includes(j.format)) throw new Error('format');
  const salt=unb64(j.salt), key=await deriveKey(pw,salt);
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(j.iv)},key,unb64(j.data));
  return {data:JSON.parse(new TextDecoder().decode(pt)),key,salt,format:j.format};
}
/* fusionne un coffre importé (ou une clé de la première version) dans le coffre ouvert */
function mergeVault(data,format){
  if(format==='cle-pseudo-1'){
    const codes={};
    for(const p of data.persons){ addPerson(p); const q=V.persons.find(q=>q.type===p.type&&keyOf(q.nom)===keyOf(p.nom)&&keyOf(q.prenom)===keyOf(p.prenom)); if(q) codes[q.uid]=p.id; V.used[p.id]=1; }
    for(const t of data.terms) addTerm(t.text);
    for(const tk in data.map) V.used[tk.split('-')[0]]=1;
    const prev=V.current, s=newSession('Reprise de la version 1'); s.codes=codes; s.map={...data.map}; if(prev) V.current=prev;
    return;
  }
  const uids={};
  for(const p of data.persons){ addPerson(p); const q=V.persons.find(q=>q.type===p.type&&keyOf(q.nom)===keyOf(p.nom)&&keyOf(q.prenom)===keyOf(p.prenom)); if(q) uids[p.uid]=q.uid; }
  for(const t of data.terms){ addTerm(t.text); const q=V.terms.find(q=>keyOf(q.text)===keyOf(t.text)); if(q) uids[t.uid]=q.uid; }
  for(const a of data.allow) if(!V.allow.includes(a)) V.allow.push(a);
  Object.assign(V.used,data.used);
  for(const s of data.sessions){
    const codes={}; for(const [k,c] of Object.entries(s.codes)) codes[uids[k]||k]=c;
    const mine=V.sessions.find(x=>x.id===s.id);
    if(!mine) V.sessions.push({...s,codes});
    else if(s.updated>mine.updated) Object.assign(mine,s,{codes});
  }
  onChange();
}
const IDB={
  open(){ return new Promise((ok,ko)=>{ const r=indexedDB.open('masque-coffre',1); r.onupgradeneeded=()=>r.result.createObjectStore('c'); r.onsuccess=()=>ok(r.result); r.onerror=()=>ko(r.error); }); },
  async op(mode,fn){ const db=await this.open(); return new Promise((ok,ko)=>{ const tx=db.transaction('c',mode), r=fn(tx.objectStore('c')); tx.oncomplete=()=>ok(r.result); tx.onerror=()=>ko(tx.error); }); },
  get(){ return this.op('readonly',s=>s.get('v')); },
  set(x){ return this.op('readwrite',s=>s.put(x,'v')); },
  del(){ return this.op('readwrite',s=>s.delete('v')); },
};
