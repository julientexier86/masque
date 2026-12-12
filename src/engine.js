'use strict';
/* ================= coffre en mémoire ================= */
const newVault=()=>({v:2,persons:[],terms:[],allow:[],used:{},sessions:[],current:null,uid:0});
let V=newVault();
let onChange=()=>{};
const OPT={classes:false,allDates:false,ecole:false,unknown:true,images:true,gender:true,revisions:true,comments:false};
const KINDS='NP|PN|NI|IN|PI|LOG|AL|N|P';

const INVIS=/[­​-‍⁠﻿]/g;
const norm=w=>w.replace(INVIS,'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/œ/g,'oe').replace(/æ/g,'ae');
const words=t=>[...String(t).matchAll(/[\p{L}\p{M}­​-‍⁠﻿]+|\d+/gu)].map(m=>({w:m[0],n:norm(m[0]),s:m.index,e:m.index+m[0].length})).filter(x=>x.n);
const keyOf=t=>words(t||'').map(x=>x.n).join(' ');
const isCap=w=>/^\p{Lu}/u.test(w.replace(INVIS,''));
const isUpper=w=>w.length>1&&w===w.toUpperCase()&&w!==w.toLowerCase();

function session(){ let s=V.sessions.find(x=>x.id===V.current); if(!s) s=newSession(); return s; }
function newSession(name){
  const now=Date.now();
  const s={id:'s'+now.toString(36)+Math.random().toString(36).slice(2,6),name:name||'Session du '+new Date().toLocaleDateString('fr-FR'),created:now,updated:now,codes:{},map:{},docs:[],sent:[],notes:''};
  V.sessions.unshift(s); V.current=s.id; onChange(); return s;
}
/* code aléatoire, unique dans tout le coffre : deux sessions ne peuvent pas être recoupées ni confondues */
function codeFor(key,prefix){
  const s=session();
  if(!s.codes[key]){
    let c;
    do{ const r=crypto.getRandomValues(new Uint32Array(1))[0]; c=prefix+(1000+r%9000); }while(V.used[c]);
    V.used[c]=1; s.codes[key]=c; onChange();
  }
  return s.codes[key];
}
function tokenFor(base,surface){
  const s=session();
  for(let i=1;;i++){
    const tk=i===1?base:(base.includes('-')?base+i:base+'-V'+i);
    if(!(tk in s.map)){ s.map[tk]=surface; onChange(); return tk; }
    if(s.map[tk]===surface) return tk;
  }
}

/* genre porté par le code : EF/EG élève fille/garçon, RF/RH et AF/AH adultes femme/homme */
const SEXED={E:{F:'EF',M:'EG'},R:{F:'RF',M:'RH'},A:{F:'AF',M:'AH'}};
const sexById=uid=>(V.persons.find(p=>p.uid===uid)||{}).sexe;
const typePrefix=c=>OPT.gender&&SEXED[c.type]&&SEXED[c.type][sexById(c.uid)]||c.type;
const sexMark=s=>!OPT.gender?'':s==='F'?'F':s==='M'?'G':'';

/* ================= référentiel ================= */
const clean=x=>String(x||'').replace(INVIS,'').trim().replace(/\s+/g,' ');
function addPerson(o){
  const nom=clean(o.nom),prenom=clean(o.prenom); if(!nom&&!prenom) return false;
  const type=o.type||'E', classe=clean(o.classe);
  let p=V.persons.find(p=>p.type===type&&keyOf(p.nom)===keyOf(nom)&&keyOf(p.prenom)===keyOf(prenom)&&(!classe||!p.classe||p.classe===classe));
  const created=!p;
  if(!p){ p={uid:'p'+(++V.uid),type,nom,prenom,classe,sexe:o.sexe||'',alias:[],naiss:[],adr:[],commune:[]}; V.persons.push(p); }
  for(const k of ['alias','naiss','adr','commune']) for(const v of [].concat(o[k]||[]).map(clean).filter(Boolean)) if(!p[k].includes(v)) p[k].push(v);
  if(classe) p.classe=classe; if(o.sexe) p.sexe=o.sexe;
  onChange(); return created;
}
function addTerm(text){
  const t=clean(text), k=keyOf(t); if(t.length<2||!k) return false;
  V.allow=V.allow.filter(a=>a!==k);
  if(V.terms.some(x=>keyOf(x.text)===k)){ onChange(); return false; }
  V.terms.push({uid:'t'+(++V.uid),text:t}); onChange(); return true;
}
function allowWord(text){
  const k=keyOf(text); if(!k) return;
  V.terms=V.terms.filter(t=>keyOf(t.text)!==k);
  if(!V.allow.includes(k)) V.allow.push(k);
  onChange();
}

/* ================= index de recherche ================= */
const PARTICLES=new Set('de du des le la les van von el al da di y et d l ben saint sainte'.split(' '));
function buildIndex(){
  const idx=new Map(), fuzzy=new Map();
  const put=(ws,entry)=>{
    ws=ws.filter(Boolean); if(!ws.length) return;
    const key=ws.join(' ');
    let list=idx.get(ws[0]); if(!list){list=new Map();idx.set(ws[0],list);}
    const lk=key+'|'+entry.kind.replace(/^(N|P)$/,'S');
    let p=list.get(lk); if(!p){p={ws,cands:[]};list.set(lk,p);}
    if(!p.cands.some(c=>c.uid===entry.uid)) p.cands.push(entry);
  };
  for(const p of V.persons){
    const n=keyOf(p.nom).split(' ').filter(Boolean), f=keyOf(p.prenom).split(' ').filter(Boolean);
    const E=(kind)=>({uid:p.uid,type:p.type,kind});
    if(n.length&&f.length){
      put([...n,...f],E('NP')); put([...f,...n],E('PN'));
      put([...n,f[0][0]],E('NI')); put([f[0][0],...n],E('IN')); put([...f,n[0][0]],E('PI'));
      if(f.length>1){ put([...n,f[0][0],f[1][0]],E('NI')); put([f[0][0],f[1][0],...n],E('IN')); }
      const jn=n.join(''), jf=f.join('');
      for(const l of [jf+jn,jn+jf,jf[0]+jn,jn+jf[0]]) if(l.length>=5) put([l],E('LOG'));
    }
    if(n.length&&!(n.length===1&&(n[0].length<2||PARTICLES.has(n[0])))) put(n,E('N'));
    if(f.length&&!(f.length===1&&f[0].length<2)) put(f,E('P'));
    if(n.length>1) for(const part of n) if(part.length>=3&&!PARTICLES.has(part)) put([part],E('N'));
    if(f.length>1){ put([f[0][0]+f[1][0]],E('AL')); put([f[0][0],f[1][0]],E('AL')); }
    for(const a of p.alias) put(keyOf(a).split(' '),E('AL'));
    for(const a of p.adr) if(a.length>5) put(keyOf(a).split(' '),{uid:'adr:'+keyOf(a),kind:'X',px:'ADR'});
    for(const a of p.commune) if(a.length>2) put(keyOf(a).split(' '),{uid:'com:'+keyOf(a),kind:'X',px:'LIEU'});
    for(const w of [...n,...f]) if(w.length>=4&&!PARTICLES.has(w)) fuzzy.set(w,p);
  }
  for(const t of V.terms) put(keyOf(t.text).split(' '),{uid:t.uid,kind:'X',px:'X'});
  const rank={X:0,NP:1,PN:1,NI:2,IN:2,PI:2,AL:3,N:4,P:5,LOG:6};
  for(const [k,l] of idx) idx.set(k,[...l.values()].sort((a,b)=>b.ws.length-a.ws.length||rank[a.cands[0].kind]-rank[b.cands[0].kind]));
  const births=new Set();
  for(const p of V.persons) for(const d of p.naiss){ const m=d.match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/); if(m) births.add(+m[1]+'/'+(+m[2])+'/'+m[3].slice(2)); }
  return {idx,fuzzy,births};
}

