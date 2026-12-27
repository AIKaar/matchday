const API='https://site.api.espn.com/apis/';
const COMPS=[['eng.1','Premier League'],['uefa.champions','Champions League'],['uefa.europa','Europa League'],['uefa.europa.conf','Conference League'],['esp.1','LaLiga'],['ita.1','Serie A'],['ger.1','Bundesliga'],['fra.1','Ligue 1'],['eng.fa','FA Cup'],['eng.league_cup','League Cup']];
const TABLES=COMPS.slice(0,8);
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store={get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const ymd=d=>d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0');
const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
let day=new Date(),comp=store.get('comp','all'),tab='matches',table='eng.1',fav=store.get('fav',null);
let events=new Map(),open=null,pane='Summary',seq=0,sheetSeq=0,timer;

const cache=new Map();
async function get(path,ttl=25000){
  const hit=cache.get(path);if(hit&&Date.now()-hit.at<ttl)return hit.data;
  const r=await fetch(API+path);if(!r.ok)throw new Error(r.status);
  const data=await r.json();cache.set(path,{at:Date.now(),data});return data;
}
// Team colour that stays visible on the dark background
function colour(t){const lum=h=>{const n=parseInt(h,16);return .299*(n>>16)+.587*(n>>8&255)+.114*(n&255)};
  const c=[t.color,t.alternateColor].find(h=>h&&lum(h)>35&&lum(h)<235)||'8a96b3';return '#'+c}

function chips(){
  const base=addDays(day,-3);
  $('#days').innerHTML=[...Array(10)].map((_,i)=>{const d=addDays(base,i);const t=ymd(d)===ymd(new Date());
    return `<button data-day="${d.getTime()}" class="${ymd(d)===ymd(day)?'on':''}">${t?'Today':d.toLocaleDateString([],{weekday:'short'})}<b>${d.getDate()}</b></button>`}).join('');
  const list=tab==='table'?TABLES:[['all','All'],...COMPS];
  const cur=tab==='table'?table:comp;
  $('#comps').innerHTML=list.map(([id,n])=>`<button data-comp="${id}" class="${id===cur?'on':''}">${n}</button>`).join('');
  $('#days').hidden=$('#pick').hidden=tab==='table';
  $('#days .on')?.scrollIntoView({inline:'center',block:'nearest'});
}

async function loadMatches(quiet){
  const mine=++seq;clearTimeout(timer);
  if(!quiet)$('#view').innerHTML='<p class="msg">Loading…</p>';
  const list=comp==='all'?COMPS:COMPS.filter(c=>c[0]===comp);
  const want=ymd(day);let failed=0;
  const groups=await Promise.all(list.map(async([id,name])=>{
    try{
      // the feed's days follow US time, so also read the day before and keep local-date matches
      const res=await Promise.all([addDays(day,-1),day].map(d=>get(`site/v2/sports/soccer/${id}/scoreboard?dates=${ymd(d)}`)));
      const seen=new Map();res.forEach(j=>(j.events||[]).forEach(e=>{if(ymd(new Date(e.date))===want)seen.set(e.id,{...e,comp:id,compName:name})}));
      const logo=res[1].leagues?.[0]?.logos?.[0]?.href;
      return{name,logo,ev:[...seen.values()].sort((a,b)=>a.date.localeCompare(b.date))};
    }catch{failed++;return{name,ev:[]}}
  }));
  if(mine!==seq||tab!=='matches')return;
  events=new Map(groups.flatMap(g=>g.ev).map(e=>[e.id,e]));
  const mineFirst=[...events.values()].filter(isFav);
  let html=mineFirst.length?'<h2>★ Your team</h2>'+mineFirst.map(card).join(''):'';
  html+=groups.filter(g=>g.ev.length).map(g=>`<h2>${g.logo?`<img src="${esc(g.logo)}" alt="">`:''}${g.name}</h2>`+g.ev.map(card).join('')).join('');
  if(failed)html+=`<p class="msg">Couldn't load ${failed===list.length?'matches. Check your connection.':failed+' competition(s).'}<button data-retry>Try again</button></p>`;
  else if(!html)html='<p class="msg">No matches on this day. Pick another date above.</p>';
  $('#view').innerHTML=html;
  const soon=[...events.values()].some(e=>e.status.type.state==='in'||(e.status.type.state==='pre'&&new Date(e.date)-Date.now()<9e5));
  if(soon)timer=setTimeout(refresh,30000);
}
const sides=e=>{const c=e.competitions[0].competitors;return[c.find(x=>x.homeAway==='home'),c.find(x=>x.homeAway==='away')]};
const isFav=e=>fav&&sides(e).some(s=>s.team.id===fav);
function centre(e){
  const s=e.status,[h,a]=sides(e),st=s.type.state;
  const kickoff=new Date(e.date).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  const off=/POSTPONED|CANCEL|ABANDON|SUSPEND/.test(s.type.name);
  if(off)return`<div class="state">${esc(s.type.description)}</div>`;
  if(st==='pre')return`<div class="time">${kickoff}</div><div class="state">Kick-off</div>`;
  const pens=h.shootoutScore!=null?`<div class="state">Pens ${esc(h.shootoutScore)}–${esc(a.shootoutScore)}</div>`:'';
  const label=st==='in'?(s.type.name==='STATUS_HALFTIME'?'Half-time':'● '+s.displayClock):s.type.shortDetail;
  return`<div class="score">${esc(h.score)} – ${esc(a.score)}</div><div class="state">${esc(label)}</div>${pens}`;
}
const logo=t=>esc(t.logo||t.logos?.[0]?.href||'');
const goals=e=>(e.competitions[0].details||[]).filter(d=>d.scoringPlay&&!d.shootout);
const who=d=>esc(d.athletesInvolved?.[0]?.shortName||d.type.text)+(d.ownGoal?' (OG)':d.penaltyKick?' (P)':'');
function card(e){
  const[h,a]=sides(e);
  const team=s=>`<div class="side"><img src="${logo(s.team)}" alt="">${esc(s.team.shortDisplayName)}</div>`;
  const g=goals(e),list=s=>g.filter(d=>d.team.id===s.team.id).map(d=>`${who(d)} ${esc(d.clock.displayValue)}`).join('<br>');
  return`<button class="match ${e.status.type.state==='in'?'live':''}" data-match="${e.id}" style="--h:${colour(h.team)};--a:${colour(a.team)}">${team(h)}<div class="mid">${centre(e)}</div>${team(a)}${g.length?`<div class="scorers"><div>${list(h)}</div><div>${list(a)}</div></div>`:''}</button>`;
}

async function loadTable(){
  const mine=++seq;clearTimeout(timer);$('#view').innerHTML='<p class="msg">Loading…</p>';
  try{
    const j=await get(`v2/sports/soccer/${table}/standings`,3e5);
    if(mine!==seq)return;
    $('#view').innerHTML=(j.children||[]).map(g=>{
      const rows=g.standings.entries.map(en=>{const s=Object.fromEntries(en.stats.map(x=>[x.name,x]));return{en,s,r:s.rank?.value}}).sort((x,y)=>x.r-y.r);
      return`<h2>${esc(g.name)}</h2><table><tr><th>#</th><th></th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr>`+rows.map(({en,s,r})=>
        `<tr class="${en.team.id===fav?'fav':''}"><td style="border-left-color:${esc((en.note?.color||'transparent').replace('##','#'))}">${r}</td><td class="t"><img src="${logo(en.team)}" alt="">${esc(en.team.shortDisplayName)}</td>`+
        ['gamesPlayed','wins','ties','losses','pointDifferential','points'].map(k=>`<td>${k==='points'?'<b>':''}${esc(s[k]?.displayValue)}</td>`).join('')+'</tr>').join('')+'</table>';
    }).join('')||'<p class="msg">No table for this competition yet.</p>';
  }catch{if(mine===seq)$('#view').innerHTML='<p class="msg">Couldn\'t load the table.<button data-retry>Try again</button></p>'}
}

// ---- match sheet ----
const depth=p=>{const a=p.position?.abbreviation||'';return /^G/.test(a)?0:/^(SW|CD|D$|LB|RB|LWB|RWB)/.test(a)?1:/^DM/.test(a)?2:/^(CM|LM|RM|M)/.test(a)?3:/^AM/.test(a)?4:5};
const lateral=p=>{const a=p.position?.abbreviation||'';return /-L$/.test(a)?-1:/-R$/.test(a)?1:/^L/.test(a)?-2:/^R/.test(a)?2:0};
function layout(r){
  const xi=(r.roster||[]).filter(p=>p.starter).sort((a,b)=>depth(a)-depth(b));
  let shape=String(r.formation||'').split('-').map(Number);
  if(xi.length!==11||shape.reduce((a,b)=>a+b,0)!==10)shape=[1,2,3,4,5].map(d=>xi.filter(p=>depth(p)===d).length).filter(Boolean);
  let i=1;return[xi.slice(0,1),...shape.map(n=>xi.slice(i,i+=n))].map(row=>row.sort((a,b)=>lateral(a)-lateral(b)));
}
const surname=p=>esc((p.athlete.shortName||p.athlete.displayName).replace(/^\S\. /,''));
function pitch(rosters){
  return'<div class="pitch">'+rosters.map(r=>{
    const home=r.homeAway==='home',rows=layout(r),c=colour(r.team);
    return rows.map((row,i)=>row.map((p,j)=>{
      const y=5+i*(rows.length>1?40/(rows.length-1):0),x=(j+1)/(row.length+1)*100;
      return`<div class="pl" style="left:${home?100-x:x}%;top:${home?y:100-y}%"><i style="background:${c}">${esc(p.jersey)}</i>${surname(p)}${p.subbedOut?'<small>▼ off</small>':''}</div>`}).join('')).join('');
  }).join('')+'</div>';
}
function lineups(j){
  const rs=(j.rosters||[]).filter(r=>r.roster?.some(p=>p.starter));
  if(!rs.length)return'<p class="msg">Lineups aren\'t out yet. They usually appear about an hour before kick-off.</p>';
  rs.sort(a=>a.homeAway==='home'?-1:1);
  const label=r=>`<div class="form"><span>${esc(r.team.displayName)}</span><span>${esc(r.formation||'')}</span></div>`;
  return label(rs[0])+pitch(rs)+(rs[1]?label(rs[1]):'')+rs.map(r=>`<h2>${esc(r.team.displayName)} bench</h2>`+r.roster.filter(p=>!p.starter).map(p=>`<div class="row"><b>${esc(p.jersey)}</b>${esc(p.athlete.displayName)}<span>${p.subbedIn?'▲ came on':esc(p.position?.abbreviation==='SUB'?'':p.position?.abbreviation)}</span></div>`).join('')).join('');
}
function stats(e,j){
  const t=j.boxscore?.teams||[],h=t.find(x=>x.homeAway==='home')||t[0],a=t.find(x=>x!==h);
  if(e.status.type.state==='pre'||!h?.statistics?.length||!a)return'<p class="msg">Stats appear once the match starts.</p>';
  const[hs,as]=sides(e);
  return[['possessionPct','Possession %'],['totalShots','Shots'],['shotsOnTarget','On target'],['wonCorners','Corners'],['accuratePasses','Accurate passes'],['foulsCommitted','Fouls'],['offsides','Offsides'],['yellowCards','Yellow cards'],['redCards','Red cards'],['saves','Saves']].map(([k,n])=>{
    const v=s=>Number(s.statistics.find(x=>x.name===k)?.displayValue||0),x=v(h),y=v(a),tot=x+y||1;
    return`<div class="stat"><div>${x}<span>${n}</span>${y}</div><div class="meter"><i style="width:${x/tot*100}%;background:${colour(hs.team)}"></i><i style="flex:1;background:${y?colour(as.team):'var(--line)'}"></i></div></div>`}).join('');
}
function summary(e,j){
  const[h]=sides(e);
  const ev=(e.competitions[0].details||[]).filter(d=>!d.shootout);
  const icon=d=>d.scoringPlay?'⚽':d.redCard?'🟥':d.yellowCard?'🟨':'•';
  let out=ev.map(d=>`<div class="ev"><span class="${d.team.id===h.team.id?'h':'w'}">${icon(d)} ${who(d)}</span><time>${esc(d.clock.displayValue)}</time></div>`).join('');
  if(!out)out=`<p class="msg">${e.status.type.state==='pre'?'Kicks off '+new Date(e.date).toLocaleString([],{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):'No goals or cards recorded.'}</p>`;
  const venue=j?.gameInfo?.venue?.fullName||e.competitions[0].venue?.fullName;
  const form=(j?.lastFiveGames||[]).map(t=>`<h2>${esc(t.team.displayName)}: last ${t.events.length}</h2>`+[...t.events].sort((a,b)=>b.gameDate.localeCompare(a.gameDate)).map(g=>`<div class="row"><b>${esc(g.gameResult)}</b>${g.atVs==='@'?'at':'v'} ${esc(g.opponent.displayName)}<span>${esc(g.score)}</span></div>`).join('')).join('');
  return out+(venue?`<p class="msg">${esc(venue)}</p>`:'')+form;
}
async function drawSheet(quiet){
  const e=events.get(open);if(!e)return;
  const mine=++sheetSeq,sheet=$('#sheet');
  const head=`<button class="back" data-back>‹ Matches</button><h2>${esc(e.compName)}</h2>${card(e)}<div class="stars">${sides(e).map(s=>`<button data-fav="${s.team.id}">${s.team.id===fav?'★':'☆'} ${esc(s.team.shortDisplayName)}</button>`).join('')}</div><div class="seg">${['Summary','Lineups','Stats'].map(p=>`<button data-pane="${p}" class="${p===pane?'on':''}">${p}</button>`).join('')}</div>`;
  if(!quiet)sheet.innerHTML=head+'<p class="msg">Loading…</p>';
  let j=null;try{j=await get(`site/v2/sports/soccer/${e.comp}/summary?event=${e.id}`)}catch{}
  if(mine!==sheetSeq||open!==e.id)return;
  const body=pane==='Summary'?summary(e,j):!j?'<p class="msg">Couldn\'t load this.<button data-retry>Try again</button></p>':pane==='Lineups'?lineups(j):stats(e,j);
  sheet.innerHTML=head+`<div>${body}</div>`;
}
function show(){chips();tab==='table'?loadTable():loadMatches()}
async function refresh(){if(document.hidden)return;if(tab==='matches'){await loadMatches(true);if(open)drawSheet(true)}}
function closeSheet(){open=null;$('#sheet').hidden=true;document.body.style.overflow=''}

document.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b)return;const d=b.dataset;
  if(d.day){day=new Date(+d.day);show()}
  else if(d.comp){if(tab==='table')table=d.comp;else{comp=d.comp;store.set('comp',comp)}show()}
  else if(d.tab){tab=d.tab;document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x===b));scrollTo(0,0);show()}
  else if(d.match&&!open){open=d.match;pane='Summary';$('#sheet').hidden=false;$('#sheet').scrollTop=0;document.body.style.overflow='hidden';history.pushState({m:1},'');drawSheet()}
  else if('back'in d)history.back();
  else if(d.pane){pane=d.pane;drawSheet()}
  else if(d.fav){fav=fav===d.fav?null:d.fav;store.set('fav',fav);drawSheet(true);loadMatches(true)}
  else if('retry'in d){cache.clear();open?drawSheet():show()}
});
addEventListener('popstate',closeSheet);
$('#pick').addEventListener('change',e=>{if(e.target.value){day=new Date(e.target.value+'T12:00');show()}});
document.addEventListener('visibilitychange',refresh);
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
show();
