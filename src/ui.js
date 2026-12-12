'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const say=(m,bad,undo)=>{ const t=$('toast'); t.textContent=m; t.className=bad?'show bad':'show'; clearTimeout(say.t); say.t=setTimeout(()=>t.className='',bad||undo?8000:3200);
  if(undo){ const b=document.createElement('button'); b.className='s'; b.textContent='Annuler'; b.onclick=()=>{ t.className=''; undo(); }; t.appendChild(b); } };
/* mémorise les listes modifiables depuis le résultat */
function snapshot(){
  const s=JSON.stringify({t:V.terms,a:V.allow,al:V.persons.map(p=>[p.uid,p.alias])});
  return ()=>{ const o=JSON.parse(s), m=new Map(o.al); V.terms=o.t; V.allow=o.a; for(const p of V.persons) if(m.has(p.uid)) p.alias=m.get(p.uid); changed(); remask(); };
}
function download(name,data,type){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type:type||'text/plain;charset=utf-8'}));
  a.download=name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function ask(text,value,type){
  return new Promise(ok=>{
    const d=$('ask'),i=$('ain'); $('atxt').textContent=text;
    i.hidden=value===undefined; i.type=type||'text'; i.value=value||''; d.returnValue='';
    d.onclose=()=>ok(d.returnValue==='ok'?(value===undefined?true:i.value):null); d.showModal();
  });
}

/* ---------- enregistrement ---------- */
let persist=false, saveT=null, unsaved=false, demo=false;
function changed(){
  unsaved=true;
  const s=V.sessions.find(x=>x.id===V.current); if(s) s.updated=Date.now();
  clearTimeout(saveT); saveT=setTimeout(flush,600); status();
}
async function flush(){
  if(!persist||!KEY){ status(); return; }
  try{ await IDB.set(await seal()); unsaved=false; }catch(e){ console.error(e); persist=false; say('Ce navigateur refuse l’enregistrement : exportez le coffre dans un fichier.',true); }
  status();
}
function status(){
  const s=V.sessions.find(x=>x.id===V.current);
  $('sname').textContent=s?s.name:'—';
  $('ssaved').textContent=demo?'Exemple : rien n’est conservé':!persist?'⚠ Non enregistrée':unsaved?'Enregistrement…':'✓ Enregistrée';
}