/* ================= motifs ================= */
const MONTHS='janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre';
const RX=[
  ['SECRET',/(?<=(?:mot de passe|mdp|identifiant|login|code d['’]acc[eè]s|digicode)[  ]*[:=][  ]*)(?!\[\[)[^\s,;<>]{3,40}/giu],
  ['MAIL',/[\p{L}0-9._%+-]+[  ]?(?:@|\[at\]|\(at\))[  ]?[\p{L}0-9-]+(?:\.[\p{L}0-9-]+)*\.[A-Za-z]{2,}/gu],
  ['URL',/\b(?:https?:\/\/|www\.)[^\s<>"'\])]+/gi],
  ['IBAN',/\bFR\d{2}(?:[  ]?[0-9A-Z]{4}){5}[  ]?[0-9A-Z]{3}\b/g],
  ['NIR',/(?<!\d)[12][  .]?\d{2}[  .]?(?:0\d|1[0-2])[  .]?(?:\d{2}|2[AB])[  .]?\d{3}[  .]?\d{3}(?:[  .]?\d{2})?(?!\d)/g],
  ['TEL',/(?<![\d\p{L}])(?:\+33[  .]?(?:\(0\)[  ]?)?|0033[  .]?|0)[1-9](?:[  .\-\/]?\d{2}){4}(?!\d)/gu],
  ['INE',/(?<![\p{L}\d])(?:\d{9}[A-HJ-Za-hj-z]{2}|\d{10}[A-HJ-Za-hj-z])(?![\p{L}\d])/gu],
  ['NUM',/(?<=(?:allocataire|CAF|n° de dossier|num[ée]ro de dossier|dossier n°|INE|MDPH)[  ]*[:°]?[  ]*)\d{5,13}(?!\d)/giu],
  ['PLAQUE',/(?<![\p{L}\d])[A-HJ-NP-TV-Z]{2}[- ]\d{3}[- ][A-HJ-NP-TV-Z]{2}(?![\p{L}\d])/gu],
  ['IP',/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g],
  ['ADR',/(?<!\d)\d{1,4}(?:[  ]?(?:bis|ter))?,?[  ]+(?:rue|avenue|av\.|boulevard|bd\.?|impasse|chemin|route|all[ée]es?|place|lotissement|r[ée]sidence|square|cours|hameau|lieu[- ]dit)[  ]+[^\n\t,;.<>\[\]()]{2,50}/giu],
  ['ADR',/(?<![\p{L}])(?:[Ll]ieu[- ]dit|[Ll]otissement|[Rr][ée]sidence|[Hh]ameau)[  ]+(?:(?:de la|des|du|de|les|le|la|l['’])[  ]*)?\p{Lu}[\p{L}'’\-]+(?:[  ]\p{Lu}[\p{L}'’\-]+)*/gu],
  ['CP',/(?<!\d)\d{5}[  ]+\p{Lu}[\p{L}'’]+(?:(?:[ \-](?:sur|sous|les|lès|en|de|la|le))*[ \-]\p{Lu}[\p{L}'’]+)*/gu],
  ['DATE',new RegExp('(?<![\\d/])(?:\\d{1,2}[/.\\-]\\d{1,2}[/.\\-](?:(?:19|20)\\d{2}|\\d{2})|(?:19|20)\\d{2}-\\d{2}-\\d{2}|(?:1er|\\d{1,2})[ \\u00a0](?:'+MONTHS+')[ \\u00a0](?:19|20)\\d{2})(?![\\d/])','giu')],
  ['DATE',/(?<=n[ée](?:e|\(e\))?[  ]+en[  ]+)(?:19|20)\d{2}(?!\d)/giu],
];
/* année plausible de naissance d'un élève : 9 à 20 ans, ou dès 2 ans pour une école (option, ou classes du primaire importées) */
const PRIMARY=/^(TPS|PS|MS|GS|CP|CE[12]|CM[12]|(toute |très )?petite section|moyenne section|grande section)(?![\p{L}])/iu;
function birthYear(y){
  const now=new Date().getFullYear(), min=OPT.ecole||V.persons.some(p=>p.type==='E'&&PRIMARY.test(p.classe))?2:9;
  return y>=now-20&&y<=now-min;
}
/* classes écrites dans un texte : collège, lycée, école */
const CLASS_RX=[
  /(?<![\p{L}\d])[3-6](?:e|ème|eme|°)[ \u00a0\u202f]?(?:[A-H]|[1-8])(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(?:2nde|2de|[Ss]econde|1[èe]?re|[Pp]remière|Tle|[Tt]erminale)[ \u00a0\u202f]?(?:(?:GT|PRO|CAP|G|STMG|STI2D|STL|ST2S|STHR|STD2A)[ \u00a0\u202f]?\d{0,2}|[A-H]|\d{1,2})(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(?:[12](?:GT|G|STMG|STI2D|STL|ST2S)|T(?:G|STMG|STI2D|STL|ST2S))\d{1,2}(?![\p{L}\d])/gu,
  /(?<![\p{L}\d])(?:CP|CE[12]|CM[12])(?:[ \u00a0\u202f]?-[ \u00a0\u202f]?(?:CP|CE[12]|CM[12]))?(?:[ \u00a0\u202f]?[A-D])?(?![\p{L}\d])/gu,
  /(?<![\p{L}])(?:[Tt]oute petite|[Pp]etite|[Mm]oyenne|[Gg]rande) section(?:[ \u00a0\u202f]?[A-D])?(?![\p{L}\d])/gu,
];
function isBirth(text,m,i,ix){
  if(OPT.allDates) return true;
  if(/n[ée](?:e|\(e\))?[  ]*(?:le|en)?[  ]*:?[  ]*$|naissance[  ]*:?[  ]*$|DDN[  ]*:?[  ]*$/i.test(text.slice(Math.max(0,i-24),i))) return true;
  const d=m.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/);
  if(d&&ix.births.has(+d[1]+'/'+(+d[2])+'/'+d[3].slice(-2))) return true;
  return birthYear(+(m.match(/(?:19|20)\d{2}/)||[0])[0]);
}
const TOKEN_RX=/\[\[[A-Z]+\d+(?:-[A-Z]+\d*)?\]\]/g;

/* ================= détection ================= */
const CIVIL=/(?<![\p{L}])(?:M\.|MM\.|Mr\.?|Mme|Mmes|Mlle|Madame|Monsieur|Mademoiselle|Dr|Docteur|Me|Maître)[  ]+((?:(?:de la|de|du|le|la|d['’])[  ]?)?\p{Lu}[\p{L}'’\-]+(?:[  ]\p{Lu}[\p{L}'’\-]+){0,2})/gu;
const PLACE_BEFORE=/(?:coll[èe]ge|lyc[ée]e|[ée]cole|rue|avenue|boulevard|salle|gymnase|stade|place|b[âa]timent)[  ]+(?:[\p{Lu}][\p{L}\-]+[  ]+)?$/iu;

function findSpans(text,ix,seen){
  const spans=[],taken=new Uint8Array(text.length);
  const claim=(s,e,base)=>{
    if(e<=s) return false;
    for(let i=s;i<e;i++) if(taken[i]) return false;
    taken.fill(1,s,e); spans.push({s,e,base}); return true;
  };
  for(const m of text.matchAll(TOKEN_RX)) taken.fill(1,m.index,m.index+m[0].length);
  const allow=new Set(V.allow);
  const w=words(text);
  for(const a of allow){ const ws=a.split(' '); for(let i=0;i<=w.length-ws.length;i++) if(ws.every((x,j)=>w[i+j].n===x)) taken.fill(1,w[i].s,w[i+ws.length-1].e); }
  const free=(s,e)=>{ for(let i=s;i<e;i++) if(taken[i]) return false; return true; };
  /* 1. coordonnées et identifiants */
  for(const [kind,rx] of RX){
    for(const m of text.matchAll(rx)){
      if(kind==='DATE'&&!isBirth(text,m[0],m.index,ix)) continue;
      claim(m.index,m.index+m[0].replace(/[\s.,;:]+$/,'').length,{kind});
    }
  }
  if(OPT.classes){
    for(const c of new Set(V.persons.map(p=>p.classe).filter(Boolean))){
      const esc=c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      for(const m of text.matchAll(new RegExp('(?<![\\p{L}\\d])'+esc+'(?![\\p{L}\\d])','giu'))) claim(m.index,m.index+m[0].length,{kind:'CL'});
    }
    for(const rx of CLASS_RX) for(const m of text.matchAll(rx)) claim(m.index,m.index+m[0].length,{kind:'CL'});
  }
  /* 2. référentiel et termes */
  for(let i=0;i<w.length;i++){
    const list=ix.idx.get(w[i].n); if(!list) continue;
    for(const p of list){
      const L=p.ws.length, k=p.cands[0].kind; if(i+L>w.length) continue;
      let ok=true;
      for(let j=1;j<L&&ok;j++){
        const gap=text.slice(w[i+j-1].e,w[i+j].s);
        ok=w[i+j].n===p.ws[j]&&(/^(?:[ \t  \-‐‑'’_.]{1,3}|,[  ]?)$/.test(gap)||((k==='NP'||k==='PN'||k==='X')&&/^[  \-]*\r?\n[  ]*$/.test(gap)));
      }
      if(!ok) continue;
      let s=w[i].s,e=w[i+L-1].e;
      if(k==='NI'||k==='PI'){ if(!isCap(w[i+L-1].w)||!isCap(w[i].w)) continue; if(text[e]==='.') e++; else if(k==='PI') continue; }
      else if(k==='IN'){ if(!isCap(w[i].w)||text[w[i].e]!=='.'||w[i].w==='M') continue; }
      else if(k==='N'||k==='P'){ if(!isCap(w[i].w)) continue; }
      else if(k==='AL'){ const t=text.slice(s,e); if(!isCap(w[i].w)||(w[i].w.length<=2&&(t!==t.toUpperCase()||t.length<2))) continue; }
      else if(k==='X'&&L===1&&!isCap(w[i].w)&&!/^\d/.test(w[i].w)) continue;
      if(claim(s,e,{cands:p.cands,key:p.ws.join(' ')})){
        if(seen&&p.cands.length===1&&(k==='NP'||k==='PN')) seen.add(p.cands[0].uid);
        i+=L-1; break;
      }
    }
  }
  /* 3. personnes absentes du référentiel */
  if(OPT.unknown){
    const unk=(s,e)=>claim(s,e,{unknown:true});
    for(const m of text.matchAll(CIVIL)){
      const s=m.index+m[0].length-m[1].length;
      const ws=words(m[1]); if(!ws.length||STOP.has(ws[0].n)) continue;
      let e=s; for(const x of ws){ if(STOP.has(x.n)||!free(s+x.s,s+x.e)) break; e=s+x.e; }
      unk(s,e);
    }
    for(let i=0;i<w.length;i++){
      const x=w[i]; if(!FIRSTNAMES.has(x.n)||!isCap(x.w)||!free(x.s,x.e)) continue;
      if(PLACE_BEFORE.test(text.slice(Math.max(0,x.s-30),x.s))) continue;
      const nx=w[i+1];
      if(nx&&/^[ \u00a0]$/.test(text.slice(x.e,nx.s))){
        const k=spans.findIndex(p=>p.s===nx.s&&p.base.cands&&p.base.cands[0].kind==='N');
        if(k>=0){ const end=spans[k].e; spans.splice(k,1); taken.fill(0,nx.s,end); claim(x.s,end,{unknown:true}); i++; continue; }
      }
      let s=x.s,e=x.e,j=i+1,full=false;
      while(j<w.length&&/^[  \-]$/.test(text.slice(w[j-1].e,w[j].s))&&isCap(w[j].w)&&!STOP.has(w[j].n)&&free(w[j].s,w[j].e)&&j-i<4){ e=w[j].e; j++; full=true; }
      if(i>0&&isUpper(w[i-1].w)&&w[i-1].w.length>2&&!STOP.has(w[i-1].n)&&/^[  ]$/.test(text.slice(w[i-1].e,x.s))&&free(w[i-1].s,w[i-1].e)){ s=w[i-1].s; full=true; }
      if(!full&&AMBIG.has(x.n)&&/(^|[.!?:\n•]\s*)$/.test(text.slice(Math.max(0,x.s-3),x.s))) continue;
      if(unk(s,e)) i=j-1;
    }
  }
  return spans.sort((a,b)=>a.s-b.s);
}

function resolve(span,surface,seen){
  const b=span.base;
  if(b.unknown) return tokenFor(codeFor('inc:'+keyOf(surface),'INC'+sexMark(span.civ)),surface);
  if(!b.cands) return tokenFor(codeFor(b.kind+':'+surface,b.kind),surface);
  let c=b.cands;
  const narrow=f=>{ const l=c.filter(f); if(l.length) c=l; };
  if(span.civ&&c.length>1&&c[0].kind!=='X'){
    narrow(v=>v.type!=='E');
    narrow(v=>{ const p=V.persons.find(p=>p.uid===v.uid); return p&&p.sexe===span.civ; });
  }
  const x=c.find(v=>v.kind==='X'); if(x) return tokenFor(codeFor(x.uid,x.px),surface);
  if(c.length>1&&seen){ const f=c.filter(v=>seen.has(v.uid)); if(f.length===1) c=f; }
  if(c.length===1) return tokenFor(codeFor(c[0].uid,typePrefix(c[0]))+'-'+c[0].kind,surface);
  const k=c[0].kind, px=(k==='P'||k==='AL')?'PRE':k==='N'?'FAM':'HOM';
  const sexes=new Set(c.map(v=>sexById(v.uid)));   /* prénom partagé : genre gardé seulement s'il est le même pour tous */
  return tokenFor(codeFor(px+':'+b.key,px+(sexes.size===1?sexMark([...sexes][0]):'')),surface);
}
function maskRanges(text,ix,seen){
  return findSpans(text,ix,null).map(sp=>{
    const c=text.slice(Math.max(0,sp.s-14),sp.s).match(/(?<![\p{L}])(M\.|Monsieur|Mme|Madame|Mlle)[ \u00a0]+$/u);
    if(c) sp.civ=/^M(\.|onsieur)$/.test(c[1])?'M':'F';
    return {s:sp.s,e:sp.e,r:'[['+resolve(sp,text.slice(sp.s,sp.e),seen)+']]'};
  });
}
function applyRanges(text,ranges){
  let out='',last=0;
  for(const r of ranges){ out+=text.slice(last,r.s)+r.r; last=r.e; }
  return out+text.slice(last);
}
function maskText(t,ix){ ix=ix||buildIndex(); const seen=new Set(); findSpans(t,ix,seen); return applyRanges(t,maskRanges(t,ix,seen)); }

/* ================= restauration ================= */
function lookup(id,kind,num,s){
  s=s||session();
  const full=id+(kind?'-'+kind+(num||''):'');
  if(full in s.map) return s.map[full];
  if(kind&&(id+'-'+kind) in s.map) return s.map[id+'-'+kind];
  const key=Object.keys(s.codes).find(k=>s.codes[k]===id);
  const p=key&&V.persons.find(x=>x.uid===key);
  if(p){
    const i=p.prenom?p.prenom[0]+'.':'', j=p.nom?p.nom[0]+'.':'';
    const v={NP:p.nom+' '+p.prenom,PN:p.prenom+' '+p.nom,N:p.nom,P:p.prenom,NI:p.nom+' '+i,IN:i+' '+p.nom,PI:p.prenom+' '+j,AL:p.alias[0]||p.prenom,LOG:(p.prenom+'.'+p.nom).toLowerCase()}[kind||'PN'];
    return v&&v.trim();
  }
  for(const k of kind?['']:['','-PN','-NP','-P','-N']) if((id+k) in s.map) return s.map[id+k];
  return undefined;
}
const R_BR=new RegExp('(?:\\\\?[\\[〚【]){1,2}[ \\u00a0]*([A-Z]{1,6}\\d{3,4})(?:[ \\u00a0]*(?:\\\\?_|[-‐‑–—]|[ \\u00a0])[ \\u00a0]*(?:('+KINDS+')(\\d*)|V(\\d+)))?[ \\u00a0]*(?:\\\\?[\\]〛】]){1,2}','gi');
const R_BARE=new RegExp('(?<![\\p{L}\\d\\[])((?:E[FG]?|R[FH]?|A[FH]?|(?:INC|PRE|FAM|HOM)[FG]?)\\d{3,4})[-‐‑–]('+KINDS+')(\\d*)(?![\\p{L}\\d\\]])','gu');
function restoreRanges(text,report){
  const out=[];
  for(const rx of [R_BR,R_BARE]){
    for(const m of text.matchAll(rx)){
      let s=m.index; const e=s+m[0].length;
      if(out.some(o=>s<o.e&&e>o.s)) continue;
      const id=m[1].toUpperCase(), kind=m[2]?m[2].toUpperCase():(m[4]?'V':undefined);
      let v=lookup(id,kind,m[3]||m[4]);
      if(v===undefined){ if(report) report.unknown.add(m[0]); continue; }
      if(report) report.found.add(id);
      if(/^(E[FG]?|R[FH]?|A[FH]?|(PRE|FAM|INC|HOM)[FG]?)\d/.test(id)){           /* élision : « de Alice » devient « d’Alice » */
        const before=text.slice(Math.max(0,s-6),s), el=before.match(/(?<![\p{L}])(de|que)[  ]$/iu), ap=before.match(/(?<![\p{L}])(d|qu)['’]$/iu);
        const vowel=/^[AEIOUYÀÂÉÈÊËÎÏÔÖÙÛÜ]/i.test(v)&&!/^Y[aeou]/i.test(v);
        const asSent=el&&s>0&&session().docs.some(d=>d.masked.includes(el[0]+m[0]));
        if(el&&vowel&&!asSent){ s-=el[0].length; v=el[1].slice(0,-1)+'’'+v; }
        else if(ap&&!vowel&&!/^H/i.test(v)){ s-=ap[0].length; v=ap[1]+'e '+v; }
      }
      out.push({s,e,r:v});
    }
  }
  return out.sort((a,b)=>a.s-b.s);
}
/* sessions (autres que la courante) qui connaissent ces codes */
function sessionsKnowing(tokens){
  const ids=[...tokens].map(t=>(t.match(/[A-Z]{1,6}\d{3,4}/i)||[''])[0].toUpperCase());
  return V.sessions.filter(s=>s.id!==V.current&&Object.values(s.codes).some(c=>ids.includes(c)));
}

/* ================= analyse du résultat ================= */
const SENSITIVE={
 'Santé':/PAI|PPS|CMP|TDAH|traitement|m[ée]dica\p{L}*|hospitalis\p{L}*|diagnos\p{L}*|maladie|[ée]pileps\p{L}*|diab[èe]t\p{L}*|allergi\p{L}*|psychologue|psychiatr\p{L}*|d[ée]pression|anorexi\p{L}*/,
 'Handicap et besoins particuliers':/PAP|MDPH|ULIS|SEGPA|AESH|PPRE|handicap\p{L}*|autis\p{L}*|dys(?:lexi|praxi|calculi|orthographi|phasi)\p{L}*/,
 'Protection de l’enfance':/ASE|AEMO|CRIP|information pr[ée]occupante|signalement|maltraitance|placement|foyer|famille d['’]accueil|[ée]ducateur sp[ée]cialis[ée]/,
 'Vie scolaire et discipline':/harc[èe]l\p{L}*|violences?|agress\p{L}*|conseil de discipline|exclusion|sanction|racket|suicid\p{L}*|scarification\p{L}*/,
 'Famille et situation sociale':/divorc\p{L}*|s[ée]paration|garde altern[ée]e|d[ée]c[èe]s|deuil|ch[ôo]mage|prison|incarc[ée]r\p{L}*|bourse|fonds social|pr[ée]carit[ée]|allophone|UPE2A|religion|musulman\p{L}*|juif|juive|catholique/,
};
function analyse(out){
  const sens={};
  for(const [cat,rx] of Object.entries(SENSITIVE)){
    const r=new RegExp('(?<![\\p{L}])(?:'+rx.source+')(?![\\p{L}])',/PAI|ASE|PAP/.test(rx.source)?'gu':'giu');
    const rl=new RegExp('(?<![\\p{L}])(?:'+rx.source+')(?![\\p{L}])','giu');
    const hit=[...new Set([...out.matchAll(rl)].map(m=>m[0]).filter(x=>x.length>4||[...out.matchAll(r)].some(y=>y[0]===x&&x===x.toUpperCase())))];
    if(hit.length) sens[cat]=hit;
  }
  const bare=out.replace(TOKEN_RX,' · ');
  const ix=buildIndex(), allow=new Set(V.allow);
  const fuzzy=[],other=new Map();
  for(const m of bare.matchAll(/\p{Lu}[\p{L}\p{M}]+(?:[-'’]\p{Lu}[\p{L}\p{M}]+)*/gu)){
    const x=m[0],n=norm(x); if(x.length<2||STOP.has(n)||allow.has(keyOf(x))) continue;
    if(n.length>=5||(n.length===4&&ix.fuzzy.size<300)){
      const near=[...ix.fuzzy.keys()].find(k=>Math.abs(k.length-n.length)<=1&&near1(k,n));
      if(near){ if(!fuzzy.some(f=>f.w===x)) fuzzy.push({w:x,p:ix.fuzzy.get(near)}); continue; }
    }
    const before=bare.slice(Math.max(0,m.index-12),m.index);
    const strong=isUpper(x)||!/(^|[.!?:\n•–\-]\s*)$/.test(before);
    other.set(x,other.get(x)||strong);
  }
  const initials=[...new Set([...bare.matchAll(/(?<![\p{L}])\p{Lu}\.[  ]?\p{Lu}\./gu)].map(m=>m[0]))];
  for(const i of initials) other.set(i,true);
  return {sens,fuzzy:fuzzy.slice(0,30),other:[...other].filter(a=>a[1]).map(a=>a[0]).slice(0,40)};
}
function near1(a,b){
  if(a===b) return false;
  if(a.length===b.length){ const d=[]; for(let i=0;i<a.length;i++) if(a[i]!==b[i]) d.push(i); return d.length===1||(d.length===2&&d[1]===d[0]+1&&a[d[0]]===b[d[1]]&&a[d[1]]===b[d[0]]); }
  const [s,l]=a.length<b.length?[a,b]:[b,a]; let i=0; while(i<s.length&&s[i]===l[i]) i++;
  return s.slice(i)===l.slice(i+1);
}
function preamble(){
  const g=OPT.gender?" Le code indique le genre : EF = élève fille, EG = élève garçon, RF / RH = responsable femme / homme, AF / AH = adulte femme / homme ; F ou G après INC, FAM, PRE ou HOM = féminin ou masculin. Sans cette lettre, le genre est inconnu : ne le devine pas.":'';
  return "CONSIGNE : ce document est pseudonymisé. Les codes entre doubles crochets remplacent des informations masquées. Recopie-les à l'identique (crochets, tirets, suffixes), sans les traduire ni chercher à deviner qui ils désignent. E = élève, R = responsable, A = adulte, INC = autre personne, FAM/PRE = nom/prénom partagé ; suffixes NP = nom prénom, PN = prénom nom, N = nom, P = prénom."+g+"\n\n---\n\n";
}