/* ---------- navigation et « que faire » ---------- */
let view='home';
function go(v){
  view=v; $('pop').hidden=true;
  for(const b of document.querySelectorAll('aside [data-v]')){ b.classList.toggle('on',b.dataset.v===v); b.setAttribute('aria-current',b.dataset.v===v); }
  for(const s of document.querySelectorAll('main>section')) s.hidden=s.id!=='v-'+v;
  render(); scrollTo(0,0);
}
function nextStep(){
  const s=session();
  if(!V.persons.length) return ['Commencez par indiquer qui masquer.','Importer une liste',()=>{go('ref');flash('c-import');}];
  if(!Object.keys(s.map).length) return ['Le référentiel est prêt. Masquez votre premier document.','Masquer',()=>{go('mask');flash('drop');}];
  if(view==='mask'&&results.length) return $('reviewed').checked?['Envoyez à l’IA, puis revenez avec sa réponse.','J’ai la réponse',()=>go('back')]:['Relisez le résultat, cochez la case, puis copiez.','Voir l’envoi',()=>$('copy').scrollIntoView({block:'center'})];
  if(Date.now()-(V.exported||0)>14*864e5&&persist) return ['Pensez à garder une copie de sauvegarde de votre coffre.','Sauvegarder',()=>{go('sess');flash('c-backup');}];
  return ['Une réponse de l’IA à traiter ?','Rétablir les identités',()=>go('back')];
}
function flash(id){ const e=$(id); e.scrollIntoView({block:'center'}); e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash'); }
function renderSteps(){
  const now=!results.length?0:$('reviewed').checked?2:1;
  [...$('steps').children].forEach((li,i)=>{ li.className=i<now?'done':i===now?'now':''; li.toggleAttribute('aria-current',i===now); });
}
function renderNext(){ renderSteps(); const [t,b,f]=nextStep(); $('next').hidden=view==='home'; $('nexttxt').textContent=t; $('nextbtn').textContent=b; $('nextbtn').onclick=f; }
function render(){ if(view==='ref') renderRef(); if(view==='sess') renderSessions(); renderNext(); status(); }

/* ---------- référentiel ---------- */
let pending=null;
const FIELDS=[['nom','Nom'],['prenom','Prénom'],['full','Nom et prénom ensemble'],['classe','Classe'],['sexe','Sexe / civilité'],['naiss','Date de naissance'],['alias','Surnom / prénom d’usage'],['adr','Adresse'],['commune','Commune']];
const head=c=>norm(c).replace(/\((?:s|e|es)\)/g,m=>m==='(e)'?'e':'').replace(/[_.\-\/°]+/g,' ').replace(/\s+/g,' ').trim();
const RESP=/\b(resp|responsable|representant|parent|pere|mere|tuteur)\w*/;
function guess(h){
  const g={};
  h.forEach((c,i)=>{ const n=head(c); const set=k=>{ if(g[k]===undefined) g[k]=i; };
    if(!n||RESP.test(n)&&!/^(nom|prenom)? ?responsable$/.test(n)) return;
    if(/^(date (de )?naissance|nee? e? ?le|ne e le|naissance|ddn|date naiss)/.test(n)) set('naiss');
    else if(/^(prenom d.usage|surnom|diminutif|nom d.usage|nom de naissance)/.test(n)&&(g.nom!==undefined||/prenom|surnom|diminutif/.test(n))) set('alias');
    else if(/^prenoms?($| (de l.? ?)?eleve| usuel| d.usage)/.test(n)) set('prenom');
    else if(/^nom($| de famille| d.usage| de naissance| (de l.? ?)?eleve)/.test(n)) set('nom');
    else if(/^(classe|division)/.test(n)) set('classe');
    else if(/^(sexe|genre|civilite)/.test(n)) set('sexe');
    else if(/^(adresse( 1)?|voie|rue)$/.test(n)) set('adr');
    else if(/^(commune|ville)$/.test(n)) set('commune');
    else if(/^(eleve|identite|nom et prenom|nom prenom|nom complet|professeur|personnel|enseignant)s?$/.test(n)) set('full');
  });
  if(g.nom!==undefined&&g.prenom!==undefined) delete g.full;
  return g;
}
/* colonnes « Responsable 1 Nom », « Responsable 2 Prénom »… dans un fichier d'élèves */
function respColumns(h){
  const g={};
  h.forEach((c,i)=>{
    const n=head(c), m=n.match(RESP); if(!m) return;
    if(/mail|courriel|tel|portable|adresse|profession|cp|ville|commune|lien|identifiant|cas\b|autorite|sms/.test(n)) return;
    const role=/pere|mere|tuteur/.test(m[0])?m[0]:'resp', num=(n.match(/\d/)||['1'])[0], key=role+num;
    g[key]=g[key]||{};
    const slot=/prenom/.test(n)?'prenom':/civilite/.test(n)?'civ':/\bnom\b/.test(n)&&!/complet/.test(n)?'nom':'full';
    if(g[key][slot]===undefined) g[key][slot]=i;
  });
  return Object.values(g).filter(x=>x.nom!==undefined||x.full!==undefined);
}
const stripCiv=s=>s.replace(/^\s*(M\.?|MM\.?|Mme|Mlle|Madame|Monsieur)(\s+(et|ou)\s+(M\.?|Mme|Madame|Monsieur))?\s+/i,'').trim();
const sexOf=s=>/^(f|mme|mlle|fille|madame)/.test(norm(s))?'F':/^(m|g|h)/.test(norm(s))?'M':'';
function headerRow(rows){
  let best=0,score=0;
  rows.slice(0,8).forEach((r,i)=>{ const s=Object.keys(guess(r)).length+respColumns(r).length; if(s>score){score=s;best=i;} });
  return {at:best,score};
}
function showMapping(){
  const has=$('hashead').checked, h=has?pending[hat]:pending[0].map((_,i)=>'colonne '+(i+1));
  const g=has?guess(h):{};
  $('colsel').innerHTML=FIELDS.map(([k,l])=>`<label class="mut">${l}<br><select data-f="${k}"><option value="">aucune</option>${h.map((c,i)=>`<option value="${i}" ${g[k]===i?'selected':''}>${esc(c||'colonne '+(i+1))}</option>`).join('')}</select></label>`).join('');
  const n=has&&$('type').value==='E'?respColumns(h).length:0;
  $('respinfo').innerHTML=n?`<label><input type="checkbox" id="withresp" checked> ajouter aussi les responsables (${n} par élève au plus)</label>`:'';
  const body=pending.slice(has?hat+1:0,(has?hat+1:0)+3);
  $('preview').innerHTML='<tr>'+h.map(c=>`<th>${esc(c)}</th>`).join('')+'</tr>'+body.map(r=>'<tr>'+r.map(c=>`<td>${esc(c)}</td>`).join('')+'</tr>').join('');
}
let hat=0;
async function loadRef(file){
  try{
    if(/\.xml$/i.test(file.name)) return say('Choisissez le format TXT ou CSV dans la fenêtre d’export de PRONOTE.',true);
    const buf=await file.arrayBuffer();
    const rows=/\.xlsx$/i.test(file.name)?await xlsxRows(buf):parseCSV(decodeText(buf));
    if(!rows.length) return say('Ce fichier est vide.',true);
    pending=rows; const h=headerRow(rows); hat=h.at; $('hashead').checked=h.score>0;
    $('mapping').hidden=false; showMapping(); flash('mapping');
    if(!h.score) say('Titres de colonnes non reconnus : désignez les colonnes vous-même.',true);
  }catch(e){ console.error(e); say('Lecture impossible : exportez la liste en TXT, CSV ou .xlsx.',true); }
}
function importRef(){
  const c={}; for(const s of $('colsel').querySelectorAll('select')) if(s.value!=='') c[s.dataset.f]=+s.value;
  if(c.full===undefined&&c.nom===undefined&&c.prenom===undefined) return say('Indiquez au moins la colonne des noms.',true);
  const type=$('type').value, has=$('hashead').checked;
  const resp=has&&$('withresp')&&$('withresp').checked?respColumns(pending[hat]):[];
  if($('replace').checked) V.persons=V.persons.filter(p=>p.type!==type&&!(resp.length&&p.type==='R'));
  let n=0,nr=0;
  const known=new Map(V.persons.map(p=>[p.type+'|'+keyOf(p.nom)+'|'+keyOf(p.prenom),p]));
  const add=o=>{ const k=o.type+'|'+keyOf(o.nom)+'|'+keyOf(o.prenom); const old=known.get(k); const before=V.persons.length;
    if(old&&(!o.classe||!old.classe||old.classe===o.classe)){ addPerson(o); return false; }
    const made=addPerson(o); if(V.persons.length>before) known.set(k,V.persons[V.persons.length-1]); return made; };
  for(const r of pending.slice(has?hat+1:0)){
    const v=i=>i===undefined?'':(r[i]||'').trim(), f=k=>v(c[k]);
    const o=c.nom!==undefined||c.prenom!==undefined?{nom:f('nom'),prenom:f('prenom')}:splitFull(stripCiv(f('full')));
    const [first,...others]=(o.prenom||'').split(/\s*,\s*/); o.prenom=first;
    let naiss=f('naiss'); if(/^\d{5}$/.test(naiss)) naiss=new Date(Date.UTC(1899,11,30)+naiss*864e5).toLocaleDateString('fr-FR',{timeZone:'UTC'});
    if(add({...o,type,classe:f('classe'),sexe:sexOf(f('sexe')),naiss,alias:[...f('alias').split(/[,;]/),...others],adr:f('adr'),commune:f('commune')})) n++;
    for(const x of resp){
      const raw=v(x.full), q=x.nom!==undefined?{nom:v(x.nom),prenom:v(x.prenom)}:splitFull(stripCiv(raw));
      if(!q.nom) continue;
      if(add({...q,type:'R',sexe:sexOf(v(x.civ)||raw)})) nr++;
    }
  }
  $('mapping').hidden=true; pending=null; changed(); render();
  const flou=V.persons.filter(p=>p.type==='E'&&!p.sexe).length;
  say(n+' personne(s) ajoutée(s)'+(nr?' et '+nr+' responsable(s)':'')+'.'+(OPT.gender&&flou?' '+flou+' élève(s) sans indication fille/garçon : leur code ne portera pas le genre. Ajoutez la colonne « Sexe » à l’export.':''));
}
function manualAdd(){
  const type=$('mtype').value; let n=0,total=0;
  for(const l of $('manual').value.split('\n')){
    if(!l.trim()) continue; total++;
    const [name,al]=l.split('=');
    n+=addPerson({...splitFull(name),type,alias:(al||'').split(/[,;]/)})?1:0;
  }
  if(!total) return say('Écrivez d’abord un nom.',true);
  $('manual').value=''; render(); say(n+' personne(s) ajoutée(s)'+(total>n?', '+(total-n)+' mise(s) à jour':'')+'.');
}
const TYPE={E:'Élève',R:'Responsable',A:'Adulte'};
function renderRef(){
  const q=norm($('search').value||'');
  const list=V.persons.filter(p=>!q||norm(p.nom+' '+p.prenom+' '+p.classe+' '+p.alias.join(' ')).includes(q));
  const count=t=>V.persons.filter(p=>p.type===t).length;
  $('stats').innerHTML=[['Élèves',count('E')],['Responsables',count('R')],['Adultes',count('A')],['Autres mots',V.terms.length]].map(([l,n])=>`<div class="stat"><b>${n}</b>${l}</div>`).join('');
  $('people').innerHTML='<tr><th>Nom</th><th>Prénom</th><th>Classe</th><th>Rôle</th><th>Surnoms</th><th></th></tr>'+
    list.slice(0,200).map(p=>`<tr><td>${esc(p.nom)}</td><td>${esc(p.prenom)}</td><td>${esc(p.classe)}</td><td>${TYPE[p.type]}${p.sexe?p.sexe==='F'?' (F)':p.type==='E'?' (G)':' (H)':''}</td><td>${esc(p.alias.join(', '))}</td><td><button class="s" data-alias="${p.uid}">surnoms</button> <button class="s danger" data-del="${p.uid}">retirer</button></td></tr>`).join('')+
    V.terms.filter(t=>!q||norm(t.text).includes(q)).map(t=>`<tr><td colspan="3">${esc(t.text)}</td><td>Mot</td><td></td><td><button class="s danger" data-del="${t.uid}">retirer</button></td></tr>`).join('');
  $('more').textContent=!V.persons.length&&!V.terms.length?'Rien pour le moment. Importez une liste ou ajoutez une personne.':list.length>200?'200 premières lignes affichées : utilisez la recherche.':'';
  $('allow').innerHTML=V.allow.map(a=>`<button class="chip" data-allow="${esc(a)}">${esc(a)} ×</button>`).join('')||'<span class="mut">Aucun.</span>';
}

/* ---------- masquer ---------- */
const OPTS=[['unknown','Repérer les personnes hors référentiel (« Mme X », prénoms courants)'],['classes','Masquer les classes'],['allDates','Masquer toutes les dates'],['ecole','École : repérer les dates de naissance dès 2 ans (activé seul si vos classes sont du primaire)'],['gender','Garder le genre dans les codes (EF fille, EG garçon)'],['images','Effacer les images des documents'],['revisions','Effacer l’historique des modifications'],['comments','Vider les commentaires']];
let queue=[], results=[], cur=0;
const KNOWN=/\.(docx|xlsx|pptx|odt|ods|pdf|csv|tsv|txt|md|eml)$/i;
function addFiles(list){
  for(const f of list){ if(!KNOWN.test(f.name)){ say(f.name+' : format non pris en charge (enregistrez en .docx, .xlsx ou .pdf).',true); continue; } queue.push(f); }
  renderQueue();
}
function renderQueue(){ $('queue').innerHTML=queue.map((f,i)=>`<button class="chip" data-rm="${i}">📄 ${esc(f.name)} ×</button>`).join(''); }
async function one(f){
  const ext=f.name.split('.').pop().toLowerCase(), buf=await f.arrayBuffer();
  if(['docx','xlsx','pptx','odt','ods'].includes(ext)){
    const r=await processOffice(buf,'mask');
    return {name:f.name,office:true,text:r.text,blob:r.blob,leaks:r.leaks,warnings:r.warnings};
  }
  const warnings=[]; let t;
  if(ext==='pdf'){ const p=await pdfText(buf); t=p.text; warnings.push('PDF : seul le texte est repris, sans la mise en page.'); if(p.empty) warnings.push('⚠ '+p.empty+' page(s) sur '+p.pages+' sans texte (scan ou image) : elles ne sont pas dans le résultat.'); }
  else if(ext==='eml'){ const e=emlText(buf); t=e.text; if(e.skipped) warnings.push(e.skipped+' pièce(s) jointe(s) non reprise(s) : traitez-les séparément.'); }
  else t=decodeText(buf);
  return {name:f.name,text:maskText(t),leaks:[],warnings};
}
async function runMask(){
  if(!queue.length&&!$('src').value.trim()) return say('Collez un texte ou ajoutez un fichier.',true);
  $('mask').disabled=true; $('mask').textContent='Traitement…';
  const out=[];
  try{
    results=[];
    if($('src').value.trim()) out.push({name:'Texte collé',text:maskText($('src').value),leaks:[],warnings:[]});
    for(const f of queue){
      try{ out.push(await one(f)); }catch(e){ console.error(e); say(f.name+' : illisible ('+e.message+')',true); }
    }
    results=out; cur=0;
    const s=session();
    for(const r of results){
      s.sent=[...new Set([...s.sent,...[...r.text.matchAll(TOKEN_RX)].map(m=>m[0])])];
      s.docs=s.docs.filter(d=>d.name!==r.name||r.name==='Texte collé'&&d.masked!==r.text);
      s.docs.unshift({name:r.name,date:Date.now(),masked:r.text.slice(0,200000)}); s.docs=s.docs.slice(0,30);
    }
    if(results.length){ changed(); $('reviewed').checked=false; $('result').hidden=false; showResult(); $('verdict').scrollIntoView({block:'start'}); }
  }finally{ $('mask').disabled=false; $('mask').textContent='Masquer'; renderNext(); }
}
function markClass(id){ return /^E[FG]?\d/.test(id)?'E':/^R[FH]?\d/.test(id)?'R':/^A[FH]?\d/.test(id)?'A':/^INC/.test(id)?'U':/^(FAM|PRE|HOM)/.test(id)?'S':''; }
function showResult(){
  const r=results[cur]; if(!r) return;
  const orig=$('showorig').checked;
  $('docsel').innerHTML=results.length>1?results.map((x,i)=>`<button class="chip ${i===cur?'p':''}" data-doc="${i}">${x.leaks.length?'⛔ ':''}${esc(x.name)}</button>`).join(''):'';
  $('out').innerHTML=esc(r.text).replace(/\[\[([A-Z]+\d+)(?:-([A-Z]+?)(\d*))?\]\]/g,(m,id,k,n)=>{
    const v=String(lookup(id,k,n)??'').replace('#XLNUM:','nombre Excel ');
    return `<mark tabindex="0" class="${markClass(id)}${orig?' orig':''}" data-t="${m}" title="${esc(v)}">${orig?esc(v):m}</mark>`;
  });
  const a=analyse(r.text), codes=new Set([...r.text.matchAll(TOKEN_RX)].map(m=>m[0].match(/[A-Z]+\d+/)[0]));
  const msgs=[];
  const m=(c,t)=>msgs.push(`<div class="msg ${c}">${esc(t)}</div>`);
  if(r.leaks.length) m('bad','⛔ Ne pas envoyer : des restes ont été détectés dans le fichier : '+r.leaks.slice(0,8).join(' ; '));
  if(!V.persons.length) m('warn','⚠ Référentiel vide : seuls les coordonnées et les noms évidents sont repérés.');
  if(!codes.size) m('warn','Aucune information masquée. Vérifiez que le référentiel correspond bien à ce document.');
  for(const w of r.warnings) m(/^[⚠⛔]/.test(w)?'warn':'',w);
  const nS=Object.keys(a.sens).length, lvl=r.leaks.length?'bad':(nS||a.fuzzy.length)?'warn':'ok';
  const txt={bad:'Envoi bloqué.',warn:'À examiner avant envoi : '+[a.fuzzy.length?a.fuzzy.length+' nom(s) peut-être mal orthographié(s)':'',nS?'informations sensibles':''].filter(Boolean).join(', ')+'.',ok:'Rien d’anormal repéré par l’outil. La relecture reste nécessaire.'}[lvl];
  $('verdict').innerHTML=`<div class="msg ${lvl}"><strong>${codes.size} information(s) distincte(s) masquée(s).</strong> ${txt}</div>`+msgs.join('');
  let v='<h2>Points de vigilance</h2>';
  if(a.fuzzy.length) v+='<h3>Ressemble à un nom du référentiel</h3>'+a.fuzzy.map(f=>`<button class="chip hot" data-fz="${esc(f.w)}" data-uid="${f.p.uid}">« ${esc(f.w)} » : c’est ${esc(f.p.prenom+' '+f.p.nom)} ?</button>`).join('');
  if(a.other.length) v+='<h3>Mots avec majuscule à vérifier <span class="mut">(cliquez pour masquer)</span></h3>'+a.other.map(w=>`<button class="chip" data-w="${esc(w)}">${esc(w)} +</button>`).join('');
  for(const [c,l] of Object.entries(a.sens)) v+=`<h3>${esc(c)}</h3><p>${l.map(x=>`<button class="chip hot" data-w="${esc(x)}">${esc(x)} +</button>`).join('')}</p>`;
  if(nS) v+='<p class="mut">Même sans nom, ces détails peuvent désigner un élève dans un petit établissement. Retirez ou généralisez ce qui n’est pas utile à la demande.</p>';
  if(!a.fuzzy.length&&!a.other.length&&!nS) v+='<p class="mut">Aucun mot suspect repéré.</p>';
  $('vigil').innerHTML=v;
  $('dlfile').hidden=!r.office; $('dlall').hidden=results.length<2; $('edit').hidden=!!r.history;
  gatekeep();
}
function gatekeep(){
  const ok=$('reviewed').checked, r=results[cur];
  for(const id of ['copy','dlfile','dltxt']) $(id).disabled=!ok||!r||!!r.leaks.length;
  $('dlall').disabled=!ok||results.some(x=>x.leaks.length);
  renderNext();
}
async function remask(){ if(results[cur]&&results[cur].history) return; const i=cur; await runMask(); cur=Math.min(i,results.length-1); showResult(); }
function safeName(n,suffix){
  const dot=n.lastIndexOf('.'), base=n.slice(0,dot).replace(/_/g,' ');
  return maskText(base).replace(/[\[\]\\\/:*?"<>|]/g,'')+suffix+n.slice(dot);
}
async function copy(text){
  try{ await navigator.clipboard.writeText(text); }
  catch(e){ const a=document.createElement('textarea'); a.value=text; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }
}
function popToken(el){
  const t=el.dataset.t, p=$('pop'), [,id,k,n]=t.match(/\[\[([A-Z]+\d+)(?:-([A-Z]+?)(\d*))?\]\]/);
  const v=String(lookup(id,k,n)??'');
  p.innerHTML=`<p><code>${t}</code><br>remplace <strong>${esc(v.replace('#XLNUM:','nombre '))}</strong></p><div class="row">${v.startsWith('#XLNUM')?'':'<button class="s" id="keep">Ne jamais masquer ce mot</button>'}<button class="s" id="pclose">Fermer</button></div>`;
  const r=el.getBoundingClientRect(); p.hidden=false;
  p.style.left=Math.max(8,Math.min(r.left+scrollX,innerWidth-340))+'px'; p.style.top=(r.bottom+scrollY+6)+'px';
  if($('keep')) $('keep').onclick=()=>{ p.hidden=true; const u=snapshot(); allowWord(v); remask(); say('« '+v+' » ne sera plus masqué.',false,u); };
  $('pclose').onclick=()=>p.hidden=true;
}

/* ---------- rétablir ---------- */
let backFile=null;
async function runRestore(){
  if(!Object.keys(session().map).length&&V.sessions.length<2) return say('Aucun code connu : masquez d’abord un document, ou importez votre coffre.',true);
  try{
    let rep={unknown:new Set(),found:new Set()}, text='';
    if(backFile&&/\.(docx|xlsx|pptx|odt|ods)$/i.test(backFile.name)){
      rep=await processOffice(await backFile.arrayBuffer(),'restore');
      var fileOut=rep.blob;
    } else {
      text=$('back').value; if(!text.trim()) return say('Collez la réponse de l’IA.',true);
    }
    if(!fileOut) $('restored').value=applyRanges(text,restoreRanges(text,rep)).replace(/#XLNUM:/g,'');
    const other=rep.unknown.size?sessionsKnowing(rep.unknown):[];
    let h='';
    if(other.length) h=`<div class="msg bad">Ces codes appartiennent à la session « ${esc(other[0].name)} ».<div class="row"><button id="switch" data-id="${other[0].id}">Basculer et rétablir</button></div></div>`;
    else {
      if(fileOut){ const n=backFile.name,d=n.lastIndexOf('.'); download(n.slice(0,d)+' - identites'+n.slice(d),fileOut); }
      h=`<div class="msg ${rep.found.size?'ok':'warn'}">${rep.found.size?rep.found.size+' personne(s) ou information(s) rétablie(s).'+(fileOut?' Le fichier est dans vos téléchargements.':''):'Aucun code trouvé dans ce contenu.'}</div>`;
      if(rep.unknown.size) h+=`<div class="msg warn">⚠ Codes inconnus, laissés tels quels (l’IA les a peut-être inventés ou déformés) : ${esc([...rep.unknown].join(', '))}</div>`;
      if(!fileOut) $('rres').hidden=false;
    }
    $('rmsgs').innerHTML=h;
    if($('switch')) $('switch').onclick=e=>{ V.current=e.target.dataset.id; changed(); runRestore(); };
  }catch(e){ console.error(e); say('Restauration impossible : '+e.message,true); }
}
async function loadBack(f){
  if(!/\.(docx|xlsx|pptx|odt|ods|csv|txt|md)$/i.test(f.name)) return say('Format non pris en charge ici.',true);
  backFile=null; $('back').disabled=false; $('back').value=''; $('rres').hidden=true; $('bname').textContent=f.name;
  if(/\.(docx|xlsx|pptx|odt|ods)$/i.test(f.name)){ backFile=f; $('back').disabled=true; $('back').value='Fichier prêt : '+f.name; }
  else $('back').value=decodeText(await f.arrayBuffer());
}

/* ---------- sessions ---------- */
const when=t=>new Date(t).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'});
function renderSessions(){
  session();
  $('slist').innerHTML=V.sessions.map(s=>`<div class="card"><div class="top"><div><h2>${esc(s.name)} ${s.id===V.current?'<span class="mut">(en cours)</span>':''}</h2><p class="mut">Modifiée le ${when(s.updated)} , ${Object.keys(s.codes).length} code(s), ${s.docs.length} document(s)</p></div>
   <div class="row">${s.id===V.current?'':`<button class="p" data-open="${s.id}">Reprendre</button>`}<button data-ren="${s.id}">Renommer</button><button class="danger" data-sdel="${s.id}">Supprimer</button></div></div>
   <textarea data-notes="${s.id}" style="min-height:48px" placeholder="Notes : à qui, pour quoi, ce qui reste à faire" aria-label="Notes">${esc(s.notes)}</textarea>
   ${s.docs.length?`<details><summary>Documents masqués</summary>${s.docs.map((d,i)=>`<div class="row"><span style="flex:1">${esc(maskText_(d.name))} <span class="mut">${when(d.date)}</span></span><button class="s" data-view="${s.id}:${i}">Revoir</button></div>`).join('')}</details>`:''}</div>`).join('');
  $('lastexp').textContent=V.exported?'Dernière sauvegarde : '+when(V.exported):'Aucune sauvegarde dans un fichier pour le moment.';
}
const maskText_=n=>n;

/* ---------- aide ---------- */
const HELP=[
 ['home','Par où commencer ?','1) Référentiel : importez la liste des élèves. 2) Masquer : déposez un document, relisez, copiez. 3) Rétablir : collez la réponse de l’IA. Le bandeau en haut indique toujours l’étape suivante. Pour vous entraîner sans risque, utilisez « Essayer avec un exemple ».'],
 ['ref','Comment obtenir la liste des élèves ?','Dans PRONOTE : Imports/Exports, puis TXT/CSV/XML, puis Exporter un fichier texte. Choisissez les élèves et le format TXT ou CSV. Avec la clé plate, cochez Nom, Prénom, Classes, Sexe, Date de naissance et les noms et prénoms des responsables. Gardez les titres sur la première ligne. Les intitulés peuvent varier selon la version.'],
 ['ref','Les responsables ne sont pas importés','Leurs colonnes doivent avoir un titre contenant « Responsable » et « Nom » ou « Prénom ». Après le choix du fichier, la case « ajouter aussi les responsables » doit être cochée.'],
 ['ref','Un élève a un surnom','Dans le tableau, cliquez sur « surnoms » en face de son nom. Vous pouvez aussi écrire, en ajout manuel : NOM Prénom = surnom1, surnom2.'],
 ['ref','La rentrée change les listes','Cochez « remplacer la liste de ce type » avant d’importer. Vos sessions passées gardent de quoi rétablir leurs documents.'],
 ['mask','Un nom n’a pas été masqué','Sélectionnez-le à la souris dans le résultat puis « Masquer la sélection ». Si c’est une personne, ajoutez-la plutôt au référentiel : toutes les formes de son nom seront alors reconnues.'],
 ['mask','Un mot a été masqué à tort','Cliquez sur le code, puis « Ne jamais masquer ce mot ». La liste se gère dans le référentiel.'],
 ['mask','Que veulent dire les codes ?','E = élève, R = responsable, A = adulte. Quand le genre est connu, le code le garde : EF élève fille, EG élève garçon, RF ou RH responsable, AF ou AH adulte. Importez la colonne « Sexe » pour en profiter. INC = personne absente du référentiel, PRE ou FAM = prénom ou nom porté par plusieurs personnes. Le suffixe indique la forme écrite : NP nom prénom, PN prénom nom, P prénom, N nom. Le numéro est tiré au hasard et change d’une session à l’autre.'],
 ['mask','Pourquoi le bouton Copier est-il grisé ?','Cochez « J’ai relu le résultat en entier ». S’il reste grisé, des restes ont été détectés dans le fichier : lisez le message rouge.'],
 ['mask','Qu’est-ce qui n’est pas détecté ?','Le texte dans les images et les scans, les objets incorporés, les noms absents du référentiel et peu courants écrits sans civilité, et surtout les indices de contexte (« le fils du maire », « l’élève en fauteuil »). Ces derniers, seul vous pouvez les voir.'],
 ['mask','Quels fichiers puis-je déposer ?','Word, Excel, PowerPoint, LibreOffice (odt, ods), PDF avec du texte, courriel .eml, CSV et texte. Les anciens .doc et .xls doivent être réenregistrés. Les PDF et courriels ressortent en texte simple.'],
 ['back','Rien n’est rétabli','Vérifiez la session en cours, à gauche : les codes ne valent que dans la session où ils ont été créés. L’outil propose de basculer quand il les reconnaît ailleurs.'],
 ['back','L’IA a modifié les codes','Les déformations courantes (crochets simples, espaces, minuscules) sont réparées. Si un code reste, comparez avec l’envoi dans Sessions > Documents masqués, et demandez à l’IA de recopier les codes à l’identique.'],
 ['sess','À quoi sert une session ?','Une session regroupe les codes, les documents et les notes d’un même sujet. Créez-en une par dossier. Les codes diffèrent d’une session à l’autre, pour que deux échanges avec une IA ne puissent pas être recoupés.'],
 ['sess','Où sont enregistrées mes données ?','Dans ce navigateur, chiffrées par votre mot de passe. Vider les données du navigateur les efface : exportez régulièrement le coffre. Le coffre se verrouille après 20 minutes sans activité.'],
 ['sess','Changer d’ordinateur','Sessions > Exporter le coffre. Sur l’autre poste, ouvrez Masque et choisissez « Restaurer depuis un fichier ».'],
 ['sess','Mot de passe oublié','Il n’est pas récupérable. Il faut effacer le coffre et réimporter les listes. Les documents masqués envoyés auparavant ne pourront plus être rétablis.'],
];
function renderHelp(topic){
  const q=norm($('hsearch').value);
  const list=HELP.filter(h=>!q||norm(h[1]+' '+h[2]).includes(q)).sort((a,b)=>(b[0]===topic)-(a[0]===topic));
  $('hlist').innerHTML=list.map(h=>`<details ${q?'open':''}><summary>${esc(h[1])}</summary><p>${esc(h[2])}</p></details>`).join('')||'<p class="mut">Rien trouvé. Essayez un autre mot.</p>';
}
function openHelp(t){ const d=$('drawer'); d.hidden=false; d.dataset.t=t||view; $('hsearch').value=''; renderHelp(d.dataset.t); $('hsearch').focus(); }
const TOUR=[['home','spec','Voici le principe : l’IA ne voit que les codes, vous retrouvez les noms.'],['ref','c-import','Ici, vous indiquez qui masquer.'],['mask','drop','Ici, vous déposez le document à masquer.'],['back','bdrop','Ici, vous traitez la réponse de l’IA.'],['sess','c-backup','Et ici, vous protégez votre travail. Le bouton « Je suis perdu » reste toujours en bas à droite.']];
async function tour(){
  for(let i=0;i<TOUR.length;i++){
    const [v,id,t]=TOUR[i]; go(v); flash(id);
    const p=$('pop'), r=$(id).getBoundingClientRect();
    p.innerHTML=`<p><strong>${i+1} / ${TOUR.length}</strong><br>${t}</p><div class="row"><button class="s p" id="tn">${i<TOUR.length-1?'Suivant':'Terminer'}</button><button class="s" id="tq">Quitter</button></div>`;
    p.hidden=false; p.style.left=Math.max(8,r.left+scrollX+20)+'px'; p.style.top=(Math.min(r.bottom+scrollY+8,scrollY+innerHeight-150))+'px';
    $('tn').focus();
    const more=await new Promise(ok=>{ $('tn').onclick=()=>ok(true); $('tq').onclick=()=>ok(false); });
    p.hidden=true; if(!more) break;
  }
  go('home');
}
async function loadExample(){
  if(persist) await flush();
  persist=false; demo=true; unsaved=false; V=newVault(); results=[]; queue=[]; renderQueue();
  $('demobar').hidden=false; newSession('Exemple fictif');
  for(const p of EXAMPLE_PEOPLE) addPerson(p);
  go('mask'); $('src').value=EXAMPLE_TEXT; await runMask(); say('Exemple chargé : observez les codes, puis les points de vigilance.');
}

/* ---------- ouverture et verrouillage ---------- */
let stored=null;
async function gate(){
  try{ stored=await IDB.get(); }catch(e){ stored=null; }
  $('gtxt').textContent=stored?'Saisissez votre mot de passe pour retrouver vos sessions.':'Première utilisation : choisissez un mot de passe (10 caractères au moins, une phrase est idéale). Il chiffre tout ce que l’outil enregistre.';
  $('pw2p').hidden=!!stored; $('gforget').hidden=!stored; $('gok').textContent=stored?'Ouvrir':'Créer mon coffre';
  $('gate').showModal(); $('pw1').focus();
}
function gerr(m){ $('gerr').textContent=m; $('gerr').hidden=false; }
function enter(){ $('spec').classList.add('clear'); setTimeout(()=>$('spec').classList.remove('clear'),700); $('gate').close(); $('pw1').value=$('pw2').value=''; session(); go('home'); }
async function submit(e){
  e.preventDefault(); const pw=$('pw1').value; $('gerr').hidden=true;
  $('gok').disabled=true;
  try{
    if(stored){
      const r=await unseal(stored,pw); V=r.data; KEY=r.key; SALT=r.salt; persist=true;
    } else {
      if(pw.length<10) return gerr('10 caractères minimum.');
      if(pw!==$('pw2').value) return gerr('Les deux saisies diffèrent.');
      await usePassword(pw); persist=true; newSession('Première session');
    }
    enter();
  }catch(e){ gerr('Mot de passe incorrect.'); }
  finally{ $('gok').disabled=false; }
}
async function importVault(file,atGate){
  const pw=atGate?$('pw1').value:await ask('Mot de passe du fichier à importer :','','password');
  if(!pw){ if(atGate) gerr('Saisissez d’abord le mot de passe du fichier, puis choisissez-le.'); return; }
  let r; try{ r=await unseal(await file.text(),pw); }catch(e){ return atGate?gerr('Mot de passe incorrect ou fichier illisible.'):say('Mot de passe incorrect ou fichier illisible.',true); }
  if(atGate){
    if(stored&&await confirmInGate()===false) return;
    if(!stored){ await usePassword(pw); persist=true; }
  }
  mergeVault(r.data,r.format);
  if(atGate) enter(); else render();
  say('Import terminé.');
}
async function confirmInGate(){ gerr('Un coffre existe déjà ici : ouvrez-le avec son mot de passe, puis importez depuis Sessions.'); return false; }
let idle=null;
function touch(){ clearTimeout(idle); idle=setTimeout(async()=>{ if(persist){ await flush(); location.reload(); } },20*60*1000); }

/* ---------- branchements ---------- */
document.addEventListener('DOMContentLoaded',()=>{
  onChange=changed;
  const file=(id,fn)=>$(id).onchange=e=>{ const f=[...e.target.files]; e.target.value=''; if(f.length) fn(f); };
  const drop=(id,fn)=>{ const z=$(id);
    z.ondragover=e=>{e.preventDefault();z.classList.add('over');}; z.ondragleave=()=>z.classList.remove('over');
    z.ondrop=e=>{e.preventDefault();z.classList.remove('over');fn([...e.dataTransfer.files]);}; };
  addEventListener('dragover',e=>e.preventDefault()); addEventListener('drop',e=>e.preventDefault());
  for(const b of document.querySelectorAll('aside [data-v]')) b.onclick=()=>go(b.dataset.v);
  for(const b of document.querySelectorAll('[data-go]')) b.onclick=()=>go(b.dataset.go);
  for(const b of document.querySelectorAll('[data-help]')) b.onclick=()=>openHelp(b.dataset.help);
  $('dclose').onclick=()=>$('drawer').hidden=true; $('hsearch').oninput=()=>renderHelp($('drawer').dataset.t);
  addEventListener('keydown',e=>{ if(e.key==='Escape'){ $('drawer').hidden=true; $('pop').hidden=true; } if(e.key==='F1'){ e.preventDefault(); openHelp(); } });
  $('gate').addEventListener('cancel',e=>e.preventDefault());
  $('gform').onsubmit=submit;
  $('gnosave').onclick=()=>{ persist=false; enter(); };
  $('gdemo').onclick=()=>{ persist=false; enter(); loadExample(); };
  $('gforget').onclick=async()=>{ $('gate').close(); const w=await ask('Tapez EFFACER pour supprimer définitivement le coffre de ce navigateur.',''); if(w==='EFFACER'){ await IDB.del(); location.reload(); } else gate(); };
  file('gfile',f=>importVault(f[0],true));
  file('reffile',f=>loadRef(f[0])); file('docfile',addFiles); file('backfile',f=>loadBack(f[0])); file('importfile',f=>importVault(f[0],false));
  drop('drop',addFiles); drop('bdrop',f=>f[0]&&loadBack(f[0]));
  $('import').onclick=importRef; $('nocancel').onclick=()=>$('mapping').hidden=true;
  $('madd').onclick=manualAdd;
  $('tadd').onclick=()=>{ let n=0; for(const l of $('terms').value.split('\n')) n+=addTerm(l)?1:0; $('terms').value=''; render(); say(n+' mot(s) ajouté(s).'); };
  $('search').oninput=renderRef;
  $('people').onclick=async e=>{
    const d=e.target.dataset;
    if(d.del&&await ask('Retirer cette entrée du référentiel ?')){ V.persons=V.persons.filter(p=>p.uid!==d.del); V.terms=V.terms.filter(t=>t.uid!==d.del); changed(); render(); }
    if(d.alias){ const p=V.persons.find(p=>p.uid===d.alias); const v=await ask('Surnoms de '+p.prenom+' '+p.nom+', séparés par des virgules :',p.alias.join(', ')); if(v!==null){ p.alias=v.split(',').map(clean).filter(Boolean); changed(); render(); } }
  };
  $('allow').onclick=e=>{ const a=e.target.dataset.allow; if(a){ V.allow=V.allow.filter(x=>x!==a); changed(); render(); } };
  $('opts').innerHTML=OPTS.map(([k,l])=>`<label><input type="checkbox" data-o="${k}" ${OPT[k]?'checked':''}> ${l}</label>`).join('');
  $('opts').onchange=e=>OPT[e.target.dataset.o]=e.target.checked;
  $('mask').onclick=runMask;
  const PRESETS=[['Courrier à la famille','Rédige un courrier clair et bienveillant à la famille à partir de ce document.'],['Synthèse','Fais une synthèse en quelques points : faits, décisions, suites à donner.'],['Compte rendu','Mets ces notes en forme de compte rendu structuré.'],['Corriger','Corrige l’orthographe et améliore la formulation sans changer le sens.']];
  $('presets').innerHTML=PRESETS.map((p,i)=>`<button type="button" class="chip" data-p="${i}">${p[0]}</button>`).join('');
  $('presets').onclick=e=>{ const i=e.target.dataset.p; if(i!==undefined) $('request').value=PRESETS[i][1]; };
  $('hashead').onchange=showMapping; $('type').onchange=()=>{ if(pending) showMapping(); };
  addEventListener('keydown',e=>{ if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){ if(view==='mask') runMask(); if(view==='back') runRestore(); } });
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='hidden'&&unsaved) flush(); });
  $('out').onmouseover=e=>{ const t=e.target.dataset.t; if(!t) return; const id=t.match(/[A-Z]+\d+/)[0]; for(const m of $('out').querySelectorAll('mark')) m.classList.toggle('same',m.dataset.t.includes(id)); };
  $('out').onmouseleave=()=>{ for(const m of $('out').querySelectorAll('mark.same')) m.classList.remove('same'); };
  const spec=()=>{ const c=$('spec').classList.toggle('clear'); $('specbtn').textContent=c?'Voir ce que reçoit l’IA':'Voir avec les identités'; $('specbtn').setAttribute('aria-pressed',c); };
  $('specbtn').onclick=spec; $('spec').classList.add('clear'); setTimeout(()=>$('spec').classList.remove('clear'),900);
  $('queue').onclick=e=>{ const i=e.target.dataset.rm; if(i!==undefined){ queue.splice(+i,1); renderQueue(); } };
  $('clear').onclick=()=>{ queue=[]; results=[]; renderQueue(); $('src').value=''; $('result').hidden=true; renderNext(); };
  $('docsel').onclick=e=>{ const i=e.target.dataset.doc; if(i!==undefined){ cur=+i; $('reviewed').checked=false; showResult(); } };
  $('showorig').onchange=showResult; $('reviewed').onchange=gatekeep;
  $('out').onclick=e=>{ if(e.target.dataset.t) popToken(e.target); };
  $('out').onkeydown=e=>{ if(e.key==='Enter'&&e.target.dataset.t) popToken(e.target); };
  $('masksel').onclick=()=>{ const s=String(getSelection()).trim(); if(!s||s.includes('[[')) return say('Sélectionnez d’abord, à la souris, le passage à masquer.',true); const u=snapshot(); addTerm(s); remask(); say('Passage ajouté aux mots à masquer.',false,u); };
  $('vigil').onclick=e=>{ const d=e.target.dataset;
    if(d.w){ const u=snapshot(); addTerm(d.w); remask(); say('« '+d.w+' » sera masqué.',false,u); }
    if(d.fz){ const u=snapshot(), p=V.persons.find(p=>p.uid===d.uid); if(!p.alias.includes(d.fz)) p.alias.push(d.fz); changed(); remask(); say('Ajouté aux surnoms de '+p.prenom+'.',false,u); } };
  const outgoing=()=>{
    const q=$('request').value.trim(), m=q?maskText(q):'', body=results[cur].text;
    return preamble(m+' '+body)+(m?'MA DEMANDE : '+m+'\n\nDOCUMENT :\n':'')+body;
  };
  $('copy').onclick=async()=>{ await copy(outgoing()); say('Copié, avec la consigne pour l’IA.'); };
  $('dltxt').onclick=()=>download('document-masque.txt',outgoing());
  $('dlfile').onclick=()=>download(safeName(results[cur].name,' - masque'),results[cur].blob);
  $('dlall').onclick=async()=>{ const z=new JSZip(); results.forEach((r,i)=>r.office?z.file((i+1)+' - '+safeName(r.name,''),r.blob):z.file((i+1)+' - texte.txt',preamble(r.text)+r.text)); download('documents-masques.zip',await z.generateAsync({type:'blob'})); };
  $('restore').onclick=runRestore;
  $('rclear').onclick=()=>{ backFile=null; $('back').value=''; $('back').disabled=false; $('rres').hidden=true; $('rmsgs').innerHTML=''; $('bname').textContent='ou glissez-le ici'; };
  $('rcopy').onclick=async()=>{ await copy($('restored').value); say('Copié.'); };
  $('rdl').onclick=()=>download('reponse-avec-identites.txt',$('restored').value);
  $('snew').onclick=async()=>{ const n=await ask('Nom de la nouvelle session :','Session du '+new Date().toLocaleDateString('fr-FR')); if(n!==null){ newSession(n.trim()||undefined); results=[]; $('result').hidden=true; $('src').value=''; queue=[]; renderQueue(); render(); } };
  $('slist').onclick=async e=>{
    const d=e.target.dataset, s=id=>V.sessions.find(x=>x.id===id);
    if(d.open){ V.current=d.open; results=[]; $('result').hidden=true; changed(); render(); say('Session reprise.'); }
    if(d.ren){ const n=await ask('Nouveau nom :',s(d.ren).name); if(n&&n.trim()){ s(d.ren).name=n.trim(); changed(); render(); } }
    if(d.sdel&&await ask('Supprimer « '+s(d.sdel).name+' » ? Ses documents ne pourront plus être rétablis.')){ V.sessions=V.sessions.filter(x=>x.id!==d.sdel); if(V.current===d.sdel) V.current=V.sessions[0]&&V.sessions[0].id; changed(); render(); }
    if(d.view){ const [id,i]=d.view.split(':'); V.current=id; const doc=s(id).docs[+i]; results=[{name:doc.name,history:true,text:doc.masked,leaks:[],warnings:['Copie du texte envoyé. Pour le fichier, masquez de nouveau l’original.']}]; cur=0; $('result').hidden=false; go('mask'); showResult(); }
  };
  $('slist').oninput=e=>{ const id=e.target.dataset.notes; if(id){ V.sessions.find(x=>x.id===id).notes=e.target.value; unsaved=true; clearTimeout(saveT); saveT=setTimeout(flush,600); status(); } };
  $('export').onclick=async()=>{
    if(!KEY){ const pw=await ask('Choisissez un mot de passe pour ce fichier (10 caractères au moins) :','','password'); if(pw===null) return; if(pw.length<10) return say('10 caractères minimum.',true); await usePassword(pw); }
    V.exported=Date.now(); download('masque-'+new Date().toISOString().slice(0,10)+'.coffre',await seal(),'application/json'); changed(); render(); say('Coffre exporté. Ne l’envoyez jamais à une IA.');
  };
  $('chpw').onclick=async()=>{ const a=await ask('Nouveau mot de passe (10 caractères au moins) :','','password'); if(a===null) return; if(a.length<10) return say('10 caractères minimum.',true); if(await ask('Retapez-le :','','password')!==a) return say('Les deux saisies diffèrent.',true); await usePassword(a); persist=true; await flush(); say('Mot de passe changé. Exportez une nouvelle sauvegarde.'); };
  $('wipe').onclick=async()=>{ if(await ask('Tapez EFFACER pour supprimer le coffre de ce navigateur.','')==='EFFACER'){ persist=false; await IDB.del(); unsaved=false; location.reload(); } };
  $('lock').onclick=async()=>{ if(!persist){ if(!await ask('Rien n’est enregistré : tout sera perdu. Continuer ?')) return; unsaved=false; } else await flush(); location.reload(); };
  $('theme').onclick=()=>{ const d=document.documentElement; d.dataset.theme=d.dataset.theme==='dark'?'light':'dark'; try{localStorage.setItem('masque-theme',d.dataset.theme);}catch(e){} };
  $('bigger').onclick=()=>{ const on=document.documentElement.classList.toggle('big'); try{localStorage.setItem('masque-big',on?'1':'');}catch(e){} };
  try{ document.documentElement.dataset.theme=localStorage.getItem('masque-theme')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'); if(localStorage.getItem('masque-big')) document.documentElement.classList.add('big'); }catch(e){}
  $('demo').onclick=loadExample; $('demoquit').onclick=()=>{ unsaved=false; location.reload(); }; $('tour').onclick=tour;
  for(const ev of ['click','keydown','input']) addEventListener(ev,touch,true); touch();
  addEventListener('beforeunload',e=>{ if(unsaved&&!demo&&(persist||V.persons.length)){ e.preventDefault(); e.returnValue=''; } });
  gate();
});
