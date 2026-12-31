/* Tabletop step 3: attacks, spells, conditions and lingering effects.
   Plugs into tabletop.js through window.Tabletop._k (its internals) and window.TTX (hooks it calls).
   Rules data lives in tt-rules.js (window.TT_RULES). Everything an action does is sent in one call
   (p_board_act / dm_board_act, fix-27) so every screen sees the same result and it can be undone. */
(function(){
'use strict';
const K=window.Tabletop&&window.Tabletop._k,R=window.TT_RULES;if(!K||!R)return;
const H=()=>K.H(),esc=K.esc,sg=K.sg;
const DT=['slashing','piercing','bludgeoning','fire','cold','lightning','thunder','acid','poison','necrotic','radiant','force','psychic'];
const PHYS=['slashing','piercing','bludgeoning'];
const rid=()=>'x'+Math.random().toString(36).slice(2,9);
const cap=s=>String(s||'').charAt(0).toUpperCase()+String(s||'').slice(1);
const AB={str:'STR',dex:'DEX',con:'CON',int:'INT',wis:'WIS',cha:'CHA'};

/* ======================= who is who ======================= */
const party=()=>H().party()||[];
const pcOf=id=>party().find(c=>c.id===id)||null;
const B=()=>K.B;
const fxAll=()=>B().fx||{};
const tokOf=id=>{const f=fxAll()[id];return f&&f.kind==='tok'?f:null};
const foeOf=id=>K.allFoes()[id]||null;
const exists=id=>!!(pcOf(id)&&(B().pcs||{})[id])||!!foeOf(id)||!!tokOf(id);
const nameOf=id=>{const t=tokOf(id);return t?t.n:K.nameOf(id)};
const isFoe=id=>!!foeOf(id);
// a token belongs to whoever made it; it fights on their side
const sideOf=id=>{const t=tokOf(id);if(t)return t.side||(t.owner&&isFoe(t.owner)?'foe':'party');return isFoe(id)?'foe':'party'};
const ownerOf=id=>{const t=tokOf(id);if(t)return t.owner;return id};
const canControl=id=>{if(!id)return false;if(K.isDM())return true;const me=K.myId();if(!me)return false;if(id===me)return true;const t=tokOf(id);return !!(t&&t.owner===me)};
function posOf(id){const t=tokOf(id);if(t)return {x:t.x,z:t.z,fly:t.fly};return K.posOf(id)}
// size: Enlarge/Reduce move one size category, Polymorph takes the beast's size; Large fills 2x2, Huge 3x3, Gargantuan 4x4
const SZORD=['T','S','M','L','H','G'],SZSQ={T:1,S:1,M:1,L:2,H:3,G:4},SZVIS={T:.5,S:.8,M:1,L:2,H:3,G:4},SZN={T:'Tiny',S:'Small',M:'Medium',L:'Large',H:'Huge',G:'Gargantuan'};
function baseSize(id){const f=foeOf(id);if(f)return SZORD.includes(f.size)?f.size:'M';const pc=pcOf(id);return pc&&/gnome|halfling|goblin|kobold/i.test(String(pc.cls||'')+' '+String(pc.race||''))?'S':'M'}
function sizeOf(id){let s=baseSize(id);try{const pb=polyBeast(id);if(pb)s=pb.size||'M';const m=marks(id);let i=SZORD.indexOf(s);if(m.has('enlarged'))i=Math.min(5,i+1);if(m.has('reduced'))i=Math.max(0,i-1);return SZORD[i]}catch(e){return s}}
let szC={ref:null,m:{}};const bigOf=id=>{const t=tokOf(id);if(t)return t.big||1;if(!foeOf(id)&&!pcOf(id))return 1;const fa=fxAll();if(szC.ref!==fa||szC.b!==B())szC={ref:fa,b:B(),m:{}};if(szC.m[id]==null)szC.m[id]=SZSQ[sizeOf(id)]||1;return szC.m[id]};
function hpOf(id){const c=pcOf(id);if(c&&!foeOf(id))return {hp:+c.hp||0,max:+c.hpMax||+c.hp||1,thp:+(((B().pcs||{})[id]||{}).thp)||0};const f=foeOf(id);if(f)return {hp:+f.hp||0,max:+f.max||+f.hp||1,thp:+f.thp||0};const t=tokOf(id);if(t&&t.hp!=null)return {hp:+t.hp,max:+t.max||+t.hp,thp:0};return null}
// distance between two creatures in feet, edge to edge on the grid (adjacent = 5)
function gapFt(a,b,pa,pb){pa=pa||posOf(a);pb=pb||posOf(b);if(!pa||!pb)return 999;const ba=bigOf(a),bb=bigOf(b);
  const dx=Math.max(0,pb.x-(pa.x+ba-1),pa.x-(pb.x+bb-1)),dz=Math.max(0,pb.z-(pa.z+ba-1),pa.z-(pb.z+bb-1));const dy=Math.max(0,Math.abs(altOf(a,pa)-altOf(b,pb))-5);return Math.max(dx*5,dz*5,Math.ceil(dy/5)*5)}
// height above the ground: flying creatures default to 5 ft (close enough to be hit in melee)
function altOf(id,p){p=p||posOf(id);if(!p)return 0;const f=Object.values(fxAll()).find(x=>x.kind==='alt'&&x.on===id);if(!p.fly)return f&&f.climb?Math.max(0,+f.ft||0):0;return f?Math.max(5,+f.ft||5):5}
/* climbing (2024): each foot costs 1 extra foot unless you have a Climb Speed. Trees, boulders and the shack wall can be climbed. */
const CLIMBH={tree:30,rock:5,wall:10},CLIMBN={tree:'tree',rock:'boulder',wall:'shack wall'};
const climbOf=id=>Object.entries(fxAll()).find(([,x])=>x.kind==='alt'&&x.on===id&&x.climb);
function surfaceNear(id){if(!K.MAP)return null;let best=null;cellsOf(id).forEach(([x,z])=>{for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){const t=K.MAP.cell(x+dx,z+dz);if(CLIMBH[t]&&(!best||CLIMBH[t]>best.h))best={t,h:CLIMBH[t],n:CLIMBN[t]}}});return best}
const monkAcro=id=>{const pc=pcOf(id);return !!(pc&&!foeOf(id)&&R.classOf(pc)==='monk'&&R.levelOf(pc)>=9)};
function climbSp(id){const f=foeOf(id);if(f&&+R.monOf(f).climb)return 'climb speed';if(marks(id).has('spiderclimb'))return 'Spider Climb';if(monkAcro(id))return 'Acrobatic Movement';return ''}
function swimSp(id){const f=foeOf(id);if(f&&+R.monOf(f).swim)return 'swim speed';try{if(alterOpt(id)==='Aquatic Adaptation')return 'Aquatic Adaptation'}catch(e){}return ''}
/* water: the DM can make the river deep. Deep water means swimming; a creature can dive under and hold its breath. */
const deepOn=()=>!!(fxAll().cfgwater||{}).deep;
const inWater=id=>{const p=posOf(id);if(!p||p.fly||!K.MAP)return false;return cellsOf(id).some(([x,z])=>K.MAP.cell(x,z)==='water')};
const diveOf=id=>Object.entries(fxAll()).find(([,x])=>x.kind==='dive'&&x.on===id);
const underwater=id=>!!(deepOn()&&diveOf(id)&&inWater(id));
function breathes(id){const f=foeOf(id);if(f){const m=R.monOf(f);if(/undead|construct|elemental/i.test(f.kind||'')||m.aqua||/doesn.t (?:need to )?breathe|amphibious|water breathing|can breathe (?:air and )?water/i.test(m.traits||''))return false}if(marks(id).has('waterbreath'))return false;try{if(alterOpt(id)==='Aquatic Adaptation')return false}catch(e){}return true}
// hold breath: 1 + CON modifier minutes (at least 30 seconds); 10 rounds a minute
function breathRounds(id){const pc=pcOf(id),f=foeOf(id);const con=pc&&!f?R.abMod(pc,'con'):f?Math.floor(((R.monOf(f).scores||{}).con||10)/2)-5:0;return Math.max(5,10*(1+con))}
const UWMELEE=/dagger|javelin|shortsword|short sword|spear|trident/i,UWRANGED=/crossbow|\bnet\b|dart|javelin|spear|trident/i;
/* passive Perception: 10 + Perception bonus, +5 with Advantage, -5 with Disadvantage */
function passivePer(id){const f=foeOf(id);const info=trayInfo(id,'skill','perception');const adv=info.adv.length&&!info.dis.length,dis=info.dis.length&&!info.adv.length;
  let v=f&&+R.monOf(f).pp?+R.monOf(f).pp:10+info.total;return v+(adv?5:0)-(dis?5:0)}
// lightly obscured for this viewer: bushes, dim light (without darkvision), darkness inside darkvision
function lightObs(obs,x,z){if(!K.MAP)return '';if(K.MAP.cell(x,z)==='bush')return 'bushes';const L=illum(x,z);if(L===2)return '';const S=sensesOf(obs);const c=center(obs);const d=c?Math.hypot(x+.5-c.x,z+.5-c.z)*5:999;
  if(S.blind&&d<=S.blind||S.tru&&d<=S.tru)return '';if(L===1)return S.dv&&d<=S.dv?'':'dim light';return S.dv&&d<=S.dv?'darkness (dim to darkvision)':''}
const obsFor=(obs,id)=>{const cs=cellsOf(id);const o=cs.map(([x,z])=>lightObs(obs,x,z));return o.every(Boolean)?o[0]:''};
const center=id=>{const p=posOf(id);const b=bigOf(id);return p?{x:p.x+b/2,z:p.z+b/2}:null};

/* ======================= effects on creatures ======================= */
// every effect is one entry in B.fx: {kind:'cond'|'mark'|'zone'|'tok'|'conc'|'chk', on, k, src, grp, r0, dur, ...}
const fxOn=id=>Object.entries(fxAll()).filter(([,f])=>f.on===id&&(f.kind==='cond'||f.kind==='mark'));
const hasK=(id,k)=>fxOn(id).some(([,f])=>f.k===k);
const conds=id=>{const out=new Set(fxOn(id).filter(([,f])=>f.kind==='cond').map(([,f])=>f.k));const h=hpOf(id);if(h&&h.hp<=0&&pcOf(id)&&!foeOf(id))out.add('unconscious');return out};
const marks=id=>new Set(fxOn(id).filter(([,f])=>f.kind==='mark').map(([,f])=>f.k));
const incap=id=>{const c=conds(id);return ['incapacitated','paralyzed','petrified','stunned','unconscious'].some(k=>c.has(k))};
const concOf=id=>Object.entries(fxAll()).find(([,f])=>f.kind==='conc'&&f.on===id)||null;
const exLv=id=>{const e=fxOn(id).find(([,f])=>f.k==='exhaustion');return e?(e[1].lv||1):0};
const exPen=id=>-2*exLv(id);
const round=()=>{const C=K.CB();return C?C.round||1:0};
// which of the creature's own saves/checks fail automatically
function autoFail(id,ab){const c=conds(id);return (ab==='str'||ab==='dex')&&['paralyzed','stunned','unconscious','petrified'].some(k=>c.has(k))}
let magicCtx=false;
function saveAdv(id,ab){const out={adv:[],dis:[]};const c=conds(id),m=marks(id);if(magicCtx&&foeOf(id)&&/Magic Resistance/i.test(R.monOf(foeOf(id)).traits||''))out.adv.push('Magic Resistance');
  if(ab==='dex'&&m.has('hasted'))out.adv.push('Haste');if(ab==='dex'&&m.has('dodging'))out.adv.push('Dodging');if(ab==='dex'&&c.has('restrained'))out.dis.push('Restrained');
  if(ab==='dex'&&m.has('dancing'))out.dis.push('Dancing');if(ab==='str'&&m.has('enfeebled'))out.dis.push('Enfeebled');if(ab==='str'&&m.has('enlarged'))out.adv.push('Enlarged');if(ab==='str'&&m.has('reduced'))out.dis.push('Reduced');
  const pc=pcOf(id);if(pc){(pc.entries||[]).forEach(e=>(e.fx||[]).forEach(f=>{if(f.w==='save'&&f.t==='adv'&&/gnome cunning/i.test(e.name)&&['int','wis','cha'].includes(ab))out.adv.push(e.name)}))}
  return out}
function saveBonus(id,ab){const pc=pcOf(id);if(pc&&!foeOf(id)){const sv=(pc.saves||{})[ab];return sv!=null?+sv:R.abMod(pc,ab)}const f=foeOf(id);if(f)return R.monSave(f,ab);const t=tokOf(id);if(t&&t.saves)return +(t.saves[ab]||0);return 0}
function acOf(id){const pc=pcOf(id),m=marks(id);let ac;if(pc&&!foeOf(id)){ac=+pc.ac||10}else{const f=foeOf(id);ac=f?+f.ac||10:(tokOf(id)||{}).ac||10}
  if(pc&&!foeOf(id)&&(pc.entries||[]).some(e=>/Twin King/i.test(e.name)&&e.active!==false)&&circle())ac+=1;
  if(m.has('hasted'))ac+=2;if(m.has('barkskin'))ac=Math.max(ac,17);if(m.has('magearmor')&&pc)ac=Math.max(ac,13+R.abMod(pc,'dex'));return ac}
// damage the creature shrugs off: from the site's gear and features, or the DM's monster stats
function defenses(id){const out={res:new Set(),imm:new Set(),vul:new Set(),reduce:0,notes:[]};const pc=pcOf(id);if(underwater(id)){out.res.add('fire');out.notes.push('underwater: Resistance to fire')}if(Object.values(fxAll()).some(f=>f.kind==='zone'&&f.silence&&inZone(f,id))){out.imm.add('thunder');out.notes.push('inside Silence')}
  if(pc&&!foeOf(id)){(pc.entries||[]).forEach(e=>{if(e.active===false&&(e.kind||'item')==='item')return;(e.fx||[]).forEach(f=>{
      if(f.w==='damage'&&f.t==='resist'){const txt=(e.name+' '+(e.desc||'')+' '+(f.n||'')).toLowerCase();let found=DT.filter(t=>txt.includes(t));
        if(!found.length&&/chthonic/.test(txt))found=['necrotic'];if(!found.length&&/dwarven resilience/.test(txt))found=['poison'];found.forEach(t=>out.res.add(t));if(found.length)out.notes.push(e.name)}
      if(f.w==='damage'&&f.t==='reduce'){out.reduce+=/heavy armor master/i.test(e.name)?R.profOf(pc):(+f.v||0);out.notes.push(e.name)}})})}
  else{const f=foeOf(id);if(f){const m=R.monOf(f);m.res.forEach(t=>out.res.add(t));m.imm.forEach(t=>out.imm.add(t));m.vul.forEach(t=>out.vul.add(t))}}
  if(conds(id).has('petrified'))DT.forEach(t=>out.res.add(t));return out}
// apply resistances to damage split by type
const defensesC=id=>{const f=foeOf(id);if(f)return R.monOf(f).cimm||[];return []};
// the damage roll everyone sees: dice + modifiers = total, then what got through after resistances
function dmgRoll(r,t,w,a){if(!r.dmg||!r.dmg.dice||!r.dmg.dice.length)return undefined;const raw=r.dmg.parts.reduce((x,p)=>x+p.v,0);const dsum=r.dmg.dice.reduce((x,d)=>x+d.v,0);
  const rr=show(r.dmg.dice,raw-dsum,w.name+' damage',{kind:'dmg',whoId:a.who,who:nameOf(a.who),at:posOf(t),target:nameOf(t)});if(!rr)return undefined;
  const res=applyDef(t,r.dmg.parts,false);rr.total=raw;rr.parts=res.lines.map(l=>({t:l.t,v:l.v}));rr.final=res.total;rr.why2=res.lines.filter(l=>l.why).map(l=>l.why).join(', ');rr.crit=!!r.crit;return rr}
function applyDef(id,parts,magical){const d=defenses(id);let total=0;const lines=[];parts.forEach(p=>{let v=p.v;const t=p.t;let why='';
    if(d.imm.has(t)){v=0;why='immune'}else{if(d.res.has(t)){v=Math.floor(v/2);why='resists'}if(d.vul.has(t)){v*=2;why=why?why+', vulnerable':'vulnerable'}}
    if(d.reduce&&PHYS.includes(t)&&!magical&&v>0){const r=Math.min(v,d.reduce);v-=r;why=(why?why+', ':'')+`−${r} heavy armor`}
    total+=v;lines.push({t,raw:p.v,v,why})});return {total,lines}}

/* ======================= advantage and disadvantage ======================= */
function advFor(att,tgt,o={}){const adv=[],dis=[];const ca=conds(att),ma=marks(att),ct=conds(tgt),mt=marks(tgt);const near=o.dist!=null?o.dist<=5:true;
  if(ca.has('blinded'))dis.push('you’re Blinded');if(ca.has('poisoned'))dis.push('you’re Poisoned');if(ca.has('prone'))dis.push('you’re Prone');if(ca.has('restrained'))dis.push('you’re Restrained');
  if(ca.has('frightened')){const fr=Object.values(fxAll()).find(f=>f.kind==='cond'&&f.k==='frightened'&&f.on===att);if(!fr||!fr.src||fr.src==='manual'||!exists(fr.src)||sees(att,fr.src))dis.push('you’re Frightened')}if(ma.has('disnext'))dis.push('mocked: disadvantage on next attack');if(ma.has('sapped'))dis.push('Sapped');if(ma.has('disweap')&&o.weapon)dis.push('Frostbitten');
  if(ma.has('dancing'))dis.push('dancing');if(ma.has('killer'))dis.push('Phantasmal Killer');if(ca.has('invisible'))adv.push('you’re Invisible');
  if(ca.has('grappled')){const g=Object.values(fxAll()).find(f=>f.kind==='cond'&&f.on===att&&f.k==='grappled');if(g&&g.src&&g.src!==tgt)dis.push('Grappled: attacking someone else')}
  if(ma.has('goaded')){const g=Object.values(fxAll()).find(f=>f.on===att&&f.k==='goaded');if(g&&g.src!==tgt)dis.push('Goaded')}
  if(ct.has('blinded'))adv.push('target Blinded');if(ct.has('paralyzed'))adv.push('target Paralyzed');if(ct.has('stunned'))adv.push('target Stunned');if(ct.has('unconscious'))adv.push('target Unconscious');
  if(ct.has('restrained'))adv.push('target Restrained');if(ct.has('petrified'))adv.push('target Petrified');if(mt.has('outlined'))adv.push('target Outlined');if(mt.has('dancing'))adv.push('target dancing');
  if(mt.has('advnext'))adv.push('target exposed');if(mt.has('vexed')){const v=Object.values(fxAll()).find(f=>f.on===tgt&&f.k==='vexed');if(!v||v.src===att)adv.push('Vex')}
  if(ct.has('prone')){if(near)adv.push('target Prone (within 5 ft)');else dis.push('target Prone (at range)')}
  if(ct.has('invisible')&&!mt.has('outlined')&&!spiked(att,tgt))dis.push('target Invisible');
  if(mt.has('dispelgood')){const fo=foeOf(att);if(fo&&/celestial|elemental|\bfey\b|fiend|undead|demon|devil/i.test(JSON.stringify(fo)+' '+(R.monOf(fo).traits||'')+' '+(R.monOf(fo).type||'')))dis.push('Dispel Evil and Good')}
  {const hp=pcOf(tgt);if(hp&&(hp.entries||[]).some(e=>e.active!==false&&(e.fx||[]).some(x=>x.t==='atkdis'))&&!Object.values(fxAll()).some(f=>f.kind==='seen'&&f.on===tgt&&f.src===att)&&sees(att,tgt))dis.push('Hotpants of Distraction (first attack)')}if(mt.has('dodging')&&!incap(tgt))dis.push('target Dodging');
  if(o.ranged&&o.dist>(o.range?o.range[0]:999))dis.push('long range');
  if(o.weapon&&o.w&&deepOn()&&(underwater(att)||underwater(tgt))){const wn=(o.w.name||'')+' '+(o.w.base||'');
    if(!o.ranged&&underwater(att)&&!swimSp(att)&&!UWMELEE.test(wn))dis.push('underwater: only daggers, javelins, shortswords, spears and tridents work well (or a swim speed)');
    if(o.ranged&&!(UWRANGED.test(wn)||o.w.thrown))dis.push('underwater: ranged attacks are at Disadvantage (except crossbows, nets and thrown weapons)')}
  if(o.ranged&&!o.spell){const foesNear=Object.keys(K.minis).filter(x=>x!==att&&sideOf(x)!==sideOf(att)&&!incap(x)&&gapFt(att,x)<=5);if(foesNear.length)dis.push('enemy within 5 ft')}
  // Pack Tactics and Grappler
  const f=foeOf(att);if(f&&/pack tactics/i.test(R.monOf(f).traits||'')){const ally=Object.keys(K.minis).some(x=>x!==att&&sideOf(x)===sideOf(att)&&!incap(x)&&gapFt(x,tgt)<=5);if(ally)adv.push('Pack Tactics')}
  const pc=pcOf(att);if(pc&&R.has(pc,/^Grappler/i)){const g=Object.values(fxAll()).some(x=>x.kind==='cond'&&x.k==='grappled'&&x.on===tgt&&x.src===att);if(g)adv.push('Grappler')}
  if(pc&&o.spell&&marks(att).has('innate'))adv.push('Innate Sorcery');
  if(!ca.has('blinded')&&!ct.has('invisible')&&!sees(att,tgt))dis.push('can’t see the target');
  if(!ct.has('blinded')&&!ca.has('invisible')&&!sees(tgt,att))adv.push('the target can’t see you');
  return {adv,dis,mode:adv.length&&!dis.length?'adv':dis.length&&!adv.length?'dis':''}}
const autoCrit=(tgt,dist)=>{const c=conds(tgt);return dist<=5&&(c.has('paralyzed')||c.has('unconscious'))};

/* ======================= limited uses ======================= */
// the same counters the gear tab ticks: entry.left of entry.uses
const useEntry=(pc,re)=>pc&&(pc.entries||[]).find(e=>re.test(e.name||'')&&+e.uses>0);
const usesLeft=(pc,re)=>{const e=useEntry(pc,re);return e?(e.left==null?+e.uses:+e.left):null};
async function spendUse(pc,re,n=1,label){const e=useEntry(pc,re);if(!e)return true;const left=e.left==null?+e.uses:+e.left;if(left<n){H().toast(`${label||e.name}: none left (${left}/${e.uses}).`,true);return false}
  e.left=left-n;try{await H().rpc('p_update_entry',{holder_id:pc.id,entry_id:e.id,patch:{left:e.left},actor:K.isDM()?'dm':K.myId()})}catch(x){}return true}
async function setUse(pc,re,v){const e=useEntry(pc,re);if(!e)return;e.left=Math.max(0,Math.min(+e.uses,v));try{await H().rpc('p_update_entry',{holder_id:pc.id,entry_id:e.id,patch:{left:e.left},actor:K.isDM()?'dm':K.myId()})}catch(x){}}
function usesHTML(pc){const L=(pc.entries||[]).filter(e=>+e.uses>0&&(e.kind!=='item'||e.active!==false)&&!/Twin King/i.test(e.name)).map(e=>{const left=e.left==null?+e.uses:+e.left;return `<span class="tx-use${left?'':' out'}" title="${esc(e.name)}: ${left} of ${e.uses} left${e.reset?' (back on a '+(e.reset==='SR'?'short or long rest':e.reset==='LR'?'long rest':e.reset)+')':''}">${esc(e.name.replace(/\s*\(.*\)/,''))} <b>${left}/${e.uses}</b></span>`});
  return L.length?`<div class="tx-uses">${L.join('')}</div>`:''}
const maDie=pc=>{const lv=R.levelOf(pc);return lv>=17?'d12':lv>=11?'d10':lv>=5?'d8':'d6'};
const monkDC=pc=>8+R.profOf(pc)+Math.max(R.abMod(pc,'str'),R.abMod(pc,'dex'));
const gsDC=pc=>R.classOf(pc)==='monk'?monkDC(pc):8+R.profOf(pc)+R.abMod(pc,'str');
/* ======================= movement ======================= */
const cmdWord=id=>{const f=fxOn(id).find(([,x])=>x.k==='commanded');return f?(f[1].label||'').replace('Commanded: ',''):''};
function speed(id,raw){const c=conds(id),m=marks(id);if(['grappled','restrained','paralyzed','petrified','stunned','unconscious'].some(k=>c.has(k))||m.has('speed0')||m.has('lethargic')||cmdWord(id)==='Halt'&&K.curId()===id)return 0;
  let v=raw;const pc=pcOf(id);if(pc&&!foeOf(id)){const ec=R.entry(pc,/Twin King/i);}
  if(m.has('longstrider'))v+=10;fxOn(id).forEach(([,f])=>{if(f.k==='slowed')v-=(+f.v||10)});v-=5*exLv(id);if(m.has('hasted'))v*=2;if(m.has('hdash')){const C=K.CB();v=Math.floor(v*(C&&C.cur&&C.cur.id===id&&C.cur.dash?1.5:2))}
  const h=hpOf(id);if(h&&h.hp<=0)return 0;return Math.max(0,v)}
function filterReach(id,reach){{const cl=climbOf(id),st=posOf(id);if(cl&&+cl[1].ft>0&&st&&!st.fly){Object.keys(reach.best).forEach(k=>{if(k!==st.x+','+st.z)delete reach.best[k]});if(!filterReach.t||Date.now()-filterReach.t>4000){filterReach.t=Date.now();H().toast(`${nameOf(id)} is climbing ${cl[1].ft} ft up: climb down first (Movement row).`)}return}}if(!K.inCombat())return;const fr=fxOn(id).filter(([,f])=>f.k==='frightened'&&f.src&&exists(f.src));if(!fr.length)return;const st=posOf(id);
  fr.forEach(([,f])=>{const d0=gapFt(id,f.src,st);Object.keys(reach.best).forEach(k=>{const [x,z]=k.split(',').map(Number);if(gapFt(id,f.src,{x,z})<d0)delete reach.best[k]})})}
const canFly=id=>marks(id).has('flying');
/* ======================= dice ======================= */
function rollSpec(str,o={}){const p=R.parseDice(str);const spec=p.dice.map(d=>({t:d.t,n:d.n*(o.crit?2:1)}));const vals=K.rollValues(spec);return {vals,mod:p.mod,spec}}
function sumVals(vals,o={}){return vals.reduce((a,d)=>a+(o.gwf&&d.v<=2?3:d.v),0)}
// roll a damage list [[dice,type],...] → parts by type
function rollDamage(list,o={}){const parts={},dice=[];let first=null;list.forEach(([d,t],i)=>{const r=rollSpec(d,{crit:o.crit&&!/^\d+$/.test(d)});
    let v=sumVals(r.vals,{gwf:o.gwf&&i===0});if(o.savage&&i===0){const r2=rollSpec(d,{crit:o.crit});const v2=sumVals(r2.vals,{gwf:o.gwf});if(v2>v){v=v2;r.vals=r2.vals}}
    if(o.explode){let extra=0,n=r.vals.filter(x=>x.v===o.explode).length;let cnt=0;while(n>0&&cnt<(o.explodeMax||4)){const e=K.rollValues([{t:'d'+o.explode,n:1}])[0];r.vals.push(e);v+=e.v;cnt++;n=n-1+(e.v===o.explode?1:0)}}
    v+=r.mod;r.vals.forEach(x=>{x.dt=t;dice.push(x)});parts[t]=(parts[t]||0)+v;if(first==null)first=t});
  if(o.bonus){const t=o.bonusType||first||'bludgeoning';parts[t]=(parts[t]||0)+o.bonus}
  return {parts:Object.entries(parts).map(([t,v])=>({t,v:Math.max(0,v)})),dice}}
function d20(mode,typed){if(typed&&typed.length)return {vals:typed.map(v=>({t:'d20',v})),kept:mode==='adv'?Math.max(...typed):mode==='dis'?Math.min(...typed):typed[0],typed:true};
  const vals=K.rollValues([{t:'d20',n:mode?2:1}]);const vs=vals.map(v=>v.v);return {vals,kept:mode==='adv'?Math.max(...vs):mode==='dis'?Math.min(...vs):vs[0]}}

/* ======================= sending ======================= */
async function sendFoe(id,patch,ok){try{const r=await H().rpc('dm_board_act',{pin:H().pin(),bid:K.BID(),a:{foeset:{id,patch}}});if(typeof r==='string'&&r!=='ok')throw new Error(r);if(ok)H().toast(ok);await K.poll(true)}catch(e){H().toast(String(e.message||e),true)}}
async function act(a,ok){if(hasteNext&&a.who===hasteNext&&(a.use||[]).includes('action')){a.use=a.use.filter(x=>x!=='action');a.fx=a.fx||{};a.fx.add=(a.fx.add||[]).concat([{id:'hu_'+a.who,kind:'mark',k:'hasteused',on:a.who,src:a.who,r0:round(),turnOf:a.who}]);a.label=(a.label||'')+' (Haste action)';hasteNext=null}
  // Suggestion and Charm Person end when the caster or the caster's allies damage the target
  if(a.hp&&a.hp.length&&a.who){const by=a.who==='dm'?null:sideOf(a.who);const end=[];a.hp.forEach(h=>{if(!(h.dmg>0))return;Object.entries(fxAll()).forEach(([k,f])=>{if(f.on!==h.id||!f.src||!(f.kind==='mark'&&f.k==='suggested'||f.kind==='cond'&&f.k==='charmed'&&f.spell==='Charm Person'))return;if(by&&exists(f.src)&&sideOf(f.src)===by&&!end.includes(k))end.push(k)})});
    if(end.length){a.fx=a.fx||{};a.fx.del=(a.fx.del||[]).concat(end);a.label=(a.label||'')+` (${end.map(k=>fxAll()[k].k==='suggested'?'Suggestion':'Charm Person').join(', ')} on ${nameOf(fxAll()[end[0]].on)} ends)`;
      const g=end.map(k=>fxAll()[k].grp).filter(Boolean);Object.entries(fxAll()).forEach(([k,f])=>{if(f.kind==='conc'&&g.includes(f.grp)&&!Object.values(fxAll()).some(x=>x.grp===f.grp&&x.on&&x.kind!=='conc'&&!end.includes(Object.keys(fxAll()).find(kk=>fxAll()[kk]===x))))a.fx.del.push(k)})}}
  if(a.who&&(a.atk||a.cast)){const end=Object.entries(fxAll()).filter(([,f])=>f.kind==='cond'&&f.on===a.who&&f.k==='invisible'&&((f.spell==='Invisibility'&&!f.greater)||(f.hide&&(a.atk||a.castV)))).map(([k])=>k);if(end.length){a.fx=a.fx||{};a.fx.del=(a.fx.del||[]).concat(end);a.label=(a.label||'')+` (${nameOf(a.who)} is no longer ${fxAll()[end[0]].hide?'hidden':'invisible'})`}}
  if(K.isDM()&&fogOn()&&a.who&&foeOf(a.who)&&(a.atk||a.cast)){a.fx=a.fx||{};a.fx.add=(a.fx.add||[]).concat([{...fxAll().cfgfog,id:'cfgfog',rev:{...revOf(),[a.who]:round()}}])}
  if(K.isDM()&&fxAll().cfgdmhide&&a.who&&foeOf(a.who)&&a.roll)delete a.roll;
  delete a.atk;delete a.cast;delete a.castV;if(a.hp&&a.hp.length){const keep=[];a.fx=a.fx||{};a.fx.add=a.fx.add||[];a.hp.forEach(h=>{const t=tokOf(h.id);if(!t){keep.push(h);return}let hp=+t.hp||0;if(h.dmg)hp=Math.max(0,hp-h.dmg);if(h.heal)hp=Math.min(+t.max||hp,hp+h.heal);a.fx.add.push({...t,id:h.id,hp})});a.hp=keep}const fn=K.isDM()?'dm_board_act':'p_board_act';const args=K.isDM()?{pin:H().pin(),bid:K.BID(),a}:{bid:K.BID(),actor:K.myId(),a};
  try{const r=await H().rpc(fn,args);if(typeof r==='string'&&r!=='ok')throw new Error(r);if(ok)H().toast(ok);await K.poll(true);return true}
  catch(e){const m=String(e.message||e);H().toast(/p_board_act|dm_board_act|function/i.test(m)?'Run fix-27 in Supabase to turn on attacks and spells.':m,true);await K.poll(true);return false}}
// when something takes damage while concentrating, it owes a CON save
function concChecks(hpList){const out=[];hpList.forEach(h=>{if(!(h.dmg>0))return;const c=concOf(h.id);if(!c)return;out.push({id:'chk'+rid(),kind:'chk',on:h.id,dc:Math.min(30,Math.max(10,Math.floor(h.dmg/2))),grp:c[1].grp,spell:c[1].spell})});return out}
// everything a spell or effect group put on the table
const grpIds=g=>Object.entries(fxAll()).filter(([,f])=>f.grp===g).map(([k])=>k);
function endGroupFx(g){const ids=grpIds(g);const f=Object.values(fxAll()).find(x=>x.grp===g&&x.endMark);const add=[];
  if(f){Object.values(fxAll()).filter(x=>x.grp===g&&x.kind==='mark'&&x.k===f.k0).forEach(x=>add.push({id:'m'+rid(),kind:'mark',on:x.on,k:f.endMark,r0:round(),dur:1,src:x.src}))}
  return {del:ids,add}}

/* ======================= state ======================= */
let act0=null;      // the action being built: {type, who, w|sp, slot, tg:[], area, step, res}
let menu=null;      // 'attack' | 'cast' | 'more' | 'cond' | 'log'
let hasteMenu=null,hasteMode=null,hasteNext=null; // Haste: the extra action (one weapon attack, Dash, Disengage, Hide or Utilize)
const hasteUsed=id=>fxOn(id).some(([,f])=>f.k==='hasteused');
function surfaceFx(id){const dv=diveOf(id);if(!dv)return {};const del=[dv[0]],add=[];const sx=+dv[1].sx||0;if(sx){const ex=fxOn(id).find(([,f])=>f.k==='exhaustion');if(ex){const lv=Math.max(0,(+ex[1].lv||1)-sx);if(lv)add.push({...ex[1],id:ex[0],lv});else del.push(ex[0])}}return {del,add}}
let actorPick=null; // DM / owner: which creature the action card is for
let aim=null;       // drag from your mini
let hoverId=null,hoverCell=null;
const turnAtk={key:'',n:0,savage:false,once:{}};
const tkey=()=>{const C=K.CB();return C?`${C.round}|${C.cur&&C.cur.id}`:'free'};
function atkCount(){if(turnAtk.key!==tkey()){turnAtk.key=tkey();turnAtk.n=0;turnAtk.savage=false;turnAtk.once={}}return turnAtk}
function actor(){if(actorPick&&exists(actorPick)&&canControl(actorPick))return actorPick;const s=K.sel;if(s&&canControl(s)&&exists(s))return s;
  if(K.isDM()){const c=K.curId();if(c)return c;return null}const me=K.myId();return me&&(B().pcs||{})[me]?me:null}
const initPhase=()=>{const C=K.CB();return !!(C&&C.phase==='init')};
const myTurn=id=>K.isDM()||(!K.CB())||(K.inCombat()&&K.curId()===ownerOf(id))||(K.inCombat()&&K.curId()===id);

/* ======================= the action card (side panel) ======================= */
function hpLine(id){const h=hpOf(id);if(!h)return '';const pct=Math.max(0,Math.min(100,h.hp/h.max*100));const showNum=!isFoe(id)||(K.isDM()&&!K.tv);
  return `<div class="tx-hp"><div class="tx-hpbar"><i style="width:${pct}%;background:${pct>50?'#3aa55a':pct>25?'#d8a03a':'#c0392b'}"></i>${h.thp?`<em style="width:${Math.min(100,h.thp/h.max*100)}%"></em>`:''}</div><span>${showNum?`${h.hp}/${h.max} HP${h.thp?` +${h.thp} temp`:''}`:K.hpWord(foeOf(id))}</span>${showNum||!isFoe(id)?` <span class="sub">AC ${acOf(id)}</span>`:''}</div>`}
function badgeList(id,removable){const L=fxOn(id).map(([k,f])=>{const d=f.kind==='cond'?R.COND[f.k]:R.MARK[f.k]||{n:f.label||f.k,col:'#888',d:''};
    return `<span class="tx-badge" style="--bc:${d.col||'#888'}" title="${esc((d.d||'')+(f.src&&f.src!=='manual'?' · from '+nameOf(f.src):'')+(f.spell?' ('+f.spell+')':''))}">${esc(f.label||d.n)}${f.lv?' '+f.lv:''}${removable?`<button data-tt="x-fxdel" data-id="${esc(k)}" title="Remove">×</button>`:''}</span>`});
  const h=hpOf(id);if(h&&h.hp<=0&&pcOf(id)&&!foeOf(id))L.unshift(`<span class="tx-badge" style="--bc:#3a3a3a" title="${esc(R.COND.unconscious.d)}">Unconscious</span>`);
  const c=concOf(id);if(c)L.push(`<span class="tx-badge conc" title="Concentrating">◎ ${esc(c[1].spell||'Concentrating')}${removable?`<button data-tt="x-concend" data-id="${esc(c[1].grp)}" title="End concentration">×</button>`:''}</span>`);
  return L.length?`<div class="tx-badges">${L.join('')}</div>`:''}
function side(){if(K.tv||!K.ready)return '';const a=actor();let html='';
  html+=promptsHTML();
  if(a){const pc=pcOf(a)&&!foeOf(a)?pcOf(a):null,f=foeOf(a),tk=tokOf(a);const yours=canControl(a);const turn=myTurn(a);
    const others=K.isDM()?[]:Object.entries(fxAll()).filter(([,x])=>x.kind==='tok'&&x.owner===K.myId()&&x.creature).map(([k])=>k);
    html+=`<div class="tx-card"><div class="tx-head"><b>${esc(nameOf(a))}</b>${(K.isDM()||others.length)?`<select data-tt="x-who" class="tx-who">${(K.isDM()?Object.keys(K.minis).concat(Object.entries(fxAll()).filter(([,x])=>x.kind==='tok'&&x.creature).map(([k])=>k)):[K.myId(),...others]).filter((v,i,ar)=>ar.indexOf(v)===i&&exists(v)).map(id=>`<option value="${esc(id)}"${id===a?' selected':''}>${esc(nameOf(id))}</option>`).join('')}</select>`:''}</div>
      ${hpLine(a)}${pc?usesHTML(pc):''}${badgeList(a,yours)}${deathSaves(a)}
      ${incap(a)?`<span class="sub">${esc(nameOf(a))} can’t act (${esc([...conds(a)].filter(k=>['incapacitated','paralyzed','petrified','stunned','unconscious'].includes(k)).map(k=>R.COND[k].n).join(', '))}).</span>`:''}
      ${initPhase()&&!K.isDM()?`<span class="sub">Initiative is being rolled. Actions and movement start when the DM begins round 1.${(pc&&R.has(pc,/^Alert/i))?' You can swap initiative with an ally now (Alert).':''}</span>`:!turn?`<span class="sub">Not ${a===K.myId()?'your':'their'} turn: reactions only (More).</span>`:''}
      ${sectionsHTML(a)}${menu?menuHTML(a):''}</div>`}
  html+=logHTML();return html}
function atkMax(id){const pc=pcOf(id);if(pc&&!foeOf(id))return R.attacksPerAction(pc);const f=foeOf(id)||tokOf(id);const m=f?(foeOf(id)?R.monOf(f):f):{atks:[]};return Math.max(1,...((m.atks||[]).map(x=>x.multi||1)))}
function deathSaves(id){const pc=pcOf(id);if(!pc||foeOf(id))return '';const h=hpOf(id);if(!h||h.hp>0)return '';const ds=((B().pcs||{})[id]||{}).ds||{s:0,f:0};
  const dot=(n,on,c)=>Array.from({length:3},(_,i)=>`<i class="${i<n?'on':''}" style="--dc:${c}"></i>`).join('');
  return `<div class="tx-ds"><span>Death saves</span><span class="tx-dots">${dot(ds.s,1,'#3aa55a')}</span><span class="tx-dots">${dot(ds.f,1,'#c0392b')}</span>${canControl(id)?`<button class="btn sm" data-tt="x-ds" data-id="${esc(id)}">Roll</button><input class="tx-num" id="tx-ds-${esc(id)}" placeholder="d20">`:''}</div>`}

/* ----- menus ----- */
function statsHTML(a){const f=foeOf(a);if(!f)return '';const m=R.monOf(f);const chip=(k,t)=>`<button class="tx-cb${(m[k]||[]).includes(t)?' on':''}" style="--bc:${k==='imm'?'#3a3a3a':k==='vul'?'#c0392b':'#3a7ab8'}" data-tt="x-stat" data-k="${k}" data-v="${t}">${t}</button>`;
  return `<div class="tx-menu"><div class="tt-row"><label class="tt-in">AC <input class="tx-num" id="tx-st-ac" value="${f.ac}"></label><label class="tt-in">Max HP <input class="tx-num" id="tx-st-max" value="${f.max}"></label><label class="tt-in">Speed <input class="tx-num" id="tx-st-speed" value="${f.speed||30}"></label></div>
    <span class="sub">Save bonuses</span><div class="tt-row">${R.ABIL.map(x=>`<label class="tt-in">${AB[x]} <input class="tx-num" id="tx-st-sv-${x}" value="${R.monSave(f,x)}"></label>`).join('')}</div>
    <span class="sub">Resistant (blue) · immune (black) · vulnerable (red): click to toggle</span>${['res','imm','vul'].map(k=>`<div class="tx-cbs">${DT.map(t=>chip(k,t)).join('')}</div>`).join('')}
    <span class="sub">Condition immunities</span><div class="tx-cbs">${Object.keys(R.COND).map(k=>`<button class="tx-cb${(m.cimm||[]).includes(k)?' on':''}" style="--bc:#555" data-tt="x-stat" data-k="cimm" data-v="${k}">${R.COND[k].n}</button>`).join('')}</div>
    <div class="tt-row"><button class="btn sm primary" data-tt="x-statsave">Save stats</button></div></div>`}
function fcastMenu(a){const sp=R.monOf(foeOf(a)).spells||{};const list=monSpells(a);
  return `<div class="tx-menu"><span class="sub">Spell save DC ${spellDC(a)}${sp.hit!=null&&sp.hit!==''?`, ${sg(+sp.hit)} to hit`:''}. Cast at the spell’s level.</span>${list.map(x=>{const ok=abilReady(a,{n:x.n,rech:x.per});return `<button class="tx-sp${x.rule?'':' util'}${ok?'':' dim'}" data-tt="x-fcast" data-v="${esc(x.n)}"${ok?'':' disabled'} title="${esc(x.rule?(x.rule.note||''):'Not in the rules list: it will be logged as cast')}">${esc(x.n)}<i>${x.per?rechTxt(x.per):'at will'}</i></button>`}).join('')}</div>`}
function menuHTML(a){if(menu==='fcast')return fcastMenu(a);if(menu==='stats')return statsHTML(a);if(menu==='castA')return castMenu(a,'A');if(menu==='castB')return castMenu(a,'B');if(menu==='attack')return attackMenu(a);if(menu==='cast')return castMenu(a);if(menu==='more')return moreMenu(a);if(menu==='cond')return condMenu(a);return ''}
function polyBeast(a){const pm=fxOn(a).find(([,f])=>f.k==='polymorphed');if(!pm)return null;const n=(pm[1].label||'').replace('Polymorphed: ','');return (R.BEASTS||[]).find(b=>b.name===n)||null}
const alterOpt=id=>{const f=fxOn(id).find(([,x])=>x.k==='altered');return f?(f[1].label||'').replace('Alter Self: ',''):''};
function weaponList(a){const pb=polyBeast(a);if(pb)return (pb.atks||[]).map((x,i)=>({key:'p'+i,name:x.n+' ('+pb.name+')',dice:x.dmg,type:x.type,hit:x.hit,dmgBonus:0,reach:x.range?0:(x.reach||5),range:x.range||null,ranged:!!x.range,mon:x,held:true}));const pc=pcOf(a);if(pc&&!foeOf(a)){const ws=R.weaponsOf(pc);const ua=R.unarmedOf(pc);const extra=alterOpt(a)==='Natural Weapons'?[{...ua,key:'natural',name:'Natural Weapons (Alter Self)',dice:/d(8|10|12)/.test(ua.dice||'')?ua.dice:'1d6',hit:(ua.hit||0)+1,dmgBonus:(ua.dmgBonus||0)+1,type:'slashing',magic:1,types:['bludgeoning','piercing','slashing']}]:[];return ws.concat(extra,[ua])}
  const f=foeOf(a);if(f){const pm=marks(a).has('polymorphed')?null:null;return R.monOf(f).atks.filter(x=>!x.save).map((x,i)=>({key:'m'+i,name:x.n+(x.dmg2?` (+${x.dmg2} ${x.type2})`:''),dice:x.dmg,type:x.type,hit:x.hit,dmgBonus:0,reach:x.range?0:(x.reach||5),range:x.range||null,ranged:!!x.range,mon:x,held:true}))}
  const t=tokOf(a);if(t&&t.atks)return t.atks.filter(x=>!x.save).map((x,i)=>({key:'t'+i,name:x.n,dice:x.dmg,type:x.type,hit:x.hit,dmgBonus:0,reach:x.range?0:(x.reach||5),range:x.range||null,ranged:!!x.range,mon:x,held:true}));return []}
function attackMenu(a){const ws=weaponList(a);const pc=pcOf(a)&&!foeOf(a)?pcOf(a):null;const mOk=pc&&(['fighter','barbarian','paladin','ranger','rogue'].includes(R.classOf(pc))||R.has(pc,/Weapon mastery|masteries/i));
  const row=w=>w.mon&&!abilReady(a,w.mon)?`<button class="tx-w dim" disabled><b>${esc(w.name)}</b><span>${rechTxt(w.mon.rech)}</span><em>${String(w.mon.rech)[0]==='d'?'used up':'recharging'}</em></button>`:`<button class="tx-w${w.held?'':' dim'}" data-tt="x-atk" data-v="${esc(w.key)}"><b>${esc(w.name)}</b><span>${w.save?`${AB[w.save]} save DC ${w.dc}`:sg(w.hit)+' to hit'} · ${esc(w.dice?(w.dice+(w.dmgBonus?sg(w.dmgBonus):'')):(w.dmgBonus||1))} ${esc(w.type)}${w.reach>5?` · reach ${w.reach} ft`:''}${w.range?` · ${w.range[0]}/${w.range[1]} ft`:''}${w.mastery&&mOk?' · '+cap(w.mastery):''}</span>${w.held?'':'<em>not in hand</em>'}</button>`;
  const special=[];if(pc&&!foeOf(a)){special.push(`<button class="tx-w" data-tt="x-grapple"><b>Grapple</b><span>Unarmed: ${AB.str}/${AB.dex} save DC ${gsDC(pc)} or Grappled</span></button>`,`<button class="tx-w" data-tt="x-shove"><b>Shove</b><span>Unarmed: save DC ${gsDC(pc)} or pushed 5 ft / Prone</span></button>`);
    if(false)special.push(`<span class="sub tx-grp">Monk</span><button class="tx-w" data-tt="x-atk" data-v="martial"><b>Martial Arts strike</b><span>Bonus action: one unarmed strike (Stunning Strike and Punch and Grab can ride on it).</span></button>`,`<button class="tx-w" data-tt="x-atk" data-v="flurry"><b>Flurry of Blows</b><span>Bonus action, 1 Focus: ${R.levelOf(pc)>=10?3:2} unarmed strikes. Each hit can Addle, Push 15 ft or Topple; Stunning Strike and Punch and Grab too.</span></button>`)}
  if(foeOf(a)||tokOf(a)){const m=foeOf(a)?R.monOf(foeOf(a)):tokOf(a);(m.atks||[]).forEach((x,i)=>{if(x.save){const ok=abilReady(a,x);special.push(`<button class="tx-w${ok?'':' dim'}" data-tt="x-mspell" data-v="${i}"${ok?'':' disabled'}><b>${esc(x.n)}</b><span>${AB[x.save]} save DC ${x.dc} · ${esc(x.dmg)} ${esc(x.type)}${x.rech?' · '+rechTxt(x.rech):''}</span>${ok?'':`<em>${String(x.rech)[0]==='d'?'used up':'recharging'}</em>`}</button>`)}})}
  if(K.isDM()&&foeOf(a))special.push(`<div class="tx-custom"><b>Custom attack</b><div class="tt-row"><input class="tx-num" id="tx-ca-hit" placeholder="+hit"><input class="tx-mid" id="tx-ca-dmg" placeholder="2d6+3"><select id="tx-ca-t">${DT.map(t=>`<option>${t}</option>`).join('')}</select><button class="btn sm" data-tt="x-catk">Use</button></div></div>`);
  return `<div class="tx-menu"><span class="sub">Pick a weapon, then click a target (or drag from the mini onto it). If it’s out of reach you’ll walk there first.</span>${ws.filter(w=>!w.mon||!w.mon.save).map(row).join('')}${special.join('')}</div>`}
function slotPips(pc){const tot=R.slotsOf(pc),used=pc.slotUsed||{};if(!tot.length)return '';
  return `<div class="tx-slots">${tot.map((n,i)=>{const l=i+1,u=Math.min(n,+used[l]||0);return `<span class="tx-sl"><b>${l}</b>${Array.from({length:n},(_,j)=>`<button class="${j<u?'used':''}" data-tt="x-slot" data-v="${l}" data-d="${j<u?-1:1}" title="${j<u?'Used: click to get it back':'Click to mark used'}"></button>`).join('')}</span>`}).join('')}</div>`}
function castMenu(a,cat){const pc=pcOf(a);if(!pc)return '';const list=R.spellsOf(pc).filter(x=>{if(!cat)return true;const b=(x.rule&&x.rule.t==='BA')||x.sheet.t==='bonus';return cat==='B'?b:!b});const lv=[...new Set(list.map(x=>x.sheet.l))];
  const free=l=>{const tot=R.slotsOf(pc),u=pc.slotUsed||{};for(let i=l;i<=tot.length;i++)if((tot[i-1]||0)-(+u[i]||0)>0)return true;return false};
  return `<div class="tx-menu">${slotPips(pc)}<span class="sub">Spell attack ${sg(R.spellAtk(pc))} · save DC ${R.spellDC(pc)}. Concentration spells end any you’re holding.</span>
    ${lv.map(l=>`<div class="tx-lv"><b>${l?`Level ${l}`:'Cantrips'}</b>${list.filter(x=>x.sheet.l===l).map(x=>{const r=x.rule;const noslot=l>0&&!free(l);
      const vBlock=silenced(a)&&needsV(x.sheet.n)&&!subtleOK(pc);return `<button class="tx-sp${r&&r.util?' util':''}${noslot||vBlock?' dim':''}" data-tt="x-cast" data-v="${esc(x.sheet.n)}"${vBlock?' disabled':''} title="${esc(vBlock?'Needs a Verbal component: can’t be cast while '+silenced(a)+'.':r?(r.note||''):'Not in the rules list yet: it will be logged as cast')}">${esc(x.sheet.n)}${x.sheet.c||(r&&r.c)?'<i>C</i>':''}${r&&r.t==='BA'?'<i>BA</i>':''}</button>`}).join('')}</div>`).join('')}</div>`}
function moreMenu(a){const pc=pcOf(a)&&!foeOf(a)?pcOf(a):null;const b=[];
  const btn=(k,l,t)=>{const o=`<button class="tx-w" data-tt="x-more" data-v="${k}"><b>${l}</b><span>${t}</span></button>`;moreItems.push({k,l,t});return o};moreItems=[];
  const tk=tokOf(a);if(tk){b.push(btn('tokmove','Move',`Up to ${tk.fly||tk.speed||30} ft.`));if(tk.shape==='cannon'){b.push(btn('protector','Protector','Allies within 10 ft gain 1d8 + INT temp HP.'));b.push(btn('detonate','Detonate','Action for Rina: 3d8 force to everyone within 20 ft, DEX save for half. The cannon is destroyed.'))}b.push(btn('tokgone','Dismiss','Remove it from the table.'));return `<div class="tx-menu">${b.join('')}</div>`}
  b.push(btn('dodge','Dodge','Action: attacks against you have Disadvantage, Advantage on DEX saves, until your next turn.'));b.push(btn('ready','Ready','Action: name a trigger and what you’ll do (an attack, a spell or a move). When it happens, you use your Reaction to do it.'));b.push(btn('search','Search','Action: a Wisdom check (Perception, Insight, Medicine or Survival). Perception finds hidden creatures you can see the space of.'));b.push(btn('study','Study','Action: an Intelligence check (Investigation, Arcana, History, Nature or Religion). Investigation against an illusion sees through it.'));b.push(btn('influence','Influence','Action: a Charisma check (Persuasion, Deception, Intimidation, Performance) or Animal Handling to sway a creature.'));b.push(btn('utilize','Utilize','Action: use a nonmagical object: open a door, pull a lever, light a torch.'));b.push(btn('hide','Hide','Action: DC 15 Stealth. You must be heavily obscured or behind three-quarters cover, out of every enemy’s sight. While hidden you’re Invisible; it ends when you attack, cast a spell with a Verbal component, or an enemy finds you.'));
  b.push(btn('disengage','Disengage','Action: your movement doesn’t provoke opportunity attacks this turn.'));
  b.push(btn('help','Help','Action: Advantage on an ally’s next check, or on the next attack against a foe within 5 ft.'));
  if(conds(a).has('prone'))b.push(btn('stand','Stand up','Costs half your speed.'));
  if(conds(a).has('grappled'))b.push(btn('escape','Escape a grapple','Action: Athletics or Acrobatics against the escape DC.'));
  b.push(btn('opp','Opportunity attack','Reaction: one melee attack when a creature leaves your reach.'));
  if(pc){const ents=(pc.entries||[]).concat(((pc.dnd&&pc.dnd.acts)||[]).map(x=>({name:x.n,desc:x.d,act:x})));
    const feat=(re,k,l,t)=>{if(ents.some(e=>re.test(e.name)))b.push(btn(k,l,t))};
    feat(/Second Wind/i,'secondwind','Second Wind','Bonus action: heal 1d10 + fighter level.');
    feat(/Action Surge/i,'surge','Action Surge','One more action this turn.');
    feat(/Adrenaline Rush/i,'adrenaline','Adrenaline Rush','Bonus action: Dash and temp HP equal to your proficiency bonus.');
    feat(/Patient Defense/i,'patient','Patient Defense','Bonus action: Disengage.');feat(/Patient Defense/i,'patientf','Patient Defense + Focus','1 Focus: Disengage and Dodge'+(ents.some(e=>/Patient Defense \(Heightened\)/i.test(e.name))?', plus temp HP (two Martial Arts dice)':'')+'.');
    feat(/Step of the Wind/i,'wind','Step of the Wind','Bonus action: Dash.');feat(/Step of the Wind/i,'windf','Step of the Wind + Focus','1 Focus: Disengage and Dash, jump distance doubles'+(ents.some(e=>/Step of the Wind \(Heightened\)/i.test(e.name))?'; carry a willing ally within 5 ft along':'')+'.');
    if(pc&&usesLeft(pc,/Uncanny Metabolism/i)>0&&K.CB())feat(/Uncanny Metabolism/i,'uncanny','Uncanny Metabolism','On initiative: regain all Focus and heal a Martial Arts die + level.');
    feat(/Wholeness of Body/i,'wholeness','Wholeness of Body','Bonus action: heal 1d8 + WIS modifier.');
    feat(/Bardic Inspiration/i,'inspire','Bardic Inspiration','Bonus action: an ally within 60 ft gains your inspiration die.');
    feat(/Innate Sorcery/i,'innate','Innate Sorcery','Bonus action: 1 minute of spell save DC +1 and Advantage on spell attacks.');
    feat(/Draconic Flight/i,'dflight','Draconic Flight','Bonus action: spectral wings, fly speed equal to your speed.');
    feat(/Breath Weapon/i,'breath','Breath Weapon','Replaces an attack: 15-ft cone or 30-ft line, DEX save.');
    feat(/Eldritch Cannon/i,'cannon','Eldritch Cannon','Create or command the cannon (Flamethrower, Force Ballista, Protector).');
    feat(/Spell-Storing Item/i,'storing','Spell-Storing Item','Need to know: which spell is stored.');
    feat(/Font of Magic|Sorcery Points/i,'font','Font of Magic','Turn a spell slot into Sorcery Points, or Sorcery Points into a slot (bonus action).');
    if(JSON.stringify((pc.dnd||{}).acts||[]).includes('Regain Bardic Inspiration'))b.push(btn('regainbi','Regain Bardic Inspiration','Spend a spell slot (no action) to get one Bardic Inspiration back.'));
    if(JSON.stringify((pc.dnd||{}).acts||[]).match(/"Countercharm","t":"action"/))b.push(btn('countercharm','Countercharm','Action: allies within 30 ft get Advantage on saves against Charmed and Frightened.'));
    if((pc.entries||[]).some(e=>/Hotpants of Distraction/i.test(e.name)&&e.active!==false))b.push(btn('hotpants','Hotpants of Distraction','Bonus Action: one creature that can see him makes a DC 13 WIS save or has Disadvantage on its next attack against anyone else.'));
    if((pc.entries||[]).some(e=>/Anchoring Rune/i.test(e.name)&&e.active!==false))b.push(btn('rune','Plant the Anchoring Rune','Action: for 1 minute, constructs and undead starting their turn within 15 ft make a DC 16 WIS save or have their speed halved.'));
    feat(/Flash of Genius/i,'genius','Flash of Genius','Reaction: +INT to a check or save of a creature within 30 ft.');
    feat(/Cutting Words/i,'cutting','Cutting Words','Reaction: subtract your inspiration die from a roll within 60 ft.');
    feat(/Deflect Attack/i,'deflect','Deflect Attacks','Reaction: reduce bludgeoning, piercing or slashing damage.');
    feat(/Parry/i,'parry','Parry','Reaction: reduce melee damage by a superiority die + STR.');
    feat(/Relentless Endurance/i,'relentless','Relentless Endurance','Drop to 1 HP instead of 0, once per long rest.');
    feat(/Cinder Vial/i,'cinder','Cinder Vial','Action, 60 ft: 20-ft radius, DC 17 DEX save, 8d6 fire and Blinded.')}
  if(pc&&marks(a).has('dragonbreath'))b.push(btn('exhale','Exhale (Dragon’s Breath)','Action: 15-ft cone, DEX save, 3d6.'));
  if(pc&&/Repulsion Shield/i.test(JSON.stringify(pc.entries||[])))b.push(btn('repulse','Repulsion Shield','Reaction when hit by a melee attack: push the attacker up to 15 ft.'));
  if(pc&&R.has(pc,/^Infusions/i))b.push(btn('infusions','Infusions','Known: Enhanced Defense (Scale Mail, +2 AC) and Repulsion Shield. The other two infusions: need to know.'));
  if(pc&&R.slotsOf(pc).length)b.push(btn('longrest','Long rest: refill spell slots','Marks every slot as unused.'));
  if(K.isDM()&&foeOf(a))b.push(btn('stats','Monster stats','AC, HP, speed, saves, resistances and immunities.'));
  if(pc)(pc.entries||[]).filter(e=>(e.kind||'item')==='item'&&+e.uses>0&&(e.left==null?+e.uses:+e.left)>0&&!/Twin King|Cinder Vial|Compass/i.test(e.name)&&/heal|temp HP|Action|plant|drink|light/i.test((e.desc||'')+JSON.stringify(e.fx||[]))).forEach(e=>{b.push(btn('item:'+e.id,esc(e.name),(e.desc||((e.fx||[])[0]||{}).n||'').slice(0,140)));CAT['item:'+e.id]='A'});
  if(K.isDM())b.push(btn('heal','Heal / damage by hand','Change HP directly.'));
  const REACT=['opp','genius','cutting','deflect','parry','repulse','relentless','storing','infusions'];const off=!K.isDM()&&(initPhase()||(K.inCombat()&&!myTurn(a)));
  const list=off?b.filter(x=>REACT.some(k=>x.includes(`data-v="${k}"`))):b;
  return `<div class="tx-menu">${off?'<span class="sub">Off your turn: reactions only.</span>':''}${list.join('')}</div>`}
let moreItems=[];
const CAT={ready:'A',search:'A',study:'A',influence:'A',utilize:'A',hotpants:'B',rune:'A',hide:'A',countercharm:'A',font:'',regainbi:'',dodge:'A',windf:'B',patientf:'B',disengage:'A',help:'A',escape:'A',breath:'A',cinder:'A',exhale:'A',repulse:'R',opp:'R',genius:'R',cutting:'R',deflect:'R',parry:'R',
  secondwind:'B',adrenaline:'B',patient:'B',wind:'B',wholeness:'B',inspire:'B',innate:'B',dflight:'B',protector:'B',tokmove:'M',stand:'M'};
function turnState(a){const C=K.CB();const dm=K.isDM();if(!C)return {free:1};if(C.phase==='init')return {init:1,dm};const halted=cmdWord(a)==='Halt'&&C.cur&&C.cur.id===a;const cur=C.cur&&C.cur.id===a?C.cur:null;const cnt=atkCount();
  const attacking=cur&&cur.action&&cnt.n>0&&cnt.n<atkMax(a);const hm=hasteMode===a&&!!cur&&!halted;return {mine:!!cur,dm,haste:hm,usedA:(!!(cur&&cur.action)||halted)&&!hm,attacking:attacking&&!halted,usedB:!!(cur&&cur.bonus)||halted,usedR:!!((C.react||{})[a]),left:cur?K.leftFt(a):null,halted}}
function sectionsHTML(a){const pc=pcOf(a)&&!foeOf(a)?pcOf(a):null;const ts=turnState(a);moreMenu(a);const items=moreItems.slice();
  const offTurn=!ts.free&&!ts.mine&&!ts.dm;const initLock=ts.init&&!ts.dm;
  const can=c=>{if(ts.free)return true;if(initLock)return false;if(c==='R')return !ts.usedR;if(offTurn)return false;if(c==='A')return !ts.usedA;if(c==='B')return !ts.usedB;return true};
  const chip=(k,l,t,c,extra='')=>`<button class="tx-chip" data-tt="${k.startsWith('x-')?k:'x-more'}" ${k.startsWith('x-')?'':`data-v="${k}"`} ${extra} title="${esc(t||'')}"${can(c)?'':' disabled'}>${l}</button>`;
  const spells=pc?R.spellsOf(pc):[];const hasA=spells.some(x=>(x.rule?x.rule.t:'A')==='A'&&x.sheet.t!=='bonus'),hasB=spells.some(x=>(x.rule&&x.rule.t==='BA')||x.sheet.t==='bonus');
  const isMonk=pc&&R.classOf(pc)==='monk';
  const head=(lbl,used,c)=>`<div class="tx-sech${used?' used':''}"><b>${lbl}</b>${ts.free?'':used?'<em>used</em>':can(c)?'<em class="ok">ready</em>':'<em>—</em>'}</div>`;
  const atkLeft=ts.mine&&K.inCombat()?Math.max(0,atkMax(a)-atkCount().n):null;
  const A=[`<button class="tx-chip big${menu==='attack'?' on':''}" data-tt="x-menu" data-v="attack"${can('A')||ts.attacking?'':' disabled'}>⚔ Attack${atkLeft!=null?` <i>${atkLeft}</i>`:''}</button>`];
  if(hasA)A.push(`<button class="tx-chip big${menu==='castA'?' on':''}" data-tt="x-menu" data-v="castA"${can('A')?'':' disabled'}>✦ Cast</button>`);
  if(K.inCombat()&&ts.mine&&!ts.usedA)A.push(`<button class="tx-chip" data-tt="x-dash"${can('A')?'':' disabled'} title="Double your movement this turn">Dash</button>`);
  items.filter(x=>CAT[x.k]==='A').forEach(x=>A.push(chip(x.k,x.l,x.t,'A')));
  if(marks(a).has('hasted')&&K.inCombat()&&ts.mine){const hu=hasteUsed(a);A.push(`<button class="tx-chip${hasteMenu===a||hasteMode===a?' on':''}" data-tt="x-haste"${hu||ts.halted||incap(a)?' disabled':''} title="Haste: one extra action this turn: one weapon attack, Dash, Disengage, Hide or Utilize">Haste action${hu?' (used)':''}</button>`);
    if(hasteMenu===a&&!hu)A.push(`<span class="tx-sub2">${[['attack','One weapon attack'],['dash','Dash'],['disengage','Disengage'],['hide','Hide'],['utilize','Utilize']].map(([k,l])=>`<button class="tx-chip" data-tt="x-hastego" data-v="${k}">${l}</button>`).join('')}</span>`);
    if(hasteMode===a)A.push('<span class="sub">Haste action: one weapon attack. Pick a weapon in Attack.</span>')}
  const fo=foeOf(a);const fm=fo?R.monOf(fo):null;
  if(fm&&monSpells(a).length)A.push(`<button class="tx-chip big${menu==='fcast'?' on':''}" data-tt="x-menu" data-v="fcast"${can('A')?'':' disabled'}>✦ Cast</button>`);
  const Bn=[];if(hasB)Bn.push(`<button class="tx-chip big${menu==='castB'?' on':''}" data-tt="x-menu" data-v="castB"${can('B')?'':' disabled'}>✦ Cast</button>`);
  if(isMonk){const fl=usesLeft(pc,/^Focus Points/i);const n3=R.levelOf(pc)>=10?3:2;Bn.push(chip('x-bonusatk','Martial Arts strike','One unarmed strike: damage, grapple or shove.','B','data-v="martial"'),chip('x-bonusatk',`Flurry of Blows ×${n3}`,`1 Focus: ${n3} unarmed strikes. Each can damage, grapple or shove, and each hit can Addle, Push or Topple.`,'B','data-v="flurry"'+(fl===0?' disabled':'')));
    const fleet=R.has(pc,/Fleet Step/i)||/Fleet Step/i.test(JSON.stringify((pc.dnd||{}).acts||[]));const cnt=atkCount();if(fleet&&ts.usedB&&cnt.bonusBy&&cnt.bonusBy!=='wind'&&!cnt.once.fleet)Bn.push(`<button class="tx-chip big" data-tt="x-more" data-v="fleet" title="Fleet Step: Step of the Wind right after another bonus action">Step of the Wind (Fleet Step)</button>`)}
  items.filter(x=>CAT[x.k]==='B').forEach(x=>Bn.push(chip(x.k,x.l,x.t,'B')));
  var LEG=[];if(fm&&fm.leg){const left=legLeft(a);const notMine=K.inCombat()&&K.curId()!==a;LEG=fm.legActs.map((o,i)=>`<button class="tx-chip" data-tt="x-leg" data-v="${i}"${notMine&&left>=(+o.cost||1)&&!incap(a)?'':' disabled'} title="${esc((o.text||'')+(notMine?'':' Used at the end of another creature’s turn.'))}">${esc(o.n)}${(+o.cost||1)>1?` <i>${o.cost}</i>`:''}</button>`);LEG.unshift(`<span class="tx-legn" title="Legendary actions left this round">${left}/${fm.leg}</span>`)}
  var MRE=fm?fm.reacts.map((o,i)=>`<button class="tx-chip" data-tt="x-mreact" data-v="${i}"${!ts.usedR&&!incap(a)?'':' disabled'} title="${esc(o.text||'')}">${esc(o.n)}</button>`):[];
  if(pc&&!isMonk){const lights=weaponList(a).filter(w=>w.light&&!w.unarmed);if(lights.length>=2){const nick=lights.some(w=>w.mastery==='nick')&&(['fighter','barbarian','paladin','ranger','rogue'].includes(R.classOf(pc))||R.has(pc,/mastery|masteries/i));
    const lw=weaponList(a).find(w=>w.key===lastW[a]);const started=atkCount().n>0&&!!(lw&&lw.light);const tw=R.has(pc,/Two-Weapon Fighting/i);
    (nick?A:Bn).push(`<button class="tx-chip" data-tt="x-offhand"${(nick?(started&&!atkCount().once.nick):(can('B')&&started))?'':' disabled'} title="After attacking with a light weapon: one attack with a different light weapon${tw?' (Two-Weapon Fighting adds your modifier)':' (no ability modifier to damage)'}${nick?'. Nick: part of the Attack action, no bonus action.':''}">Off-hand attack${nick?' (Nick)':''}</button>`)}}
  if(pc&&R.has(pc,/^Shield Master/i)&&weaponList(a).length)Bn.push(`<button class="tx-chip" data-tt="x-smshove"${can('B')&&(ts.free||atkCount().n>0)?'':' disabled'} title="Shield Master: after the Attack action, shove a creature within 5 ft with your shield">Shield Master Shove</button>`);
  const Rn=items.filter(x=>CAT[x.k]==='R').map(x=>chip(x.k,x.l,x.t,'R')).concat(MRE);
  const M=[];if(ts.left!=null)M.push(`<span class="tx-ft">${ts.left} ft left</span>`);{const pp=posOf(a);const lowF=ts.mine&&K.inCombat()&&ts.left<10;if(pp&&pp.fly){const al=altOf(a);M.push(`<span class="tx-ft" title="Height above the ground">${al} ft up</span>`,chip('x-alt','Up 10 ft','Fly 10 ft higher: costs 10 ft of movement','M','data-v="10"'+(lowF?' disabled':'')),chip('x-alt','Down 10 ft','Fly 10 ft lower: costs 10 ft of movement','M','data-v="-10"'+(al<=5||lowF?' disabled':'')))}
    else if(pp){const sf=surfaceNear(a),cl=climbOf(a),h=cl?+cl[1].ft||0:0;if(sf||cl){const top=sf?sf.h:h;const per=climbSp(a)?1:2;const up=Math.min(10,top-h),dn=Math.min(10,h);const tl=`Climb ${sf?'the '+sf.n+' (up to '+sf.h+' ft)':''}: each foot costs ${per===1?'1 foot ('+climbSp(a)+')':'2 feet (no climb speed)'}. The DM may call for an Athletics check (DC 15) on a hard surface.`;
      if(h)M.push(`<span class="tx-ft" title="Climbing: knocked Prone, Incapacitated or let go and it falls">${h} ft up (climbing)</span>`);
      M.push(chip('x-climb',`Climb up${up>0?' '+up+' ft':''}`,tl,'M','data-v="1"'+(up<=0||ts.mine&&K.inCombat()&&ts.left<up*per?' disabled':'')));if(h)M.push(chip('x-climb',`Climb down ${dn} ft`,tl,'M','data-v="-1"'+(ts.mine&&K.inCombat()&&ts.left<dn*per?' disabled':'')))}
      if(deepOn()&&inWater(a)){const dv=diveOf(a);const per=swimSp(a)?5:10;if(dv){const br=breathes(a)?breathRounds(a)-(round()-(+dv[1].r0||round())):null;M.push(`<span class="tx-ft" title="Underwater: melee weapons other than daggers, javelins, shortswords, spears and tridents have Disadvantage without a swim speed; ranged attacks have Disadvantage and miss beyond normal range (except crossbows, nets and thrown weapons); Resistance to fire.">Underwater${br==null?'':br>0?` · breath ${br} rd`:' · out of breath'}</span>`,chip('x-dive','Surface',`Swim back up (${per} ft of movement) and breathe again`,'M','data-v="up"'+(ts.mine&&K.inCombat()&&ts.left<per?' disabled':'')))}
        else M.push(`<span class="tx-ft" title="Deep water: swimming costs 1 extra foot per foot without a swim speed">Swimming</span>`,chip('x-dive','Dive',`Go under the surface (${per} ft of movement). ${breathes(a)?`Hold breath ${breathRounds(a)} rounds (1 + CON modifier minutes), then 1 Exhaustion at the end of each turn.`:'Doesn’t need to breathe.'}`,'M','data-v="down"'+(ts.mine&&K.inCombat()&&ts.left<per?' disabled':'')))}}}
  if(pc){const st=(pc.scores||{}).str||10;M.push(`<span class="tx-ft" title="Long jump: Strength score in feet with a 10-ft run-up (half standing). High jump: 3 + STR modifier feet (half standing). Each foot costs a foot of movement.">Jump ${st}/${Math.max(0,3+R.abMod(pc,'str'))} ft</span>`)}items.filter(x=>CAT[x.k]==='M').forEach(x=>M.push(chip(x.k,x.l,x.t,'M')));
  const O=items.filter(x=>!CAT[x.k]).map(x=>`<button class="tx-chip ghost" data-tt="x-more" data-v="${x.k}" title="${esc(x.t)}">${x.l}</button>`);
  O.unshift(`<button class="tx-chip ghost${menu==='cond'?' on':''}" data-tt="x-menu" data-v="cond">Conditions</button>`);
  const U=(B().undo||[]).length&&(K.isDM()||(B().undo||[]).slice(-1)[0].by===K.myId())?`<button class="tx-chip ghost" data-tt="x-undo" title="${esc('Undo: '+((B().undo||[]).slice(-1)[0].label||'last action'))}">↶ Undo</button>`:'';
  return `<div class="tx-secs"><div class="tx-sec">${head('Action',ts.usedA&&!ts.attacking,'A')}<div class="tx-chips">${A.join('')}</div></div>
    ${Bn.length?`<div class="tx-sec">${head('Bonus Action',ts.usedB,'B')}<div class="tx-chips">${Bn.join('')}</div></div>`:''}
    ${Rn.length?`<div class="tx-sec">${head('Reaction',ts.usedR,'R')}<div class="tx-chips">${Rn.join('')}</div></div>`:''}
    ${LEG.length?`<div class="tx-sec"><div class="tx-sech"><b>Legendary Actions</b><em>${K.inCombat()&&K.curId()!==a?'after another creature’s turn':'not on its own turn'}</em></div><div class="tx-chips">${LEG.join('')}</div></div>`:''}
    ${M.length?`<div class="tx-sec">${head('Movement',false,'M')}<div class="tx-chips">${M.join('')}</div></div>`:''}
    <div class="tx-sec"><div class="tx-chips">${O.join('')}${U}</div></div></div>`}
function condMenu(a){const mine=canControl(a);const cur=conds(a),mk=marks(a);
  const pick=(k,d,isC)=>`<button class="tx-cb${(isC?cur:mk).has(k)?' on':''}" style="--bc:${d.col}" data-tt="x-cond" data-v="${k}" data-c="${isC?1:0}" title="${esc(d.d)}"${mine?'':' disabled'}>${esc(d.n)}</button>`;
  const ex=fxOn(a).find(([,f])=>f.k==='exhaustion');
  return `<div class="tx-menu"><span class="sub">Click to add or remove. Hover for the rule.</span><div class="tx-cbs">${Object.entries(R.COND).filter(([k])=>k!=='unconscious'||!pcOf(a)).map(([k,d])=>pick(k,d,1)).join('')}</div>
    ${ex?`<div class="tt-row"><span class="sub">Exhaustion level</span><button class="btn sm" data-tt="x-exh" data-d="-1">−</button><b>${ex[1].lv||1}</b><button class="btn sm" data-tt="x-exh" data-d="1">+</button></div>`:''}
    <span class="sub">Other markers</span><div class="tx-cbs">${['dodging','hasted','outlined','inspired','disnext','advnext','slowed','sapped','vexed','speed0','heroism','sanctuary','barkskin','enlarged','reduced','flying','burning'].map(k=>pick(k,R.MARK[k],0)).join('')}</div></div>`}
function logHTML(){const L=(B().log||[]).slice(-5).reverse();if(!L.length)return '';return `<details class="tx-log"${menu==='log'?' open':''}><summary>What just happened</summary><ul>${L.map(x=>`<li>${esc(x.label)}</li>`).join('')}</ul></details>`}

/* ======================= prompts: start and end of turn, concentration, repeat saves ======================= */
// built fresh from the table each time; resolving one updates or removes its effect
function prompts(){const out=[];const cur=K.curId(),rd=round();
  Object.entries(fxAll()).forEach(([k,f])=>{
    if(f.kind==='chk'&&exists(f.on)&&canControl(ownerOf(f.on)))out.push({k,type:'conc',on:f.on,dc:f.dc,f,text:`${nameOf(f.on)} took damage while holding ${f.spell||'a spell'}: CON save DC ${f.dc} or it ends.`});
    if(!K.inCombat())return;
    if(f.kind==='mark'||f.kind==='cond'){const on=f.on;if(!exists(on))return;const rule=f.rule||{};
      if(cur===on&&canControl(ownerOf(on))&&(f.done||'')!==rd+'s'){
        if(f.k==='heroism'&&f.thpv)out.push({k,type:'tick',on,f,phase:'s',text:`Heroism: ${nameOf(on)} gains ${f.thpv} temp HP.`,thp:f.thpv});
        if(f.k==='bleeding'&&conds(on).has('grappled'))out.push({k,type:'tick',on,f,phase:'s',text:`Taskmaster Whip: ${nameOf(on)} takes 2d6 piercing.`,dmg:[['2d6','piercing']]})}
      if(cur===on&&canControl(ownerOf(on))&&(f.done||'')!==rd+'e'){
        if(rule.rs)out.push({k,type:'rs',on,f,phase:'e',ab:rule.rs,dc:f.dc,text:`End of turn: ${nameOf(on)} repeats the ${AB[rule.rs]} save (DC ${f.dc}) against ${f.spell||R.MARK[f.k]?.n||f.k}.`,dmg:rule.rsDmg,dmgBefore:rule.rsBefore});
        if(rule.tick&&rule.tick.when==='end'&&rule.tick.dmg)out.push({k,type:'tick',on,f,phase:'e',text:`End of turn: ${f.spell||f.k} deals ${rule.tick.dmg.map(d=>d.join(' ')).join(' + ')} to ${nameOf(on)}.`,dmg:rule.tick.dmg,once:rule.tick.once});
        if(rule.tick&&rule.tick.blink)out.push({k,type:'blink',on,f,phase:'e',text:`Blink: roll a d20 for ${nameOf(on)}. On 11 or higher they vanish until their next turn.`})}
      // things that happen on the caster's turn
      if(rule.tick&&rule.tick.when==='caster'&&cur===f.src&&canControl(ownerOf(f.src))&&(f.done||'')!==rd+'c')out.push({k,type:'tick',on,f,phase:'c',text:`${f.spell}: the phantasm can deal 2d8 psychic to ${nameOf(on)} if it’s in or within 5 ft of it.`,dmg:rule.tick.dmg,optional:1})}
    if(f.kind==='zone'&&cur&&canControl(ownerOf(cur))){const inside=inZone(f,cur);const done=(f.done||{})[cur];
      if(f.start&&inside&&done!==rd+'s')out.push({k,type:'zone',on:cur,f,phase:'s',text:`${nameOf(cur)} starts the turn in ${f.n}: ${AB[f.start.save]} save DC ${f.dc}.${f.start.note?' '+f.start.note:''}`,ab:f.start.save,dc:f.dc});
      if(f.end&&(inside||nearWall(f,cur))&&done!==rd+'e')out.push({k,type:'zone',on:cur,f,phase:'e',text:`End of turn near ${f.n}: ${f.end.dmg.map(d=>d.join(' ')).join(' + ')}${f.end.save?`, ${AB[f.end.save]} save DC ${f.dc} for half`:''}.`,ab:f.end.save,dc:f.dc,dmg:f.end.dmg})}});
  Object.keys(K.minis).forEach(id=>{const p=posOf(id);if(!p||!canControl(ownerOf(id))||(K.isDM()&&!isFoe(id)&&!incap(id)))return;const c=conds(id);
    if(p.fly){if(incap(id)||c.has('prone'))out.push({k:'fall-'+id,type:'fall',on:id,f:{},text:`${nameOf(id)} falls out of the air: 1d6 bludgeoning per 10 ft (up to 20d6), then lands Prone.`});return}
    const cl=climbOf(id);if(!cl||!(+cl[1].ft>0))return;const loose=!surfaceNear(id);if(incap(id)||c.has('prone')||loose)out.push({k:'fall-'+id,type:'fall',on:id,f:{},text:`${nameOf(id)} ${loose?'has nothing to hold on to':'loses its grip'} ${cl[1].ft} ft up and falls${+cl[1].ft>=10?': 1d6 bludgeoning per 10 ft, then lands Prone.':' (under 10 ft: no damage).'}`})});
  // Command and Fear force what a creature does on its turn
  if(K.inCombat()&&cur&&canControl(ownerOf(cur))&&!incap(cur)){const w=cmdWord(cur);const cm0=fxOn(cur).find(([,f])=>f.k==='commanded');const fr0=fxOn(cur).find(([,f])=>f.k==='frightened'&&f.spell==='Fear'&&f.src&&exists(f.src));const dn=(x)=>x&&Object.values(fxAll()).some(f=>f.kind==='seen'&&f.k==='forced'&&f.on===cur&&f.r0===rd&&f.ref===x[0]);const cm=dn(cm0)?null:cm0,fr=dn(fr0)?null:fr0;
    if(cm&&['Approach','Flee','Drop','Grovel'].includes(w)){const src=cm[1].src;const T={Approach:`moves toward ${nameOf(src)} by the most direct route (its turn ends if it gets within 5 ft)`,Flee:`Dashes away from ${nameOf(src)} by the fastest route, and that’s its turn`,Drop:'drops whatever it’s holding and ends its turn',Grovel:'falls Prone and ends its turn'};
      out.push({k:'cmd-'+cur,type:'forced',on:cur,w,src,ref:cm[0],f:{},optional:1,btn:{Approach:'Move toward',Flee:'Flee',Drop:'Drop and end turn',Grovel:'End turn'}[w],text:`Command (${w}): ${nameOf(cur)} ${T[w]}.`})}
    else if(fr&&!(K.CB().cur||{}).action)out.push({k:'fear-'+cur,type:'forced',on:cur,w:'Fear',src:fr[1].src,ref:fr[0],f:{},optional:1,btn:'Dash away',text:`Fear: ${nameOf(cur)} drops what it’s holding, takes the Dash action and moves away from ${nameOf(fr[1].src)} by the safest route.`})}
  // Second Steel: an ally within 30 ft drops to 0, Gror charges in and strikes
  party().forEach(g=>{if(!canControl(g.id)||!(B().pcs||{})[g.id]||incap(g.id)||((K.CB()||{}).react||{})[g.id])return;if(!(g.entries||[]).some(e=>/Second Steel/i.test(e.name)&&e.active!==false))return;if(usesLeft(g,/Second Steel/i)===0)return;
    party().forEach(c=>{const h=hpOf(c.id);if(c.id===g.id||!h||h.hp>0||!(B().pcs||{})[c.id]||gapFt(g.id,c.id)>30)return;const k='ss-'+g.id+c.id+round();if(secondSkip.has(k)||Object.values(fxAll()).some(f=>f.kind==='seen'&&f.k==='second'&&f.on===g.id&&f.src===c.id))return;
      out.push({k,type:'second',on:g.id,f:{ally:c.id},text:`${nameOf(c.id)} is down. ${nameOf(g.id)}: Second Steel, move toward them and make one attack?`})})});
  // short rest: spend hit dice
  if(restOn())party().forEach(c=>{if(!canControl(c.id)||(restOn().done||[]).includes(c.id))return;if(!(B().pcs||{})[c.id]&&Object.keys(B().pcs||{}).length)return;const h=hdOf(c);
    out.push({k:'rest-'+c.id,type:'rest',on:c.id,f:{},text:`Short rest: ${nameOf(c.id)} has ${h.left} of ${h.lv} hit dice (d${h.die} ${sg(h.con)} each), HP ${c.hp}/${c.hpMax}.`})});
  // Legendary Resistance was used for the DM: keep it, or take it back and let the failure land
  if(K.isDM()&&!K.tv)Object.entries(fxAll()).forEach(([k,f])=>{if(f.kind!=='lres'||f.kept||!exists(f.on))return;out.push({k,type:'lres',on:f.on,f,text:`${nameOf(f.on)} used Legendary Resistance against ${f.src?nameOf(f.src)+'’s ':''}${f.what||'that'} (${lresLeft(f.on)} left). Keep the success, or take it back and let it fail?`})});
  // readied actions waiting on their trigger
  Object.entries(fxAll()).forEach(([k,f])=>{if(f.kind!=='ready'||!exists(f.on)||!canControl(f.on))return;if(((K.CB()||{}).react||{})[f.on]&&K.curId()!==f.on)return;out.push({k,type:'ready',on:f.on,f,optional:1,text:`${nameOf(f.on)} is ready to ${f.desc||'act'} when “${f.trig||'the trigger happens'}”.`})});
  // Undead Fortitude: a monster at 0 HP gets a CON save
  if(K.isDM()&&!K.tv)Object.keys(K.minis).forEach(id=>{const fo=foeOf(id);if(!fo)return;const h=hpOf(id);if(!h||h.hp>0)return;if(!/Undead Fortitude/i.test(R.monOf(fo).traits||''))return;if(Object.values(fxAll()).some(x=>x.kind==='seen'&&x.k==='ufort'&&x.on===id))return;out.push({k:'uf-'+id,type:'ufort',on:id,f:{},text:`${nameOf(id)} drops to 0 HP. Undead Fortitude: CON save to stay at 1 HP?`})});
  // dropping to 0: features that leave you at 1 instead
  party().forEach(c=>{const h=hpOf(c.id);if(!h||h.hp>0||!(B().pcs||{})[c.id]||!canControl(c.id))return;const ds=((B().pcs||{})[c.id]||{}).ds;if(ds&&(ds.s||ds.f))return;
    const saver=(c.entries||[]).find(e=>(/Relentless Endurance|Stone Token/i.test(e.name))&&+e.uses>0&&(e.left==null?+e.uses:+e.left)>0);if(saver)out.push({k:'zero-'+c.id+saver.id,type:'zero',on:c.id,f:{},ent:saver,text:`${nameOf(c.id)} drops to 0 HP. ${saver.name}: drop to 1 HP instead?`})});
  // reactions to a hit you just took: Deflect Attacks (monks), Parry (Battle Master)
  Object.entries(fxAll()).forEach(([k,f])=>{if(f.kind!=='hit')return;
    if(f.parry){if(K.isDM()&&!K.tv&&exists(f.on)&&!((K.CB()||{}).react||{})[f.on]){const o=R.monOf(foeOf(f.on)).reacts.find(x=>x.kind==='parry');if(o)out.push({k,type:'parry',on:f.on,f,o,text:`${nameOf(f.src)} hit ${nameOf(f.on)} (${f.tot} vs AC ${f.ac}). ${o.n}: +${o.v||2} AC${f.tot<f.ac+(+o.v||2)?' turns it into a miss':' isn’t enough'}?`})}else out.push({k,type:'expire',f,silent:1,text:''});return}
    // Cutting Words from a bard within 60 ft (they control the bard, not the one who was hit)
    if(!f.miss&&!f.sentinel&&f.dmg>0&&!f.cw)party().forEach(c=>{if(!canControl(c.id)||!(B().pcs||{})[c.id]||!R.has(c,/^Bardic Inspiration/i)||!JSON.stringify((c.dnd||{}).acts||[]).includes('Cutting Words'))return;if(((K.CB()||{}).react||{})[c.id]||usesLeft(c,/^Bardic Inspiration/i)===0||gapFt(c.id,f.on)>60||incap(c.id)||!sees(c.id,f.src))return;
      out.push({k,type:'cutting',on:c.id,f,text:`${nameOf(f.src)} hit ${nameOf(f.on)} for ${f.dmg}. ${nameOf(c.id)}: Cutting Words to subtract 1d10 from the damage?`})});
    if(!f.miss&&!f.sentinel&&f.dmg>1&&!f.sb)party().forEach(c=>{if(c.id===f.on||!canControl(c.id)||!(B().pcs||{})[c.id]||incap(c.id))return;if(((K.CB()||{}).react||{})[c.id]||gapFt(c.id,f.on)>60)return;
      if(usesLeft(c,/Twin King/i)>0)out.push({k,type:'burden',on:c.id,f,text:`${nameOf(f.src)} hit ${nameOf(f.on)} for ${f.dmg}. ${nameOf(c.id)}: Shared Burden (band, once per long rest) to halve it and take ${Math.floor(f.dmg/2)} yourself?`})});
    if(!canControl(ownerOf(f.on)))return;const pc=pcOf(f.on);if(!pc)return;const used=((K.CB()||{}).react||{})[f.on];
    if(!f.miss&&!f.sentinel&&f.melee&&!used&&!f.rep&&exists(f.src)&&usesLeft(pc,/^Shield$/i)!==0&&(pc.entries||[]).some(e=>/^Shield$/i.test(e.name)&&/Repulsion/i.test(e.desc||'')))out.push({k,type:'repulse2',on:f.on,f,text:`${nameOf(f.src)} hit ${nameOf(f.on)} in melee. Repulsion Shield: push it up to 15 ft${usesLeft(pc,/^Shield$/i)!=null?' ('+usesLeft(pc,/^Shield$/i)+' charges)':''}?`});
    if(f.sentinel){if(!used&&exists(f.src))out.push({k,type:'sentinel',on:f.on,f,text:`${nameOf(f.src)} attacked someone else next to ${nameOf(f.on)}. Sentinel: make a melee attack against it?`});else out.push({k,type:'expire',f,silent:1,text:''});return}
    if(f.miss){if(!used&&exists(f.src)&&JSON.stringify((pc.dnd||{}).acts||[]).includes('Riposte')&&usesLeft(pc,/Superiority Dice/i)>0)out.push({k,type:'riposte',on:f.on,f,text:`${nameOf(f.src)} missed ${nameOf(f.on)}. Riposte: spend a superiority die to attack back (+1d10 damage)?`});else out.push({k,type:'expire',f,silent:1,text:''});return}
    const phys=(f.types||[]).some(t=>PHYS.includes(t));const lv=R.levelOf(pc),dx=R.abMod(pc,'dex');
    if(!used&&phys&&R.has(pc,/Deflect Attack/i))out.push({k,type:'deflect',on:f.on,f,text:`${nameOf(f.src)} hit ${nameOf(f.on)} for ${f.dmg} (${f.label}). Deflect Attacks: reduce it by 1d10 + ${dx+lv}?`,red:['1d10',dx+lv]});
    else if(!used&&R.has(pc,/Superiority Dice/i)&&usesLeft(pc,/Superiority Dice/i)>0)out.push({k,type:'deflect',on:f.on,f,text:`${nameOf(f.src)} hit ${nameOf(f.on)} for ${f.dmg}. Parry: spend a superiority die to reduce it by 1d10 + ${Math.max(R.abMod(pc,'str'),dx)}?`,red:['1d10',Math.max(R.abMod(pc,'str'),dx)],sup:1});
    else if(K.CB()&&round()>f.r0)out.push({k,type:'expire',f,silent:1,text:''})});
  // Self-Restoration: charmed, frightened and poisoned fall off at the end of the monk's turn
  const curC=K.curId();if(curC&&canControl(ownerOf(curC))){const pc=pcOf(curC);if(pc&&R.has(pc,/Self-Restoration/i))fxOn(curC).filter(([,f])=>['charmed','frightened','poisoned'].includes(f.k)).forEach(([k,f])=>out.push({k,type:'selfres',on:curC,f,text:`Self-Restoration: ${R.COND[f.k].n} ends on ${nameOf(curC)} at the end of the turn.`}))}
  // effects that run out: at the start of the caster's turn once the rounds are up
  Object.entries(fxAll()).forEach(([k,f])=>{if(!K.inCombat()||!f.dur||f.r0==null)return;const src=f.src&&exists(f.src)?f.src:f.on;if(rd>=f.r0+f.dur&&cur===src&&canControl(ownerOf(src)))out.push({k,type:'expire',f,text:`${f.spell||f.n||R.MARK[f.k]?.n||R.COND[f.k]?.n||'An effect'} on ${nameOf(f.on||src)} runs out.`})});
  // short markers clear at the start of the creature's own turn
  if(cur&&canControl(ownerOf(cur)))Object.entries(fxAll()).forEach(([k,f])=>{if(['dodging','advnext','speed0','slowed','sapped','vexed','disnext','disweap','disengaged','goaded','hasteused','hdash'].includes(f.k)&&f.r0!=null&&!f.dur&&(f.turnOf||f.src)===cur&&rd>f.r0)out.push({k,type:'expire',f,silent:1,text:''})});
  return out}
function promptsHTML(){const P=prompts().filter(p=>!p.silent);if(!P.length&&!opps.length)return '';
  return `<div class="tx-prompts">${oppsHTML()}${P.map((p,i)=>`<div class="tx-prompt"><span>${esc(p.text)}</span><div class="tt-row">${
    p.type==='conc'||p.type==='rs'||p.type==='zone'&&p.ab?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">Roll ${AB[p.ab||'con']} save</button><input class="tx-num" id="tx-pr-${i}" placeholder="total">`
    :p.type==='fall'?`<label class="tt-in">Height <input class="tx-num" id="tx-fall-${i}" value="${posOf(p.on)&&posOf(p.on).fly?Math.max(10,altOf(p.on)):altOf(p.on)}"> ft</label><button class="btn sm primary" data-tt="x-pr" data-i="${i}">Fall</button><input class="tx-num" id="tx-pr-${i}" placeholder="rolled total">`
    :p.type==='deflect'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">${p.sup?'Parry':'Deflect'}</button><button class="btn sm" data-tt="x-prskip" data-i="${i}">No</button>`
    :p.type==='cutting'||p.type==='riposte'||p.type==='sentinel'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">${p.type==='cutting'?'Cutting Words':p.type==='riposte'?'Riposte':'Attack'}</button><button class="btn sm" data-tt="x-prskip" data-i="${i}">No</button>`
    :p.type==='rest'?`<input class="tx-num" id="tx-hd-${i}" type="number" min="0" value="${Math.min(hdOf(pcOf(p.on)).left,Math.max(0,Math.ceil((pcOf(p.on).hpMax-pcOf(p.on).hp)/Math.max(1,hdOf(pcOf(p.on)).die/2+1+hdOf(pcOf(p.on)).con))))}" title="Hit dice to spend"><input class="tx-num" id="tx-hdt-${i}" placeholder="real total" title="Rolled them yourself? Type the total healing"><button class="btn sm primary" data-tt="x-pr" data-i="${i}">Spend</button><button class="btn sm" data-tt="x-prskip" data-i="${i}">None</button>`
    :p.type==='lres'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">Keep it</button><button class="btn sm" data-tt="x-prskip" data-i="${i}">Take it back</button>`
    :p.type==='ready'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">Trigger it</button><button class="btn sm" data-tt="x-prskip" data-i="${i}">Drop it</button>`
    :p.type==='parry'||p.type==='ufort'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">${p.type==='parry'?'Parry':'Roll CON save'}</button><button class="btn sm" data-tt="x-prskip" data-i="${i}">No</button>`
    :p.type==='burden'||p.type==='repulse2'||p.type==='second'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">${p.type==='burden'?'Share it':p.type==='second'?'Charge in':'Push'}</button><button class="btn sm" data-tt="x-prskip" data-i="${i}">No</button>`
    :p.type==='zero'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">Stay up</button>`
    :p.type==='selfres'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">End it</button>`
    :p.type==='blink'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">Roll d20</button><input class="tx-num" id="tx-pr-${i}" placeholder="d20">`
    :p.type==='expire'?`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">OK</button>`
    :`<button class="btn sm primary" data-tt="x-pr" data-i="${i}">${p.dmg?'Roll damage':p.btn||'Apply'}</button>${p.dmg?`<input class="tx-num" id="tx-pr-${i}" placeholder="total">`:''}${p.optional?`<button class="btn sm" data-tt="x-prskip" data-i="${i}">Skip</button>`:''}`}</div></div>`).join('')}</div>`}
async function resolvePrompt(i,skip){const p=prompts().filter(p=>!p.silent)[i];if(!p)return;const typed=+((K.el.querySelector('#tx-pr-'+i)||{}).value||0);const f=p.f;const rd=round();
  if(p.type==='forced')return forcedTurn(p,skip);
  const markDone=(ph)=>{const nf={...f,id:p.k};if(f.kind==='zone'){nf.done={...(f.done||{}),[p.on]:rd+ph}}else nf.done=rd+ph;return nf};
  if(p.type==='lres'&&!skip){await act({who:p.on,fx:{add:[{...f,id:p.k,kept:1}]},noundo:true});return}
  if(p.type==='lres'&&skip){const sum=list=>list&&list.length?applyDef(p.on,list).total:0;const extra=Math.max(0,sum(f.full)-sum(f.got));
    const cc=f.src?Object.values(fxAll()).find(x=>x.kind==='conc'&&x.on===f.src&&x.spell===f.what):null;const add=(f.failFx||[]).map(x=>({...x,id:'x'+rid(),grp:cc?cc.grp:x.grp,c:cc?1:x.c}));
    await act({who:p.on,label:`${nameOf(p.on)} doesn’t use Legendary Resistance: the ${f.what||'save'} fails${extra?`, ${extra} more damage`:''}${add.length?`, ${add.map(x=>(R.COND[x.k]||R.MARK[x.k]||{n:x.k}).n).join(', ')}`:''}`,hp:extra?[{id:p.on,dmg:extra}]:[],fx:{del:[p.k],add}});return}
  if(p.type==='rest'){const n=skip?0:+((K.el.querySelector('#tx-hd-'+i)||{}).value||0);const t=+((K.el.querySelector('#tx-hdt-'+i)||{}).value||0);await shortRestSpend(p.on,n,t);return}
  if(skip&&p.type==='ready'){const cc=Object.entries(fxAll()).filter(([,x])=>x.kind==='conc'&&x.on===p.on&&/\(readied\)/.test(x.spell||'')).map(([k])=>k);await act({who:p.on,label:`${nameOf(p.on)} lets the readied action go`,fx:{del:[p.k,...cc]},noundo:true});return}
  if(p.type==='ready'){const r=f.resp||'';const cc=Object.entries(fxAll()).filter(([,x])=>x.kind==='conc'&&x.on===p.on&&/\(readied\)/.test(x.spell||'')).map(([k])=>k);await act({who:p.on,fx:{del:[p.k,...cc]},noundo:true});actorPick=p.on;
    if(r.startsWith('w:')){const w=weaponList(p.on).find(x=>x.key===r.slice(2))||weaponList(p.on)[0];if(w){startAttack(p.on,w);act0.opp=1;act0.title='Readied attack: pick the target'}}
    else if(r.startsWith('s:')){startSpell(p.on,r.slice(2),f.lvl||undefined);if(act0){act0.readied=1;act0.title='Readied spell: '+act0.title}}
    else await act({who:p.on,label:`${nameOf(p.on)} does the readied action: ${f.desc||'acts'}`,use:K.inCombat()&&K.curId()!==p.on?['reaction']:[]});K.panel();return}
  if(skip&&p.type==='parry'){await act({who:p.on,fx:{del:[p.k]},noundo:true});return}
  if(skip&&p.type==='ufort'){await act({who:p.on,fx:{add:[{id:'n'+rid(),kind:'seen',k:'ufort',on:p.on,src:p.on}]},noundo:true});return}
  if(p.type==='parry'){const v=+p.o.v||2;const miss=f.tot<f.ac+v;await act({who:p.on,label:miss?`${nameOf(p.on)} parries: ${nameOf(f.src)}’s hit becomes a miss`:`${nameOf(p.on)} tries to parry, but ${f.tot} still beats AC ${f.ac+v}`,hp:miss?[{id:p.on,heal:f.dmg}]:[],fx:{del:[p.k]},use:['reaction'],anim:[{k:'buff',to:[center(p.on)],col:'#c0c8d0'}]});return}
  if(p.type==='ufort'){const v=prompt(`Undead Fortitude: CON save DC 5 + the damage taken. Radiant damage or a critical hit means no save.\nDC?`,'');if(v===null)return;const dc=+v||10;const r=saveRoll(p.on,'con',dc);
    await act({who:p.on,label:`${nameOf(p.on)}: Undead Fortitude, CON ${r.total} vs DC ${dc}${r.ok?': drops to 1 HP instead':': it stays down'}`,hp:r.ok?[{id:p.on,set:1}]:[],fx:{add:[{id:'n'+rid(),kind:'seen',k:'ufort',on:p.on,src:p.on}]}});return}
  if(skip&&(p.type==='burden'||p.type==='repulse2')){await act({who:p.on,fx:{add:[{...f,id:p.k,[p.type==='burden'?'sb':'rep']:1}]},noundo:true});return}
  if(skip&&p.type==='second'){secondSkip.add(p.k);K.panel();return}
  if(skip&&p.type==='cutting'){await act({who:p.on,fx:{add:[{...f,id:p.k,cw:1}]},noundo:true});return}
  if(skip&&p.type==='deflect'||skip&&(p.type==='riposte'||p.type==='sentinel')){await act({who:ownerOf(p.on),fx:{del:[p.k]},noundo:true});return}
  if(skip){await act({who:ownerOf(p.on||f.src),fx:{add:[markDone(p.phase)]},noundo:true});return}
  if(p.type==='deflect'){const pc=pcOf(p.on);if(p.sup&&!(await spendUse(pc,/Superiority Dice/i,1)))return;const v=K.rollValues([{t:'d10',n:1}])[0].v+p.red[1];const back=Math.min(v,f.dmg);
    const add=[];const left=f.dmg-back;let txt=`${nameOf(p.on)} ${p.sup?'parries':'deflects'}: −${back} (rolled ${v})`;
    if(!p.sup&&left<=0&&R.has(pc,/Deflect Attack/i)&&exists(f.src)&&usesLeft(pc,/^Focus Points/i)>0&&confirm(`Deflected it all. Spend 1 Focus to redirect it at ${nameOf(f.src)}? (DEX save DC ${monkDC(pc)})`)){
      await spendUse(pc,/^Focus Points/i,1);const die=maDie(pc);const sv=saveRoll(f.src,'dex',monkDC(pc));if(!sv.ok){const dmg=K.rollValues([{t:die,n:2}]).reduce((a2,x)=>a2+x.v,0)+R.abMod(pc,'dex');const res=applyDef(f.src,[{t:'force',v:dmg}]);
        await act({who:p.on,label:`${txt}, and redirects it into ${nameOf(f.src)} for ${res.total} force`,hp:[{id:p.on,heal:back},{id:f.src,dmg:res.total}],fx:{del:[p.k],add:concChecks([{id:f.src,dmg:res.total}])},use:['reaction'],anim:[{k:'bolt',from:center(p.on),to:[center(f.src)],col:'#9ad8ff'},{k:'hurt',to:[center(f.src)],n:res.total,delay:.4}]});return}txt+=`; ${nameOf(f.src)} dodges the redirect`}
    await act({who:p.on,label:txt,hp:[{id:p.on,heal:back}],fx:{del:[p.k]},use:['reaction'],anim:[{k:'healn',to:[center(p.on)],n:back}]});return}
  if(p.type==='burden'){const w=pcOf(p.on);if(!(await spendUse(w,/Twin King/i,1)))return;const half=Math.floor(f.dmg/2);
    await act({who:p.on,label:`Shared Burden: ${nameOf(p.on)} takes ${half} of the hit on ${nameOf(f.on)}`,hp:[{id:f.on,heal:half},{id:p.on,dmg:half}],fx:{add:[{...f,id:p.k,sb:1}]},use:['reaction'],anim:[{k:'buff',to:[center(f.on),center(p.on)],col:'#d8b04a'}]});return}
  if(p.type==='repulse2'){const pc=pcOf(p.on);if(!(await spendUse(pc,/^Shield$/i,1)))return;const a0=center(p.on),b0=center(f.src),dx=Math.sign(Math.round(b0.x-a0.x)),dz=Math.sign(Math.round(b0.z-a0.z));let pos=posOf(f.src);for(let i=0;i<3;i++){const nx=pos.x+dx,nz=pos.z+dz;if(!K.canStand(nx,nz,bigOf(f.src))||K.occupied(f.src)[nx+','+nz])break;pos={x:nx,z:nz}}
    const moved=pos.x!==posOf(f.src).x||pos.z!==posOf(f.src).z;await act({who:p.on,label:moved?`Repulsion Shield pushes ${nameOf(f.src)} back`:`Repulsion Shield: ${nameOf(f.src)} has nowhere to be pushed`,fx:{add:[{...f,id:p.k,rep:1}]},use:['reaction'],pos:[{id:f.src,x:pos.x,z:pos.z,face:0,fly:false}]});return}
  if(p.type==='second'){await act({who:p.on,fx:{add:[{id:'n'+rid(),kind:'seen',on:p.on,k:'second',src:p.f.ally}]},noundo:true});const ws=weaponList(p.on).filter(w=>w.reach).sort((x,y)=>(/Second Steel/i.test(y.name)?1:0)-(/Second Steel/i.test(x.name)?1:0));if(!ws.length)return;
    await spendUse(pcOf(p.on),/Second Steel/i,1);actorPick=p.on;startAttack(p.on,ws[0]);act0.opp=1;act0.title='Second Steel: charge and strike (pick the attacker)';K.panel();return}
  if(p.type==='cutting'){const bard=pcOf(p.on);if(!(await spendUse(bard,/^Bardic Inspiration/i,1)))return;const v=K.rollValues([{t:'d10',n:1}])[0].v;const back=Math.min(v,f.dmg);
    await act({who:p.on,label:`${nameOf(p.on)}’s Cutting Words: −${back} from ${nameOf(f.src)}’s hit on ${nameOf(f.on)}`,hp:[{id:f.on,heal:back}],fx:{add:[{...f,id:p.k,cw:1}]},use:['reaction'],anim:[{k:'mock',from:center(p.on),to:[center(f.src)],col:'#f080c0'},{k:'healn',to:[center(f.on)],n:back,delay:.4}]});return}
  if(p.type==='riposte'||p.type==='sentinel'){const ws=weaponList(p.on).filter(w=>w.reach).sort((x,y)=>(y.held-x.held));if(!ws.length)return;if(p.type==='riposte'&&!(await spendUse(pcOf(p.on),/Superiority Dice/i,1)))return;
    await act({who:p.on,fx:{del:[p.k]},noundo:true});actorPick=p.on;startAttack(p.on,p.type==='riposte'?{...ws[0],name:ws[0].name+' (Riposte)',dmgExtra:'1d10'}:ws[0]);act0.opp=1;act0.riders={sentinel:p.type==='sentinel'};act0.tg=[f.src];act0.title=p.type==='riposte'?'Riposte':'Sentinel attack';goConfirm();return}
  if(p.type==='zero'){const pc=pcOf(p.on);const re=new RegExp('^'+p.ent.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));if(!(await spendUse(pc,re,1)))return;await act({who:p.on,label:`${p.ent.name}: ${nameOf(p.on)} drops to 1 HP instead`,hp:[{id:p.on,set:1}],anim:[{k:'buff',to:[center(p.on)],col:'#ffd040'}]});return}
  if(p.type==='selfres'){await act({who:p.on,label:`Self-Restoration: ${nameOf(p.on)} shakes off ${R.COND[f.k].n}`,fx:{del:[p.k]}});return}
  if(p.type==='fall'){const fh0=+((K.el.querySelector('#tx-fall-'+i)||{}).value||10);if(fh0<10&&!(posOf(p.on)||{}).fly){await act({who:ownerOf(p.on),label:`${nameOf(p.on)} drops ${fh0} ft to the ground (no damage under 10 ft)`,fx:{del:Object.entries(fxAll()).filter(([,x])=>x.kind==='alt'&&x.on===p.on).map(([k])=>k)}});return}const fh=Math.max(10,fh0);const fn=Math.min(20,Math.floor(fh/10));const v=typed||K.rollValues([{t:'d6',n:fn}]).reduce((a2,x)=>a2+x.v,0);const pc=pcOf(p.on);let dmg=v;let txt=`${nameOf(p.on)} falls ${fh} ft and takes ${v} bludgeoning (${fn}d6)`;if(pc&&R.has(pc,/Slow Fall/i)&&!incap(p.on)){dmg=Math.max(0,v-5*R.levelOf(pc));txt+=` (Slow Fall: ${dmg})`}
    const pp=posOf(p.on);const res=applyDef(p.on,[{t:'bludgeoning',v:dmg}]);await act({who:ownerOf(p.on),label:txt,hp:res.total?[{id:p.on,dmg:res.total}]:[],pos:[{id:p.on,x:pp.x,z:pp.z,face:pp.face||0,fly:false}],fx:{del:Object.entries(fxAll()).filter(([,x])=>x.kind==='alt'&&x.on===p.on).map(([k])=>k),add:(conds(p.on).has('prone')?[]:[{id:'p'+rid(),kind:'cond',on:p.on,k:'prone',src:'fall'}]).concat(concChecks([{id:p.on,dmg:res.total}]))},anim:[{k:'hurt',to:[center(p.on)],n:res.total}]});return}
  if(p.type==='expire'){const g=f.grp;const del=[p.k];const add=[];if(f.kind==='conc'||(g&&f.c)){const e=endGroupFx(g);del.push(...e.del);add.push(...e.add)}
    await act({who:ownerOf(f.src||f.on),label:p.text,fx:{del,add}});return}
  if(p.type==='conc'){const r=saveRoll(p.on,'con',p.dc,typed);const lab=`${nameOf(p.on)} ${r.ok?'keeps':'loses'} concentration (${r.total} vs DC ${p.dc})`;
    const del=[p.k];const add=[];if(!r.ok){const e=endGroupFx(f.grp);del.push(...e.del);add.push(...e.add)}
    await act({who:ownerOf(p.on),label:lab,fx:{del,add},roll:rollRec(p.on,r,'save',p.dc,'Concentration'),anim:[{k:r.ok?'buff':'burst',to:[center(p.on)],col:r.ok?'#4ad08a':'#c0392b'}]});return}
  if(p.type==='rs'){let hp=[],dmgTxt='';if(p.dmgBefore&&p.dmg){const d=rollDamage(p.dmg);const res=applyDef(p.on,d.parts);hp.push({id:p.on,dmg:res.total});dmgTxt=` and takes ${res.total}`}
    const r=saveRoll(p.on,p.ab,p.dc,typed);if(!r.ok&&p.dmg&&!p.dmgBefore){const d=rollDamage(p.dmg);const res=applyDef(p.on,d.parts);hp.push({id:p.on,dmg:res.total});dmgTxt=` and takes ${res.total}`}
    const del=[];const add=[];if(r.ok)del.push(p.k);else add.push(markDone('e'));
    await act({who:ownerOf(p.on),label:`${nameOf(p.on)} ${r.ok?'shakes off':'is still under'} ${f.spell||R.MARK[f.k]?.n||R.COND[f.k]?.n} (${r.total} vs DC ${p.dc})${dmgTxt}`,hp,fx:{del,add:add.concat(concChecks(hp))},roll:rollRec(p.on,r,'save',p.dc,f.spell||'Save'),anim:hp.length?[{k:'hurt',to:[center(p.on)],n:hp[0].dmg}]:[]});return}
  if(p.type==='blink'){const v=typed||K.rollValues([{t:'d20',n:1}])[0].v;const gone=v>=11;const add=[markDone('e')];if(gone)add.push({id:'m'+rid(),kind:'cond',on:p.on,k:'invisible',label:'Ethereal',r0:rd,dur:1,src:p.on,spell:'Blink'});
    await act({who:p.on,label:`Blink: ${v}. ${gone?nameOf(p.on)+' vanishes to the Ethereal Plane until their next turn.':'Nothing happens.'}`,fx:{add},anim:gone?[{k:'fade',to:[center(p.on)],col:'#c0a0ff'}]:[]});return}
  if(p.type==='tick'){let hp=[];let txt=p.text;if(p.thp){hp.push({id:p.on,thp:p.thp})}if(p.dmg){let tot=typed;let parts=null;if(!tot){const d=rollDamage(p.dmg);parts=d.parts}else parts=[{t:p.dmg[0][1],v:tot}];const res=applyDef(p.on,parts);hp.push({id:p.on,dmg:res.total});txt=`${f.spell||R.MARK[f.k]?.n}: ${nameOf(p.on)} takes ${res.total} ${parts.map(x=>x.t).join('/')}`}
    const del=p.once?[p.k]:[];const add=p.once?[]:[markDone(p.phase)];
    await act({who:ownerOf(p.phase==='c'?f.src:p.on),label:txt,hp,fx:{del,add:add.concat(concChecks(hp))},anim:hp.some(h=>h.dmg)?[{k:'hurt',to:[center(p.on)],n:hp[0].dmg}]:[{k:'buff',to:[center(p.on)],col:'#f0c040'}]});return}
  if(p.type==='zone'){let hp=[],add=[markDone(p.phase)],txt='';const r=p.ab?saveRoll(p.on,p.ab,p.dc,typed):null;
    if(p.dmg){const d=rollDamage(p.dmg);const parts=d.parts.map(x=>({...x,v:r&&r.ok?Math.floor(x.v/2):x.v}));const res=applyDef(p.on,parts);hp.push({id:p.on,dmg:res.total});txt=`${nameOf(p.on)} takes ${res.total} from ${f.n}${r?` (save ${r.total}: ${r.ok?'half':'full'})`:''}`}
    else if(f.start&&f.start.mark){if(!r.ok)add.push({id:'m'+rid(),kind:'cond',on:p.on,k:'poisoned',label:'Poisoned (no action)',r0:round(),dur:1,src:f.src,spell:f.n});txt=`${nameOf(p.on)} ${r.ok?'holds their breath':'is Poisoned and loses their action'} in ${f.n} (${r.total} vs DC ${p.dc})`}
    await act({who:ownerOf(p.on),label:txt,hp,fx:{add:add.concat(concChecks(hp))},roll:r?rollRec(p.on,r,'save',p.dc,f.n):undefined,anim:hp.length?[{k:'hurt',to:[center(p.on)],n:hp[0].dmg}]:[]});return}}
function saveRoll(id,ab,dc,typed,extra=0){if(autoFail(id,ab))return {total:0,ok:false,auto:1,vals:[]};const sa=saveAdv(id,ab);const mode=sa.adv.length&&!sa.dis.length?'adv':sa.dis.length&&!sa.adv.length?'dis':'';const b=saveBonus(id,ab);
  if(typed)return {total:typed+extra,ok:typed+extra>=dc,typed:1,vals:[],mode,bonus:b,cover:extra};const r=d20(mode);const total=r.kept+b+exPen(id)+extra;return {total,ok:total>=dc,vals:r.vals,mode,bonus:b,kept:r.kept,cover:extra}}
function rollRec(id,r,kind,vs,why){if(!r||r.auto||!r.vals||!r.vals.length)return undefined;return show(r.vals,r.bonus||0,why,{kind,vs,adv:r.mode||'',whoId:id,who:nameOf(id),at:posOf(id)})}
// throw dice on this screen now and return the roll to send, so other screens replay it (and this one doesn't twice)
function show(vals,mod,why,o={}){if(!vals||!vals.length)return undefined;try{return K.rollAndSend([],mod||0,why||'',{values:vals.map(v=>({t:v.t,v:v.v,dt:v.dt})),...o,col:o.col||(o.whoId&&pcOf(o.whoId)&&H().crestCol?H().crestCol(o.whoId):'#7a2a2a')})}catch(e){return undefined}}

/* ======================= the action being built (floating card) ======================= */
function over(){if(lootFor&&!K.tv&&!act0)return lootHTML();if(mbOpen&&K.isDM()&&!K.tv&&!act0)return mbHTML();if(K.isDM()&&!K.tv&&!act0&&!helpOpen&&K.sel&&foeOf(K.sel))return sheetHTML(K.sel);if(helpOpen&&!K.tv&&!act0)return helpHTML();if(!act0||K.tv)return '';const a=act0;let body='';
  const who=nameOf(a.who);
  if(a.step==='aim'){body=`<b>${esc(a.title)}</b><span>${esc(aimHint())}</span>${a.tg&&a.tg.length?`<div class="tx-tgs">${a.tg.map((t,i)=>`<span>${esc(nameOf(t))}<button data-tt="x-untg" data-i="${i}">×</button></span>`).join('')}</div>`:''}
    <div class="tt-row">${a.multi&&a.tg.length?`<button class="btn sm primary" data-tt="x-go">${a.sp&&a.sp.tg&&a.sp.tg.rep&&a.tg.length<a.tgN?`Confirm (the other ${a.tgN-a.tg.length} go to ${new Set(a.tg).size>1?'them in turn':esc(nameOf(a.tg[0]))})`:`Confirm ${a.tg.length} target${a.tg.length>1?'s':''}`}</button>`:''}${a.sp&&a.sp.opts?`<select id="tx-opt">${a.sp.opts.map(o=>`<option${a.opt===o?' selected':''}>${o}</option>`).join('')}</select>`:''}${a.sp&&a.sp.types?`<select id="tx-dtype">${a.sp.types.map(o=>`<option${a.dtype===o?' selected':''}>${o}</option>`).join('')}</select>`:''}<button class="btn sm" data-tt="x-cancel">Cancel</button></div>`}
  else if(a.step==='confirm')body=confirmHTML(a);
  else if(a.step==='result')body=resultHTML(a);
  return `<div class="tx-actcard" style="--ac:${a.col||'#7a2a2a'}"><div class="tx-ach">${esc(who)}</div>${body}</div>`}
function aimHint(){const a=act0;if(a.type==='placelight')return 'Click a creature to carry it, or a square to set it down. Right-click to cancel.';if(a.type==='place')return 'Click the square corner where the center goes. Right-click to cancel.';if(a.type==='attack')return `Click a target for ${a.w.name}${a.w.reach?` (reach ${a.w.reach} ft)`:''}${a.w.range?` (range ${a.w.range[0]}/${a.w.range[1]} ft)`:''}. Right-click to cancel.`;
  const s=a.sp;if(a.type==='grapple'||a.type==='shove')return 'Click a creature within 5 ft (you’ll walk there first if you can).';
  if(s&&s.tp)return `Click where to appear (up to ${s.tp} ft).`;if(s&&s.tok)return `Click where the ${s.tok.n} appears (within ${s.r||30} ft).`;
  if(s&&s.area){const t=s.area.t;return t==='cone'||t==='line'?`Point the ${s.area.s}-ft ${t} with the mouse, then click.`:t==='wall'?'Move to place the wall, click to set it. It faces away from you.':`Move the ${s.area.s}-ft ${t==='cube'?'cube':'area'}, then click to place it (range ${s.r} ft).`}
  if(a.tgN)return `Click up to ${a.tgN} target${a.tgN>1?'s':''}${s&&s.tg&&s.tg.rep?' (the same one more than once is fine)':''}, then Confirm. Range ${s.r<=5?'touch':s.r+' ft'}.`;return ''}

/* ----- starting actions ----- */
function startAttack(who,w){menu=null;act0={type:'attack',who,w,title:`${w.name}: pick a target`,step:'aim',tg:[],col:'#b8423a'};K.deselect();K.panel()}
function startSpell(who,name,slot){const pc=pcOf(who);const s=R.spellBy(name);menu=null;
  const sil=silenced(who);if(sil&&needsV(name)){if(subtleOK(pc)&&usesLeft(pc,/Sorcery Points/i)>0&&confirm(`${nameOf(who)} is ${sil}. Use Subtle Spell (1 Sorcery Point) to cast ${name} without a Verbal component?`)){spendUse(pc,/Sorcery Points/i,1)}
    else{H().toast(`${nameOf(who)} is ${sil}: ${name} needs a Verbal component and can’t be cast.`,true);return}}
  if(!s){act({who,label:`${nameOf(who)} casts ${name}`,anim:[{k:'buff',to:[center(who)],col:'#c0a0ff'}]});return}
  const base=s.l;const L=slot||base;
  if(s.util&&!s.tok&&!s.mark&&!s.zone){castNow(who,s,L,[],null);return}
  const n=s.tg?(s.tg.n+(s.tg.up||0)*(L-base)):0;
  if(s.n==='Polymorph')s.opts=R.BEASTS.map(b=>b.name);
  act0={type:'spell',who,sp:s,slot:L,title:`${s.n}${L>base&&base>0?` (level ${L})`:''}`,step:'aim',tg:[],tgN:s.tg&&!s.area?n:0,multi:!!(s.tg&&!s.area&&(n>1||s.tg.rep)),col:s.col,opt:s.opts?s.opts[0]:null,dtype:s.types?s.types[0]:null};
  if(s.tg&&s.tg.side==='self'&&!s.area){act0.tg=[who];goConfirm();return}
  if(s.zone&&s.zone.t==='aura'&&!s.area){act0.tg=[who];goConfirm();return}
  if(s.weapon){const w=weaponList(who).find(x=>x.held&&!x.unarmed)||weaponList(who)[0];const ws={...w,hit:R.profOf(pc)+R.castMod(pc)+(w.magic||0),dmgBonus:R.castMod(pc)+(w.magic||0),trueStrike:1,name:`${w.name} (True Strike)`};startAttack(who,ws);act0.spell=s;return}
  K.deselect();K.panel()}
function pickSlot(who,name){const pc=pcOf(who),s=R.spellBy(name);const l=s?s.l:((R.spellsOf(pc).find(x=>x.sheet.n===name)||{}).sheet||{}).l||0;if(!l){startSpell(who,name,0);return}
  const tot=R.slotsOf(pc),u=pc.slotUsed||{};const opts=[];for(let i=l;i<=tot.length;i++)if((tot[i-1]||0)-(+u[i]||0)>0)opts.push(i);
  if(!opts.length){H().toast(`No level ${l}+ slots left. Mark one unused on the pips if that’s wrong.`,true);return}
  if(opts.length===1||!s||!s.up&&!(s.tg&&s.tg.up)&&!(s.heal&&s.heal.up)&&!(s.thp&&s.thp.up)){startSpell(who,name,opts[0]);return}
  act0={type:'slot',who,name,opts,step:'confirm',col:s.col};K.panel()}

/* ----- targeting from the map ----- */
function validTarget(id){const a=act0;if(!a||!exists(id))return false;if(whyNot(id))return false;if(id!==a.who&&a.who&&(a.type==='attack'||a.type==='spell'&&a.sp&&a.sp.tg&&!a.sp.area)){if(coverOf(a.who,id)==='total')return false;if(a.type==='spell'&&!sees(a.who,id)&&(+(a.sp.r)||0)>5)return false}if(a.type==='attack'||a.type==='grapple'||a.type==='shove'||a.type==='repulse')return id!==a.who&&(K.isDM()||sideOf(id)!==sideOf(a.who));
  const s=a.sp;if(!s||!s.tg)return false;const side=s.tg.side;if(side==='self')return id===a.who;if(side==='ally'&&sideOf(id)!==sideOf(a.who))return false;
  if(side==='foe'&&id===a.who)return false;return true}
function inRange(a,id){if(a.leapFrom)return id!==a.leapFrom&&!(a.hitIds||[]).includes(id)&&gapFt(a.leapFrom,id)<=30;const d=gapFt(a.who,id);if(a.type==='attack'){if(a.w.ranged||a.w.range&&!a.w.reach)return d<=(a.w.range?a.w.range[1]:600);return true}
  const s=a.sp;if(s){let r=s.r<=5?5:s.r;if(s.atk&&s.r>5&&pcOf(a.who)&&R.has(pcOf(a.who),/^Spell Sniper/i))r*=2;return d<=r}return d<=5}
function whyNot(id){const a=act0;if(!a||!a.who||id===a.who)return '';
  if(a.sp&&a.sp.hear&&!hears(id,a.who))return `${nameOf(id)} can’t hear ${nameOf(a.who)}${silenced(id)||silenced(a.who)?' (Silence)':conds(id).has('deafened')?' (Deafened)':''}: ${a.sp.n} needs the target to hear you.`;
  if(a.sp&&a.sp.n==='Bardic Inspiration'&&!sees(id,a.who)&&!hears(id,a.who))return `${nameOf(id)} can neither see nor hear ${nameOf(a.who)}.`;
  if(a.type==='attack'&&a.w&&deepOn()&&(underwater(a.who)||underwater(id))){const rg=a.w.ranged||(!a.w.reach&&a.w.range)||(a.w.thrown&&gapFt(a.who,id)>5);const nr=a.w.range?a.w.range[0]:0;if(rg&&nr&&gapFt(a.who,id)>nr)return `Underwater, a ranged attack beyond normal range (${nr} ft) misses automatically.`}
  const ch=Object.values(fxAll()).find(f=>(f.kind==='cond'&&f.k==='charmed'||f.kind==='mark'&&f.k==='suggested')&&f.on===a.who&&f.src===id);if(ch&&(a.type==='attack'||a.type==='spell'&&a.sp&&(a.sp.dmg||a.sp.save)&&!(a.sp.tg&&a.sp.tg.side==='ally')))return `${nameOf(a.who)} is Charmed by ${nameOf(id)} and can’t attack or harm it.`;
  return ''}
function clickTarget(id){const a=act0;const wn=whyNot(id);if(wn){H().toast(wn,true);return}if(!validTarget(id)){if(a&&a.who&&exists(id)&&id!==a.who&&coverOf(a.who,id)==='total'){H().toast(`${nameOf(id)} has total cover from ${nameOf(a.who)}.`,true);return}if(a&&a.type==='spell'&&a.who&&exists(id)&&!sees(a.who,id)){H().toast(`${nameOf(a.who)} can’t see ${nameOf(id)}: this spell needs a target you can see.`,true);return}H().toast(a.sp&&a.sp.tg&&a.sp.tg.side==='ally'?'Pick someone on your side.':a.type!=='spell'&&sideOf(id)===sideOf(a.who)?'Weapons are for the other side. Spells can still target anyone.':'Not a valid target.',true);return}
  if(a.type==='spell'){if(!inRange(a,id)){H().toast(`Out of range (${a.sp.r<=5?'touch':(a.sp.atk&&pcOf(a.who)&&R.has(pcOf(a.who),/^Spell Sniper/i)?a.sp.r*2+' ft with Spell Sniper':a.sp.r+' ft')}).`,true);return}
    if(!a.sp.tg.rep&&a.tg.includes(id)){a.tg=a.tg.filter(x=>x!==id)}else if(a.tg.length<a.tgN)a.tg.push(id);else H().toast(`That’s all ${a.tgN}. Remove one or Confirm.`,true);
    if(!a.multi&&a.tg.length)goConfirm();else K.panel();return}
  // attacks, grapples and shoves: walk into reach first if needed
  const reach=a.type==='attack'?(a.w.reach||0):5;const d=gapFt(a.who,id);let path=null;if(a.type==='repulse'&&d>5){H().toast('It has to be within 5 ft.',true);return}
  if(reach&&d>reach){path=approach(a.who,id,reach);if(!path){H().toast(`Too far: ${nameOf(id)} is ${d} ft away${K.inCombat()&&K.curId()===a.who?` and you have ${K.leftFt(a.who)} ft of movement`:''}.`,true);return}}
  if(!reach&&a.w.range&&d>a.w.range[1]){H().toast(`Out of range (${a.w.range[1]} ft).`,true);return}
  a.tg=[id];a.path=path;goConfirm()}
// the cheapest square within reach of the target that you can walk to this turn
function approach(who,tgt,reachFt){const st=posOf(who);if(!st)return null;const big=bigOf(who);const left=K.inCombat()&&K.curId()===who?K.leftFt(who):K.baseSpeed(who);
  if(conds(who).has('grappled')||conds(who).has('restrained')||marks(who).has('speed0'))return null;
  const r=(st.fly?K.reachFly:K.reachFrom)(who,{x:st.x,z:st.z},left,big,isFoe(who));let best=null;
  Object.entries(r.best).forEach(([k,c])=>{const [x,z]=k.split(',').map(Number);if(gapFt(who,tgt,{x,z},null)<=reachFt&&(!best||c<best.c))best={x,z,c,k}});
  if(!best)return null;const pts=K.pathTo(r,best.x,best.z,st);return {x:best.x,z:best.z,cost:best.c,pts,fly:!!st.fly}}
async function placeArea(cell){const a=act0,s=a.sp;if(s.tp){const d=Math.max(Math.abs(cell.x-posOf(a.who).x),Math.abs(cell.z-posOf(a.who).z))*5;if(d>s.tp){H().toast(`Too far (${s.tp} ft).`,true);return}if(s.n==='Misty Step'&&!seesCell(a.who,cell.x,cell.z)){H().toast('Misty Step needs a space you can see.',true);return}
    if(!K.canStand(cell.x,cell.z,bigOf(a.who))||K.occupied(a.who)[K.key(cell.x,cell.z)]){H().toast('Can’t land there.',true);return}a.dest=cell;goConfirm();return}
  if(s.tok){const p=posOf(a.who);if(Math.max(Math.abs(cell.x-p.x),Math.abs(cell.z-p.z))*5>(s.r||30)){H().toast('Out of range.',true);return}a.dest=cell;goConfirm();return}
  const ar=areaAt(cell);if(!ar)return;
  if(a.type==='place'){const z=s.zone;let dc=13;if(z.start||z.end){const v=prompt(`Save DC for ${s.n}?`,'13');if(v===null)return;dc=+v||13}
    const zone={id:'z'+rid(),kind:'zone',n:z.n,spell:s.n,src:null,grp:'g'+rid(),r0:round(),c:0,dc,lvl:s.l||0,shape:{t:'sphere',ox:ar.ox,oz:ar.oz,L:ar.L},dur:z.dur||100,col:s.col,obscure:z.obscure?1:0,silence:z.silence?1:0,start:z.start||null,end:z.end||null};
    act0=null;preview3d();await act({label:`${s.n} appears on the map`,fx:{add:[zone]},anim:[{k:'buff',to:[{x:ar.ox,z:ar.oz}],col:s.col||'#8aa0c0'}]});K.panel();return}
  if(ar.far){H().toast(`Out of range (${s.r} ft).`,true);return}a.area=ar;a.tg=inside(ar).filter(id=>{if(s.tg&&s.tg.side==='ally')return sideOf(id)===sideOf(a.who);return true});
  if(s.tg&&s.tg.n&&a.tg.length>s.tg.n)a.tg=a.tg.slice(0,s.tg.n);goConfirm()}
// the shape of an area for a cursor cell: origin, direction, size in squares
function areaAt(cell){const a=act0,s=a.sp;let ar=s.area;if(a.type==='place'){if(!cell)return null;return {t:'sphere',ox:Math.round(cell.x+.5),oz:Math.round(cell.z+.5),L:ar.s/5,far:false}}if(a.breath&&a.opt==='30-ft line')ar={t:'line',s:30,w:5};const c=center(a.who);if(!c||!cell)return null;const L=ar.s/5;
  if(ar.t==='cone'||ar.t==='line'){const dx=cell.x+.5-c.x,dz=cell.z+.5-c.z;const ang=Math.atan2(dz,dx);const b=bigOf(a.who)/2;return {t:ar.t,ox:c.x+Math.cos(ang)*b,oz:c.z+Math.sin(ang)*b,ang,L,w:(ar.w||5)/5}}
  if(ar.t==='wall'){const dx=cell.x+.5-c.x,dz=cell.z+.5-c.z;const ang=Math.atan2(dz,dx)+Math.PI/2;const far=Math.hypot(dx,dz)*5>s.r;return {t:'wall',ox:cell.x+.5,oz:cell.z+.5,ang,L,face:Math.atan2(dz,dx),far}}
  let ox=cell.x+.5,oz=cell.z+.5;if(ar.t==='sphere'||ar.t==='cyl'){ox=Math.round(ox);oz=Math.round(oz)}
  const far=Math.max(0,Math.hypot(ox-c.x,oz-c.z)*5-bigOf(a.who)*2.5)>s.r+2.5;return {t:ar.t,ox,oz,L,far}}
function cellIn(ar,x,z){const px=x+.5,pz=z+.5,dx=px-ar.ox,dz=pz-ar.oz;
  if(ar.t==='sphere'||ar.t==='cyl'||ar.t==='aura')return Math.hypot(dx,dz)<=ar.L+.01;
  if(ar.t==='cube')return Math.abs(dx)<=ar.L/2+.01&&Math.abs(dz)<=ar.L/2+.01;
  if(ar.t==='cone'){const d=Math.hypot(dx,dz);if(d>ar.L+.3||d<.01)return d<.01;const a=Math.atan2(dz,dx)-ar.ang;const aa=Math.abs(Math.atan2(Math.sin(a),Math.cos(a)));return aa<=Math.atan(.5)+.05}
  if(ar.t==='line'||ar.t==='wall'){const ca=Math.cos(ar.ang),sa=Math.sin(ar.ang);const t=dx*ca+dz*sa,n=-dx*sa+dz*ca;if(ar.t==='line')return t>=-.1&&t<=ar.L&&Math.abs(n)<=ar.w/2+.2;return Math.abs(t)<=ar.L/2&&Math.abs(n)<=.55}
  return false}
function inside(ar){return insideRaw(ar).filter(id=>!ar||ar.t==='wall'||ar.t==='aura'||ar.t==='cyl'||coverFromPt(ar.ox,ar.oz,id)!=='total')}
function insideRaw(ar){return Object.keys(K.minis).concat(Object.entries(fxAll()).filter(([,f])=>f.kind==='tok'&&f.creature).map(([k])=>k)).filter((id,i,arr)=>arr.indexOf(id)===i&&exists(id)).filter(id=>{const p=posOf(id),b=bigOf(id);if(!p)return false;for(let i=0;i<b;i++)for(let j=0;j<b;j++)if(cellIn(ar,p.x+i,p.z+j))return true;return false})}
function inZone(f,id){if(!f.shape)return false;const p=posOf(id),b=bigOf(id);if(!p)return false;const ar=f.follow&&f.src&&center(f.src)?{...f.shape,ox:center(f.src).x,oz:center(f.src).z}:f.shape;for(let i=0;i<b;i++)for(let j=0;j<b;j++)if(cellIn(ar,p.x+i,p.z+j))return true;return false}
function nearWall(f,id){if(!f.shape||f.shape.t!=='wall')return false;const c=center(id);const ar=f.shape;const dx=c.x-ar.ox,dz=c.z-ar.oz;const ca=Math.cos(ar.ang),sa=Math.sin(ar.ang);const t=dx*ca+dz*sa,n=-dx*sa+dz*ca;
  const side=Math.cos(ar.face)*(-sa)+Math.sin(ar.face)*ca>0?1:-1;return Math.abs(t)<=ar.L/2+.5&&n*side>=0&&Math.abs(n)<=2.2}

/* ======================= confirm card ======================= */
function goConfirm(){act0.step='confirm';act0.res=null;K.panel();preview3d()}
function confirmHTML(a){
  if(a.type==='readyset'){const ws=weaponList(a.who);const pc=pcOf(a.who)&&!foeOf(a.who)?pcOf(a.who):null;const sp=pc?R.spellsOf(pc).filter(x=>x.rule&&x.rule.t!=='BA'):monSpells(a.who).filter(x=>x.rule).map(x=>({sheet:{n:x.n,l:x.rule.l},rule:x.rule}));
    return `<b>Ready an action</b><span class="sub">Say what sets it off. When it happens, press “Trigger it” and use your Reaction. A readied spell uses its slot now and needs Concentration until then.</span>
      <input class="tx-wide" id="tx-rtrig" placeholder="When an enemy comes within reach…" value="${esc(a.trig||'')}">
      <select id="tx-rresp">${ws.map(w=>`<option value="w:${esc(w.key)}">Attack: ${esc(w.name)}</option>`).join('')}${sp.map(x=>`<option value="s:${esc(x.sheet.n)}">Cast: ${esc(x.sheet.n)}${x.sheet.l?' (level '+x.sheet.l+' slot now)':''}</option>`).join('')}<option value="move">Move up to my speed</option><option value="other">Something else (I’ll describe it)</option></select>
      <div class="tt-row"><button class="btn sm primary" data-tt="x-readygo">Ready it</button><button class="btn sm" data-tt="x-cancel">Cancel</button></div>`}
  if(a.type==='skillpick'){const tgt=a.target?` on ${esc(a.target.n)}`:'';return `<b>${cap(a.mode)}${tgt}</b><span class="sub">${a.mode==='search'?'Perception finds hidden creatures if you beat their Stealth.':a.mode==='study'?(a.target&&a.target.tok?'Investigation against the caster’s spell DC sees through the illusion.':'The DM tells you what you learn.'):'The DM decides how the creature reacts.'}</span>
      <div class="tx-menu">${SKSETS[a.mode].map(k=>`<button class="tx-chip" data-tt="x-skroll" data-v="${k}">${capW(k)} ${sg(trayInfo(a.who,'skill',k).total)}</button>`).join('')}</div>
      <label class="tt-in">Real d20 <input class="tx-num" id="tx-sk-typed" placeholder="optional"></label><div class="tt-row"><button class="btn sm" data-tt="x-cancel">Cancel</button></div>`}
  if(a.type==='fxpick'){const zs=R.SPELLS.filter(x=>x.zone&&x.area&&(x.area.t==='sphere'||x.area.t==='cube'));const live=Object.entries(fxAll()).filter(([,f])=>f.kind==='zone');
    return `<b>Place an effect</b><span class="sub">Drop a spell effect on the map without a caster (a monster’s spell, a trap, the weather).</span><div class="tx-menu">${zs.map(x=>`<button class="tx-chip" data-tt="x-fxput" data-v="${esc(x.n)}" title="${esc(x.zone.silence?'No sound: no Verbal spells, thunder immunity, Deafened.':x.zone.obscure?'Heavily obscured: blocks sight.':x.note||'')}">${esc(x.n)}</button>`).join('')}</div>
      <b>Light</b><div class="tx-menu">${LIGHTS.map((l,i)=>`<button class="tx-chip" data-tt="x-lput" data-v="${i}" title="${esc(l.info)}">${esc(l.n)}</button>`).join('')}</div>
      ${Object.entries(fxAll()).filter(([,f])=>f.kind==='light'||f.kind==='tok'&&f.shape==='illusion').length?`<b>Lights and illusions</b><div class="tx-menu">${Object.entries(fxAll()).filter(([,f])=>f.kind==='light'||f.kind==='tok'&&f.shape==='illusion').map(([k,f])=>`<button class="tx-chip" data-tt="x-zdel" data-v="${k}" title="Remove it">${esc(f.n)}${f.on?' ('+esc(nameOf(f.on))+')':''} ×</button>`).join('')}</div>`:''}
      ${live.length?`<b>On the map</b><div class="tx-menu">${live.map(([k,f])=>`<button class="tx-chip" data-tt="x-zdel" data-v="${k}" title="Remove it">${esc(f.n)}${f.src?' ('+esc(nameOf(f.src))+')':''} ×</button>`).join('')}</div>`:''}<div class="tt-row"><button class="btn sm" data-tt="x-cancel">Close</button></div>`}
  if(a.type==='slot')return `<b>Cast ${esc(a.name)} at which level?</b><div class="tt-row">${a.opts.map(l=>`<button class="btn sm" data-tt="x-slotpick" data-v="${l}">Level ${l}</button>`).join('')}<button class="btn sm" data-tt="x-cancel">Cancel</button></div>`;
  if(a.type==='attack'){const t=a.tg[0];const pc=pcOf(a.who)&&!foeOf(a.who)?pcOf(a.who):null;const dist=a.path?gapFt(a.who,t,{x:a.path.x,z:a.path.z}):gapFt(a.who,t);
    const ad=advFor(a.who,t,{dist,ranged:!!(a.w.ranged||(!a.w.reach&&a.w.range)||(a.w.thrown&&dist>5)),range:a.w.range,weapon:1,w:a.w});a.adv=a.adv??ad.mode;const ac=acOf(t);
    const ri=riders(a);const cnt=atkCount();
    return `<b>${esc(a.w.name)} → ${esc(nameOf(t))}</b>
      <span>${sg(a.w.hit)} to hit${K.isDM()||!isFoe(t)?` vs AC ${ac}`:''} · ${esc(dmgText(a))}</span>
      ${a.path?`<span class="tx-walk">Walks ${a.path.cost} ft to get in reach first.</span>`:''}
      ${ad.adv.length||ad.dis.length?`<span class="sub">${ad.adv.length?'Advantage: '+esc(ad.adv.join(', ')):''}${ad.adv.length&&ad.dis.length?' · ':''}${ad.dis.length?'Disadvantage: '+esc(ad.dis.join(', ')):''}</span>`:''}
      ${autoCrit(t,dist)?'<span class="sub">A hit from within 5 ft is a critical hit.</span>':''}${marks(t).has('sanctuary')?`<span class="tx-walk" style="background:#fff4c0;color:#6a5a10">Sanctuary: ${esc(nameOf(a.who))} makes a WIS save first (DC ${(Object.values(fxAll()).find(f=>f.on===t&&f.k==='sanctuary')||{}).dc||13}). On a fail, pick another target.</span>`:''}
      ${K.inCombat()&&K.curId()===a.who&&!a.opp&&!a.offhand&&!a.bonus?(a.flurry?`<span class="sub">${a.flurry==='ma'?'Martial Arts strike':'Flurry strike '+((cnt.flurry||0)+1)+' of '+flurryMax(a.who,a.flurry)} (Bonus Action).</span>`:`<span class="sub">Attack ${cnt.n+1} of ${atkMax(a.who)} this turn${cnt.n>=atkMax(a.who)?' (that’s past your attacks: Action Surge?)':''}.</span>`):''}${(()=>{const cv=coverAC(a.who,a.tg[0],{ranged:!!(a.w.ranged||(!a.w.reach&&a.w.range)),from:a.path?{x:a.path.x,z:a.path.z}:null});return cv.why?`<span class="sub">${esc(cv.why)}.</span>`:''})()}${a.opp?`<span class="sub">${a.title&&/Riposte|Sentinel/.test(a.title)?esc(a.title):'Opportunity attack'}: uses your Reaction.</span>`:''}${a.offhand?`<span class="sub">Off-hand attack${a.offhand==='nick'?' (Nick: part of the Attack action)':' (Bonus Action)'}.</span>`:''}
      ${a.w.unarmed&&pc?`<div class="tx-seg">${[['dmg','Damage'],['grapple','Grapple'],['shove','Shove']].map(([k,l])=>`<button class="${(a.umode||'dmg')===k?'on':''}" data-tt="x-umode" data-v="${k}">${l}</button>`).join('')}</div>
        ${(a.umode||'dmg')==='dmg'&&R.has(pc,/Empowered Strikes/i)?`<div class="tx-seg">${['bludgeoning','force'].map(k=>`<button class="${(a.utype||'bludgeoning')===k?'on':''}" data-tt="x-utype" data-v="${k}">${cap(k)}</button>`).join('')}</div>`:''}
        ${a.umode==='shove'?`<div class="tx-seg"><button class="${a.opt!=='prone'?'on':''}" data-tt="x-opt" data-v="push">Push 5 ft</button><button class="${a.opt==='prone'?'on':''}" data-tt="x-opt" data-v="prone">Knock Prone</button></div>`:''}
        ${a.umode&&a.umode!=='dmg'?`<span class="sub">${esc(nameOf(t))} makes a STR or DEX save against DC ${gsDC(pc)} instead of an attack roll.</span>`:''}`:''}
      ${a.umode&&a.umode!=='dmg'?'':`<div class="tx-seg">${[['','Normal'],['adv','Advantage'],['dis','Disadvantage']].map(([k,l])=>`<button class="${(a.adv||'')===k?'on':''}" data-tt="x-adv" data-v="${k}">${l}</button>`).join('')}</div>`}
      ${pc&&a.w.mastery&&(R.has(pc,/Tactical Master/i)||/Tactical Master/i.test(JSON.stringify((pc.dnd||{}).acts||[])))?`<div class="tx-seg" title="Tactical Master: swap this weapon's mastery">${[a.w.mastery,'push','sap','slow'].filter((v,i,ar)=>ar.indexOf(v)===i).map(m=>`<button class="${(a.mswap||a.w.mastery)===m?'on':''}" data-tt="x-mswap" data-v="${m}">${cap(m)}</button>`).join('')}</div>`:''}
      ${ri.length?`<div class="tx-riders">${ri.map(r=>`<label title="${esc(r.d||'')}"><input type="checkbox" data-tt="x-rider" data-v="${r.k}"${a.riders&&a.riders[r.k]?' checked':''}${r.dis?' disabled':''}> ${esc(r.l)}</label>`).join('')}</div>`:''}
      ${a.ridersOpt?'':''}
      <div class="tt-row"><button class="btn primary" data-tt="x-roll">${a.umode&&a.umode!=='dmg'?'Roll their save':'Roll to hit'}</button><input class="tx-mid" id="tx-typed" placeholder="${a.adv?'both d20s: 14, 6':'your d20'}"><button class="btn sm" data-tt="x-cancel">Cancel</button></div>`}
  if(a.type==='repulse')return `<b>Repulsion Shield → ${esc(nameOf(a.tg[0]))}</b><span>Pushes it up to 15 ft straight away. Uses your Reaction and a charge.</span><div class="tt-row"><button class="btn primary" data-tt="x-roll">Push</button><button class="btn sm" data-tt="x-cancel">Cancel</button></div>`;
  if(a.type==='grapple'||a.type==='shove'){const t=a.tg[0];const pc=pcOf(a.who);const dc=8+R.profOf(pc)+R.abMod(pc,'str');
    return `<b>${a.type==='grapple'?'Grapple':'Shove'} ${esc(nameOf(t))}</b><span>${esc(nameOf(t))} makes a STR or DEX save (their choice) against DC ${gsDC(pc)}.</span>${a.path?`<span class="tx-walk">Walks ${a.path.cost} ft first.</span>`:''}
      ${a.type==='shove'?`<div class="tx-seg"><button class="${a.opt!=='prone'?'on':''}" data-tt="x-opt" data-v="push">Push 5 ft</button><button class="${a.opt==='prone'?'on':''}" data-tt="x-opt" data-v="prone">Knock Prone</button></div>`:''}
      <div class="tt-row"><button class="btn primary" data-tt="x-roll">Roll their save</button><input class="tx-num" id="tx-typed" placeholder="total"><button class="btn sm" data-tt="x-cancel">Cancel</button></div>`}
  if(a.type==='spell'){const s=a.sp,pc=pcOf(a.who);const L=a.slot;
    const tgs=a.tg.map(id=>{const c=a.tg.filter(x=>x===id).length;return {id,c}}).filter((v,i,ar)=>ar.findIndex(x=>x.id===v.id)===i);
    const dc=a.fixedDC||a.dcOverride||spellDC(a.who);
    return `<b>${esc(s.n)}${L>s.l&&s.l?` · level ${L}`:''}</b><span>${esc(spellSummary(a))}</span>
      ${s.save?`<span class="sub">${AB[s.save]} save DC ${dc}${s.half?' · half damage on a success':''}${s.saveOnlyFoe?' · willing allies skip the save':''}</span>`:''}${s.atk?`<span class="sub">Spell attack ${sg(spellAtkOf(a.who))}</span>`:''}
      ${s.note?`<span class="sub">${esc(s.note)}</span>`:''}
      ${tgs.length?`<div class="tx-tlist">${tgs.map(t=>`<div><b>${esc(nameOf(t.id))}${t.c>1?` ×${t.c}`:''}</b>${s.save&&!(s.saveOnlyFoe&&sideOf(t.id)===sideOf(a.who))?`<input class="tx-num" data-sv="${esc(t.id)}" placeholder="save">`:''}${s.atk&&!s.auto?`<input class="tx-mid" data-hv="${esc(t.id)}" placeholder="d20${t.c>1?'s':''}">`:''}</div>`).join('')}</div>`
        :s.area?'<span class="sub">Nobody is inside the area.</span>':''}
      ${s.area&&!a.tg.length&&!s.zone?'':''}
      ${spellRiders(a)}
      ${(s.dmg||s.heal||s.thp)?`<div class="tt-row"><label class="tt-in">Damage/healing rolled by hand <input class="tx-num" id="tx-dmgtyped" placeholder="total"></label></div>`:''}
      <span class="sub">Leave the boxes empty to roll here. Type a total to use real dice.</span>
      <div class="tt-row"><button class="btn primary" data-tt="x-castgo">${s.dmg||s.save||s.atk?'Cast and roll':'Cast'}</button><button class="btn sm" data-tt="x-back">Re-aim</button><button class="btn sm" data-tt="x-cancel">Cancel</button></div>`}
  return ''}
function dmgText(a){const w=a.w;let t=`${w.dice||''}${w.dmgBonus?sg(w.dmgBonus):''} ${w.type}`;if(!w.dice)t=`${w.dmgBonus||1} ${w.type}`;return t}
function spellAtkOf(id){const pc=pcOf(id);if(pc)return R.spellAtk(pc);const fs=foeOf(id)&&R.monOf(foeOf(id)).spells;if(fs&&fs.hit!=null&&fs.hit!=='')return +fs.hit;const t=tokOf(id);return t&&t.hit||0}
function spellDC(id){const pc=pcOf(id);const fs=foeOf(id)&&R.monOf(foeOf(id)).spells;let dc=pc?R.spellDC(pc):fs&&fs.dc?+fs.dc:((tokOf(id)||{}).dc||13);if(marks(id).has('innate'))dc+=1;return dc}
function spellSummary(a){const s=a.sp,L=a.slot,pc=pcOf(a.who);const lvl=pc?R.levelOf(pc):11;const parts=[];
  const dl=spellDice(s,L,lvl);if(dl.length)parts.push(dl.map(([d,t])=>`${d} ${t==='choose'?(a.dtype||'chosen type'):t}`).join(' + '));
  if(s.heal)parts.push(`heals ${healDice(s,L)}${s.heal.mod?` + ${R.castMod(pc)}`:''}`);if(s.thp)parts.push(`${s.thp.d}+${s.thp.add+(s.thp.up||0)*(L-s.l)} temp HP`);
  if(s.cond)parts.push(R.COND[s.cond.k].n);if(s.mark)parts.push((R.MARK[s.mark.k]||{}).n||s.mark.k);if(s.zone)parts.push(`leaves ${s.zone.n}`);if(s.tp)parts.push(`teleport ${s.tp} ft`);if(s.tok)parts.push(`creates ${s.tok.n}`);
  if(s.c)parts.push('concentration');if(s.t==='BA')parts.push('bonus action');return parts.join(' · ')}
function spellDice(s,L,lvl){let list=(s.dmg||[]).map(x=>[...x]);if(s.cant)list=list.map(([d,t])=>[R.scaleCantrip(d,lvl),t]);
  if(s.up&&L>s.l){list=list.map(([d,t],i)=>{const u=s.up[i];if(!u)return [d,t];let dd=d;for(let k=0;k<L-s.l;k++)dd=R.addDice(dd,u[0]);return [dd,t]})}return list}
function healDice(s,L){let d=s.heal.d;if(s.heal.up)for(let k=0;k<L-s.l;k++)d=R.addDice(d,s.heal.up);return d}
// what you can add to an attack, read from the sheet
function riders(a){const out=[];const pc=pcOf(a.who)&&!foeOf(a.who)?pcOf(a.who):null;if(!pc)return out;const w=a.w;const once=atkCount().once;const k=R.classOf(pc);
  const masteryOk=['fighter','barbarian','paladin','ranger','rogue'].includes(k)||R.has(pc,/Weapon mastery|masteries/i);
  if(w.mastery&&masteryOk)out.push({k:'mastery',l:R.MASTERY[(a.mswap||w.mastery)].split(':')[0]+' (mastery)',d:R.MASTERY[(a.mswap||w.mastery)],def:1});
  if(R.has(pc,/Great Weapon Fighting/i)&&(w.twoH||w.heavy||w.vers))out.push({k:'gwf',l:'Great Weapon Fighting',d:'1s and 2s on damage dice count as 3.',def:1});
  if(R.has(pc,/Savage Attacker/i))out.push({k:'savage',l:'Savage Attacker',d:'Once per turn: roll the weapon damage twice, keep the higher.',def:!once.savage,dis:!!once.savage});
  if(R.has(pc,/Stunning Strike/i)&&(w.unarmed||w.monk||w.kind))out.push({k:'stun',l:'Stunning Strike (1 Focus)',d:'On a hit: CON save or Stunned until the start of your next turn. On a success: speed halved and the next attack against it has Advantage.',dis:!!once.stun});
  if(a.flurry&&a.flurry!=='ma'&&R.has(pc,/Open Hand/i)&&(a.umode||'dmg')==='dmg'||a.flurry&&a.flurry!=='ma'&&R.has(pc,/Open Hand/i)){out.push({k:'addle',l:'Open Hand: Addle',d:'It can’t make opportunity attacks until its next turn.',grp:'oh'},{k:'ohpush',l:'Open Hand: Push 15 ft',d:'STR save or pushed up to 15 ft.',grp:'oh'},{k:'topple',l:'Open Hand: Topple',d:'DEX save or Prone.',grp:'oh'})}
  if(R.has(pc,/Stunning Strike/i)&&w.unarmed){const fl=usesLeft(pc,/^Focus Points/i);const o=out.find(x=>x.k==='stun');if(o){o.l=`Stunning Strike (1 Focus${fl!=null?', '+fl+' left':''})`;o.dis=o.dis||fl===0}}
  if(R.has(pc,/^Grappler/i)&&w.unarmed&&(a.umode||'dmg')==='dmg')out.push({k:'grab',l:'Punch and Grab (Grappler)',d:'Once per turn: the hit also grapples (STR or DEX save against your grapple DC).',dis:!!once.grab});
  if(R.has(pc,/Psychic Blades/i)&&!w.unarmed){const bi=usesLeft(pc,/^Bardic Inspiration/i);out.push({k:'blades',l:`Psychic Blades (1 Bardic Inspiration${bi!=null?', '+bi+' left':''})`,d:'On a hit: extra psychic damage. Once per round, on your turn.',dis:!!once.blades||bi===0||(K.inCombat()&&K.curId()!==a.who)})}
  if(R.has(pc,/Superiority Dice/i)&&usesLeft(pc,/Superiority Dice/i)!==0){['trip','disarm','goad','maneuver','precision'].forEach(m=>{const L={trip:'Trip Attack',disarm:'Disarming Attack',goad:'Goading Attack',maneuver:'Maneuvering Attack',precision:'Precision Attack'}[m];
    const D={trip:'+1d10 damage; STR save or Prone.',disarm:'+1d10 damage; STR save or drops an item.',goad:'+1d10 damage; WIS save or Disadvantage attacking others.',maneuver:'+1d10 damage; an ally can move half speed without opportunity attacks.',precision:'Add 1d10 to the attack roll.'}[m];
    out.push({k:'bm_'+m,l:L+' (superiority die)',d:D})})}
  if(/wolf.s tooth/i.test(w.name))out.push({k:'wolftooth',l:'Wolf’s Tooth poison (+4d6, DC 17 CON half)',d:'From the item on the site.',def:1});
  if(a.opp&&R.has(pc,/Sentinel/i))out.push({k:'sentinel',l:'Sentinel: speed 0',d:'An opportunity attack hit drops its speed to 0.',def:1});
  if(R.has(pc,/Arcane Firearm/i)&&a.type==='spell')out.push({k:'firearm',l:'Arcane Firearm +1d8',def:1});
  if(!a.riders){a.riders={};out.forEach(r=>{if(r.def&&!r.dis)a.riders[r.k]=true})}
  return out}
function spellRiders(a){const pc=pcOf(a.who);if(!pc)return '';if(a.breath||a.detonate||a.spendRe&&!a.sp.l)return '';const s=a.sp;const out=[];const sp=usesLeft(pc,/Sorcery Points/i);
  if(R.has(pc,/Metamagic/i)&&s.t==='A'&&s.l>=0&&(pc.dnd&&JSON.stringify(pc.dnd.acts||[]).includes('Quickened')))out.push(`<label title="2 Sorcery Points: cast it as a Bonus Action"><input type="checkbox" data-tt="x-rider" data-v="quick"${a.riders&&a.riders.quick?' checked':''}${sp!=null&&sp<2?' disabled':''}> Quickened Spell (2 SP${sp!=null?', '+sp+' left':''})</label>`);
  if(R.has(pc,/Arcane Firearm/i)&&(s.dmg||s.heal))out.push(`<label><input type="checkbox" data-tt="x-rider" data-v="firearm"${a.riders&&a.riders.firearm!==false?' checked':''}> Arcane Firearm +1d8</label>`);
  if(R.has(pc,/Elemental Affinity/i)&&(s.dmg||[]).some(d=>d[1]==='fire'))out.push(`<label><input type="checkbox" checked disabled> Elemental Affinity +${R.abMod(pc,'cha')} fire</label>`);
  if(R.has(pc,/Metamagic/i)&&s.save)out.push(`<label title="Spend 2 sorcery points: one target has Disadvantage on its first save"><input type="checkbox" data-tt="x-rider" data-v="heighten"${a.riders&&a.riders.heighten?' checked':''}> Heightened Spell (2 SP)</label>`);
  if(R.has(pc,/Metamagic/i)&&(s.dmg||[]).length)out.push(`<label title="Spend 1 sorcery point: reroll up to CHA mod damage dice (applied as: reroll the lowest)"><input type="checkbox" data-tt="x-rider" data-v="empower"${a.riders&&a.riders.empower?' checked':''}> Empowered Spell (1 SP)</label>`);
  if(R.has(pc,/Metamagic/i)&&s.area&&s.save)out.push(`<label title="Spend 1 sorcery point: up to CHA mod allies automatically succeed"><input type="checkbox" data-tt="x-rider" data-v="careful"${a.riders&&a.riders.careful?' checked':''}> Careful Spell (1 SP, allies auto-succeed)</label>`);
  if(/Initiate a Circle Spell/i.test(JSON.stringify((pc.dnd||{}).acts||[]))&&s.t==='A'&&s.l>0){const others=party().filter(c=>c.id!==a.who&&/Initiate a Circle Spell/i.test(JSON.stringify((c.dnd||{}).acts||[])));
    if(others.length)out.push(`<label title="Circle Magic (Heroes of Faerûn): a secondary caster joins. Expand adds 10 ft to the area; Distribute shares concentration."><input type="checkbox" data-tt="x-rider" data-v="circle"${a.riders&&a.riders.circle?' checked':''}> Circle Spell with ${esc(others.map(c=>K.nameOf(c.id)).join(', '))} (Expand +10 ft)</label>`)}
  return out.length?`<div class="tx-riders">${out.join('')}</div>`:''}

/* ======================= resolving an attack ======================= */
async function rollAttack(){const a=act0;const t=a.tg[0];const pc=pcOf(a.who)&&!foeOf(a.who)?pcOf(a.who):null;const w=a.w;
  const typed=String((K.el.querySelector('#tx-typed')||{}).value||'').split(/[ ,]+/).map(Number).filter(n=>n>=1&&n<=20);
  // walk first
  if(a.path&&!a.reroll){const m=K.minis[a.who];const last=a.path.pts[a.path.pts.length-2]||a.path.pts[0];const face=Math.atan2(a.path.x-last.x,a.path.z-last.z);if(m)K.animateTo(m,a.path.pts,face,{fly:a.path.fly});K.setLocal(a.who,{x:a.path.x,z:a.path.z,face});
    await K.pMove(a.who,{x:a.path.x,z:a.path.z,face,fly:a.path.fly,cost:a.path.cost});a.path=null}
  const dist=gapFt(a.who,t);const cnt=atkCount();
  if(a.type==='repulse'){const p=pushCells(a.who,t,3);await act({who:a.who,label:`${nameOf(a.who)}’s Repulsion Shield throws ${nameOf(t)} back${p?' 15 ft':''}`,pos:p?[{id:t,...p}]:[],use:['reaction'],anim:[{k:'burst',to:[center(t)],col:'#80a0d0'}]});act0=null;preview3d();K.panel();return}
  const gmode=a.type==='grapple'||a.type==='shove'?a.type:a.w&&a.w.unarmed&&a.umode&&a.umode!=='dmg'?a.umode:null;
  if(gmode){const dc=gsDC(pc);const tt=+((K.el.querySelector('#tx-typed')||{}).value||0);
    const ab=saveBonus(t,'str')>=saveBonus(t,'dex')?'str':'dex';const r=saveRoll(t,ab,dc,tt);const ok=!r.ok;let fx={add:[]},pos=[];
    if(ok&&gmode==='grapple')fx.add.push({id:'g'+rid(),kind:'cond',on:t,k:'grappled',src:a.who,dc,label:`Grappled (DC ${dc})`});
    if(ok&&gmode==='shove'){if(a.opt==='prone')fx.add.push({id:'p'+rid(),kind:'cond',on:t,k:'prone',src:a.who});else{const p=pushCells(a.who,t,1);if(p)pos.push({id:t,...p})}}
    const use=await countStrike(a);if(use===false)return;if(a.extraFx){fx.add.push(...a.extraFx);a.extraFx=null}
    if(ok&&a.flurry&&a.flurry!=='ma'&&a.riders){const ohr=ohRider(a,t,pc);fx.add.push(...ohr.add);pos.push(...ohr.pos)}
    const okA=await act({who:a.who,label:`${nameOf(a.who)} tries to ${gmode} ${nameOf(t)}: ${nameOf(t)} rolls ${r.total} vs DC ${dc}, ${ok?(gmode==='grapple'?'Grappled':a.opt==='prone'?'knocked Prone':'pushed 5 ft'):'resists'}`,fx,pos,use,roll:rollRec(t,r,'save',dc,gmode==='grapple'?'Grapple':'Shove'),anim:[{k:'swing',from:center(a.who),to:[center(t)],col:'#d8a040',hit:ok}]});
    nextStrike(a,okA);return}
  if(marks(t).has('sanctuary')&&!a.sanctOk){const sf=Object.values(fxAll()).find(f=>f.on===t&&f.k==='sanctuary')||{};const sv=saveRoll(a.who,'wis',sf.dc||13);if(!sv.ok){H().toast(`Sanctuary: ${nameOf(a.who)} rolls ${sv.total} and can’t bring themselves to attack ${nameOf(t)}. Pick another target.`,true);act0.step='aim';act0.tg=[];K.panel();return}a.sanctOk=1}
  const mode=a.adv||'';const cvr=coverAC(a.who,t,{ranged:!!(w.ranged||(!w.reach&&w.range)),spell:false,from:a.path&&!a.reroll?{x:a.path.x,z:a.path.z}:null});const ac=acOf(t)+cvr.v;let bonus=w.hit+exPen(a.who);
  if(a.riders&&a.riders.bm_precision){bonus+=K.rollValues([{t:'d10',n:1}])[0].v;spendUse(pc,/Superiority Dice/i,1)}
  if(a.reroll)a.riders={...(a.riders||{}),bm_precision:false};
  const r=d20(mode,typed.length?typed:null);const total=r.kept+bonus;const critMin=pc?R.critRange(pc):20;
  const crit=r.kept>=critMin||(autoCrit(t,dist)&&r.kept!==1&&total>=ac);const nat1=r.kept===1;const hit=!nat1&&(crit||total>=ac);
  // sanctuary
  a.res={kept:r.kept,total,hit,crit:hit&&(crit||autoCrit(t,dist)),vals:r.vals,typed:!!r.typed,mode,ac,dist};
  if(!r.typed){const rr=show(r.vals,bonus,w.name,{kind:'hit',vs:K.isDM()||!isFoe(t)?ac:null,adv:mode,target:nameOf(t),whoId:a.who,who:nameOf(a.who),at:posOf(t)});if(rr){rr.ok=hit;rr.crit=a.res.crit;K.pOp('roll',{roll:rr})}}
  if(hit)a.res.dmg=rollWeaponDamage(a);else if(a.riders&&a.riders.mastery&&w.mastery==='graze'){const m=pc?R.abMod(pc,w.ability||'str'):0;a.res.dmg={parts:[{t:w.type,v:Math.max(0,m)}],dice:[],graze:1}}
  a.step='result';K.panel()}
function rollWeaponDamage(a){const w=a.w,pc=pcOf(a.who)&&!foeOf(a.who)?pcOf(a.who):null,rd=a.riders||{};const crit=a.res.crit;
  let list=[];if(w.dice)list.push([w.dice,w.trueStrike?'radiant':w.unarmed&&a.utype?a.utype:w.type]);
  if(w.trueStrike){const lvl=pc?R.levelOf(pc):11;list.push([R.scaleCantrip('1d6',lvl),'radiant'])}
  if(rd.blades){const e=R.entry(pc,/Psychic Blades/i);const m=e&&(e.fx||[]).map(f=>f.v).join(' ').match(/(\d+d\d+)/);list.push([m?m[1]:'3d6','psychic'])}
  if(rd.wolftooth)list.push(['4d6','poison']);
  ['trip','disarm','goad','maneuver'].forEach(m=>{if(rd['bm_'+m])list.push(['1d10',w.type])});
  if(w.mon&&w.mon.dmg2)list.push([w.mon.dmg2,w.mon.type2||w.type]);
  if(w.dmgExtra)list.push([w.dmgExtra,w.type]);
  if(marks(a.who).has('enlarged'))list.push(['1d4',w.type]);
  const d=rollDamage(list,{crit,gwf:rd.gwf,savage:rd.savage,bonus:w.dmgBonus||0,bonusType:list[0]?list[0][1]:w.type});
  if(!w.dice&&!list.length)d.parts=[{t:w.unarmed&&a.utype?a.utype:w.type,v:Math.max(1,w.dmgBonus||1)}];
  if(marks(a.who).has('reduced')||marks(a.who).has('enfeebled')){const s=K.rollValues([{t:'d'+(marks(a.who).has('enfeebled')?8:4),n:1}])[0].v;d.parts[0].v=Math.max(0,d.parts[0].v-s);d.minus=s}
  return d}
function resultHTML(a){const r=a.res;if(!r)return '';
  if(a.type==='attack'){const t=a.tg[0];const d=r.dmg;const res=d?applyDef(t,d.parts,false):null;
    return `<b>${r.hit?(r.crit?'CRITICAL HIT':'HIT'):'MISS'}</b><span>${r.typed?'d20 '+r.kept:'Rolled '+r.kept}${r.mode?` (${r.mode==='adv'?'advantage':'disadvantage'}: ${r.vals.map(v=>v.v).join(', ')})`:''} ${sg(r.total-r.kept)} = <b>${r.total}</b>${K.isDM()||!isFoe(t)?` vs AC ${r.ac}`:''}</span>
      ${d?`<div class="tx-dmg">${res.lines.map((l,i)=>`<label>${esc(cap(l.t))} <input class="tx-num" data-dp="${i}" value="${l.raw}">${l.why?`<em>${esc(l.why)} → ${l.v}</em>`:''}</label>`).join('')}<span>Total <b>${res.total}</b>${d.graze?' (Graze)':''}${d.minus?` (−${d.minus} weakened)`:''}</span></div>`:''}
      ${r.hit?riderNotes(a):''}
      <div class="tt-row">${!r.hit&&pcOf(a.who)&&R.has(pcOf(a.who),/Heroic Warrior|Heroic Inspiration/i)&&!atkCount().once.heroic&&!a.reroll?'<button class="btn sm" data-tt="x-heroic" title="Heroic Inspiration: reroll the d20">Reroll (Heroic Inspiration)</button>':''}<button class="btn primary" data-tt="x-apply">${r.hit||d?'Apply':'Done'}</button>${r.hit?'<button class="btn sm" data-tt="x-reroll">Reroll damage</button>':''}<button class="btn sm" data-tt="x-cancel">Discard</button></div>`}
  if(a.type==='spell')return spellResultHTML(a);return ''}
function riderNotes(a){const rd=a.riders||{},w=a.w,t=a.tg[0];const L=[];const pc=pcOf(a.who);
  if(rd.mastery&&w.mastery&&w.mastery!=='graze'){const dc=pc?8+R.profOf(pc)+R.abMod(pc,w.ability||'str'):10;L.push(w.mastery==='topple'?`Topple: ${nameOf(t)} makes a CON save DC ${dc} or falls Prone.`:R.MASTERY[w.mastery])}
  if(rd.stun)L.push(`Stunning Strike: CON save DC ${pc?R.spellDC(pc)||pc.dc:15}.`);if(rd.trip||rd.bm_trip)L.push('Trip: STR save DC '+(pc&&pc.dc||16)+' or Prone.');if(rd.bm_goad)L.push('Goading: WIS save or Goaded.');
  if(rd.ohpush)L.push('Push: STR save or pushed 15 ft.');if(rd.topple)L.push('Topple: DEX save or Prone.');if(rd.addle)L.push('Addle: it can’t make opportunity attacks.');
  if(w.mon&&w.mon.rider==='prone')L.push(w.mon.note||'Target falls Prone.');if(w.mon&&w.mon.note&&w.mon.rider!=='prone')L.push(w.mon.note);if(/taskmaster/i.test(w.name))L.push('Taskmaster Whip: Grappled (escape DC 15) and Restrained, 2d6 piercing each turn.');
  if(/debt collector/i.test(w.name)&&a.res.crit)L.push('Debt Collector crit: speed 0 until the end of Gorc’s next turn.');
  return L.length?`<ul class="tx-rn">${L.map(x=>`<li>${esc(x)}</li>`).join('')}<li class="sub">Saves are rolled for the target when you Apply.</li></ul>`:''}
async function applyAttack(){const a=act0,r=a.res,t=a.tg[0],w=a.w,pc=pcOf(a.who)&&!foeOf(a.who)?pcOf(a.who):null,rd=a.riders||{};const cnt=atkCount();
  const hp=[],add=[],del=[],pos=[];let txt=`${nameOf(a.who)} ${r.hit?(r.crit?'crits':'hits'):'misses'} ${nameOf(t)} with ${w.name}`;
  if(r.dmg){const inputs=[...K.el.querySelectorAll('[data-dp]')];inputs.forEach(inp=>{const i=+inp.dataset.dp;if(r.dmg.parts[i])r.dmg.parts[i].v=Math.max(0,+inp.value||0)});
    const res=applyDef(t,r.dmg.parts,false);hp.push({id:t,dmg:res.total});txt+=` for ${res.total} ${res.lines.map(l=>l.t).join('/')}`;
    if(rd.wolftooth&&r.hit){const sv=saveRoll(t,'con',17);if(sv.ok){const pi=r.dmg.parts.findIndex(p=>p.t==='poison');if(pi>=0){const cut=Math.floor(applyDef(t,[r.dmg.parts[pi]]).total/2);hp[0].dmg-=cut;txt+=` (poison halved)`}}}}
  const dcW=pc?8+R.profOf(pc)+R.abMod(pc,w.ability||'str'):10;const fxr=[];let lrUsed=0;const sv=(ab,dc,fail,what)=>{let r=saveRoll(t,ab,dc);if(!r.ok&&!r.auto&&foeOf(t)&&lresLeft(t)-lrUsed>0){lrUsed++;r={...r,ok:true,lres:1};add.push({id:'L'+rid(),kind:'lres',on:t,src:a.who,what:what||w.name,r0:round(),failFx:fail?[{id:'x'+rid(),...fail,on:t,src:a.who,r0:round()}]:[]});fxr.push('Legendary Resistance')}return r};
  if(r.hit){
    if(rd.mastery&&w.mastery){const m=a.mswap||w.mastery;if(m==='topple'){const s=sv('con',dcW,{kind:'cond',k:'prone'},'Topple');if(!s.ok){add.push({id:'p'+rid(),kind:'cond',on:t,k:'prone',src:a.who});fxr.push('Prone')}else fxr.push('stays up')}
      if(m==='push'&&bigOf(t)<=2){const p=pushCells(a.who,t,2);if(p){pos.push({id:t,...p});fxr.push('pushed 10 ft')}}
      if(m==='sap')add.push({id:'m'+rid(),kind:'mark',on:t,k:'sapped',src:a.who,r0:round(),turnOf:a.who});if(m==='slow')add.push({id:'m'+rid(),kind:'mark',on:t,k:'slowed',src:a.who,r0:round(),v:10,turnOf:a.who});
      if(m==='vex')add.push({id:'m'+rid(),kind:'mark',on:t,k:'vexed',src:a.who,r0:round(),turnOf:a.who})}
    if(rd.stun&&pc&&!(await spendUse(pc,/^Focus Points/i,1,'Focus Points')))rd.stun=false;
    if(rd.stun){cnt.once.stun=1;const dc=pc&&pc.dc?+pc.dc:15;const s=sv('con',dc,{kind:'cond',k:'stunned',dur:1,spell:'Stunning Strike'},'Stunning Strike');if(!s.ok){add.push({id:'s'+rid(),kind:'cond',on:t,k:'stunned',src:a.who,r0:round(),dur:1,spell:'Stunning Strike'});fxr.push('Stunned')}else{add.push({id:'m'+rid(),kind:'mark',on:t,k:'advnext',src:a.who,r0:round(),turnOf:a.who});fxr.push('resists the stun (speed halved)')}}
    if(a.flurry&&a.flurry!=='ma'){const ohr=ohRider(a,t,pc);add.push(...ohr.add);pos.push(...ohr.pos);fxr.push(...ohr.txt)}
    if(rd.grab&&pc){cnt.once.grab=1;const gdc=gsDC(pc);const ab=saveBonus(t,'str')>=saveBonus(t,'dex')?'str':'dex';const s=sv(ab,gdc);if(!s.ok&&bigOf(t)<=bigOf(a.who)+1){add.push({id:'g'+rid(),kind:'cond',on:t,k:'grappled',src:a.who,dc:gdc,label:`Grappled (DC ${gdc})`});fxr.push('Grappled')}else fxr.push('slips the grab')}
    if(rd.bm_trip&&bigOf(t)<=2){const s=sv('str',pc&&pc.dc?+pc.dc:16,{kind:'cond',k:'prone'},'Trip Attack');if(!s.ok){add.push({id:'p'+rid(),kind:'cond',on:t,k:'prone',src:a.who});fxr.push('tripped Prone')}}
    if(rd.bm_goad){const s=sv('wis',pc&&pc.dc?+pc.dc:16,{kind:'mark',k:'goaded',turnOf:a.who},'Goading Attack');if(!s.ok){add.push({id:'m'+rid(),kind:'mark',on:t,k:'goaded',src:a.who,r0:round(),turnOf:a.who});fxr.push('Goaded')}}
    if(rd.sentinel)add.push({id:'m'+rid(),kind:'mark',on:t,k:'speed0',src:a.who,r0:round(),turnOf:a.who});
    if(w.mon&&w.mon.rider==='push10'){const p=pushCells(a.who,t,2);if(p){pos.push({id:t,...p});fxr.push('pushed 10 ft')}}
    if(w.mon&&w.mon.rider==='grapple'&&bigOf(t)<=bigOf(a.who)+1){add.push({id:'g'+rid(),kind:'cond',on:t,k:'grappled',src:a.who,dc:w.mon.dc||12,label:`Grappled (DC ${w.mon.dc||12})`});fxr.push('Grappled')}
    if(w.mon&&w.mon.rider==='restrained'){add.push({id:'r'+rid(),kind:'cond',on:t,k:'restrained',src:a.who,dc:w.mon.dc||12});fxr.push('Restrained')}
    if(w.mon&&['paralyzed','frightened','blinded','stunned'].includes(w.mon.rider)){const sv3=w.mon.dc?saveRoll(t,w.mon.rider==='frightened'?'wis':'con',w.mon.dc):{ok:false};if(!sv3.ok&&!defensesC(t).includes(w.mon.rider)){add.push({id:'c'+rid(),kind:'cond',on:t,k:w.mon.rider,src:a.who,r0:round(),dur:1});fxr.push(R.COND[w.mon.rider].n)}}
    if(w.mon&&w.mon.rider==='poisoned'){const sv2=w.mon.dc?saveRoll(t,'con',w.mon.dc):{ok:false};if(!sv2.ok){add.push({id:'p'+rid(),kind:'cond',on:t,k:'poisoned',src:a.who,r0:round(),dur:10});fxr.push('Poisoned')}}
    if(w.mon&&w.mon.rider==='push5'){const p=pushCells(a.who,t,1);if(p){pos.push({id:t,...p});fxr.push('pushed 5 ft')}}
    if(w.mon&&w.mon.rider==='prone'&&bigOf(t)<=1){add.push({id:'p'+rid(),kind:'cond',on:t,k:'prone',src:a.who});fxr.push('knocked Prone')}
    if(/taskmaster/i.test(w.name)){add.push({id:'g'+rid(),kind:'cond',on:t,k:'grappled',src:a.who,dc:15,label:'Grappled (DC 15)'},{id:'r'+rid(),kind:'cond',on:t,k:'restrained',src:a.who},{id:'b'+rid(),kind:'mark',on:t,k:'bleeding',src:a.who});fxr.push('Grappled and Restrained')}
    if(/debt collector/i.test(w.name)&&r.crit)add.push({id:'m'+rid(),kind:'mark',on:t,k:'speed0',src:a.who,r0:round(),turnOf:a.who});
    if(rd.blades){cnt.once.blades=1;spendUse(pc,/^Bardic Inspiration/i,1)}if(rd.savage)cnt.once.savage=1;
    if(['trip','disarm','goad','maneuver'].some(m=>rd['bm_'+m]))spendUse(pc,/Superiority Dice/i,1)}
  // using up what this attack costs
  if(marks(a.who).has('disnext'))fxOn(a.who).filter(([,f])=>f.k==='disnext'||f.k==='sapped').forEach(([k])=>del.push(k));
  if(marks(t).has('advnext'))fxOn(t).filter(([,f])=>f.k==='advnext').forEach(([k])=>del.push(k));
  if(conds(a.who).has('invisible'))fxOn(a.who).filter(([,f])=>f.k==='invisible').forEach(([k])=>del.push(k));
  if(a.trueStrike||a.spell){}
  const use=await countStrike(a);if(use===false)return;
  if(fxr.length)txt+=` (${fxr.join(', ')})`;
  const kind=w.ranged||(!w.reach&&w.range)?(/bow|crossbow/i.test(w.name)?'arrow':'throw'):'swing';
  if(r.hit&&!r.crit&&hp[0]&&hp[0].dmg>0&&foeOf(t)&&w.reach&&R.monOf(foeOf(t)).reacts.some(o=>o.kind==='parry'))add.push({id:'h'+rid(),kind:'hit',parry:1,on:t,src:a.who,dmg:hp[0].dmg,tot:r.total,ac:r.ac,r0:round(),label:w.name});
  if(r.hit&&hp[0]&&hp[0].dmg>0&&pcOf(t)&&!foeOf(t))add.push({id:'h'+rid(),kind:'hit',on:t,src:a.who,dmg:hp[0].dmg,types:r.dmg.parts.map(p=>p.t),r0:round(),label:w.name,melee:!!w.reach});
  if(!r.hit&&w.reach&&pcOf(t)&&!foeOf(t))add.push({id:'h'+rid(),kind:'hit',miss:1,on:t,src:a.who,dmg:0,types:[],r0:round(),label:w.name,melee:1});
  // Sentinel: someone within 5 ft of a sentinel attacks a different target
  if(isFoe(a.who))party().forEach(c=>{if(c.id!==t&&(B().pcs||{})[c.id]&&R.has(c,/^Sentinel/i)&&gapFt(c.id,a.who)<=5&&!incap(c.id))add.push({id:'h'+rid(),kind:'hit',sentinel:c.id,on:c.id,src:a.who,dmg:0,types:[],r0:round(),label:w.name})});
  {const hpc=pcOf(t);if(hpc&&(hpc.entries||[]).some(e=>e.active!==false&&(e.fx||[]).some(x=>x.t==='atkdis'))&&!Object.values(fxAll()).some(f=>f.kind==='seen'&&f.on===t&&f.src===a.who))add.push({id:'s'+rid(),kind:'seen',on:t,src:a.who})}
  {const fo=foeOf(t);if(fo&&R.monOf(fo).regen&&r.hit&&r.dmg&&(r.dmg.parts||[]).some(p=>/acid|fire/.test(p.t)&&p.v>0))add.push({id:'nr'+rid(),kind:'seen',k:'noregen',on:t,src:a.who})}
  if(w.mon&&w.mon.rech&&!a.spentDone){add.push(...spendFx(a.who,w.mon));a.spentDone=1}if(a.extraFx){add.push(...a.extraFx);a.extraFx=null}
  const ok=await act({who:a.who,atk:1,label:txt+(a.haste?' (Haste action)':''),hp,fx:{add:add.concat(concChecks(hp)),del},pos,use,roll:dmgRoll(r,t,w,a),anim:[{k:kind,from:center(a.who),to:[center(t)],col:a.col||'#d8d8d8',hit:r.hit,n:hp[0]?hp[0].dmg:0,crit:r.crit}]});
  nextStrike(a,ok)}
async function countStrike(a){const cnt=atkCount();const pc=pcOf(a.who);if(!K.inCombat())return [];if(a.free)return [];if(hasteMode===a.who&&!a.opp&&!a.offhand&&!a.flurry&&!a.bonus){hasteMode=null;a.extraFx=(a.extraFx||[]).concat([{id:'hu_'+a.who,kind:'mark',k:'hasteused',on:a.who,src:a.who,r0:round(),turnOf:a.who}]);a.haste=1;return []}if(a.opp)return ['reaction'];if(a.offhand==='nick')return [];if(a.offhand==='bonus'||a.bonus){cnt.bonusBy='offhand';return ['bonus']}
  if(a.flurry){if(cnt.flurry===undefined){if(a.flurry!=='ma'&&pc&&!(await spendUse(pc,/^Focus Points/i,1,'Focus Points')))return false;cnt.flurry=1;cnt.bonusBy=a.flurry==='ma'?'martial':'flurry';return ['bonus']}cnt.flurry++;return []}
  cnt.n++;return cnt.n===1?['action']:[]}
function nextStrike(a,ok){const cnt=atkCount();const nextW=a.w,who=a.who,fl=a.flurry,opp=a.opp;act0=null;preview3d();
  if(ok&&K.inCombat()&&!opp&&!a.offhand&&!a.bonus&&!a.haste&&(fl?(cnt.flurry<flurryMax(who,fl)):cnt.n<atkMax(who))){startAttack(who,nextW);act0.flurry=fl;act0.utype=a.utype;act0.title=`${fl==='ma'?'Martial Arts':fl?'Flurry of Blows':nextW.name}: next strike (${fl?cnt.flurry+1:cnt.n+1} of ${fl?flurryMax(who,fl):atkMax(who)}), or Cancel`}
  K.panel()}
// Command and Fear: move the creature for it, then end its turn where the spell says so
async function forcedTurn(p,skip){const id=p.on,src=p.src,rd=round();const done={id:'fd_'+id,kind:'seen',k:'forced',on:id,src:id,r0:rd,ref:p.ref};const who=ownerOf(id);
  if(skip){await act({who,label:`${nameOf(id)}: ${p.w==='Fear'?'Fear':'Command ('+p.w+')'} handled by the DM`,fx:{add:[done]},noundo:true});return}
  const endT=()=>K.isDM()&&K.curId()!==K.myId()?H().rpc('dm_board',{pin:H().pin(),bid:K.BID(),op:'next',a:{}}).then(()=>K.poll(true)):K.pOp('end',{});
  if(p.w==='Drop'||p.w==='Grovel'){const add=[done];if(p.w==='Grovel'&&!conds(id).has('prone'))add.push({id:'p'+rid(),kind:'cond',on:id,k:'prone',src});await act({who,label:p.w==='Drop'?`${nameOf(id)} drops what it’s holding and ends its turn (Command)`:`${nameOf(id)} grovels and ends its turn (Command)`,fx:{add},noundo:true});await endT();return}
  if(p.w!=='Approach'&&!(K.CB().cur||{}).dash)await K.pOp('use',{id,what:'dash',on:true});await K.poll(true);
  const st=posOf(id);const spd=K.leftFt(id);const big=bigOf(id);const RR=st.fly?K.reachFly(id,st,spd,big,isFoe(id)):K.reachFrom(id,st,spd,big,isFoe(id));filterReach(id,RR);
  const g0=gapFt(id,src);let best=null;Object.entries(RR.best).forEach(([k,c])=>{const [x,z]=k.split(',').map(Number);const g=gapFt(id,src,{x,z,fly:st.fly});const sc=p.w==='Approach'?(g<=5?-1000+c/100:g+c/1000):-g+c/1000;if(!best||sc<best.sc)best={x,z,c,g,sc}});
  const moved=best&&(p.w==='Approach'?best.g<g0:best.g>g0);
  if(moved){const c0=center(src);const face=Math.atan2((p.w==='Approach'?1:-1)*(c0.x-(best.x+.5)),(p.w==='Approach'?1:-1)*(c0.z-(best.z+.5)));await K.pMove(id,{x:best.x,z:best.z,face,fly:!!st.fly,cost:best.c})}
  await act({who,label:moved?`${nameOf(id)} ${p.w==='Approach'?'moves toward':'runs from'} ${nameOf(src)} (${best.c} ft, now ${best.g} ft away)${p.w==='Fear'?' (Fear)':' (Command)'}`:`${nameOf(id)} has nowhere to go${p.w==='Fear'?' (Fear)':' (Command)'}`,fx:{add:[done]},noundo:true});
  if(p.w==='Flee'||p.w==='Approach'&&moved&&best.g<=5)await endT();K.panel()}
// Open Hand Technique: one of Addle, Push or Topple on a Flurry hit
function ohRider(a,t,pc){const rd=a.riders||{};const add=[],pos=[],txt=[];const dc=pc?R.spellDC(pc)||monkDC(pc):15;
  if(rd.addle){add.push({id:'m'+rid(),kind:'mark',on:t,k:'disnext',label:'Addled: no opportunity attacks',src:a.who,r0:round(),turnOf:t});txt.push('Addled')}
  if(rd.ohpush){const s=saveRoll(t,'str',dc);if(!s.ok){const p=pushCells(a.who,t,3);if(p){pos.push({id:t,...p});txt.push('pushed 15 ft')}}else txt.push('holds its ground')}
  if(rd.topple){const s=saveRoll(t,'dex',dc);if(!s.ok){add.push({id:'p'+rid(),kind:'cond',on:t,k:'prone',src:a.who});txt.push('Prone')}else txt.push('stays up')}
  return {add,pos,txt}}
const flurryMax=(id,a)=>{if(a==='ma')return 1;const pc=pcOf(id);return pc&&R.levelOf(pc)>=10?3:2};
// push a creature straight away from the attacker, stopping at anything solid
function pushCells(from,t,n){const a=center(from),b=center(t),p=posOf(t);if(!a||!b||!p)return null;let dx=Math.sign(Math.round(b.x-a.x)),dz=Math.sign(Math.round(b.z-a.z));if(!dx&&!dz)dx=1;
  const occ=K.occupied(t);let x=p.x,z=p.z;for(let i=0;i<n;i++){const nx=x+dx,nz=z+dz;let ok=K.canStand(nx,nz,bigOf(t));for(let ii=0;ii<bigOf(t)&&ok;ii++)for(let jj=0;jj<bigOf(t);jj++)if(occ[K.key(nx+ii,nz+jj)])ok=false;if(!ok)break;x=nx;z=nz}
  if(x===p.x&&z===p.z)return null;return {x,z,face:p.face||0,fly:!!p.fly}}

/* ======================= resolving a spell ======================= */
async function castSpell(){const a=act0,s=a.sp,pc=pcOf(a.who);if(a.extraFx)a.extraFx=a.extraFx.filter(x=>x.kind!=='lres');const L=a.slot;const lvl=pc?R.levelOf(pc):11;const dc=a.fixedDC||a.dcOverride||spellDC(a.who);
  const typedDmg=+((K.el.querySelector('#tx-dmgtyped')||{}).value||0);
  const svTyped={},hvTyped={};K.el.querySelectorAll('[data-sv]').forEach(i=>{if(i.value)svTyped[i.dataset.sv]=+i.value});K.el.querySelectorAll('[data-hv]').forEach(i=>{if(i.value)hvTyped[i.dataset.hv]=i.value.split(/[ ,]+/).map(Number).filter(n=>n>0)});
  if(s.opts)a.opt=(K.el.querySelector('#tx-opt')||{}).value||a.opt;if(s.types)a.dtype=(K.el.querySelector('#tx-dtype')||{}).value||a.dtype;
  const rd=a.riders||{};const out={rows:[],dice:[]};
  // damage: one roll for everyone (areas and single targets alike); attack spells roll per ray
  let dl=spellDice(s,L,lvl).map(([d,t])=>[d,t==='choose'?(a.dtype||'fire'):t]);
  if(pc&&R.has(pc,/Elemental Affinity/i)&&dl.some(d=>d[1]==='fire'))a.eaff=R.abMod(pc,'cha');
  if(rd.firearm!==false&&pc&&R.has(pc,/Arcane Firearm/i)&&(dl.length||s.heal))a.firearm=1;
  const rollDmg=(crit)=>{if(typedDmg)return {parts:[{t:dl[0]?dl[0][1]:'force',v:typedDmg}],dice:[],typed:1};let list=dl.slice();if(a.firearm&&!s.heal)list.push(['1d8',list[0]?list[0][1]:'force']);
    const d=rollDamage(list,{crit,explode:s.explode,explodeMax:pc?R.abMod(pc,'cha'):4,bonus:a.eaff||0,bonusType:'fire'});
    if(rd.empower){const low=d.dice.slice().sort((x,y)=>x.v-y.v).slice(0,pc?R.abMod(pc,'cha'):3);low.forEach(x=>{const nv=K.rollValues([{t:x.t,n:1}])[0].v;if(nv>x.v){const p=d.parts.find(p=>p.t===x.dt);if(p)p.v+=nv-x.v;x.v=nv}})}
    return d};
  const shared=(s.dmg&&!s.atk&&!s.per)?rollDmg(false):null;if(shared)out.dice.push(...shared.dice);
  const tgs=a.tg.slice();const careful=rd.careful?Math.max(1,pc?R.abMod(pc,'cha'):1):0;let carefulLeft=careful;let heighten=!!rd.heighten;
  for(const id of tgs){const row={id};const ally=sideOf(id)===sideOf(a.who);
    if(s.atk&&!s.auto){const typed=hvTyped[id]&&hvTyped[id].length?[hvTyped[id].shift()]:null;const ad=advFor(a.who,id,{dist:gapFt(a.who,id),ranged:s.atk==='r',spell:1});const r=d20(ad.mode,typed);const tot=r.kept+spellAtkOf(a.who)+exPen(a.who);const cvr=coverAC(a.who,id,{spell:1,ranged:s.atk==='r'});const ac=acOf(id)+cvr.v;if(cvr.why)row.cover=cvr.why;
      row.hit=r.kept!==1&&(r.kept===20||tot>=ac);row.crit=r.kept===20;row.atk=tot;row.ac=ac;row.kept=r.kept;out.dice.push(...r.vals);
      if(row.hit&&dl.length){row.dmg=rollDmg(row.crit);out.dice.push(...row.dmg.dice);if(s.leap){const v=row.dmg.dice.filter(x=>x.t==='d8').map(x=>x.v);if(new Set(v).size<v.length)row.leap=1}}}
    else if(s.save&&!(s.saveOnlyFoe&&ally)){if(careful&&ally&&carefulLeft>0){row.save={ok:true,total:'auto',careful:1};carefulLeft--}else{
        const cx=s.save==='dex'&&!s.noCover?(a.area?coverDex(a.area,id):(()=>{const c=coverOf(a.who,id);return c==='half'?2:c==='three'?5:0})()):0;magicCtx=!s.notMagic;let r=saveRoll(id,s.save,dc,svTyped[id],cx);magicCtx=false;if(!r.ok&&!r.auto&&foeOf(id)&&lresLeft(id)>0&&(s.l>=1||s.cond||s.mark||s.save!=='dex')){r={...r,ok:true,lres:1};a.extraFx=(a.extraFx||[]).concat([{id:'L'+rid(),kind:'lres',on:id,src:a.who,what:s.n,r0:round(),failFx:[].concat(s.cond&&s.cond.fail?[{kind:'cond',k:s.cond.k,dur:s.cond.dur,rs:s.cond.rs,spell:s.n}]:[],s.mark&&s.mark.fail?[{kind:'mark',k:s.mark.k,dur:s.mark.dur,spell:s.n}]:[]).map(x=>({id:'x'+rid(),...x,on:id,src:a.who,r0:round()}))}]);row.lres=1}if(heighten&&!svTyped[id]&&!r.auto){const r2=saveRoll(id,s.save,dc,null,cx);if(r2.total<r.total)r=r2;heighten=false}row.save=r}
      if(shared){row.dmg={parts:shared.parts.map(p=>({...p,v:row.save.ok?(s.half?Math.floor(p.v/2):0):p.v})),dice:[]};
        // Evasion: DEX save for half → none on a success, half on a fail
        const tp=pcOf(id);if(s.save==='dex'&&s.half&&tp&&R.has(tp,/Evasion/i)&&!incap(id)){row.dmg.parts=shared.parts.map(p=>({...p,v:row.save.ok?0:Math.floor(p.v/2)}));row.evasion=1}
        if(row.lres){const lf=(a.extraFx||[]).find(x=>x.kind==='lres'&&x.on===id&&!x.full);if(lf){lf.full=shared.parts.map(p=>({t:p.t,v:p.v}));lf.got=row.dmg.parts.map(p=>({t:p.t,v:p.v}))}}
        if(s.save==='dex'&&s.half&&!a.area&&(a.tg||[]).length===1&&tp&&R.has(tp,/^Shield Master/i)&&row.save.ok&&!incap(id)){row.dmg.parts=row.dmg.parts.map(p=>({...p,v:0}));row.evasion=1;row.shieldM=1}}}
    else if(s.auto&&s.per&&dl.length){row.dmg=rollDmg(false);out.dice.push(...row.dmg.dice)}
    else if(s.auto&&shared){row.dmg={parts:shared.parts.map(p=>({...p})),dice:[]}}
    else if(shared&&!s.save){row.dmg={parts:shared.parts.map(p=>({...p})),dice:[]}}
    out.rows.push(row)}
  // healing and temp HP: one roll
  if(s.heal){let hv=typedDmg;if(!hv){const r=rollSpec(healDice(s,L));hv=sumVals(r.vals)+r.mod+(s.heal.mod&&pc?R.castMod(pc):0);out.dice.push(...r.vals);if(a.firearm){const f=K.rollValues([{t:'d8',n:1}])[0];hv+=f.v;out.dice.push(f)}}out.heal=hv}
  if(s.thp){let tv=typedDmg;if(!tv){const r=rollSpec(s.thp.d);tv=sumVals(r.vals)+r.mod+(s.thp.add||0)+(s.thp.up||0)*(L-s.l)}out.thp=tv}
  a.res=out;a.step='result';
  // throw the dice everyone can see
  if(out.dice.length){const rr=show(out.dice.slice(0,14),0,s.n,{kind:'check',whoId:a.who,who:nameOf(a.who),at:posOf(a.tg[0]||a.who),col:s.col});if(rr)K.pOp('roll',{roll:rr})}
  K.panel()}
function spellResultHTML(a){const s=a.sp,r=a.res;const rows=r.rows.map(row=>{const id=row.id;let t=`<b>${esc(nameOf(id))}</b>`;
    if(row.atk!=null)t+=` ${row.hit?(row.crit?'CRIT':'hit'):'miss'} (${row.atk}${K.isDM()||!isFoe(id)?' vs AC '+row.ac:''})`;
    if(row.save)t+=` ${row.save.careful?'protected (Careful Spell)':row.save.auto?'fails automatically':`save ${row.save.total}: ${row.lres?'fail, but uses Legendary Resistance: success':row.save.ok?'success':'fail'}`}`;
    if(row.dmg){const res=applyDef(id,row.dmg.parts,true);row.final=res.total;t+=` → <b>${res.total}</b> ${esc(res.lines.map(l=>l.t+(l.why?` (${l.why})`:'')).join(' + '))}${row.evasion?' (Evasion)':''}`}if(row.leap&&(a.leaps||0)<a.slot)t+=' · <b>two dice match: the orb can leap</b>';return `<li>${t}</li>`}).join('');
  return `<b>${esc(s.n)}</b>${r.heal!=null?`<span>Heals <b>${r.heal}</b> each</span>`:''}${r.thp!=null?`<span><b>${r.thp}</b> temp HP</span>`:''}<ul class="tx-res">${rows}</ul>
    <div class="tt-row"><button class="btn primary" data-tt="x-castapply">Apply</button><button class="btn sm" data-tt="x-cancel">Discard</button></div>`}
async function applySpell(){const a=act0,s=a.sp,r=a.res,pc=pcOf(a.who);const L=a.slot;const g='g'+rid();const rd0=round();const hp=[],add=[],del=[],pos=[];const words=[];const dc=a.fixedDC||a.dcOverride||spellDC(a.who);
  // concentration: one spell at a time
  if(s.c){const old=concOf(a.who);if(old){const e=endGroupFx(old[1].grp);del.push(...e.del);add.push(...e.add);words.push(`ends ${old[1].spell}`)}
    add.push({id:'c'+rid(),kind:'conc',on:a.who,spell:s.n,grp:g,src:a.who,r0:rd0,dur:(s.mark&&s.mark.dur)||(s.cond&&s.cond.dur)||(s.zone&&s.zone.dur)||(s.tok&&s.tok.dur)||10})}
  const dur=x=>x&&x.dur;const fxBase={src:a.who,grp:g,spell:s.n,r0:rd0,c:s.c?1:0,dc,lvl:L||0};
  const mkRule=m=>({rs:m.rs||null,rsDmg:m.rsDmg||null,rsBefore:m.rsBefore||null,tick:m.tick||null});
  r.rows.forEach(row=>{const id=row.id;const failed=row.save?!row.save.ok:true;const hitOk=row.atk!=null?row.hit:true;
    if(row.dmg){const res=applyDef(id,row.dmg.parts,true);if(res.total>0){const prev=hp.find(h=>h.id===id);if(prev)prev.dmg+=res.total;else hp.push({id,dmg:res.total})}}
    if(s.cond&&(s.cond.fail?failed&&hitOk:true)){if(!(R.monOf(foeOf(id)||{}).cimm||[]).includes(s.cond.k))add.push({...fxBase,id:'f'+rid(),kind:'cond',on:id,k:s.cond.k,dur:s.cond.dur,rule:mkRule(s.cond)})}
    if(s.mark&&((s.mark.fail&&failed&&hitOk)||(s.mark.hit&&row.hit)||(!s.mark.fail&&!s.mark.hit))){let k=s.mark.k;if(s.n==='Enlarge/Reduce'&&a.opt==='Reduce')k='reduced';
      const m={...fxBase,id:'f'+rid(),kind:'mark',on:id,k,dur:s.mark.dur,rule:mkRule(s.mark),v:s.mark.v};if(s.endMark){m.endMark=s.endMark;m.k0=k}if(k==='heroism'&&pc)m.thpv=Math.max(1,R.castMod(pc));if(k==='dragonbreath'){m.dt=a.dtype||'fire';m.dmgDice=R.addDice('3d6',L>2?(L-2)+'d6':'0d6').replace(/\+0d6$/,'')}if(k==='commanded')m.label=`Commanded: ${a.opt}`;if(k==='altered'&&a.opt)m.label=`Alter Self: ${a.opt}`;
      if(s.mark.dur<=1){m.turnOf=a.who}add.push(m);if(k==='commanded'&&a.opt==='Grovel'&&failed)add.push({...fxBase,id:'f'+rid(),kind:'cond',on:id,k:'prone'})}
    if(s.n==='Polymorph'&&(failed||(s.saveOnlyFoe&&sideOf(id)===sideOf(a.who)))){const bst=R.BEASTS.find(x=>x.name===a.opt)||R.BEASTS[0];hp.push({id,thp:bst.hp});add.forEach(f=>{if(f.on===id&&f.k==='polymorphed')f.label='Polymorphed: '+bst.name})}
    if(s.markOk&&row.save&&row.save.ok)add.push({...fxBase,id:'f'+rid(),kind:'mark',on:id,k:s.markOk.k,dur:s.markOk.dur,turnOf:a.who});
    if(s.heal&&r.heal!=null&&!marks(id).has('noheal'))hp.push({id,heal:r.heal});
    if(s.thp&&r.thp!=null)hp.push({id,thp:r.thp});
    if(s.revive)hp.push({id,set:1});if(s.stabilize)add.push({...fxBase,id:'f'+rid(),kind:'mark',on:id,k:'stable',label:'Stable',dur:600});
    if(s.dispel){const grps={};Object.entries(fxAll()).forEach(([k,f])=>{if(f.spell&&f.grp&&(f.on===id||(f.kind==='zone'&&inZone(f,id))))(grps[f.grp]=grps[f.grp]||{lvl:f.lvl||(R.spellBy(f.spell)||{}).l||1,spell:f.spell})});
      Object.entries(grps).forEach(([g,info])=>{let ok=info.lvl<=L;let why='';if(!ok){const v=K.rollValues([{t:'d20',n:1}])[0].v+(pc?R.castMod(pc):0);ok=v>=10+info.lvl;why=` (check ${v} vs DC ${10+info.lvl})`}
        if(ok){grpIds(g).forEach(k=>del.push(k));Object.entries(fxAll()).filter(([,f])=>f.kind==='conc'&&f.grp===g).forEach(([k])=>del.push(k));words.push(`ends ${info.spell}${why}`)}else words.push(`${info.spell} holds${why}`)})}
    if(s.drain&&row.dmg){const res=applyDef(id,row.dmg.parts,true);hp.push({id:a.who,heal:Math.floor(res.total*s.drain)})}});
  if(s.selfMark)add.push({...fxBase,id:'f'+rid(),kind:'mark',on:a.who,k:s.selfMark.k,dur:s.selfMark.dur});
  if(s.zone){const sh=a.area?{t:a.area.t,ox:a.area.ox,oz:a.area.oz,ang:a.area.ang,L:a.area.L*(a.riders&&a.riders.circle?1+2/a.area.L:1),face:a.area.face,w:a.area.w}:{t:'aura',ox:center(a.who).x,oz:center(a.who).z,L:s.zone.s/5};
    add.push({...fxBase,id:'z'+rid(),kind:'zone',n:s.zone.n,shape:sh,dur:s.zone.dur,col:s.col,obscure:s.zone.obscure?1:0,silence:s.zone.silence?1:0,start:s.zone.start||null,end:s.zone.end||null,follow:s.zone.follow?1:0})}
  if(s.tok&&a.dest){const t=s.tok;const tk={...fxBase,id:(pcOf(a.who)&&!foeOf(a.who)?a.who:K.isDM()?'dm':a.who)+':'+t.shape+rid().slice(0,4),kind:'tok',n:t.n,shape:t.shape,x:a.dest.x,z:a.dest.z,owner:a.who,dur:t.dur,creature:t.creature?1:0,col:s.col};
    if(t.shape==='dragon'){const ds=R.dragonSpirit(L,pc);delete ds.kind;delete ds.name;Object.assign(tk,ds,{big:2,n:'Draconic Spirit',side:sideOf(a.who)});tk.max=tk.hp}
    if(t.shape==='cannon'){Object.assign(tk,{hp:5*R.levelOf(pc),max:5*R.levelOf(pc),ac:18,speed:15,side:'party',atks:[{n:'Force Ballista',hit:R.spellAtk(pc),dmg:'3d8',type:'force',range:[120,120],rider:'push5'},{n:'Flamethrower',save:'dex',dc:R.spellDC(pc),dmg:'3d8',type:'fire',area:{t:'cone',s:15}}]});
      const ent=R.entry(pc,/Eldritch Cannon/i);const m=ent&&JSON.stringify(ent.fx||[]).match(/AC (\d+), (\d+) HP/);if(m){tk.ac=+m[1];tk.hp=tk.max=+m[2]}}
    add.push(tk)}
  if(s.tp&&a.dest){const tk=tokOf(a.who);if(tk)add.push({...tk,id:a.who,x:a.dest.x,z:a.dest.z});else pos.push({id:a.who,x:a.dest.x,z:a.dest.z,face:(posOf(a.who)||{}).face||0})}
  if(s.n==='Fly')add.filter(f=>f.k==='flying').forEach(f=>f.v=60);
  r.rows.forEach(x=>{const fo=foeOf(x.id);if(fo&&R.monOf(fo).regen&&x.dmg&&(x.dmg.parts||[]).some(p=>/acid|fire/.test(p.t)&&p.v>0))add.push({id:'nr'+rid(),kind:'seen',k:'noregen',on:x.id,src:a.who})});
  const lab=`${nameOf(a.who)} casts ${s.n}${L>s.l&&s.l?` (level ${L})`:''}${r.rows.length?` on ${[...new Set(r.rows.map(x=>nameOf(x.id)))].join(', ')}`:''}${hp.some(h=>h.dmg)?': '+hp.filter(h=>h.dmg).map(h=>`${nameOf(h.id)} ${h.dmg}`).join(', '):''}${r.heal!=null?`: heals ${r.heal}`:''}${words.length?' · '+words.join(', '):''}`;
  // dying creatures disintegrate
  const anim=[{k:s.anim||'bolt',from:center(a.who),to:r.rows.map(x=>center(x.id)).filter(Boolean),col:s.col,area:a.area||null,hits:r.rows.map(x=>x.atk==null?true:x.hit)}];
  hp.filter(h=>h.dmg).forEach(h=>anim.push({k:'hurt',to:[center(h.id)],n:h.dmg,delay:.7}));hp.filter(h=>h.heal).forEach(h=>anim.push({k:'healn',to:[center(h.id)],n:h.heal,delay:.6}));
  if(s.dust)hp.forEach(h=>{const x=hpOf(h.id);if(x&&h.dmg>=x.hp+x.thp)anim.push({k:'dust',to:[center(h.id)],delay:.9})});
  if(conds(a.who).has('invisible')&&(s.dmg||s.save||s.atk))fxOn(a.who).filter(([,f])=>f.k==='invisible').forEach(([k])=>del.push(k));
  if(a.spendRe&&pc&&!(await spendUse(pc,a.spendRe,1)))return;
  if(rd0q(a,pc)===false)return;
  const use=K.inCombat()&&!a.free?[a.readied?'reaction':a.quick?'bonus':s.t==='BA'?'bonus':s.t==='R'?'reaction':'action']:[];
  const slot=s.l>0&&pc&&!a.readied?{lvl:L,d:1}:undefined;
  await act({who:a.who,cast:1,castV:needsV(s.n),label:lab,hp,fx:{add:add.concat(concChecks(hp.filter(h=>h.id!==a.who||!s.c))).concat(a.extraFx||[]),del},pos,use:a.free?[]:use,slot:a.free?undefined:slot,anim});
  const lp=r.rows.find(x=>x.leap);if(lp&&s.leap&&(a.leaps||0)<a.slot){const hitIds=(a.hitIds||[]).concat(r.rows.map(x=>x.id));act0={type:'spell',who:a.who,sp:s,slot:a.slot,title:`${s.n} leaps: pick a creature within 30 ft of ${nameOf(lp.id)}`,step:'aim',tg:[],tgN:1,col:s.col,dtype:a.dtype,free:1,leapFrom:lp.id,hitIds,leaps:(a.leaps||0)+1};K.panel();return}
  if(a.detonate)await act({who:a.who,fx:{del:[a.detonate]},noundo:true,label:'The cannon is gone'});
  act0=null;preview3d();K.panel()}
// pay for Metamagic before the spell lands
function rd0q(a,pc){const rd=a.riders||{};let cost=(rd.heighten?2:0)+(rd.empower?1:0)+(rd.careful?1:0)+(rd.quick?2:0);if(!cost||!pc)return true;const left=usesLeft(pc,/Sorcery Points/i);if(left!=null&&left<cost){H().toast(`Metamagic needs ${cost} Sorcery Points; ${left} left.`,true);return false}spendUse(pc,/Sorcery Points/i,cost);if(rd.quick)a.quick=1;return true}
async function castNow(who,s,L,tg){const pc=pcOf(who);await act({who,label:`${nameOf(who)} casts ${s.n}`,slot:s.l>0&&pc?{lvl:L,d:1}:undefined,use:K.inCombat()?[s.t==='BA'?'bonus':'action']:[],anim:[{k:'buff',to:[center(who)],col:s.col||'#c0a0ff'}]})}

/* ======================= quick actions (More menu) ======================= */
// Step of the Wind's Dash: the server's own Dash (doubles movement), even after the Action was used
async function windDash(who){try{if(K.isDM())await H().rpc('dm_board',{pin:H().pin(),bid:K.BID(),op:'use',a:{id:who,what:'dash',on:true}});else await H().rpc('p_board',{bid:K.BID(),actor:K.myId(),op:'use',a:{what:'dash',on:true}})}catch(e){}await K.poll(true)}
async function more(k,who){const pc=pcOf(who);const rd=round();const mk=(kk,o={})=>({id:'m'+rid(),kind:'mark',on:who,k:kk,src:who,r0:rd,...o});const C=K.inCombat();
  const useE=(re)=>{const e=R.entry(pc,re);return e};
  if(k.startsWith('item:')){const e=(pc.entries||[]).find(x=>x.id===k.slice(5));if(!e)return;const txt=(e.desc||'')+' '+((e.fx||[]).map(f=>f.n).join(' '));const re=new RegExp('^'+e.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));if(!(await spendUse(pc,re,1)))return;
    const hm=txt.match(/heal\s*(\d+d\d+(?:\s*\+\s*\d+)?)/i),tm=txt.match(/(\d+d\d+(?:\s*\+\s*\d+)?)\s*temp/i);const hp=[];let lab=`${nameOf(who)} uses ${e.name}`;
    if(hm){const p=R.parseDice(hm[1]);const v=K.rollValues(p.dice.map(d=>({t:d.t,n:d.n}))).reduce((a2,x)=>a2+x.v,0)+p.mod;hp.push({id:who,heal:v});lab+=`: heals ${v}`}
    const lm=txt.match(/(\d+)-ft light/i);if(lm)return act({who,label:`${nameOf(who)} uses ${e.name}: light ${lm[1]} ft around them`,fx:{add:[{id:'L'+rid(),kind:'light',on:who,b:+lm[1],d:+lm[1],n:e.name,col:'#ffb050',r0:round(),dur:600}]},use:C?['action']:[]});
    if(tm){const p=R.parseDice(tm[1]);const v=K.rollValues(p.dice.map(d=>({t:d.t,n:d.n}))).reduce((a2,x)=>a2+x.v,0)+p.mod;const who2=/everyone/i.test(txt)?Object.keys(B().pcs||{}).filter(id=>gapFt(id,who)<=30):[who];who2.forEach(id=>hp.push({id,thp:v}));lab+=`: ${v} temp HP${who2.length>1?' each':''}`}
    return act({who,label:lab,hp,use:C?['action']:[],anim:[{k:hm?'healn':'buff',to:[center(who)],n:hp[0]?hp[0].heal:0,col:'#7aff9a'}]})}
  switch(k){
    case 'countercharm':return act({who,label:`${nameOf(who)} performs Countercharm: allies within 30 ft have Advantage on saves against Charmed and Frightened until the end of their next turn`,fx:{add:[mk('countercharm',{label:'Countercharm',turnOf:who})]},use:C?['action']:[]});
    case 'hotpants':{act0={type:'spell',who,sp:{n:'Hotpants of Distraction',l:0,r:60,save:'wis',tg:{n:1,side:'foe'},mark:{k:'goaded',dur:1,fail:1},anim:'mock',col:'#ff5a9a',t:'BA'},fixedDC:13,slot:0,title:'Hotpants: pick a creature that can see him',step:'aim',tg:[],tgN:1,col:'#ff5a9a',quick:1};K.panel();return}
    case 'rune':{if(usesLeft(pc,/Anchoring Rune/i)===0){H().toast('The rune is used up until a long rest.',true);return}act0={type:'spell',who,sp:{n:'Anchoring Rune',l:0,r:5,area:{t:'sphere',s:15},zone:{n:'Anchoring Rune',dur:10,start:{save:'wis',note:'Constructs and undead only: speed halved on a failed save.'}},anim:'buff',col:'#c8a060',util:1,t:'A'},fixedDC:16,spendRe:/Anchoring Rune/i,slot:0,title:'Anchoring Rune: pick the square',step:'aim',tg:[],col:'#c8a060'};K.panel();return}
    case 'ready':act0={type:'readyset',who,step:'confirm',col:'#5a7aa8'};K.panel();return;
    case 'search':act0={type:'skillpick',mode:'search',who,step:'confirm',col:'#4a8a6a'};K.panel();return;
    case 'influence':act0={type:'skillpick',mode:'influence',who,step:'confirm',col:'#a86a4a'};K.panel();return;
    case 'study':act0={type:'study',who,step:'aim',title:'Study: click an illusion, a creature or a spot (or right-click for nothing in particular)',tg:[],col:'#6a5aa8'};K.panel();return;
    case 'utilize':{const what=prompt('What does '+nameOf(who)+' use? (open a door, pull a lever, light a torch…)','');if(what===null)return;return act({who,label:`${nameOf(who)} uses an object${what?': '+what:''}`,use:C?['action']:[]})}
    case 'hide':{const en=Object.keys(K.minis).filter(x=>exists(x)&&sideOf(x)!==sideOf(who)&&!incap(x)&&!tokOf(x));const spot=en.filter(x=>sees(x,who)&&!['three','total'].includes(coverOf(x,who)));
      if(spot.length){H().toast(`Can’t hide: ${spot.map(nameOf).join(', ')} can see ${nameOf(who)}. You need to be heavily obscured or behind three-quarters cover, out of every enemy’s sight.`,true);return}
      const dex=pc?R.abMod(pc,'dex'):Math.floor(((R.monOf(foeOf(who)||{}).scores||{}).dex||10)/2)-5;const prof=pc&&pc.dnd&&pc.dnd.skills&&pc.dnd.skills.stealth?R.profOf(pc)*(+pc.dnd.skills.stealth):0;const bon=dex+prof+exPen(who)+(passWT(who)?10:0);
      const typed=prompt(`${nameOf(who)} hides: Stealth +${bon} against DC 15. Type a real d20 roll, or leave it empty to roll here.`,'');if(typed===null)return;const r=typed.trim()?{kept:+typed}:d20('');const tot=r.kept+bon;
      if(tot<15)return act({who,label:`${nameOf(who)} tries to hide: Stealth ${tot} (DC 15), not hidden`,use:C?['action']:[]});
      {const pv=en.map(x=>{const ob=obsFor(x,who);return {x,v:passivePer(x)-(ob?5:0),ob}}).filter(o=>o.v>=tot).sort((p,q)=>q.v-p.v);
        if(pv.length)return act({who,label:`${nameOf(who)} tries to hide (Stealth ${tot}), but ${nameOf(pv[0].x)} notices (passive Perception ${pv[0].v}${pv[0].ob?', −5 for '+pv[0].ob:''})`,use:C?['action']:[]})}
      return act({who,label:`${nameOf(who)} hides (Stealth ${tot})`,fx:{add:[{id:'h'+rid(),kind:'cond',on:who,k:'invisible',src:'hide',hide:1,dc:tot,r0:round()}]},use:C?['action']:[],anim:[{k:'buff',to:[center(who)],col:'#555c70'}]})}
    case 'dodge':return act({who,label:`${nameOf(who)} takes the Dodge action`,fx:{add:[mk('dodging',{turnOf:who})]},use:C?['action']:[],anim:[{k:'buff',to:[center(who)],col:'#3aa5a0'}]});
    case 'disengage':return act({who,label:`${nameOf(who)} Disengages`,fx:{add:[mk('disengaged',{label:'Disengaged',turnOf:who})]},use:C?['action']:[]});
    case 'help':return act({who,label:`${nameOf(who)} takes the Help action`,use:C?['action']:[]});
    case 'stand':{const f=fxOn(who).find(([,x])=>x.k==='prone');if(!f)return;const half=Math.floor(K.baseSpeed(who)/2);
      if(C&&K.curId()===who&&K.leftFt(who)<half){H().toast(`Standing takes ${half} ft of movement; you have ${K.leftFt(who)}.`,true);return}
      if(C&&K.curId()===who){const p=posOf(who);await K.pMove(who,{x:p.x,z:p.z,face:p.face||0,cost:half})}return act({who,label:`${nameOf(who)} stands up (${half} ft)`,fx:{del:[f[0]]}})}
    case 'escape':{const g=fxOn(who).find(([,x])=>x.k==='grappled');if(!g)return;const dc=g[1].dc||10;const ab=pc?Math.max(R.abMod(pc,'str'),R.abMod(pc,'dex'))+R.profOf(pc):saveBonus(who,'str');
      const r=d20('');const tot=r.kept+ab;const ok=tot>=dc;const del=ok?fxOn(who).filter(([,x])=>(x.k==='grappled'||x.k==='restrained'||x.k==='bleeding')&&x.src===g[1].src).map(([k])=>k):[];
      return act({who,label:`${nameOf(who)} tries to escape: ${tot} vs DC ${dc}, ${ok?'free':'still held'}`,fx:{del},use:C?['action']:[]})}
    case 'opp':{const ws=weaponList(who).filter(w=>w.reach);if(!ws.length)return;startAttack(who,ws[0]);act0.opp=1;act0.title='Opportunity attack: pick the target';return}
    case 'secondwind':{if(!(await spendUse(pc,/^Second Wind/i,1)))return;atkCount().bonusBy='secondwind';const lv=R.levelOf(pc);const shift=R.has(pc,/Tactical Shift/i)||/Tactical Shift/i.test(JSON.stringify((pc.dnd||{}).acts||[]));const v=K.rollValues([{t:'d10',n:1}])[0].v+lv;return act({who,label:`${nameOf(who)} uses Second Wind and heals ${v}${shift?' (Tactical Shift: half speed without opportunity attacks)':''}`,hp:[{id:who,heal:v}],fx:{add:shift?[mk('disengaged',{label:'Tactical Shift',turnOf:who})]:[]},use:C?['bonus']:[],anim:[{k:'healn',to:[center(who)],n:v}]})}
    case 'surge':{if(!(await spendUse(pc,/^Action Surge/i,1)))return;atkCount().n=0;return act({who,label:`${nameOf(who)} uses Action Surge`,anim:[{k:'buff',to:[center(who)],col:'#ffd040'}]}).then(()=>K.pOp('use',{id:who,what:'action',on:false}))}
    case 'adrenaline':{if(!(await spendUse(pc,/^Adrenaline Rush/i,1)))return;atkCount().bonusBy='adrenaline';const pb=R.profOf(pc);return act({who,label:`${nameOf(who)} uses Adrenaline Rush (Dash, ${pb} temp HP)`,hp:[{id:who,thp:pb}]}).then(()=>K.pOp('use',{id:who,what:'dash',on:true}))}
    case 'patient':atkCount().bonusBy='patient';return act({who,label:`${nameOf(who)}: Patient Defense (Disengage)`,fx:{add:[mk('disengaged',{label:'Disengaged',turnOf:who})]},use:C?['bonus']:[]});
    case 'patientf':{if(!(await spendUse(pc,/^Focus Points/i,1,'Focus Points')))return;atkCount().bonusBy='patient';const heighten=(pc.entries||[]).some(e=>/Patient Defense \(Heightened\)/i.test(e.name))||/Patient Defense \(Heightened\)/i.test(JSON.stringify((pc.dnd||{}).acts||[]));const die=maDie(pc);
      const v=heighten?K.rollValues([{t:die,n:2}]).reduce((a,x)=>a+x.v,0):0;return act({who,label:`${nameOf(who)}: Patient Defense with Focus (Disengage and Dodge${v?`, ${v} temp HP`:''})`,hp:v?[{id:who,thp:v}]:[],fx:{add:[mk('dodging',{turnOf:who}),mk('disengaged',{label:'Disengaged',turnOf:who})]},use:C?['bonus']:[],anim:[{k:'buff',to:[center(who)],col:'#3aa5a0'}]})}
    case 'wind':atkCount().bonusBy='wind';return act({who,label:`${nameOf(who)}: Step of the Wind (Dash)`,use:C?['bonus']:[]}).then(()=>windDash(who));
    case 'windf':{if(!(await spendUse(pc,/^Focus Points/i,1,'Focus Points')))return;atkCount().bonusBy='wind';return act({who,label:`${nameOf(who)}: Step of the Wind with Focus (Dash, Disengage, double jump)`,fx:{add:[mk('disengaged',{label:'Disengaged',turnOf:who})]},use:C?['bonus']:[]}).then(()=>windDash(who))}
    case 'fleet':{atkCount().once.fleet=1;const f=confirm('Step of the Wind (Fleet Step). Spend 1 Focus to Disengage too? OK = with Focus, Cancel = Dash only');if(f&&!(await spendUse(pc,/^Focus Points/i,1,'Focus Points')))return;
      return act({who,label:`${nameOf(who)}: Fleet Step into Step of the Wind (Dash${f?', Disengage':''})`,fx:{add:f?[mk('disengaged',{label:'Disengaged',turnOf:who})]:[]}}).then(()=>windDash(who))}
    case 'uncanny':{const die=maDie(pc);const v=K.rollValues([{t:die,n:1}])[0].v+R.levelOf(pc);const fe=useEntry(pc,/^Focus Points/i);if(fe)await setUse(pc,/^Focus Points/i,+fe.uses);await spendUse(pc,/Uncanny Metabolism/i,1);
      return act({who,label:`${nameOf(who)}: Uncanny Metabolism (all Focus back, heals ${v})`,hp:[{id:who,heal:v}],anim:[{k:'healn',to:[center(who)],n:v}]})}
    case 'wholeness':{if(!(await spendUse(pc,/Wholeness of Body/i,1)))return;atkCount().bonusBy='wholeness';const die=maDie(pc);const v=K.rollValues([{t:die,n:1}])[0].v+R.abMod(pc,'wis');return act({who,label:`${nameOf(who)}: Wholeness of Body heals ${v}`,hp:[{id:who,heal:v}],use:C?['bonus']:[],anim:[{k:'healn',to:[center(who)],n:v}]})}
    case 'inspire':{if(usesLeft(pc,/^Bardic Inspiration/i)===0){H().toast('No Bardic Inspiration left.',true);return}atkCount().bonusBy='inspire';act0={spendRe:/^Bardic Inspiration/i,type:'spell',who,sp:{n:'Bardic Inspiration',l:0,r:60,t:'BA',tg:{n:1,side:'ally'},mark:{k:'inspired',dur:600},anim:'buff',col:'#f0a0d0'},slot:0,title:'Bardic Inspiration: pick an ally',step:'aim',tg:[],tgN:1,col:'#f0a0d0'};K.panel();return}
    case 'innate':if(!(await spendUse(pc,/^Innate Sorcery/i,1)))return;atkCount().bonusBy='innate';return act({who,label:`${nameOf(who)} uses Innate Sorcery`,fx:{add:[mk('innate',{label:'Innate Sorcery',dur:10})]},use:C?['bonus']:[],anim:[{k:'buff',to:[center(who)],col:'#d07aff'}]});
    case 'dflight':if(!(await spendUse(pc,/^Draconic Flight/i,1)))return;atkCount().bonusBy='dflight';return act({who,label:`${nameOf(who)} spreads spectral wings`,fx:{add:[mk('flying',{dur:100})]},use:C?['bonus']:[],anim:[{k:'buff',to:[center(who)],col:'#ffb04a'}]});
    case 'breath':{if(usesLeft(pc,/^Breath Weapon/i)===0){H().toast('Breath Weapon: no uses left.',true);return}const lvl=R.levelOf(pc);const d=lvl>=17?'4d10':lvl>=11?'3d10':lvl>=5?'2d10':'1d10';const typ=/fire/i.test(JSON.stringify(pc.entries))?'fire':'fire';
      act0={type:'spell',who,sp:{n:'Breath Weapon',l:0,r:0,area:{t:'cone',s:15},save:'dex',half:true,dmg:[[d,typ]],anim:'cone',col:'#ff7a2a',opts:['15-ft cone','30-ft line']},opt:'15-ft cone',slot:0,title:'Breath Weapon: aim it',step:'aim',tg:[],col:'#ff7a2a',breath:1,spendRe:/^Breath Weapon/i};K.panel();return}
    case 'exhale':{const f=fxOn(who).find(([,x])=>x.k==='dragonbreath');act0={type:'spell',who,sp:{n:'Dragon’s Breath',l:0,r:0,area:{t:'cone',s:15},save:'dex',half:true,dmg:[[(f&&f[1].dmgDice)||'3d6',(f&&f[1].dt)||'fire']],anim:'cone',col:'#ff9a3a'},slot:0,title:'Exhale: aim the cone',step:'aim',tg:[],col:'#ff9a3a'};act0.dcOverride=f&&f[1].dc;K.panel();return}
    case 'cinder':{if(usesLeft(pc,/^Cinder Vial/i)===0){H().toast('No Cinder Vials left.',true);return}act0={spendRe:/^Cinder Vial/i,type:'spell',who,sp:{n:'Cinder Vial',l:0,r:60,area:{t:'sphere',s:20},save:'dex',half:true,dmg:[['8d6','fire']],cond:{k:'blinded',dur:1,fail:1},zone:{n:'Cinder smoke',dur:10,obscure:1},anim:'fireball',col:'#ff6a1a'},slot:0,title:'Cinder Vial: place the blast',step:'aim',tg:[],col:'#ff6a1a',fixedDC:17};K.panel();return}
    case 'cannon':{const own=Object.values(fxAll()).find(f=>f.kind==='tok'&&f.owner===who&&f.shape==='cannon');
      if(!own){if(usesLeft(pc,/^Eldritch Cannon/i)===0){const tot=R.slotsOf(pc),u=pc.slotUsed||{};const l=tot.findIndex((n,i)=>n-(+u[i+1]||0)>0)+1;if(!l){H().toast('No free cannon and no spell slots left.',true);return}if(!confirm(`The free cannon is used. Spend a level ${l} spell slot?`))return;await act({who,slot:{lvl:l,d:1},noundo:true,label:''})}else await spendUse(pc,/^Eldritch Cannon/i,1);act0={type:'spell',who,sp:{n:'Eldritch Cannon',l:0,r:5,tok:{n:'Eldritch Cannon',shape:'cannon',dur:600,creature:1}},slot:0,title:'Eldritch Cannon: click a square next to you',step:'aim',tg:[],col:'#c08040',cannon:1};K.panel();return}
      {const key=Object.keys(fxAll()).find(k=>fxAll()[k]===own);actorPick=key;menu=null;act0=null;K.panel();H().toast(`${nameOf(who)}’s cannon is out: its card is showing now. Fire it (Force Ballista, Flamethrower, Protector), move it, detonate or dismiss it from here. Pick ${nameOf(who)} in the name box to switch back.`)}return}
    case 'tokmove':{const t=tokOf(who);act0={type:'spell',who,sp:{n:'Move',l:0,tp:t.fly||t.speed||30,anim:'teleport',col:t.col},slot:0,title:'Move: click a square',step:'aim',tg:[],col:t.col};K.panel();return}
    case 'protector':{const t=tokOf(who);const own=pcOf(t.owner);const v=K.rollValues([{t:'d8',n:1}])[0].v+(own?R.abMod(own,'int'):0);const near=Object.keys(K.minis).filter(id=>sideOf(id)==='party'&&gapFt(who,id)<=10);
      return act({who,label:`Protector: ${near.map(nameOf).join(', ')||'nobody'} gain ${v} temp HP`,hp:near.map(id=>({id,thp:v})),anim:[{k:'buff',to:near.map(center),col:'#80c0ff'}]})}
    case 'detonate':{const t=tokOf(who);const own=pcOf(t.owner);act0={type:'spell',who:t.owner,sp:{n:'Detonate Eldritch Cannon',l:0,r:0,save:'dex',half:true,dmg:[['3d8','force']],anim:'fireball',col:'#ff8a3a'},slot:0,title:'Detonate',step:'confirm',tg:inside({t:'sphere',ox:t.x+.5,oz:t.z+.5,L:4}).filter(id=>id!==who),col:'#ff8a3a',detonate:who};goConfirm();return}
    case 'tokgone':{const t=tokOf(who);actorPick=null;return act({who:t.owner||who,label:`${t.n} is dismissed`,fx:{del:[who]}})}
    case 'repulse':{act0={type:'repulse',who,title:'Repulsion Shield: pick the attacker',step:'aim',tg:[],col:'#80a0d0',w:{reach:5,name:'Repulsion Shield'}};K.panel();return}
    case 'infusions':H().toast('Infusions known: Enhanced Defense on her Scale Mail (+2 AC) and Repulsion Shield. The other two: need to know.');return;
    case 'longrest':{const pc2=pcOf(who);const used=pc2.slotUsed||{};const lv=Object.keys(used).filter(l=>+used[l]>0);for(const l of lv)await act({who,slot:{lvl:+l,d:-9},noundo:true});return act({who,label:`${nameOf(who)} finishes a long rest: spell slots back`,noundo:true})}
    case 'stats':menu='stats';K.panel();return;
    case 'font':{const tot=R.slotsOf(pc),u=pc.slotUsed||{};const sp=usesLeft(pc,/Sorcery Points/i)||0;const ans=prompt(`Font of Magic (${sp} Sorcery Points).\nType "slot 3" to turn a level 3 slot into 3 points, or "make 2" to spend points on a level 2 slot (costs 2/3/5/6/7 for levels 1-5).`,'');if(!ans)return;
      const m1=ans.match(/slot\s*(\d)/i),m2=ans.match(/make\s*(\d)/i);if(m1){const l=+m1[1];if((tot[l-1]||0)-(+u[l]||0)<=0){H().toast('No slot of that level left.',true);return}await act({who,slot:{lvl:l,d:1},noundo:true,label:''});const e=useEntry(pc,/Sorcery Points/i);if(e)await setUse(pc,/Sorcery Points/i,Math.min(+e.uses,(e.left==null?+e.uses:+e.left)+l));return act({who,label:`${nameOf(who)} turns a level ${l} slot into ${l} Sorcery Points`,noundo:true})}
      if(m2){const l=+m2[1];const cost=[0,2,3,5,6,7][l];if(!cost){H().toast('Levels 1 to 5 only.',true);return}if(!(await spendUse(pc,/Sorcery Points/i,cost)))return;if(!(+u[l]>0)){H().toast(`All level ${l} slots are already full.`,true);return}return act({who,label:`${nameOf(who)} spends ${cost} Sorcery Points on a level ${l} slot`,slot:{lvl:l,d:-1},use:K.inCombat()?['bonus']:[]})}return}
    case 'regainbi':{const tot=R.slotsOf(pc),u=pc.slotUsed||{};const l=tot.findIndex((n,i)=>n-(+u[i+1]||0)>0)+1;if(!l){H().toast('No spell slots left.',true);return}const e=useEntry(pc,/^Bardic Inspiration/i);if(!e)return;await act({who,slot:{lvl:l,d:1},noundo:true,label:''});await setUse(pc,/^Bardic Inspiration/i,(e.left==null?+e.uses:+e.left)+1);return act({who,label:`${nameOf(who)} spends a level ${l} slot to regain a Bardic Inspiration`,noundo:true})}
    case 'storing':H().toast('Spell-Storing Item: need to know which spell is stored. Ask Rina’s player, then add it on the site.');return;
    case 'genius':if(!(await spendUse(pc,/^Flash of Genius/i,1)))return;return act({who,label:`${nameOf(who)} uses Flash of Genius: +${R.abMod(pc,'int')} to a check or save within 30 ft`,use:['reaction']});
    case 'cutting':case 'deflect':case 'parry':case 'relentless':return act({who,label:`${nameOf(who)} uses ${({genius:'Flash of Genius',cutting:'Cutting Words',deflect:'Deflect Attacks',parry:'Parry',relentless:'Relentless Endurance'})[k]}`,use:k==='relentless'?[]:['reaction']});
    case 'heal':{const v=prompt('HP change for '+nameOf(who)+' (−8 for damage, +8 for healing):');const n=+v;if(!n)return;return act({who,label:`DM: ${nameOf(who)} ${n<0?'takes '+(-n):'heals '+n}`,hp:[n<0?{id:who,dmg:-n}:{id:who,heal:n}],fx:{add:concChecks(n<0?[{id:who,dmg:-n}]:[])}})}
  }}

/* ======================= 3D: effects, badges, previews, animations ======================= */
let fxGroup=null,prevObj=null,aimLine=null;const anims=[];const badgeTex={};let lastAnimN=null;
function g3(){if(!fxGroup&&K.root){fxGroup=new K.T.Group();fxGroup.name='ttx';K.root.add(fxGroup)}return fxGroup}
function pillTex(txt,col){const k=txt+'|'+col;if(badgeTex[k])return badgeTex[k];const T=K.T;const c=document.createElement('canvas');const x=c.getContext('2d');x.font='700 30px system-ui,sans-serif';const w=Math.ceil(x.measureText(txt).width)+28;c.width=w;c.height=44;
  x.font='700 30px system-ui,sans-serif';x.fillStyle=col;x.beginPath();x.roundRect(1,1,w-2,42,20);x.fill();x.fillStyle='#fff';x.textBaseline='middle';x.fillText(txt,14,23);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;badgeTex[k]={t,w,h:44};return badgeTex[k]}
function pill(txt,col){const T=K.T,p=pillTex(txt,col);const s=new T.Sprite(new T.SpriteMaterial({map:p.t,depthTest:false,transparent:true,sizeAttenuation:false}));s.scale.set(p.w/44*.021,.021,1);s.renderOrder=20;return s}
function mat(col,op){return new K.T.MeshBasicMaterial({color:col,transparent:true,opacity:op,depthWrite:false,side:K.T.DoubleSide})}
// redraw every effect from the table data
function drawFx(){const T=K.T,G=g3();if(!G)return;while(G.children.length){const o=G.children.pop();o.traverse&&o.traverse(x=>{x.geometry&&x.geometry.dispose()})}
  const all=fxAll();const ids=Object.keys(K.minis).concat(Object.entries(all).filter(([,f])=>f.kind==='tok').map(([k])=>k));
  // tokens
  Object.entries(all).forEach(([k,f])=>{if(f.kind!=='tok')return;const g=tokenMesh(f);g.position.set(f.x+(f.big||1)/2,0,f.z+(f.big||1)/2);g.userData.tok=k;G.add(g);
    const lab=K.labelSprite(f.n,f.col||'#8a6ad0',f.hp!=null&&(K.isDM()||f.owner===K.myId())?{t:`${f.hp}/${f.max} HP`,c:'#ffd774'}:null,{tag:true});lab.position.set(f.x+(f.big||1)/2,.1,f.z+(f.big||1)/2+.62*(f.big||1));G.add(lab)});
  // zones
  Object.values(all).forEach(f=>{if(f.kind!=='zone'||!f.shape)return;const sh=f.follow&&f.src&&center(f.src)?{...f.shape,ox:center(f.src).x,oz:center(f.src).z}:f.shape;const m=areaMesh(sh,f.col||'#a0c040',f.obscure?.42:.22,f);m.userData.zone=1;G.add(m);
    const lab=pill(f.n,f.col||'#888');lab.position.set(sh.ox,1.2,sh.oz);G.add(lab)});
  // badges over each creature, the concentration ring and the grapple chains
  ids.forEach(id=>{const c=center(id);if(!c)return;const list=[];const h=hpOf(id);
    fxOn(id).forEach(([,f])=>{const d=f.kind==='cond'?R.COND[f.k]:R.MARK[f.k];list.push([f.label||(d&&d.n)||f.k,(d&&d.col)||'#888'])});
    if(h&&h.hp<=0&&pcOf(id)&&!foeOf(id))list.unshift(['Unconscious','#3a3a3a']);
    const cc=concOf(id);if(cc)list.push(['◎ '+(cc[1].spell||'Concentrating'),'#2f8a5a']);
    const y=(bigOf(id)>1?2.3:1.75)+(((B().pcs||{})[id]||{}).fly||(foeOf(id)||{}).fly?1.1:0);list.forEach(([t,col],i)=>{const s=pill(t,col);s.position.set(c.x,y,c.z);s.center.set(.5,-.2-i*1.25);G.add(s)});
    if(cc){const r=new T.Mesh(new T.RingGeometry(.52*bigOf(id),.6*bigOf(id),40),mat('#4ad08a',.75));r.rotation.x=-Math.PI/2;r.position.set(c.x,.06,c.z);G.add(r);
      Object.values(all).filter(f=>f.grp===cc[1].grp&&f.on&&f.on!==id&&exists(f.on)).forEach(f=>{const o=center(f.on);G.add(thread(c,o,'#4ad08a'))});
      Object.values(all).filter(f=>f.grp===cc[1].grp&&f.kind==='zone'&&f.shape).forEach(f=>G.add(thread(c,{x:f.shape.ox,z:f.shape.oz},'#4ad08a')))}
    fxOn(id).filter(([,f])=>f.k==='grappled'&&f.src&&exists(f.src)).forEach(([,f])=>G.add(chain(center(f.src),c)));
    fxOn(id).filter(([,f])=>f.k==='charmed'&&f.src&&exists(f.src)).forEach(([,f])=>G.add(thread(center(f.src),c,'#f080c0')))});
  K.dirty()}
function thread(a,b,col){const T=K.T;const pts=[];for(let i=0;i<=16;i++){const t=i/16;pts.push(new T.Vector3(a.x+(b.x-a.x)*t,.9+Math.sin(t*Math.PI)*.5,a.z+(b.z-a.z)*t))}const l=new T.Line(new T.BufferGeometry().setFromPoints(pts),new T.LineDashedMaterial({color:col,dashSize:.15,gapSize:.1,transparent:true,opacity:.8}));l.computeLineDistances();return l}
function chain(a,b){const T=K.T,g=new T.Group();const n=Math.max(3,Math.round(Math.hypot(b.x-a.x,b.z-a.z)*4));for(let i=0;i<=n;i++){const t=i/n;const m=new T.Mesh(new T.TorusGeometry(.06,.018,6,10),new T.MeshStandardMaterial({color:'#8a8a8a',metalness:.6,roughness:.4}));m.position.set(a.x+(b.x-a.x)*t,.55-Math.sin(t*Math.PI)*.2,a.z+(b.z-a.z)*t);m.rotation.y=Math.atan2(b.x-a.x,b.z-a.z);m.rotation.x=i%2?Math.PI/2:0;g.add(m)}return g}
function areaMesh(ar,col,op,f){const T=K.T,g=new T.Group();
  if(ar.t==='sphere'||ar.t==='aura'||ar.t==='cyl'){const disc=new T.Mesh(new T.CircleGeometry(ar.L,48),mat(col,op));disc.rotation.x=-Math.PI/2;disc.position.set(ar.ox,.05,ar.oz);g.add(disc);
    const rim=new T.Mesh(new T.RingGeometry(ar.L-.06,ar.L,64),mat(col,.8));rim.rotation.x=-Math.PI/2;rim.position.set(ar.ox,.06,ar.oz);g.add(rim);
    if(f&&f.obscure){for(let i=0;i<14;i++){const a=i*2.4,r=(i%5)/5*ar.L*.8;const p=new T.Mesh(new T.SphereGeometry(ar.L*.32,10,8),mat(col,.18));p.position.set(ar.ox+Math.cos(a)*r,.6+(i%3)*.3,ar.oz+Math.sin(a)*r);p.userData.puff=i;g.add(p)}}
    else if(ar.t==='cyl'){const c=new T.Mesh(new T.CylinderGeometry(ar.L,ar.L,4,40,1,true),mat(col,.12));c.position.set(ar.ox,2,ar.oz);g.add(c)}}
  else if(ar.t==='cube'){const b=new T.Mesh(new T.BoxGeometry(ar.L,ar.L>4?2.5:ar.L,ar.L),mat(col,op*.8));b.position.set(ar.ox,1.2,ar.oz);g.add(b)}
  else if(ar.t==='cone'){const sh=new T.Shape();const hw=Math.tan(Math.atan(.5))*ar.L;sh.moveTo(0,0);sh.lineTo(ar.L,-hw);sh.quadraticCurveTo(ar.L*1.08,0,ar.L,hw);sh.lineTo(0,0);const m=new T.Mesh(new T.ShapeGeometry(sh),mat(col,op+.1));m.rotation.x=-Math.PI/2;
    const holder=new T.Group();holder.add(m);holder.position.set(ar.ox,.07,ar.oz);holder.rotation.y=-ar.ang;g.add(holder)}
  else if(ar.t==='line'){const m=new T.Mesh(new T.PlaneGeometry(ar.L,ar.w),mat(col,op+.15));m.rotation.x=-Math.PI/2;const holder=new T.Group();m.position.x=ar.L/2;holder.add(m);holder.position.set(ar.ox,.08,ar.oz);holder.rotation.y=-ar.ang;g.add(holder)}
  else if(ar.t==='wall'){const holder=new T.Group();const n=Math.round(ar.L);for(let i=0;i<n;i++){const fl=new T.Mesh(new T.ConeGeometry(.28,1.1+((i*7)%5)*.12,6),new T.MeshBasicMaterial({color:i%2?'#ff8a2a':'#ffc04a',transparent:true,opacity:.85}));fl.position.set(-ar.L/2+i+.5,.55,0);fl.userData.flame=i;holder.add(fl)}
    const base=new T.Mesh(new T.PlaneGeometry(ar.L,.4),mat('#ff6a1a',.5));base.rotation.x=-Math.PI/2;base.position.y=.05;holder.add(base);holder.position.set(ar.ox,0,ar.oz);holder.rotation.y=-ar.ang;g.add(holder)}
  return g}
function tokenMesh(f){const T=K.T,g=new T.Group();const col=f.col||'#a0c0ff';
  if(f.shape==='dragon'&&K.monster){const mm=K.monster({kind:'dragon',size:'L',col:f.col&&f.col!=='#d0b040'?f.col:'#c8a040'});mm.position.set(-(f.big||2)/2+1,0,-(f.big||2)/2+1);g.add(mm);return g}
  if(f.shape==='dragon'){const body=new T.Mesh(new T.CapsuleGeometry(.35,.9,6,12),new T.MeshStandardMaterial({color:'#c8a040',emissive:'#5a3a00',emissiveIntensity:.4,flatShading:true}));body.rotation.z=Math.PI/2;body.position.y=.9;g.add(body);
    const head=new T.Mesh(new T.ConeGeometry(.25,.6,6),body.material);head.rotation.z=-Math.PI/2;head.position.set(.85,1.15,0);g.add(head);
    [-1,1].forEach(s=>{const w=new T.Mesh(new T.PlaneGeometry(1.1,.6),new T.MeshStandardMaterial({color:'#e0c060',side:T.DoubleSide,transparent:true,opacity:.85}));w.position.set(0,1.3,s*.55);w.rotation.x=s*.8;g.add(w)});
    const base=new T.Mesh(new T.CylinderGeometry(.9,.95,.08,32),new T.MeshStandardMaterial({color:'#3a3020'}));base.position.y=.04;g.add(base);g.scale.setScalar(.95)}
  else if(f.shape==='cannon'){const base=new T.Mesh(new T.CylinderGeometry(.32,.36,.08,24),new T.MeshStandardMaterial({color:'#3a3020'}));base.position.y=.04;g.add(base);
    const legs=new T.Mesh(new T.CylinderGeometry(.04,.04,.5,6),new T.MeshStandardMaterial({color:'#5a4a3a'}));legs.position.y=.3;g.add(legs);const barrel=new T.Mesh(new T.CylinderGeometry(.11,.14,.6,12),new T.MeshStandardMaterial({color:'#8a6a3a',metalness:.5,roughness:.4}));barrel.rotation.z=Math.PI/2.4;barrel.position.y=.62;g.add(barrel)}
  else if(f.shape==='eye'){const e=new T.Mesh(new T.SphereGeometry(.16,16,12),new T.MeshBasicMaterial({color:'#fff',transparent:true,opacity:.6}));e.position.y=1;g.add(e);const p=new T.Mesh(new T.SphereGeometry(.07,10,8),new T.MeshBasicMaterial({color:'#5a2a9a'}));p.position.set(.12,1,0);g.add(p)}
  else if(f.shape==='hand'){const h=new T.Mesh(new T.BoxGeometry(.22,.3,.08),new T.MeshBasicMaterial({color:col,transparent:true,opacity:.6}));h.position.y=.8;g.add(h)}
  else if(f.shape==='illusion'){const b=new T.Mesh(new T.BoxGeometry(.9,.9,.9),new T.MeshBasicMaterial({color:col,transparent:true,opacity:.25,wireframe:true}));b.position.y=.45;g.add(b)}
  else{const b=new T.Mesh(new T.BoxGeometry(.3,.3,.3),new T.MeshStandardMaterial({color:col}));b.position.y=.2;g.add(b)}
  g.traverse(o=>{if(o.isMesh)o.castShadow=true});return g}
// tip over the prone and unconscious, grey out the fallen, fade the invisible
function poseMinis(){Object.entries(K.minis).forEach(([id,m])=>{const pm=fxOn(id).find(([,f])=>f.k==='polymorphed');const pw=pm?(pm[1].label||'').replace('Polymorphed: ',''):'';if(m.g.userData.poly!==pw){m.g.userData.poly=pw;m.g.children.slice().forEach(ch=>{if(ch.userData.polyMesh){m.g.remove(ch)}else if(ch.type!=='Sprite'&&!ch.userData.isBase)ch.visible=!pw});
    if(pw){const bst=R.BEASTS.find(b=>b.name===pw)||{kind:'beast',size:'M'};const mm=K.monster({kind:bst.kind==='brute'?'brute':bst.fly?'flyer':'beast',size:bst.size,col:'#7a6a4a'});mm.userData.polyMesh=1;m.g.add(mm)}K.dirty()}const c=conds(id),h=hpOf(id);const down=c.has('prone')||c.has('unconscious')||(h&&h.hp<=0);const want=down?1.35:0;
  const body=m.g;if(body.userData.tip==null)body.userData.tip=0;const cur=body.userData.tip;if(Math.abs(cur-want)>.01||Math.abs(body.rotation.z-cur)>.01){body.userData.tip=Math.abs(cur-want)>.01?cur+(want-cur)*.2:want;body.rotation.z=body.userData.tip;K.dirty()}
  const inv=c.has('invisible')&&!marks(id).has('outlined');const dead=isFoe(id)&&h&&h.hp<=0;const op=inv?.35:dead?.55:1;
  if(body.userData.op!==op){body.userData.op=op;body.traverse(o=>{if(o.isMesh&&o.material){if(!o.userData.own){o.material=o.material.clone();o.userData.own=1}o.material.transparent=op<1;o.material.opacity=op;if(dead&&o.material.color&&!o.userData.grey){o.material.color.lerp(new K.T.Color('#777'),.6);o.userData.grey=1}}});K.dirty()}
  const sc=marks(id).has('enlarged')?1.4:marks(id).has('reduced')?.65:1;if(Math.abs(body.scale.x-sc)>.01&&!body.userData.lift){body.scale.setScalar(body.scale.x+(sc-body.scale.x)*.2);K.dirty()}})}
// the shape under the cursor while aiming
function preview3d(){const T=K.T;if(prevObj){K.root.remove(prevObj);prevObj=null}if(!act0||!K.ready)return;const a=act0;
  const G=new T.Group();
  if(a.step==='aim'||a.step==='confirm'){
    if(a.sp&&a.sp.area&&(a.area||hoverCell)){const ar=a.area||areaAt(hoverCell);if(ar){G.add(areaMesh(ar,ar.far?'#c0392b':(a.sp.col||'#ff7a2a'),.3));inside(ar).forEach(id=>{const c=center(id);const r=new T.Mesh(new T.RingGeometry(.42*bigOf(id),.55*bigOf(id),32),mat('#ffef6a',.9));r.rotation.x=-Math.PI/2;r.position.set(c.x,.09,c.z);G.add(r)})}}
    if(a.sp&&(a.sp.tp||a.sp.tok)&&(a.dest||hoverCell)){const c=a.dest||hoverCell;const sq=new T.Mesh(new T.PlaneGeometry(.95,.95),mat(a.sp.col||'#c0e0ff',.5));sq.rotation.x=-Math.PI/2;sq.position.set(c.x+.5,.08,c.z+.5);G.add(sq);
      const p=posOf(a.who);const r=(a.sp.tp||a.sp.r||30)/5;const ring=new T.Mesh(new T.RingGeometry(r+.45,r+.55,64),mat(a.sp.col||'#c0e0ff',.5));ring.rotation.x=-Math.PI/2;ring.position.set(p.x+.5,.06,p.z+.5);G.add(ring)}
    // range ring for single-target spells and attacks
    if(a.step==='aim'&&(a.tgN||a.type==='attack')){const p=center(a.who);const rr=a.type==='attack'?(a.w.reach||(a.w.range?a.w.range[0]:5)):(a.sp.r<=5?5:a.sp.r);const r=rr/5+bigOf(a.who)/2;
      const ring=new T.Mesh(new T.RingGeometry(r-.04,r+.04,80),mat(a.col||'#b8423a',.6));ring.rotation.x=-Math.PI/2;ring.position.set(p.x,.06,p.z);G.add(ring)}
    a.tg&&a.tg.forEach(id=>{const c=center(id);if(!c)return;const r=new T.Mesh(new T.RingGeometry(.5*bigOf(id),.64*bigOf(id),32),mat('#ff4a3a',.9));r.rotation.x=-Math.PI/2;r.position.set(c.x,.1,c.z);G.add(r)});
    if(a.path&&a.path.pts){const pts=a.path.pts.map(p=>new T.Vector3(p.x+.5,.12,p.z+.5));const l=new T.Line(new T.BufferGeometry().setFromPoints(pts),new T.LineDashedMaterial({color:'#4aa3ff',dashSize:.2,gapSize:.1}));l.computeLineDistances();G.add(l)}
    if(hoverId&&a.step==='aim'&&validTarget(hoverId)){const c=center(hoverId);const r=new T.Mesh(new T.RingGeometry(.5*bigOf(hoverId),.66*bigOf(hoverId),32),mat('#ffef6a',.8));r.rotation.x=-Math.PI/2;r.position.set(c.x,.1,c.z);G.add(r)}}
  if(aim&&aim.cur){const a2=center(aim.id);const l=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(a2.x,.5,a2.z),new T.Vector3(aim.cur.x,.5,aim.cur.z)]),new T.LineBasicMaterial({color:aim.tgt?'#ff4a3a':'#4aa3ff'}));G.add(l)}
  prevObj=G;K.root.add(G);K.dirty()}

/* ----- animations everyone sees ----- */
function playAnims(list){if(!K.ready)return;list.forEach(a=>{const T=K.T;const t0=(a.delay||0);
  const to=(a.to||[]).filter(Boolean);const from=a.from;const col=new T.Color(a.col||'#ffffff');
  const add=(obj,dur,fn,end)=>{K.root.add(obj);anims.push({obj,t:-t0,dur,fn,end})};
  const proj=(x,i,arc,size,trail)=>{const m=new T.Mesh(new T.SphereGeometry(size||.12,12,10),new T.MeshBasicMaterial({color:col}));const light=new T.PointLight(col,2.5,4);m.add(light);m.position.set(from.x,1,from.z);
    add(m,.45+Math.hypot(x.x-from.x,x.z-from.z)*.03,(o,k)=>{o.position.set(from.x+(x.x-from.x)*k,1+(arc?Math.sin(k*Math.PI)*arc:0)-(k*.3),from.z+(x.z-from.z)*k)},()=>{burst(x,col,.6)})};
  const burst=(p,c,size)=>{const m=new T.Mesh(new T.SphereGeometry(.2,16,12),new T.MeshBasicMaterial({color:c,transparent:true,opacity:.85}));m.position.set(p.x,.8,p.z);add(m,.45,(o,k)=>{o.scale.setScalar(1+k*(size||1)*5);o.material.opacity=.85*(1-k)})};
  const sparkle=(p,c,up)=>{for(let i=0;i<14;i++){const s=new T.Mesh(new T.OctahedronGeometry(.05,0),new T.MeshBasicMaterial({color:c,transparent:true}));const ang=i/14*Math.PI*2,r=.35+Math.random()*.2;s.position.set(p.x+Math.cos(ang)*r,.2,p.z+Math.sin(ang)*r);
    add(s,1.1+Math.random()*.4,(o,k)=>{o.position.y=.2+k*(up?2:1.2);o.rotation.y+=.2;o.material.opacity=1-k;o.position.x=p.x+Math.cos(ang+k*3)*r;o.position.z=p.z+Math.sin(ang+k*3)*r})}};
  const num=(p,txt,c)=>{const s=pill(txt,c);s.scale.multiplyScalar(1.5);s.position.set(p.x,1.6,p.z);add(s,1.4,(o,k)=>{o.position.y=1.6+k*1.2;o.material.opacity=k<.7?1:1-(k-.7)/.3})};
  if(!from&&['bolt','ray','missile','arrow','throw','swing','touch','lightning','spray','frost','mock','mind','charm','hold','wither'].includes(a.k)){to.forEach(x=>sparkle(x,col));return}
  switch(a.k){
    case 'bolt':case 'missile':case 'spray':to.forEach((x,i)=>{const d={...a,delay:(a.delay||0)+i*.12};proj(x,i,a.k==='missile'?.8:.2,a.k==='missile'?.08:.14)});break;
    case 'arrow':case 'throw':to.forEach((x,i)=>proj(x,i,a.k==='throw'?1.2:.4,.06));break;
    case 'ray':case 'frost':case 'mind':case 'mock':case 'charm':case 'hold':case 'wither':case 'touch':to.forEach(x=>{const pts=[new T.Vector3(from.x,1,from.z),new T.Vector3(x.x,.9,x.z)];const l=new T.Mesh(new T.CylinderGeometry(.05,.05,1,8,1,true),new T.MeshBasicMaterial({color:col,transparent:true,opacity:.9}));
      const mid=pts[0].clone().add(pts[1]).multiplyScalar(.5);const len=pts[0].distanceTo(pts[1]);l.position.copy(mid);l.scale.y=len;l.lookAt(pts[1]);l.rotateX(Math.PI/2);add(l,.6,(o,k)=>{o.material.opacity=.9*(1-k);o.scale.x=o.scale.z=1+k*2});sparkle(x,col)});break;
    case 'swing':to.forEach(x=>{const id=Object.keys(K.minis).find(i=>{const c=center(i);return c&&Math.abs(c.x-from.x)<.01&&Math.abs(c.z-from.z)<.01});const m=id&&K.minis[id];
      if(m){const base={x:m.g.position.x,z:m.g.position.z};const dx=(x.x-from.x),dz=(x.z-from.z),L=Math.hypot(dx,dz)||1;anims.push({obj:null,t:0,dur:.45,fn:(o,k)=>{const s=Math.sin(k*Math.PI)*.35;m.g.position.x=base.x+dx/L*s;m.g.position.z=base.z+dz/L*s},end:()=>{m.g.position.x=base.x;m.g.position.z=base.z}})}
      const arc=new T.Mesh(new T.TorusGeometry(.45,.03,6,24,Math.PI*.9),new T.MeshBasicMaterial({color:a.hit?'#fff':'#9aa',transparent:true,opacity:.9}));arc.position.set(x.x,.9,x.z);arc.rotation.y=Math.atan2(x.x-from.x,x.z-from.z);
      arc.userData.delay=.2;add(arc,.4,(o,k)=>{o.rotation.z=-1.5+k*2.6;o.material.opacity=.9*(1-k)});if(a.hit)setTimeout(()=>burst(x,a.crit?'#ffd040':'#ff3a2a',.25),220)});break;
    case 'cone':case 'lightning':case 'splash':case 'fireball':case 'pillar':case 'cloud':case 'burst':case 'sparkle':case 'wall':{const ar=a.area;
      if(a.k==='fireball'&&ar&&from){const m=new T.Mesh(new T.SphereGeometry(.18,12,10),new T.MeshBasicMaterial({color:col}));m.position.set(from.x,1,from.z);add(m,.5,(o,k)=>{o.position.set(from.x+(ar.ox-from.x)*k,1+Math.sin(k*Math.PI)*1.5,from.z+(ar.oz-from.z)*k)});}
      if(ar){const mesh=areaMesh(ar,a.col||'#ff7a2a',.55);mesh.traverse(o=>{if(o.material){o.material=o.material.clone()}});add(mesh,1.1,(o,k)=>{o.traverse(x=>{if(x.material)x.material.opacity=(k<.3?k/.3:1-(k-.3)/.7)*.7})});
        if(a.k==='fireball'||a.k==='splash'||a.k==='pillar'){const s=new T.Mesh(new T.SphereGeometry(1,24,16),new T.MeshBasicMaterial({color:col,transparent:true,opacity:.6}));s.position.set(ar.ox,a.k==='pillar'?2:.5,ar.oz);if(a.k==='pillar')s.scale.set(ar.L,3,ar.L);
          anims.push({obj:s,t:-.45,dur:.7,fn:(o,k)=>{if(a.k!=='pillar')o.scale.setScalar(.2+k*ar.L);o.material.opacity=.6*(1-k)}});K.root.add(s)}}
      to.forEach(x=>sparkle(x,col));break}
    case 'buff':case 'heal':case 'fade':case 'summon':to.forEach(x=>sparkle(x,col,1));break;
    case 'teleport':to.concat(from?[from]:[]).forEach(x=>sparkle(x,col,1));break;
    case 'hurt':to.forEach(x=>num(x,'−'+a.n,'#c0392b'));break;
    case 'healn':to.forEach(x=>num(x,'+'+a.n,'#2a8a4a'));break;
    case 'dust':to.forEach(x=>{for(let i=0;i<30;i++){const s=new T.Mesh(new T.BoxGeometry(.05,.05,.05),new T.MeshBasicMaterial({color:'#9a8a6a',transparent:true}));s.position.set(x.x+(Math.random()-.5)*.6,.2+Math.random()*1.2,x.z+(Math.random()-.5)*.6);const v={x:(Math.random()-.5)*.8,z:(Math.random()-.5)*.8};
      add(s,1.6,(o,k)=>{o.position.x+=v.x*.02;o.position.z+=v.z*.02;o.position.y-=.008;o.material.opacity=1-k})}});break;
    default:to.forEach(x=>sparkle(x,col))}
  // a miss leaves no number; a hit gets one even from attacks
  if(['swing','arrow','throw'].includes(a.k)&&a.hit&&a.n)to.forEach(x=>{setTimeout(()=>{playAnims([{k:'hurt',to:[x],n:a.n}])},380)});
  if(['swing','arrow','throw'].includes(a.k)&&a.hit===false)to.forEach(x=>{setTimeout(()=>{playAnims([{k:'miss',to:[x]}])},380)});
  if(a.k==='miss')to.forEach(x=>num(x,'miss','#5a5a5a'))});K.dirty()}
function sizeTick(){Object.entries(K.minis).forEach(([id,m])=>{const b=m.g.userData.body;if(!b)return;const ay=Math.min(4,Math.max(0,(altOf(id)-5)/5*.4));if(Math.abs(b.position.y-ay)>.001){b.position.y=ay;K.dirty()}if(m.g.userData.bodyS==null)m.g.userData.bodyS=b.scale.x;const bs=baseSize(id),es=sizeOf(id);const k=SZVIS[es]/SZVIS[bs];const eb=bigOf(id);if(m.big!==eb){m.big=eb;m.g.userData.big=eb;const p=posOf(id);if(p){m.g.position.x=p.x+eb/2;m.g.position.z=p.z+eb/2}K.dirty()}const want=m.g.userData.bodyS*k;if(Math.abs(b.scale.x-want)>.001){b.scale.setScalar(want);K.dirty()}})}
function tick(dt,t){sizeTick();let busy=fogTick(dt||0);for(let i=anims.length-1;i>=0;i--){const A=anims[i];A.t+=dt;if(A.t<0){if(A.obj)A.obj.visible=false;busy=true;continue}if(A.obj)A.obj.visible=true;const k=Math.min(1,A.t/A.dur);A.fn&&A.fn(A.obj,k);if(k>=1){if(A.obj){K.root.remove(A.obj);A.obj.traverse&&A.obj.traverse(o=>{o.geometry&&o.geometry.dispose()})}A.end&&A.end();anims.splice(i,1)}busy=true}
  // flicker the walls of fire and drift the clouds
  if(fxGroup){fxGroup.traverse(o=>{if(o.userData.flame!=null){o.scale.y=.85+.3*Math.abs(Math.sin(t/140+o.userData.flame));busy=true}if(o.userData.puff!=null){o.position.y=.6+Math.sin(t/900+o.userData.puff)*.15;busy=true}})}
  poseMinis();return busy}

/* ======================= pointer hooks ======================= */
function down(ev){if(!K.ready)return false;
  if(act0&&act0.step==='aim'){if(ev.button===2){cancel();return true}if(ev.button===0){aimDown={x:ev.clientX,y:ev.clientY};return false}return false}
  // drag from your own mini on your turn to attack or move
  if(ev.button===0&&!ev.shiftKey){const id=K.miniAt(ev);if(id&&canControl(id)&&K.inCombat()&&K.curId()===id){aim={id,x:ev.clientX,y:ev.clientY,moved:0};return true}}
  return false}
let aimDown=null;
function move(ev){if(!K.ready)return false;
  if(aim){aim.moved+=Math.abs(ev.clientX-aim.x)+Math.abs(ev.clientY-aim.y);aim.x=ev.clientX;aim.y=ev.clientY;if(aim.moved>8){const c=K.cellAt(ev);const id=K.miniAt(ev);aim.tgt=id&&id!==aim.id?id:null;aim.cur=aim.tgt?center(aim.tgt):c?{x:c.x+.5,z:c.z+.5}:null;preview3d()}return true}
  if(act0&&act0.step==='aim'){const c=K.cellAt(ev);const id=K.miniAt(ev)||tokAt(c);const ch=(c&&(!hoverCell||c.x!==hoverCell.x||c.z!==hoverCell.z))||id!==hoverId;hoverCell=c;hoverId=id;
    if(ch){if(act0.type==='attack'&&id&&validTarget(id)){const reach=act0.w.reach||0;act0.pathPrev=reach&&gapFt(act0.who,id)>reach?approach(act0.who,id,reach):null;act0.path=act0.pathPrev}preview3d()}return false}
  return false}
function tokAt(c){if(!c)return null;const e=Object.entries(fxAll()).find(([,f])=>f.kind==='tok'&&f.creature&&c.x>=f.x&&c.x<f.x+(f.big||1)&&c.z>=f.z&&c.z<f.z+(f.big||1));return e?e[0]:null}
function up(ev){if(!K.ready)return false;
  if(aim){const A=aim;aim=null;preview3d();if(A.moved<=8){K.select(A.id);return true}
    if(A.tgt){const w=lastWeapon(A.id);if(!w){H().toast('No weapon to attack with.',true);return true}startAttack(A.id,w);clickTarget(A.tgt);return true}
    // a plain drag onto an empty square: walk there
    const c=K.cellAt(ev);if(c){K.select(A.id);setTimeout(()=>{const fake={clientX:ev.clientX,clientY:ev.clientY,button:0};K.cv.dispatchEvent(new PointerEvent('pointerdown',{clientX:ev.clientX,clientY:ev.clientY,button:0,pointerId:1,bubbles:true}));K.cv.dispatchEvent(new PointerEvent('pointerup',{clientX:ev.clientX,clientY:ev.clientY,button:0,pointerId:1,bubbles:true}))},30)}return true}
  if(!act0&&ev.button===0&&!aim){const id=K.miniAt(ev);const f=id&&foeOf(id);if(f&&(+f.hp||0)<=0&&!K.isDM()){lootFor=id;K.panel();return true}if(f&&(+f.hp||0)<=0&&K.isDM()){lootFor=id}}
  if(act0&&act0.step==='aim'&&ev.button===0){const d=aimDown;aimDown=null;if(d&&Math.abs(ev.clientX-d.x)+Math.abs(ev.clientY-d.y)>6)return false;
    const c=K.cellAt(ev);const id=K.miniAt(ev)||tokAt(c);const a=act0;
    if(a.type==='study'){const id=c?K.miniAt(ev):null;const tk=c?Object.entries(fxAll()).find(([,f])=>f.kind==='tok'&&f.shape==='illusion'&&f.x===c.x&&f.z===c.z):null;act0={type:'skillpick',mode:'study',who:a.who,step:'confirm',col:a.col,target:tk?{tok:tk[0],n:'the '+(tk[1].n||'image')}:id&&id!==a.who?{id,n:nameOf(id)}:null};K.panel();return true}
    if(a.type==='placelight'){if(c){const id=K.miniAt(ev);const L=a.L;const on=id&&L.carry?id:null;const del=L.dispel?Object.entries(fxAll()).filter(([,f])=>f.kind==='zone'&&f.n==='Darkness'&&f.shape&&Math.hypot(f.shape.ox-(c.x+.5),f.shape.oz-(c.z+.5))*5<=60+(f.shape.L||0)*5).map(([k])=>k):[];
      act0=null;act({label:`${L.n}${on?' carried by '+nameOf(on):' placed'}${del.length?' (Daylight dispels the Darkness)':''}`,fx:{add:[{id:'L'+rid(),kind:'light',n:L.n,b:L.b,d:L.d,col:L.col,on,x:on?null:c.x,z:on?null:c.z,r0:round()}],del}}).then(()=>K.panel())}return true}
    if(a.sp&&(a.sp.area||a.sp.tp||a.sp.tok)){if(c)placeArea(c);return true}
    if(id){clickTarget(id);return true}return true}
  return false}
let lastW={};function lastWeapon(id){const ws=weaponList(id);return ws.find(w=>w.key===lastW[id])||ws.find(w=>w.held&&!w.unarmed)||ws[0]}
function esc2(){if(act0||menu){cancel();menu=null;K.panel();return true}return false}
function cancel(){act0=null;hoverId=null;hoverCell=null;preview3d();K.panel()}


/* ======================= the guide ======================= */
let helpOpen=false;
const HELP=[
  ['Monster abilities','Recharge and per-day abilities grey out once used; recharges roll a d6 at the start of the monster’s turn. Legendary actions show on the monster card (X/3 left) and work on other creatures’ turns. Legendary Resistance is used automatically on a failed save against a leveled spell, a condition or a weapon rider (Undo if you’d rather keep it). Parry prompts when a monster is hit in melee. Monsters with Spellcasting get a Cast button. Regeneration heals at the start of its turn unless it took acid or fire. Undead Fortitude prompts a CON save at 0 HP.'],
  ['Ready, Search, Study','Ready: name a trigger and a response (attack, spell, move); press Trigger it when it happens to use your Reaction. Search with Perception finds hidden creatures you beat. Study an illusion with Investigation to see through it. Influence and Utilize log what you do. Surprised creatures (DM marks them while initiative is rolled) roll at Disadvantage.'],
  ['Rests','DM panel, outside combat. Short rest: each character spends hit dice (their die + CON each) and gets short-rest uses back. Long rest: full HP, spell slots, all uses, half the hit dice, and one level of Exhaustion off; spells and effects on the table end.'],
  ['Behind the DM screen','In the dice tray the DM can tick Only me to roll in secret. Monster dice hidden (DM tools) keeps monster rolls off the players’ screens; the log still says what happened.'],
  ['Seeing and cover','Shack walls block sight; so do Fog Cloud, Darkness and Stinking Cloud. Tree trunks, boulders and other creatures don’t hide anyone, but they give cover, worked out with the grid rules from the attacker’s best corner: half cover is +2 AC and DEX saves, three-quarters is +5, and total cover (a wall in the way) can’t be targeted. Hover a target while aiming to see its cover. Attacking someone you can’t see is at Disadvantage; attacking someone who can’t see you is at Advantage. Spell Sniper and Sharpshooter ignore half and three-quarters cover.'],
  ['Fog of war','When the DM turns it on, players only see monsters their party can see. Squares nobody can see are shaded. The DM sees everything, with a lighter shade showing what the party can’t.'],
  ['Light and darkness','The DM sets the whole map to daylight, dim light or darkness. In darkness you only see lit squares, or squares within your darkvision (Gror and Gorc 120 ft; Cramaris, GoGeezle, Slav and Rina 60 ft; Coach has none). Torches, lanterns, campfires, the Light cantrip, the Ember Match and Faerie Fire make light. Magical Darkness stops darkvision; Daylight dispels it. Blindsight sees without light.'],
  ['Hearing','Command, Vicious Mockery and Suggestion need a target that can hear you: not Deafened and not in Silence. Bardic Inspiration needs an ally who can see or hear you. Opportunity attacks and Cutting Words need you to see the creature.'],
  ['Hiding and illusions','Hide (an action) needs you heavily obscured or behind three-quarters cover, out of every enemy’s sight, and a DC 15 Stealth check. Enemies whose passive Perception (10 + Perception) meets your Stealth total notice you, now or at the start of their turn (−5 when you’re in dim light, darkness or bushes to them). Searching for something lightly obscured is at Disadvantage. Hidden means Invisible until you attack, cast a spell with a Verbal component, or get found. The Invisibility spell ends when you attack or cast. Minor Illusion leaves an image that hides what’s behind it until someone sees through it.'],
  ['Silence','Inside Silence nobody can cast a spell with a Verbal component (they’re greyed out in the Cast menu), everyone is Deafened, and thunder damage does nothing. Subtle Spell gets around it. The DM can place Silence, Fog Cloud, Darkness and Stinking Cloud from Effects.'],
 ['Your action card','On the right: your HP, AC, conditions and what you’re concentrating on. Attack, Cast, More (Dodge, Disengage, class features) and Conditions all start here. The DM can pick any creature from the drop-down, and players can pick things they summoned (Rina’s cannon, a summoned dragon).'],
 ['Attacking','Press Attack, pick a weapon (every weapon you own is listed, the ones in hand first), then click a target. Or on your turn just drag from your mini onto an enemy. If it’s out of reach, the blue dotted path shows how far you’ll walk first, and that comes out of your movement. Advantage and Disadvantage are worked out from conditions (Prone, Restrained, Dodging, Pack Tactics and more) with the reasons listed, and you can override them.'],
 ['Rolling by hand','Every roll has a box: type your real d20 (both dice with Advantage) or a damage total, and the map uses it. Damage can be edited by type before you press Apply. The DM can type numbers for anyone.'],
 ['Extras on a hit','Weapon masteries (Graze, Topple, Push, Sap, Slow, Vex), Great Weapon Fighting, Savage Attacker, Stunning Strike, Open Hand riders, Psychic Blades, Battle Master maneuvers, Wolf’s Tooth poison and the Taskmaster Whip are ticked on the attack card. The target’s saves are rolled when you Apply.'],
 ['Casting','Press Cast, pick a spell, then the slot level if you have a choice. Single-target spells: click targets (Magic Missile and Scorching Ray can pick the same target twice). Area spells: the shape follows your mouse and everyone caught glows yellow; click to place it. Walls face away from you. The confirm card lists each target with a box for their save if they rolled it at the table.'],
 ['Spell slots','The dots at the top of the Cast list are your slots. Casting spends one. Click a dot to mark it used or get it back.'],
 ['Concentration','A green ring sits under anyone concentrating, with a dashed thread to what they’re holding. Taking damage asks them for a CON save (DC 10 or half the damage). Casting another concentration spell ends the first. Press × on the badge to drop it. Everything the spell did comes off the map.'],
 ['Conditions','Badges float over each mini and show in the action card. Prone and unconscious minis lie down; invisible ones fade. Hover a badge for the rule. Add or remove any condition from Conditions; the × on a badge removes it.'],
 ['Start and end of turn','Yellow cards appear for whoever controls the creature: saves to shake off Hold Monster or Phantasmal Killer, Stinking Cloud, Wall of Fire and acid damage, Heroism’s temp HP, the Blink roll, the whip’s bleed, and effects running out.'],
 ['Dropping to 0','A party member at 0 HP is Unconscious and rolls death saves from their card (Advantage while the Circle holds). A 20 brings them back with 1 HP.'],
 ['Monsters (DM)','Press Monsters to open your library. Build a monster from scratch, start from a template, or paste a stat block from a book or D&D Beyond and check what it read. Every monster keeps its AC, HP and hit dice, speed, scores, saves, resistances, immunities, traits and attacks (with Multiattack, extra damage and riders like Prone or Grappled). Add any number to the table: they arrive hidden, and you reveal them from the DM panel. Tick Roll HP to roll each one’s hit dice.'],
 ['Movement','Grappled, Restrained, Paralyzed, Stunned and Unconscious creatures can’t move. Slowed, exhaustion, Longstrider and Haste change your speed. A Frightened creature can’t move closer to what frightened it. Flying up or down costs movement like any other move (Up/Down 10 ft). A flyer knocked Prone or out falls: 1d6 per 10 ft. Enlarge makes a Medium creature Large (2×2 squares); Polymorph takes the beast’s size.'],
 ['Climbing and water','Next to a tree (30 ft), the shack wall (10 ft) or a boulder (5 ft) the Movement row has Climb up/down. Each foot climbed costs 2 feet unless you have a climb speed (Coach’s Acrobatic Movement counts). While climbing you can’t walk away: climb down first; knocked Prone or Incapacitated, you fall. The DM sets the river shallow (wading, difficult terrain) or deep (swimming: 2 feet per foot without a swim speed). In deep water you can Dive: hold your breath for 1 + CON modifier minutes, then gain 1 Exhaustion at the end of each turn until you surface (those levels go away when you breathe). Underwater: melee weapons other than daggers, javelins, shortswords, spears and tridents have Disadvantage without a swim speed; ranged weapon attacks have Disadvantage (not crossbows, nets or thrown weapons) and miss beyond normal range; everything has Resistance to fire.'],
 ['Your turn','The card splits into Action, Bonus Action, Reaction and Movement. Once one is used it greys out (Attack stays open until your attacks run out). Off your turn only reactions work. At the start of each turn the camera jumps to whoever is up and the card switches to them.'],
 ['Keys','W A S D move the camera, Q and E turn it, Space ends the turn. F finds you, R resets the view, T top view, G grid, M measure, X dice tray, 1 Attack, 2 Cast (action), 3 Cast (bonus), C conditions, Z undo, H this guide, Esc cancels.'],
 ['Loot','The DM gives monsters loot in the monster builder; it stays hidden. When a monster is down, click its body and roll Investigation. Everything at or under your roll is found and shows for everyone; press Take to put it in your inventory (coins go to your purse). When every monster is down and none are hidden, the fight ends by itself.'],
 ['Monster sheets (DM)','Click any monster to open its full stat block on the left: AC, HP, abilities and saves, resistances, traits, attacks and hidden loot.'],
 ['Undo','Undo takes back the last action: damage, healing, conditions, pushes, slots and the Action used. Players can undo their own last action; the DM can undo anything. What just happened lists the last few actions.']];
function tools(){return K.tv?'':`${K.isDM()?`<button class="btn sm${mbOpen?' on':''}" data-tt="x-mb">Monsters</button><button class="btn sm" data-tt="x-fxpick">Effects</button><button class="btn sm${ambient()!=='bright'?' on':''}" data-tt="x-amb" title="Daylight, dim light or darkness on the whole map">${AMB[ambient()]}</button><button class="btn sm${deepOn()?' on':''}" data-tt="x-water" title="Shallow river: wading, difficult terrain. Deep river: swimming, diving, holding breath and underwater combat.">River ${deepOn()?'deep':'shallow'}</button><button class="btn sm${fxAll().cfgdmhide?' on':''}" data-tt="x-dmhide" title="Keep monster dice behind the DM screen: players see what happened, not the numbers">Monster dice ${fxAll().cfgdmhide?'hidden':'shown'}</button><button class="btn sm${fogOn()?' on':''}" data-tt="x-fog" title="Players only see what their characters can see">Fog of war ${fogOn()?'on':'off'}</button>`:''}<button class="btn sm${helpOpen?' on':''}" data-tt="x-help">How it works</button>`}
function helpHTML(){return `<div class="tx-actcard tx-help" style="--ac:#2b2418"><div class="tt-row" style="justify-content:space-between"><b>How combat works</b><button class="btn sm" data-tt="x-help">Close</button></div>${HELP.map(([t,b])=>`<section><h4>${esc(t)}</h4><p>${esc(b)}</p></section>`).join('')}</div>`}

/* ======================= monster sheet ======================= */
function sheetHTML(id){const f=foeOf(id);if(!f)return '';if(!window._ttLoot&&!mbLib&&!sheetHTML.l){sheetHTML.l=1;mbLoad()}const m=R.monOf(f);const h=hpOf(id);const sc=m.scores||{};const sp=x=>x>=0?'+'+x:''+x;
  const line=(k,v)=>v?`<p><b>${k}</b> ${esc(v)}</p>`:'';const sizeN={S:'Small',M:'Medium',L:'Large',H:'Huge',G:'Gargantuan'}[f.size||'M']||'Medium';
  const atk=x=>x.save?`<p><b><i>${esc(x.n)}${x.rech?` (${rechTxt(x.rech)})`:''}.</i></b> ${AB[x.save]} save DC ${x.dc}${x.area?`, ${x.area.s}-ft ${x.area.t}`:''}${x.dmg?`: ${esc(x.dmg)} ${esc(x.type)}`:''}${x.rider?` (${esc(x.rider)})`:''}.</p>`
    :`<p><b><i>${esc(x.n)}.</i></b> ${x.range?'Ranged':'Melee'} attack: ${sp(+x.hit||0)} to hit, ${x.range?`range ${x.range[0]}/${x.range[1]} ft`:`reach ${x.reach||5} ft`}. <i>Hit:</i> ${esc(x.dmg||'')} ${esc(x.type||'')}${x.dmg2?` plus ${esc(x.dmg2)} ${esc(x.type2||'')}`:''}${x.rider?`; ${esc(({prone:'knocks Prone',push5:'pushes 5 ft',push10:'pushes 10 ft',grapple:'grapples',restrained:'restrains',poisoned:'poisons'})[x.rider]||x.rider)}`:''}.${x.note?' '+esc(x.note):''}</p>`;
  const multi=(m.atks||[]).filter(x=>(x.multi||1)>1);const loot=(window._ttLoot||{})[K.BID()+':'+id]||[];
  return `<div class="tx-actcard tx-sheet" style="--ac:#7a1f1f"><div class="tt-row" style="justify-content:space-between"><b>${esc(f.name)}</b><button class="btn sm" data-tt="x-sheetx">Close</button></div>
    <em class="tx-sub">${sizeN} ${esc(({humanoid:'humanoid',beast:'beast',brute:'monstrosity',dragon:'dragon',undead:'undead',ooze:'ooze',spider:'beast',flyer:'beast'})[f.kind]||f.kind||'creature')}${f.cr?` · CR ${esc(f.cr)}`:''}${f.hidden?' · hidden':''}</em><hr>
    <p><b>Armor Class</b> ${acOf(id)}</p><p><b>Hit Points</b> ${h.hp} / ${h.max}${h.thp?` (+${h.thp} temp)`:''}</p><p><b>Speed</b> ${f.speed||30} ft.${f.fly?`, fly ${f.fly} ft.`:''}</p><hr>
    <div class="tx-abl">${R.ABIL.map(a=>`<div><b>${AB[a]}</b><span>${sc[a]||10} (${sp(R.mod(sc[a]||10))})</span><em>save ${sp(R.monSave(f,a))}</em></div>`).join('')}</div><hr>
    ${line('Resistances',(m.res||[]).join(', '))}${line('Immunities',(m.imm||[]).join(', '))}${line('Vulnerabilities',(m.vul||[]).join(', '))}${line('Condition immunities',(m.cimm||[]).map(k=>R.COND[k]?R.COND[k].n:k).join(', '))}
    ${m.traits?`<p class="tx-tr">${esc(m.traits)}</p>`:''}<h4>Actions</h4>${multi.length?`<p><b><i>Multiattack.</i></b> ${multi.map(x=>`${x.multi} ${esc(x.n)} attacks`).join(' or ')}.</p>`:''}${(m.atks||[]).map(atk).join('')||'<p class="sub">No attacks set. Add them in Monsters.</p>'}
    ${m.spells&&m.spells.list&&m.spells.list.length?`<p><b><i>Spellcasting.</i></b> DC ${spellDC(id)}${m.spells.hit!==''&&m.spells.hit!=null?`, ${sg(+m.spells.hit)} to hit`:''}. ${['','d1','d2','d3'].map(p=>{const l=m.spells.list.filter(x=>(x.per||'')===p);return l.length?`<b>${p?rechTxt(p):'At will'}:</b> ${l.map(x=>esc(x.n)+(p&&!abilReady(id,{n:x.n,rech:p})?' (used)':'')).join(', ')}`:''}).filter(Boolean).join('; ')}</p>`:''}
    ${m.regen?`<p><b><i>Regeneration.</i></b> Regains ${m.regen} HP at the start of its turn.</p>`:''}${m.lres?`<p><b><i>Legendary Resistance (${lresLeft(id)}/${m.lres} left).</i></b> Used automatically when it fails a save against a leveled spell or a condition; undo it if you’d rather not.</p>`:''}
    ${m.reacts.length?`<h4>Reactions</h4>${m.reacts.map(o=>`<p><b><i>${esc(o.n)}.</i></b> ${esc(o.text||(o.kind==='parry'?`+${o.v||2} AC against one melee hit.`:''))}</p>`).join('')}`:''}
    ${m.leg?`<h4>Legendary Actions (${legLeft(id)}/${m.leg} left)</h4>${m.legActs.map(o=>`<p><b><i>${esc(o.n)}${(+o.cost||1)>1?` (Costs ${o.cost})`:''}.</i></b> ${esc(o.text||'')}</p>`).join('')}`:''}
    ${badgeList(id,true)}${loot.length?`<h4>Loot (hidden)</h4><ul class="tx-loot">${loot.map(x=>`<li>${esc(x.name)}${x.qty>1?' ×'+x.qty:''} <em>${esc(x.rarity||'')} · DC ${x.dc}${x.found?' · found':''}</em></li>`).join('')}</ul>`:''}
    <div class="tt-row"><button class="btn sm" data-tt="x-sheetact">Act as ${esc(f.name)}</button></div></div>`}

/* ======================= sight, cover, fog of war ======================= */
// map cells: 3 = shack wall (blocks sight, total cover), 2 = tree trunk (up to three-quarters cover, you can still see past it),
// 1 = boulder (half cover, you can see over it). Heavily obscured zones block sight but give no cover.
let sightG=null,sightSig='';
const zoneShape=f=>f.follow&&f.src&&center(f.src)?{...f.shape,ox:center(f.src).x,oz:center(f.src).z}:f.shape;
function grid(){if(!K.MAP)return null;const zs=Object.values(fxAll()).filter(f=>f.kind==='zone'&&f.shape&&f.obscure);const ill=Object.entries(fxAll()).filter(([,f])=>f.kind==='tok'&&f.shape==='illusion');const sig=zs.map(f=>JSON.stringify(zoneShape(f))).join('|')+'#'+ill.map(([k,f])=>k+f.x+','+f.z+(f.known||[]).join('.')).join('|');
  if(sightG&&sig===sightSig)return sightG;sightSig=sig;const W=K.W,D=K.D,t=new Uint8Array(W*D),ob=new Uint8Array(W*D);
  for(let z=0;z<D;z++)for(let x=0;x<W;x++){const c=K.MAP.cell(x,z);t[z*W+x]=c==='wall'?3:c==='tree'?2:c==='rock'?1:0}
  zs.forEach(f=>{const sh=zoneShape(f);for(let z=0;z<D;z++)for(let x=0;x<W;x++)if(cellIn(sh,x,z))ob[z*W+x]=1});const illK={};ill.forEach(([k,f])=>{if(f.x>=0&&f.z>=0&&f.x<W&&f.z<D){t[f.z*W+f.x]=4;illK[f.x+','+f.z]=f.known||[]}});return sightG={t,ob,W,D,illK}}
// walk the grid cells a line passes through; fn(x,z) returns true to stop
function cellsOn(ax,az,bx,bz,fn){let x=Math.floor(ax),z=Math.floor(az);const ex=Math.floor(bx),ez=Math.floor(bz),dx=bx-ax,dz=bz-az,sx=Math.sign(dx),sz=Math.sign(dz);
  const tdx=dx?Math.abs(1/dx):Infinity,tdz=dz?Math.abs(1/dz):Infinity;let tmx=dx?(sx>0?x+1-ax:ax-x)*tdx:Infinity,tmz=dz?(sz>0?z+1-az:az-z)*tdz:Infinity;
  for(let n=0;n<300;n++){if(fn(x,z))return true;if(x===ex&&z===ez)return false;if(tmx<tmz){tmx+=tdx;x+=sx}else{tmz+=tdz;z+=sz}}return false}
const cellsOf=id=>{const p=posOf(id),b=bigOf(id),o=[];if(p)for(let i=0;i<b;i++)for(let j=0;j<b;j++)o.push([p.x+i,p.z+j]);return o};
const cornersOf=(x,z,b=1,i=.1)=>[[x+i,z+i],[x+b-i,z+i],[x+i,z+b-i],[x+b-i,z+b-i]];
// can a line of sight run from a to b? skip: cell keys that never block (the viewer's own squares)
let viewer=null;
function sightClear(ax,az,bx,bz,skip,noOb){const g=grid();if(!g)return true;const ex=Math.floor(bx),ez=Math.floor(bz);
  return !cellsOn(ax,az,bx,bz,(x,z)=>{if(x<0||z<0||x>=g.W||z>=g.D)return false;const i=z*g.W+x;if(g.ob[i]&&!noOb)return true;if(skip&&skip.has(x+','+z))return false;if(x===ex&&z===ez)return false;if(g.t[i]===4)return !(viewer&&(g.illK[x+','+z]||[]).includes(viewer));return g.t[i]>=3})}
function seesCell(id,x,z){const c=center(id);if(!c)return false;const S=sensesOf(id);const dist=Math.hypot(x+.5-c.x,z+.5-c.z)*5;const skip=new Set(cellsOf(id).map(([a,b])=>a+','+b));
  const bs=S.blind&&dist<=S.blind+2.5;viewer=id;const ok=sightClear(c.x,c.z,x+.5,z+.5,skip,bs)||cornersOf(x,z).some(([px,pz])=>sightClear(c.x,c.z,px,pz,skip,bs));viewer=null;if(!ok)return false;
  if(bs)return true;return illum(x,z)>=1||dist<=S.dv+2.5}
const spiked=(a,b)=>Object.values(fxAll()).some(f=>f.kind==='mark'&&f.k==='mindspike'&&f.on===b&&f.src===a);
function sees(a,b){if(!a||!b||a===b)return true;const ca=conds(a);if(ca.has('blinded')||ca.has('unconscious'))return false;if(spiked(a,b))return true;if(conds(b).has('invisible')&&!marks(b).has('outlined')){const S=sensesOf(a),d=gapFt(a,b);if(!((S.blind&&d<=S.blind)||(S.tru&&d<=S.tru)))return false}
  return cellsOf(b).some(([x,z])=>seesCell(a,x,z))}
// cover, 2024 grid rules: from the attacker's best corner, lines to the four corners of the target's square
const COVR={none:0,half:1,three:2,total:3},COVAC={none:0,half:2,three:5,total:0},COVN={half:'Half cover',three:'Three-quarters cover',total:'Total cover'};
function lineBlock(ax,az,bx,bz,skip,occ){const g=grid();if(!g)return 0;let lv=0;cellsOn(ax,az,bx,bz,(x,z)=>{if(x<0||z<0||x>=g.W||z>=g.D)return false;const k=x+','+z;if(skip.has(k))return false;let v=g.t[z*g.W+x];if(v===4)v=0;if(!v&&occ[k])v=1;if(v>lv)lv=v;return lv>=3});return lv}
function grade(levels){const n=levels.length;const wall=levels.filter(v=>v>=3).length,tall=levels.filter(v=>v>=2).length,any=levels.filter(v=>v>=1).length;
  return wall===n?'total':tall>=3?'three':any>=1?'half':'none'}
function occMap(except){const o={};Object.keys(K.minis).forEach(id=>{if(except.includes(id)||!exists(id))return;cellsOf(id).forEach(([x,z])=>o[x+','+z]=id)});return o}
function coverOf(att,tgt,from){if(!att||!tgt||att===tgt)return 'none';const cA=from?(()=>{const b=bigOf(att),o=[];for(let i=0;i<b;i++)for(let j=0;j<b;j++)o.push([from.x+i,from.z+j]);return o})():cellsOf(att);const skipA=cA.map(([x,z])=>x+','+z),skipT=cellsOf(tgt).map(([x,z])=>x+','+z);const skip=new Set(skipA.concat(skipT));const occ=occMap([att,tgt]);
  const p=from||posOf(att),b=bigOf(att);if(!p)return 'none';let best='total';
  for(const [ax,az] of cornersOf(p.x,p.z,b,.05).concat([[p.x+b/2,p.z+b/2]]))for(const [tx,tz] of cellsOf(tgt)){const g=grade(cornersOf(tx,tz).map(([cx,cz])=>lineBlock(ax,az,cx,cz,skip,occ)));if(COVR[g]<COVR[best])best=g;if(best==='none')return best}
  return best}
// cover from a point (the center of a Fireball, the tip of a cone) to a creature
function coverFromPt(ox,oz,tgt){const skip=new Set(cellsOf(tgt).map(([x,z])=>x+','+z));const occ=occMap([tgt]);let best='total';
  for(const [tx,tz] of cellsOf(tgt)){const g=grade(cornersOf(tx,tz).concat([[tx+.5,tz+.5]]).map(([cx,cz])=>lineBlock(ox,oz,cx,cz,skip,occ)));if(COVR[g]<COVR[best])best=g}return best}
function ignoresCover(att,o){const pc=pcOf(att);if(!pc)return false;if(o.spell&&R.has(pc,/^Spell Sniper/i))return 'Spell Sniper';if(o.ranged&&!o.spell&&R.has(pc,/^Sharpshooter/i))return 'Sharpshooter';return false}
function coverAC(att,tgt,o={}){const c=coverOf(att,tgt,o.from);if(c==='none'||c==='total')return {c,v:0,why:''};const ig=ignoresCover(att,o);if(ig)return {c,v:0,why:`${COVN[c]} ignored (${ig})`};return {c,v:COVAC[c],why:`${COVN[c]}: +${COVAC[c]} AC`}}
function coverDex(ar,tgt){if(!ar||ar.t==='wall'||ar.t==='aura')return 0;const c=coverFromPt(ar.ox,ar.oz,tgt);return c==='half'?2:c==='three'?5:0}

// ---- senses: darkvision by species or stat block, blindsight, truesight ----
const SPECIES_DV={dwarf:120,orc:120,drow:120,'deep gnome':120,duergar:120,elf:60,gnome:60,tiefling:60,dragonborn:60,'half-elf':60,'half-orc':60,aasimar:60};
const senseC={};
function sensesOf(id){const now=Date.now();const c=senseC[id];if(c&&now-c.t<3000)return c.v;const tk=fxAll()[id];if(tk&&tk.kind==='tok'){const v={dv:tk.shape==='eye'?30:60,blind:0,tru:0};senseC[id]={t:now,v};return v}const pc=pcOf(id),f=foeOf(id);let txt='',dv=0;
  if(pc&&!f){txt=(pc.entries||[]).filter(e=>e.active!==false).map(e=>e.name+' '+(e.desc||'')+' '+(e.fx||[]).map(x=>x.n||'').join(' ')).join(' ');const sp=String(pc.cls||'').split('·')[0].trim().toLowerCase();Object.keys(SPECIES_DV).forEach(k=>{if(sp.includes(k))dv=Math.max(dv,SPECIES_DV[k])})}
  else if(f){const m=R.monOf(f);txt=JSON.stringify(f)+' '+(m.traits||'')+' '+(m.senses||'');dv=+(m.dv||0)}
  const g=re=>{const x=txt.match(re);return x?+x[1]:0};const v={dv:Math.max(dv,g(/Darkvision\s*(\d+)/i)),blind:g(/Blindsight\s*(\d+)/i),tru:g(/Truesight\s*(\d+)/i)};senseC[id]={t:now,v};return v}
// ---- light: the DM sets daylight, dim or dark; torches, campfires and spells add light ----
const ambient=()=>(fxAll().cfglight||{}).lvl||'bright';
const AMB={bright:'Daylight',dim:'Dim light',dark:'Darkness'};
let litC={t:0,v:[]};
function lights(){const now=Date.now();if(now-litC.t<150)return litC.v;const out=[];Object.entries(fxAll()).forEach(([k,f])=>{
    if(f.kind==='light'){if(f.on&&!exists(f.on))return;const c=f.on?center(f.on):{x:f.x+.5,z:f.z+.5};if(c)out.push({k,c,b:+f.b||0,d:+f.d||0,n:f.n,col:f.col||'#ffb050',on:f.on||null,fixed:!f.on})}
    else if(f.kind==='mark'&&f.k==='light'&&exists(f.on)){const c=center(f.on);if(c)out.push({k,c,b:20,d:20,n:'Light',col:'#fff2a0',on:f.on})}
    else if(f.kind==='mark'&&f.k==='burning'&&exists(f.on)){const c=center(f.on);if(c)out.push({k,c,b:30,d:30,n:'Immolation',col:'#ff8a3a',on:f.on})}
    else if(f.kind==='mark'&&f.k==='outlined'&&exists(f.on)){const c=center(f.on);if(c)out.push({k,c,b:0,d:10,n:'Faerie Fire',col:'#e0b8ff',on:f.on})}});
  litC={t:now,v:out};return out}
function illum(x,z){const a=ambient();if(a==='bright')return 2;let lv=a==='dim'?1:0;for(const L of lights()){const d=Math.hypot(x+.5-L.c.x,z+.5-L.c.z)*5;if(d<=L.b+2.5)return 2;if(d<=L.b+L.d+2.5)lv=1}return lv}
const LIGHTN=['Darkness','Dim light','Bright light'];
// ---- hearing ----
function hears(l,s){if(!l||!s)return true;const c=conds(l);if(c.has('deafened')||c.has('unconscious'))return false;return !Object.values(fxAll()).some(f=>f.kind==='zone'&&f.silence&&(inZone(f,l)||inZone(f,s)))}
// ---- fog of war: what the party can see together ----
const fogOn=()=>!!fxAll().cfgfog;
const LIGHTS=[{n:'Torch',b:20,d:20,carry:1,col:'#ffa040',info:'Bright 20 ft, dim 20 ft more. Click a creature to have it carry the torch.'},{n:'Lantern',b:30,d:30,carry:1,col:'#ffc060',info:'Bright 30 ft, dim 30 ft more.'},{n:'Campfire',b:20,d:20,col:'#ff8a30',info:'Bright 20 ft, dim 20 ft more, on the ground.'},{n:'Candle',b:5,d:5,col:'#ffd080',info:'Bright 5 ft, dim 5 ft more.'},{n:'Daylight (spell)',b:60,d:60,col:'#fff6d0',dispel:1,info:'Bright 60 ft, dim 60 ft more. Dispels Darkness it overlaps.'}];
let fogSeen=null,fogSig='',fogObj=null,fogT=0;
function partyEyes(){return Object.keys(B().pcs||{}).filter(id=>pcOf(id)&&!conds(id).has('unconscious')&&!conds(id).has('blinded')).concat(Object.entries(fxAll()).filter(([k,f])=>f.kind==='tok'&&f.shape==='eye'&&f.owner&&exists(f.owner)&&center(k)).map(([k])=>k))}
function fogCompute(){const g=grid();if(!g)return null;const eyes=partyEyes();const sig=eyes.map(id=>{const p=posOf(id);return id+p.x+','+p.z}).join('|')+sightSig+ambient()+lights().map(L=>L.c.x+','+L.c.z+','+L.b+','+L.d).join(';');
  if(fogSeen&&sig===fogSig)return fogSeen;fogSig=sig;const seen=new Uint8Array(g.W*g.D);
  eyes.forEach(id=>{for(let z=0;z<g.D;z++)for(let x=0;x<g.W;x++){const i=z*g.W+x;if(!seen[i]&&seesCell(id,x,z))seen[i]=1}});return fogSeen=seen}
const fogFor=()=>fogOn()&&(!K.isDM()||K.tv);
const revOf=()=>(fxAll().cfgfog||{}).rev||{};
function hideInOrder(id){if(!fogFor()||!foeOf(id))return false;if(revOf()[id]!=null)return false;return !seenByParty(id)}
let revSent=0;
function seenByParty(id){if(!fogOn())return true;if(!fogFor()&&!K.isDM())return true;const s=fogCompute();if(!s)return true;if(conds(id).has('invisible')&&!marks(id).has('outlined'))return false;return cellsOf(id).some(([x,z])=>s[z*K.W+x])}
let ptPool=[],lastAmb='';
function lightTick(){const T=K.T;let changed=false;const a=ambient();
  if(a!==lastAmb){lastAmb=a;const k={bright:1,dim:.45,dark:.14}[a];K.scene.traverse(o=>{if(o.isLight&&!o.userData.tx){if(o.userData.base==null)o.userData.base=o.intensity;o.intensity=o.userData.base*k}});if(K.scene.fog){if(K.scene.fog.userData==null)K.scene.fog.userData={};const c0=K.scene.fog.userData.c0||(K.scene.fog.userData.c0=K.scene.fog.color.clone());K.scene.fog.color.copy(c0).multiplyScalar(k===1?1:k+.15)}
    if(K.scene.background&&K.scene.background.isColor){K.scene.userData.bg0=K.scene.userData.bg0||K.scene.background.clone();K.scene.background.copy(K.scene.userData.bg0).multiplyScalar(k===1?1:k+.15)}changed=true}
  const L=a==='bright'?[]:lights().slice(0,8);
  while(ptPool.length<L.length){const p=new T.PointLight('#ffb050',0,10,1);p.userData.tx=1;const fl=new T.Mesh(new T.SphereGeometry(.12,10,8),new T.MeshBasicMaterial({color:'#ffd080'}));fl.visible=false;p.userData.fl=fl;K.root.add(p);K.root.add(fl);ptPool.push(p)}
  ptPool.forEach((p,i)=>{const l=L[i];if(!l){if(p.intensity){p.intensity=0;p.userData.fl.visible=false;changed=true}return}const y=l.on?1.4:.6;const ch=p.position.x!==l.c.x||p.position.z!==l.c.z||!p.intensity;p.color.set(l.col);p.distance=(l.b+l.d)/5+1;p.intensity=l.b?4:1.6;p.position.set(l.c.x,y,l.c.z);p.userData.fl.visible=!!l.fixed;p.userData.fl.position.set(l.c.x,.25,l.c.z);p.userData.fl.material.color.set(l.col);if(ch)changed=true});
  return changed}
let orphT=0,orphPrev='';let legPick=null;const secondSkip=new Set();
function orphans(){if(!K.isDM()||K.tv||!K.ready||Date.now()-orphT<4000)return;orphT=Date.now();if(!party().length||!B().pcs)return;
  {const fix=Object.entries(fxAll()).filter(([k,f])=>f.kind==='tok'&&f.owner&&pcOf(f.owner)&&!foeOf(f.owner)&&!k.startsWith(f.owner+':'));
    if(fix.length){const add=[],del=[];fix.forEach(([k,f])=>{const nk=f.owner+':'+(f.shape||'tok')+rid().slice(0,4);add.push({...f,id:nk});del.push(k)});
      act({fx:{add,del},noundo:true}).then(()=>{if(actorPick&&del.includes(actorPick))actorPick=null});return}}
  const dead=Object.entries(fxAll()).filter(([k,f])=>!k.startsWith('cfg')&&((f.kind==='tok'&&f.owner&&!exists(f.owner))||(f.on&&!exists(f.on)&&['cond','mark','light','hit'].includes(f.kind)))).map(([k])=>k).sort();
  const sig=dead.join(',');if(dead.length&&sig===orphPrev){orphPrev='';act({fx:{del:dead},noundo:true})}else orphPrev=sig}
function fogTick(dt){fogT-=dt;if(fogT>0)return false;fogT=.25;const T=K.T;orphans();let changed=lightTick();
  if(!fogOn()&&ambient()==='bright'){if(fogObj){K.root.remove(fogObj);fogObj=null;changed=true}Object.values(K.minis).forEach(m=>{if(m.fogHid){m.g.visible=true;m.fogHid=false;changed=true}});return changed}
  const seen=fogCompute();if(!seen)return changed;const W=K.W,D=K.D;const hide=fogFor()||(!fogOn()&&false);
  if(!fogObj){const data=new Uint8Array(W*D*4);const tex=new T.DataTexture(data,W,D);tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearFilter;
    fogObj=new T.Mesh(new T.PlaneGeometry(W,D),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}));fogObj.rotation.x=-Math.PI/2;fogObj.position.set(W/2,.045,D/2);fogObj.renderOrder=5;fogObj.userData.sig='';K.root.add(fogObj)}
  const sig=fogSig+(hide?1:0);if(fogObj.userData.sig!==sig){fogObj.userData.sig=sig;const tex=fogObj.material.map,d=tex.image.data;
    const off=!fogOn();for(let z=0;z<D;z++)for(let x=0;x<W;x++){const i=((D-1-z)*W+x)*4;d[i]=12;d[i+1]=16;d[i+2]=30;d[i+3]=seen[z*W+x]?0:off?60:(hide?200:80)}tex.needsUpdate=true;changed=true}
  if(K.isDM()&&!K.tv&&Date.now()-revSent>3000){const rev=revOf();const newly=Object.keys(K.minis).filter(id=>foeOf(id)&&rev[id]==null&&seenByParty(id));if(newly.length){revSent=Date.now();const r2={...rev};newly.forEach(id=>r2[id]=round());act({fx:{add:[{...fxAll().cfgfog,id:'cfgfog',rev:r2}]},noundo:true})}}
  Object.entries(K.minis).forEach(([id,m])=>{if(!foeOf(id))return;const show=!hide||seenByParty(id)||revOf()[id]===round()&&K.inCombat();if(!show&&m.g.visible){m.g.visible=false;m.fogHid=true;changed=true}else if(show&&m.fogHid){m.g.visible=true;m.fogHid=false;changed=true}});
  return changed}

// ---- Silence and spells with a Verbal component ----
const NOV=new Set(['Minor Illusion','True Strike','Catapult','Mind Spike','Message']);
const needsV=n=>!NOV.has(n);
function silenced(id){if(marks(id).has('silenced'))return 'Silenced';const z=Object.values(fxAll()).find(f=>f.kind==='zone'&&f.silence&&inZone(f,id));return z?'inside '+z.n:''}
function subtleOK(pc){return pc&&(R.has(pc,/Subtle Spell/i)||/Subtle Spell/i.test(JSON.stringify((pc.dnd||{}).acts||[])))}
/* ======================= monster abilities ======================= */
// recharge and per-day uses, legendary actions and resistance, monster reactions, spellcasting, regeneration
const RECH=[['','Every turn'],['5','Recharge 5–6'],['6','Recharge 6'],['4','Recharge 4–6'],['d1','1/day'],['d2','2/day'],['d3','3/day']];
const rechTxt=r=>(RECH.find(x=>x[0]===String(r||''))||['',''])[1];
const spentN=(id,n)=>Object.values(fxAll()).filter(x=>x.kind==='spent'&&x.on===id&&x.n===n).length;
function abilReady(id,x){if(!x||!x.rech)return true;const r=String(x.rech);if(r[0]==='d')return spentN(id,x.n)<+r.slice(1);return spentN(id,x.n)===0}
const spendFx=(id,x)=>x&&x.rech?[{id:'u'+rid(),kind:'spent',on:id,n:x.n,rech:String(x.rech),r0:round()}]:[];
const legLeft=id=>{const f=foeOf(id);if(!f)return 0;const m=R.monOf(f);return Math.max(0,m.leg-Object.values(fxAll()).filter(x=>x.kind==='la'&&x.on===id).reduce((a,x)=>a+(+x.cost||1),0))};
const lresLeft=id=>{const f=foeOf(id);if(!f)return 0;return Math.max(0,R.monOf(f).lres-Object.values(fxAll()).filter(x=>x.kind==='lres'&&x.on===id).length)};
// spells a monster can cast: "At will: A, B" / "1/day each: C"
function monSpells(id){const f=foeOf(id);if(!f)return [];const sp=R.monOf(f).spells;if(!sp||!sp.list)return [];return sp.list.map(x=>({...x,rule:R.spellBy(x.n)}))}
// start of a monster's own turn: legendary actions come back, recharges roll, regeneration
async function monTurnStart(id){const f=foeOf(id);if(!f||!K.isDM()||K.tv)return;const m=R.monOf(f);const del=[],lab=[],hp=[];
  Object.entries(fxAll()).forEach(([k,x])=>{if(x.on!==id)return;if(x.kind==='la')del.push(k);if(x.kind==='spent'&&/^\d$/.test(x.rech||'')){const v=K.rollValues([{t:'d6',n:1}])[0].v;if(v>=+x.rech){del.push(k);lab.push(`${x.n} recharges (rolled ${v})`)}else lab.push(`${x.n} doesn’t recharge (rolled ${v})`)}});
  const h=hpOf(id);if(m.regen&&h&&h.hp>0&&h.hp<h.max&&!Object.values(fxAll()).some(x=>x.k==='noregen'&&x.on===id)){hp.push({id,heal:m.regen});lab.push(`regains ${m.regen} HP (Regeneration)`)}
  Object.entries(fxAll()).forEach(([k,x])=>{if(x.k==='noregen'&&x.on===id){del.push(k);if(m.regen)lab.push('no Regeneration this turn (acid or fire)')}});
  if(del.length||hp.length||lab.length)await act({who:id,label:lab.length?`${nameOf(id)}: ${lab.join('; ')}`:'',fx:{del},hp,noundo:!hp.length})}

const SKILLS={acrobatics:'dex','animal-handling':'wis',arcana:'int',athletics:'str',deception:'cha',history:'int',insight:'wis',intimidation:'cha',investigation:'int',medicine:'wis',nature:'int',perception:'wis',performance:'cha',persuasion:'cha',religion:'int','sleight-of-hand':'dex',stealth:'dex',survival:'wis'};
const ABN={str:'Strength',dex:'Dexterity',con:'Constitution',int:'Intelligence',wis:'Wisdom',cha:'Charisma'};
const capW=x=>x.replace(/(^|-)([a-z])/g,(m,a,b)=>(a?' ':'')+b.toUpperCase());
const passWT=id=>Object.values(fxAll()).some(f=>f.kind==='zone'&&f.n==='Pass without Trace'&&inZone(f,id)&&(!f.src||sideOf(f.src)===sideOf(id)));
const diceOf=str=>{const p=R.parseDice(String(str||''));return {dice:(p.dice||[]).map(d=>({t:d.t,n:d.n})),mod:p.mod||0}};
function trayInfo(who,purpose,sub,target){
  const pc=who?pcOf(who):null,f=who?foeOf(who):null;const o={parts:[],dice:[],opt:[],adv:[],dis:[],subs:[],sub:sub||'',base:[{t:'d20',n:1}],kind:'check',dt:{},label:'',note:''};
  const add=(l,v)=>{if(v)o.parts.push({l,v:+v})};
  const abm=ab=>pc&&!f?R.abMod(pc,ab):f?Math.floor(((R.monOf(f).scores||{})[ab]||10)/2)-5:0;
  const pb=pc&&!f?R.profOf(pc):0;const c=who?conds(who):new Set(),m=who?marks(who):new Set();
  const entTxt=pc?(pc.entries||[]).filter(e=>e.active!==false).map(e=>e.name+' '+(e.desc||'')+' '+(e.fx||[]).map(x=>(x.v||'')+' '+(x.n||'')).join(' ')).join(' | '):'';
  const d20test=()=>{if(who&&exPen(who))add('Exhaustion',exPen(who));if(m.has('inspired'))o.opt.push({t:'d10',l:'Bardic Inspiration'})};
  const checkEff=()=>{d20test();if(m.has('killer'))o.dis.push('Phantasmal Killer');const sab=purpose==='skill'?SKILLS[sub]:sub;if(sab==='str'||purpose==='skill'&&SKILLS[o.sub]==='str'){if(m.has('enfeebled'))o.dis.push('Ray of Enfeeblement');if(m.has('enlarged'))o.adv.push('Enlarged');if(m.has('reduced'))o.dis.push('Reduced')}if(m.has('guidance'))o.dice.push({t:'d4',n:1,l:'Guidance'});if(c.has('poisoned'))o.dis.push('Poisoned');
    if(c.has('frightened')){const fr=Object.values(fxAll()).find(x=>x.kind==='cond'&&x.k==='frightened'&&x.on===who);if(!fr||!fr.src||fr.src==='manual'||!exists(fr.src)||sees(who,fr.src))o.dis.push('Frightened (source in sight)')}
    if(pc)(pc.entries||[]).forEach(e=>{if(e.active===false)return;(e.fx||[]).forEach(x=>{if((x.w==='check'||x.w==='skill')&&/^[+-]?\d+$/.test(String(x.v||'').trim()))add(e.name,+x.v)})})};
  if(purpose==='skill'){o.subs=Object.keys(SKILLS).map(k=>[k,capW(k)]);const k=SKILLS[sub]?sub:'perception';o.sub=k;const ab=SKILLS[k];add(ABN[ab],abm(ab));
    const sk=(pc&&pc.dnd&&pc.dnd.skills)||{};const fl=+(typeof sk[k]==='object'?(sk[k]||{}).prof:sk[k])||0;if(fl)add(fl>=2?'Expertise':'Proficiency',pb*fl);else if(pc&&pc.dnd&&pc.dnd.half)add('Jack of All Trades',Math.floor(pb/2));
    if(k==='stealth'&&who&&passWT(who))add('Pass without Trace',10);
    if(k==='stealth'&&/disadvantage on stealth/i.test(entTxt)&&!/no disadvantage on stealth/i.test(entTxt))o.dis.push('armor');o.label=capW(k)+' check';checkEff()}
  else if(purpose==='ability'){o.subs=Object.entries(ABN);const ab=ABN[sub]?sub:'str';o.sub=ab;add(ABN[ab],abm(ab));if(pc&&pc.dnd&&pc.dnd.half)add('Jack of All Trades',Math.floor(pb/2));o.label=ABN[ab]+' check';checkEff()}
  else if(purpose==='save'){o.subs=Object.entries(ABN).concat([['death','Death save']]);const ab=ABN[sub]||sub==='death'?sub:'dex';o.sub=ab;o.kind='save';
    if(ab==='death'){o.label='Death save';if(/Unbroken Circle/i.test(entTxt))o.adv.push('Unbroken Circle (all seven within 60 ft)');o.note='10 or higher is a success; 20 heals you to 1 HP; 1 counts as two failures.'}
    else{const v=pc&&!f&&pc.saves&&pc.saves[ab]!=null?+pc.saves[ab]:f?R.monSave(f,ab):abm(ab);add(`${ABN[ab]} save${pc&&!f?' (sheet, with items)':''}`,v);d20test();if(m.has('blessed'))o.dice.push({t:'d4',n:1,l:'Bless'});
      if(who){const sa=saveAdv(who,ab);o.adv.push(...sa.adv);o.dis.push(...sa.dis);if(autoFail(who,ab))o.note=`${nameOf(who)} automatically fails ${ABN[ab]} saves right now.`}
      if(/Magic Resistance|Gnome Cunning/i.test(entTxt)&&['int','wis','cha'].includes(ab))o.opt.push({l:'Gnome Cunning: Advantage against magic',adv:1})}
    o.label=o.label||`${ABN[ab]} save`}
  else if(purpose==='attack'||purpose==='damage'){const ws=who?weaponList(who):[];const spells=pc?((pc.dnd||{}).spells||[]).map(x=>R.spellBy(x.n)).filter(x=>x&&(purpose==='attack'?x.atk:x.dmg)):[];
    o.subs=ws.map(w=>['w:'+w.key,`${w.name} (${sg(w.hit)}${purpose==='damage'?', '+(w.dice||'')+(w.dmgBonus?sg(w.dmgBonus):''):''})`]);if(purpose==='attack'&&who&&spellAtkOf(who)!=null&&pc)o.subs.push(['spell','Spell attack ('+sg(spellAtkOf(who))+')']);spells.forEach(x=>o.subs.push(['s:'+x.n,x.n]));if(!o.subs.length)o.subs=[['','Nothing on the sheet']];
    const pick=o.subs.some(([k])=>k===sub)?sub:o.subs[0][0];o.sub=pick;const w=ws.find(x=>'w:'+x.key===pick);const sp=pick.startsWith('s:')?R.spellBy(pick.slice(2)):null;
    if(purpose==='attack'){o.kind='hit';if(w){add(w.name+' to hit',w.hit);o.label=w.name+' attack'}else if(pick==='spell'||sp){add('Spell attack',spellAtkOf(who));o.label=(sp?sp.n:'Spell')+' attack'}
      d20test();if(m.has('blessed'))o.dice.push({t:'d4',n:1,l:'Bless'});if(who){const at=target&&exists(target)?advFor(who,target,{dist:gapFt(who,target),ranged:!!(w&&(w.ranged||(!w.reach&&w.range))),range:w&&w.range,weapon:!!w,w,spell:!w}):advFor(who,who,{});o.adv.push(...at.adv.filter(x=>!/target|Vex/.test(x)||target));o.dis.push(...at.dis.filter(x=>!/target|long range|enemy within/.test(x)||target))}
      if(target&&exists(target)&&who){const cv=coverAC(who,target,{ranged:!!(w&&w.ranged),spell:!w});if(cv.why)o.note=cv.why}}
    else{o.kind='dmg';if(w){const d=diceOf(w.dice||'1d4');o.base=d.dice;o.base.forEach(x=>o.dt[x.t]=w.type);add('Modifier',(w.dmgBonus||0));o.label=w.name+' damage'}
      else if(sp){o.base=[];(sp.dmg||[]).forEach(([dd,ty])=>{const d=diceOf(dd);d.dice.forEach(x=>{o.base.push(x);o.dt[x.t]=ty});if(d.mod)add('Spell',d.mod)});o.label=sp.n+' damage';if(sp.cant)o.note='Cantrip dice grow at levels 5, 11 and 17: add dice if yours have.'}}}
  else if(purpose==='init'){o.label='Initiative';if(pc&&!f)add('Initiative (sheet)',+pc.init||0);else add('Dexterity',abm('dex'));if(/advantage on initiative/i.test(entTxt))o.adv.push('advantage on initiative (gear)');if(who&&exPen(who))add('Exhaustion',exPen(who))}
  else{o.label='Roll';o.base=[];o.kind='plain'}
  o.total=o.parts.reduce((a,x)=>a+x.v,0);return o}
// roll a skill check with everything the dice tray would add
function rollSkill(who,skill,typed,disWhy){const info=trayInfo(who,'skill',skill);if(disWhy)info.dis.push(disWhy);const mode=info.adv.length&&!info.dis.length?'adv':info.dis.length&&!info.adv.length?'dis':'';
  const r=typed?{kept:typed,vals:[typed]}:d20(mode);const extra=info.dice.reduce((a,d)=>a+K.rollValues([{t:d.t,n:d.n}]).reduce((x,y)=>x+y.v,0),0);
  const total=r.kept+info.total+extra;return {total,txt:`${capW(skill)} ${total}${typed?'':' (d20 '+r.vals.map(v=>v&&v.v!=null?v.v:v).join('/')+(mode?' '+(mode==='adv'?'Adv':'Dis'):'')+')'}`}}
const SKSETS={search:['perception','insight','medicine','survival'],study:['investigation','arcana','history','nature','religion'],influence:['persuasion','deception','intimidation','performance','animal-handling']};
/* ======================= hover info ======================= */
function tipExtra(c){if(!c)return '';const out=[];
  {const t=K.MAP&&K.MAP.cell(c.x,c.z);if(t==='water')out.push(`<span class="tt-zone"><b>${deepOn()?'Deep water':'Shallow water'}</b>: ${deepOn()?'swimming: each foot costs 1 extra foot without a swim speed. Dive to go under: hold your breath (1 + CON modifier minutes), then 1 Exhaustion each turn. Underwater: most melee weapons and ranged attacks have Disadvantage, ranged attacks miss beyond normal range, Resistance to fire.':'wading: difficult terrain (1 extra foot per foot).'}</span>`);
    if(CLIMBH[t])out.push(`<span class="tt-zone"><b>Climbable</b>: stand next to it and use Climb (up to ${CLIMBH[t]} ft). Each foot costs 1 extra foot without a climb speed.</span>`)}
  {const id=K.miniAt({clientX:K._mx,clientY:K._my});if(id&&exists(id)&&!tokOf(id)&&(K.isDM()||!isFoe(id))){const bits=[`passive Perception ${passivePer(id)}`];const sz=sizeOf(id);if(sz!==baseSize(id))bits.push(`${SZN[sz]} (was ${SZN[baseSize(id)]})`);const cl=climbOf(id);if(cl&&+cl[1].ft)bits.push(`${posOf(id).fly?'flying':'climbing'} ${cl[1].ft} ft up`);if(underwater(id))bits.push('underwater');out.push(`<span class="tt-zone"><b>${esc(nameOf(id))}</b>: ${bits.join(' · ')}</span>`)}}Object.values(fxAll()).forEach(f=>{if(f.kind!=='zone'||!f.shape)return;const sh=f.follow&&f.src&&center(f.src)?{...f.shape,ox:center(f.src).x,oz:center(f.src).z}:f.shape;if(!cellIn(sh,c.x,c.z))return;
    const sp=R.spellBy(f.spell||f.n)||{};const what=[];if(f.obscure)what.push('Heavily obscured: creatures inside are effectively Blinded to things beyond it.');if(f.start)what.push(`Start a turn here: ${AB[f.start.save]} save DC ${f.dc}${f.start.note?'. '+f.start.note:''}`);if(f.end)what.push(`End a turn here or next to it: ${f.end.dmg.map(d=>d.join(' ')).join(' + ')}${f.end.save?`, ${AB[f.end.save]} save DC ${f.dc} for half`:''}.`);
    if(!what.length&&sp.note)what.push(sp.note);out.push(`<span class="tt-zone"><b>${esc(f.n)}</b>${f.src?` (${esc(nameOf(f.src))})`:''}: ${esc(what.join(' ')||'Lingering magic.')}</span>`)});
  if(act0&&act0.sp&&act0.sp.area&&act0.step==='aim'){const ar=areaAt(c);if(ar){const ins=inside(ar);out.push(`<span class="tt-zone"><b>${esc(act0.sp.n)}</b>: ${ar.far?'out of range':ins.length?'catches '+esc(ins.map(nameOf).join(', ')):'nobody inside'}</span>`)}}
  if(fogFor()){const sn=fogCompute();if(sn&&!sn[c.z*K.W+c.x])out.push('<span class="tt-zone"><b>Out of sight</b>: nobody in the party can see this square.</span>')}
  if(ambient()!=='bright'){const lv=illum(c.x,c.z);out.push(`<span class="tt-zone"><b>${LIGHTN[lv]}</b>: ${lv===2?'everyone can see here.':lv===1?'lightly obscured (Disadvantage on Perception checks that rely on sight).':'only darkvision (or blindsight) sees here, and darkvision sees it as dim light.'}</span>`)}
  const il=Object.values(fxAll()).find(f=>f.kind==='tok'&&f.shape==='illusion'&&f.x===c.x&&f.z===c.z);if(il&&(K.isDM()||(il.known||[]).includes(K.myId())))out.push('<span class="tt-zone"><b>Illusion</b>: Minor Illusion image. It hides what’s behind it until someone sees through it.</span>');
  if(act0&&act0.who&&(act0.type==='attack'||(act0.sp&&act0.sp.tg&&!act0.sp.area))&&act0.step==='aim'){const id=K.miniAt({clientX:K._mx,clientY:K._my})||Object.entries(K.occupied()).find(([k])=>k===c.x+','+c.z)?.[1]?.id;
    if(id&&id!==act0.who){const cv=coverOf(act0.who,id);const seen=sees(act0.who,id);out.push(`<span class="tt-zone"><b>${esc(nameOf(id))}</b>: ${cv==='none'?'no cover':COVN[cv]+(cv==='total'?' (can’t be targeted)':cv==='half'?' (+2 AC, +2 DEX saves)':' (+5 AC, +5 DEX saves)')}${seen?'':' · out of sight'}</span>`)}}
  const sil=Object.values(fxAll()).find(f=>f.kind==='zone'&&f.silence&&cellIn(zoneShape(f),c.x,c.z));if(sil&&!out.some(x=>x.includes('Silence')))out.push(`<span class="tt-zone"><b>${esc(sil.n)}</b>: no sound. Creatures inside are Deafened, immune to thunder damage, and can’t cast spells with a Verbal component.</span>`);
  return out.join('')}
/* ======================= keyboard ======================= */
// WASD pan, Q/E turn, Space ends the turn; more in the guide
function key(e){const tag=(e.target&&e.target.tagName)||'';if(/INPUT|TEXTAREA|SELECT/.test(tag)||e.ctrlKey||e.metaKey||e.altKey)return false;const k=e.key.toLowerCase();const c3=K.cam3;const step=Math.max(.4,c3.dist*.05);
  const fx=-Math.sin(c3.yaw),fz=-Math.cos(c3.yaw);const click=sel=>{const b=K.el.querySelector(sel);if(b){b.click();return true}return false};
  switch(k){
    case 'w':K.camSlide(0,60);break;case 's':K.camSlide(0,-60);break;case 'a':K.camSlide(60,0);break;case 'd':K.camSlide(-60,0);break;
    case 'q':if(!e.repeat)K.camTurn(-Math.PI/4);break;case 'e':if(!e.repeat)K.camTurn(Math.PI/4);break;
    case ' ':{e.preventDefault();const cur=K.curId();if(!cur||!K.inCombat())return true;if(K.isDM()){H().rpc('dm_board',{pin:H().pin(),bid:K.BID(),op:'next',a:{}}).then(()=>K.poll(true)).catch(x=>H().toast(String(x.message||x),true))}else if(cur===K.myId())K.pOp('end',{});else H().toast('It isn’t your turn.',true);break}
    case 'f':{const id=actor()||K.curId();const c=id&&center(id);if(c)K.flyTo(c.x,c.z);break}
    case 'r':click('[data-tt="reset"]');break;case 't':click('[data-tt="top"]');break;case 'g':click('[data-tt="grid"]');break;case 'm':click('[data-tt="measure"]');break;
    case 'x':click('[data-tt="tray"]');break;
    case '1':menu=menu==='attack'?null:'attack';K.panel();break;case '2':menu=menu==='castA'?null:'castA';K.panel();break;case '3':menu=menu==='castB'?null:'castB';K.panel();break;
    case 'c':menu=menu==='cond'?null:'cond';K.panel();break;case 'z':if((B().undo||[]).length)act({undo:true});break;
    case '?':case 'h':helpOpen=!helpOpen;K.panel();break;
    default:return false}
  return true}
/* ======================= UI hook ======================= */
function ui(a,b,ev){if(!a.startsWith('x-'))return false;const who=actor();
  if(!who&&/^x-(more|menu|atk|cast|umode|offhand|smshove|dash)$/.test(a)){const me=K.myId();H().toast(K.isDM()?'Pick a creature on the map first.':`${me?nameOf(me):'Your character'} isn’t on the map. Drag them onto the table first.`,true);return true}
  switch(a){
    case 'x-stat':{const f=foeOf(who);if(!f)break;const m=R.monOf(f);const k=b.dataset.k,v=b.dataset.v;const cur=(m[k]||[]).slice();const i=cur.indexOf(v);if(i>=0)cur.splice(i,1);else cur.push(v);
      sendFoe(who,{[k]:cur});break}
    case 'x-statsave':{const f=foeOf(who);if(!f)break;const q=x=>+((K.el.querySelector('#tx-st-'+x)||{}).value);const saves={};R.ABIL.forEach(x=>{const v=q('sv-'+x);if(!isNaN(v))saves[x]=v});
      const patch={ac:q('ac')||f.ac,max:q('max')||f.max,speed:q('speed')||f.speed,saves,scores:R.monOf(f).scores};if(patch.max<f.hp)patch.hp=patch.max;sendFoe(who,patch,'Monster stats saved.');break}
    case 'x-opp':{const o=opps.splice(+b.dataset.i,1)[0];if(!o)break;const w=weaponList(o.att).filter(x=>x.reach).sort((p,q)=>(q.held-p.held))[0];if(!w)break;actorPick=o.att;startAttack(o.att,w);act0.opp=1;act0.tg=[o.tgt];act0.title='Opportunity attack';goConfirm();break}
    case 'x-oppno':opps.splice(+b.dataset.i,1);K.panel();break;
    case 'x-mb':mbOpen=!mbOpen;helpOpen=false;mbEdit=null;if(mbOpen&&!mbLib)mbLoad();K.panel();break;
    case 'x-mbrollhp':mbRollHP=b.checked;return true;
    case 'x-mbnew':mbEdit=newMon();K.panel();break;
    case 'x-mbstart':{const t=STARTERS[+b.dataset.i];mbEdit={...newMon(),...JSON.parse(JSON.stringify(t)),saves:{...(t.saves||{})},res:[...(t.res||[])],imm:[...(t.imm||[])],vul:[...(t.vul||[])],cimm:[...(t.cimm||[])],id:'m'+rid()};K.panel();break}
    case 'x-mbedit':{const m=mbLib.find(x=>x.id===b.dataset.id);if(m){mbEdit=JSON.parse(JSON.stringify(m));K.panel()}break}
    case 'x-mbdup':{const m=mbLib.find(x=>x.id===b.dataset.id);if(m){mbLib.push({...JSON.parse(JSON.stringify(m)),id:'m'+rid(),name:m.name+' (copy)'});mbSave('Duplicated.');K.panel()}break}
    case 'x-mbdel':{const m=mbLib.find(x=>x.id===b.dataset.id);if(m&&confirm(`Delete ${m.name} from your library?`)){mbLib=mbLib.filter(x=>x.id!==m.id);mbSave('Deleted.');K.panel()}break}
    case 'x-mbadd':K.el.querySelectorAll('[data-mbc]').forEach(i=>mbCount[i.dataset.mbc]=+i.value||1);mbAdd(b.dataset.id);break;
    case 'x-mbback':mbEdit=null;K.panel();break;
    case 'x-mbsave':{mbRead();const m=mbEdit;const i=mbLib.findIndex(x=>x.id===m.id);if(i>=0)mbLib[i]=m;else mbLib.push(m);mbLib.sort((p,q)=>p.name.localeCompare(q.name));mbEdit=null;mbSave(`${m.name} saved.`);K.panel();break}
    case 'x-mbchip':{mbRead();const k=b.dataset.k,v=b.dataset.v;const L=mbEdit[k]=mbEdit[k]||[];const i=L.indexOf(v);if(i>=0)L.splice(i,1);else L.push(v);K.panel();break}
    case 'x-mbatk':mbRead();mbEdit.atks.push({n:'Attack',kind:'melee',hit:3,dmg:'1d6+1',type:'slashing',reach:5});K.panel();break;
    case 'x-mbatkdel':mbRead();mbEdit.atks.splice(+b.dataset.i,1);K.panel();break;
    case 'x-mbloot':mbRead();(mbEdit.loot=mbEdit.loot||[]).push({name:'',qty:1,rarity:'common'});K.panel();break;
    case 'x-mblootdel':mbRead();mbEdit.loot.splice(+b.dataset.i,1);K.panel();break;
    case 'x-mbpaste':mbPaste=!mbPaste;K.panel();break;
    case 'x-mbparse':{const v=(K.el.querySelector('#tx-mbtext')||{}).value;if(!v){H().toast('Paste a stat block first.',true);break}mbEdit=mbParse(v);mbPaste=false;K.panel();H().toast('Read it: check the numbers, then Save.');break}
    case 'x-bonusatk':{const ua=weaponList(who).find(w=>w.unarmed);if(!ua)break;startAttack(who,ua);act0.flurry=b.dataset.v==='martial'?'ma':1;act0.title=b.dataset.v==='martial'?'Martial Arts strike: pick a target':'Flurry of Blows: pick a target';break}
    case 'x-offhand':{const pc=pcOf(who);const lights=weaponList(who).filter(w=>w.light&&!w.unarmed);const last=lights.find(w=>w.key===lastW[who]);const w=lights.find(x=>x.key!==(last||lights[0]).key&&!x.held)||lights.find(x=>x!==last)||lights[1];
      const nick=w.mastery==='nick'||lights.some(x=>x.mastery==='nick');const tw=R.has(pc,/Two-Weapon Fighting/i);const am=R.abMod(pc,w.ability||'str');const ow={...w,name:w.name+' (off hand)',dmgBonus:tw?w.dmgBonus:Math.min(0,am)+(w.magic||0)};
      startAttack(who,ow);act0.offhand=nick?'nick':'bonus';act0.title='Off-hand attack: pick a target';if(nick)atkCount().once.nick=1;break}
    case 'x-smshove':act0={type:'shove',who,title:'Shield Master Shove: pick a creature within 5 ft',step:'aim',tg:[],col:'#d8a040',w:{reach:5,name:'Shield'},opt:'push',bonus:1};K.panel();break;
    case 'x-dash':K.pOp('use',{id:who,what:'dash',on:true},'Dashing: double movement');break;
    case 'x-lootx':lootFor=null;K.panel();break;
    case 'x-search':{const me=K.myId(),c=pcOf(me);const typed=+((K.el.querySelector('#tx-inv')||{}).value||0);let tot=typed;if(!tot){const v=K.rollValues([{t:'d20',n:1}]);tot=v[0].v+(c?invBonus(c):0)+exPen(me);const rr=show(v,c?invBonus(c):0,'Investigation',{kind:'check',whoId:me,who:nameOf(me)});if(rr)K.pOp('roll',{roll:rr})}
      H().rpc('p_loot_search',{bid:K.BID(),actor:me,foe:lootFor,total:tot}).then(r=>{H().toast(r&&r.length?`Found: ${r.map(x=>x.name).join(', ')}`:`${tot}: nothing new.`);K.poll(true)}).catch(e=>H().toast(/p_loot/.test(String(e.message))?'Run fix-29 in Supabase to search bodies.':String(e.message||e),true));break}
    case 'x-take':H().rpc('p_loot_take',{bid:K.BID(),actor:K.myId(),foe:lootFor,idx:+b.dataset.i}).then(()=>{H().toast('Added to your inventory.');K.poll(true)}).catch(e=>H().toast(String(e.message||e),true));break;
    case 'x-sheetx':K.deselect();K.panel();break;
    case 'x-sheetact':actorPick=K.sel;K.panel();break;
    case 'x-help':helpOpen=!helpOpen;K.panel();break;
    case 'x-menu':menu=menu===b.dataset.v?null:b.dataset.v;K.panel();break;
    case 'x-who':break;
    case 'x-atk':{if(!who)break;const v=b.dataset.v;if(v==='martial'){const ua=weaponList(who).find(w=>w.unarmed);startAttack(who,ua);act0.flurry='ma';act0.title='Martial Arts strike: pick a target';break}if(v==='flurry'){const ua=weaponList(who).find(w=>w.unarmed);startAttack(who,ua);act0.flurry=1;act0.title='Flurry of Blows: pick a target';break}
      const w=weaponList(who).find(x=>x.key===v);if(w){lastW[who]=w.key;startAttack(who,w)}break}
    case 'x-catk':{const hit=+((K.el.querySelector('#tx-ca-hit')||{}).value||0),dmg=(K.el.querySelector('#tx-ca-dmg')||{}).value||'1d6',t=(K.el.querySelector('#tx-ca-t')||{}).value||'slashing';startAttack(who,{key:'custom',name:'Attack',dice:dmg,type:t,hit,dmgBonus:0,reach:5,held:true,mon:{}});break}
    case 'x-mspell':{const f=foeOf(who);const x=(f?R.monOf(f).atks:(tokOf(who)||{}).atks||[])[+b.dataset.v];if(!abilReady(who,x)){H().toast(`${x.n} isn’t ready.`,true);break}act0={extraFx:spendFx(who,x),free:legPick?1:0,type:'spell',who,sp:{n:x.n,l:0,r:x.area?0:(x.range||60),area:x.area||null,tg:x.area?null:{n:1,side:'foe'},save:x.save,half:true,dmg:[[x.dmg,x.type]],anim:x.area?'cone':'bolt',col:'#ff7a2a'},slot:0,title:x.n,step:'aim',tg:[],tgN:x.area?0:1,col:'#ff7a2a',fixedDC:x.dc};K.panel();break}
    case 'x-grapple':case 'x-shove':act0={type:a.slice(2),who,title:a==='x-grapple'?'Grapple: pick a creature':'Shove: pick a creature',step:'aim',tg:[],col:'#d8a040',w:{reach:5,name:'Unarmed'},opt:'push'};K.panel();break;
    case 'x-cast':if(who)pickSlot(who,b.dataset.v);break;
    case 'x-slotpick':{const a2=act0;act0=null;startSpell(a2.who,a2.name,+b.dataset.v);break}
    case 'x-slot':{const pc=pcOf(who);if(!pc)break;act({who,slot:{lvl:+b.dataset.v,d:+b.dataset.d},noundo:true,label:''});break}
    case 'x-more':if(who)more(b.dataset.v,who);break;
    case 'x-cond':{if(!who)break;const k=b.dataset.v,isC=b.dataset.c==='1';const ex=fxOn(who).find(([,f])=>f.k===k);
      if(ex)act({who,label:`${nameOf(who)} is no longer ${(isC?R.COND[k]:R.MARK[k]).n}`,fx:{del:[ex[0]]}});
      else act({who,label:`${nameOf(who)}: ${(isC?R.COND[k]:R.MARK[k]).n}`,fx:{add:[{id:'h'+rid(),kind:isC?'cond':'mark',on:who,k,src:'manual',r0:round(),lv:k==='exhaustion'?1:undefined}].concat(isC&&k==='incapacitated'||k==='unconscious'||k==='paralyzed'||k==='stunned'||k==='petrified'?breakConc(who):[])}});break}
    case 'x-exh':{const ex=fxOn(who).find(([,f])=>f.k==='exhaustion');if(!ex)break;const lv=Math.max(0,Math.min(6,(ex[1].lv||1)+(+b.dataset.d)));act({who,label:`${nameOf(who)}: Exhaustion ${lv}`,fx:lv?{add:[{...ex[1],id:ex[0],lv}]}:{del:[ex[0]]}});break}
    case 'x-fxdel':{const f=fxAll()[b.dataset.id];if(!f)break;const del=[b.dataset.id];act({who:ownerOf(f.on)||who,label:`${nameOf(f.on)}: ${(R.COND[f.k]||R.MARK[f.k]||{}).n||f.label||'effect'} removed`,fx:{del}});break}
    case 'x-concend':{const e=endGroupFx(b.dataset.id);const c=Object.values(fxAll()).find(f=>f.grp===b.dataset.id&&f.kind==='conc');act({who,label:`${nameOf(who)} stops concentrating${c?' on '+c.spell:''}`,fx:{del:e.del,add:e.add}});break}
    case 'x-undo':act({undo:true});break;
    case 'x-cancel':cancel();break;
    case 'x-back':if(act0){act0.step='aim';act0.tg=act0.sp&&act0.sp.area?[]:act0.tg;act0.area=null;act0.dest=null;K.panel();preview3d()}break;
    case 'x-untg':if(act0){act0.tg.splice(+b.dataset.i,1);K.panel();preview3d()}break;
    case 'x-go':if(act0&&act0.tg.length){if(act0.sp&&act0.sp.tg&&act0.sp.tg.rep&&act0.tg.length<act0.tgN){const base=[...new Set(act0.tg)];let i=0;while(act0.tg.length<act0.tgN)act0.tg.push(base[i++%base.length])}goConfirm()}break;
    case 'x-fxpick':act0={type:'fxpick',step:'confirm',col:'#4a4a6a'};K.panel();break;
    case 'x-dmhide':act({label:'',fx:fxAll().cfgdmhide?{del:['cfgdmhide']}:{add:[{id:'cfgdmhide',kind:'cfg'}]},noundo:true});break;
    case 'x-fog':act({label:fogOn()?'Fog of war is off':'Fog of war is on: players only see what their characters can see',fx:fogOn()?{del:['cfgfog']}:{add:[{id:'cfgfog',kind:'cfg'}]},noundo:true});break;
    case 'x-lput':{const L=LIGHTS[+b.dataset.v];act0={type:'placelight',L,step:'aim',title:`${L.n}: click a creature to give it the light, or a square to set it down`,tg:[],col:L.col};K.panel();break}
    case 'x-amb':{const order=['bright','dim','dark'];const nx=order[(order.indexOf(ambient())+1)%3];act({label:`Light on the map: ${AMB[nx]}`,fx:{add:[{id:'cfglight',kind:'cfg',lvl:nx}]},noundo:true});break}
    case 'x-fxdel':act({label:`${(fxAll()[b.dataset.v]||{}).n||'Effect'} removed`,fx:{del:[b.dataset.v]}}).then(()=>K.panel());break;
    case 'x-fxput':{const sp=R.spellBy(b.dataset.v);if(!sp)break;act0={type:'place',sp,step:'aim',title:`Place ${sp.n}: click where its center goes`,tg:[],col:sp.col||'#8aa0c0'};K.panel();break}
    case 'x-fcast':{const x=monSpells(who).find(y=>y.n===b.dataset.v);if(!x)break;if(!abilReady(who,{n:x.n,rech:x.per})){H().toast(`${x.n} is used up for the day.`,true);break}
      menu=null;startSpell(who,x.n,x.rule?x.rule.l:0);if(act0){act0.extraFx=spendFx(who,{n:x.n,rech:x.per});if(legPick)act0.free=1}else if(x.per)act({who,fx:{add:spendFx(who,{n:x.n,rech:x.per})},noundo:true});legPick=null;break}
    case 'x-leg':(async()=>{const f=foeOf(who);const m=R.monOf(f);const o=m.legActs[+b.dataset.v];if(!o)return;const cost=+o.cost||1;if(legLeft(who)<cost){H().toast(`${nameOf(who)} has ${legLeft(who)} legendary action${legLeft(who)===1?'':'s'} left.`,true);return}
      await act({who,label:`${nameOf(who)} uses a legendary action: ${o.n}${cost>1?` (costs ${cost})`:''}${o.text?'. '+o.text:''}`,fx:{add:[{id:'la'+rid(),kind:'la',on:who,cost,r0:round()}]},noundo:true});
      if(o.use!==''&&o.use!=null){const x=m.atks.find(y=>y.n===o.use);const sp=!x&&monSpells(who).find(y=>y.n===o.use);legPick=1;
        if(x&&x.save){const i=m.atks.indexOf(x);ui('x-mspell',{dataset:{v:String(i)}});}else if(x){const w=weaponList(who).find(y=>y.mon===x||y.mon&&y.mon.n===x.n);if(w){actorPick=who;startAttack(who,w);act0.free=1;act0.title=`Legendary: ${w.name}`}}else if(sp)ui('x-fcast',{dataset:{v:sp.n}});
        legPick=null;if(act0)act0.free=1}K.panel()})().catch(e=>console.error('leg',e));break;
    case 'x-mreact':(async()=>{const f=foeOf(who);const o=R.monOf(f).reacts[+b.dataset.v];if(!o)return;if(((K.CB()||{}).react||{})[who]){H().toast(`${nameOf(who)} already used its reaction.`,true);return}
      if(o.use){const x=R.monOf(f).atks.find(y=>y.n===o.use);const w=x&&weaponList(who).find(y=>y.mon&&y.mon.n===x.n);if(w){actorPick=who;startAttack(who,w);act0.opp=1;act0.title=`Reaction: ${o.n}`;K.panel();return}}
      await act({who,label:`${nameOf(who)} uses its reaction: ${o.n}${o.text?'. '+o.text:''}`,use:K.inCombat()?['reaction']:[]});})();break;
    case 'x-mbr':mbRead();mbEdit.reacts=(mbEdit.reacts||[]).concat([{n:'Parry',kind:'parry',v:2,text:''}]);K.panel();break;
    case 'x-mbrdel':mbRead();mbEdit.reacts.splice(+b.dataset.i,1);K.panel();break;
    case 'x-mbla':mbRead();mbEdit.legActs=(mbEdit.legActs||[]).concat([{n:'',cost:1,use:'',text:''}]);if(!mbEdit.leg)mbEdit.leg=3;K.panel();break;
    case 'x-mbladel':mbRead();mbEdit.legActs.splice(+b.dataset.i,1);K.panel();break;
    case 'x-readygo':(async()=>{const a=act0;const trig=(K.el.querySelector('#tx-rtrig')||{}).value||'';const resp=(K.el.querySelector('#tx-rresp')||{}).value||'other';const pc=pcOf(who)&&!foeOf(who)?pcOf(who):null;let slot,desc=resp;
      if(resp.startsWith('w:')){const w=weaponList(who).find(x=>x.key===resp.slice(2));desc='attack with '+(w?w.name:'a weapon')}
      else if(resp.startsWith('s:')){const n=resp.slice(2);const sp=R.spellBy(n);desc='cast '+n;if(sp&&sp.l>0&&pc){const tot=R.slotsOf(pc),u=pc.slotUsed||{};if((tot[sp.l-1]||0)-(+u[sp.l]||0)<=0){H().toast(`No level ${sp.l} slot left.`,true);return}slot={lvl:sp.l,d:1}}}
      else if(resp==='move')desc='move';else desc=prompt('What will '+nameOf(who)+' do?','')||'act';
      act0=null;await act({who,label:`${nameOf(who)} readies: ${desc}, when “${trig||'the trigger happens'}”`,fx:{add:[{id:'rd'+rid(),kind:'ready',on:who,trig,resp,desc,lvl:slot?slot.lvl:0,r0:round()}].concat(resp.startsWith('s:')&&R.spellBy(resp.slice(2))&&R.spellBy(resp.slice(2)).l>0?[{id:'c'+rid(),kind:'conc',on:who,spell:resp.slice(2)+' (readied)',grp:'g'+rid(),r0:round()}]:[])},slot,use:K.inCombat()?['action']:[]});K.panel()})();break;
    case 'x-skroll':(async()=>{const a=act0;if(!a)return;const typed=+((K.el.querySelector('#tx-sk-typed')||{}).value||0)||0;let lob='';if(a.mode==='search'&&b.dataset.v==='perception'){const hs=Object.values(fxAll()).filter(f=>f.kind==='cond'&&f.hide&&sideOf(f.on)!==sideOf(a.who)&&exists(f.on)&&cellsOf(f.on).some(([x,z])=>seesCell(a.who,x,z)));if(hs.length&&hs.every(f=>obsFor(a.who,f.on)))lob=obsFor(a.who,hs[0].on)}const r=rollSkill(a.who,b.dataset.v,typed,lob?'Lightly obscured ('+lob+')':'');const del=[],add=[];let extra='';
      if(a.mode==='search'&&b.dataset.v==='perception'){const found=Object.entries(fxAll()).filter(([,f])=>f.kind==='cond'&&f.hide&&f.on!==a.who&&sideOf(f.on)!==sideOf(a.who)&&exists(f.on)&&r.total>=(+f.dc||15)&&cellsOf(f.on).some(([x,z])=>seesCell(a.who,x,z)));found.forEach(([k])=>del.push(k));extra=found.length?`: finds ${found.map(([,f])=>nameOf(f.on)).join(', ')}`:': finds nothing hidden'}
      if(a.mode==='study'&&a.target&&a.target.tok){const t=fxAll()[a.target.tok];const dc=t?(+t.dc||spellDC(t.owner)):0;if(t&&b.dataset.v==='investigation'&&r.total>=dc){add.push({...t,id:a.target.tok,known:[...(t.known||[]),a.who]});extra=': sees through the illusion'}else extra=': it looks real'}
      act0=null;await act({who:a.who,label:`${nameOf(a.who)} ${a.mode==='search'?'searches':a.mode==='study'?'studies'+(a.target?' '+a.target.n:''):'tries to influence'+(a.target?' '+a.target.n:'')} (${r.txt})${extra}`,fx:{del,add},use:K.inCombat()?['action']:[]});K.panel()})();break;
    case 'x-alt':(async()=>{const al=altOf(who);const nv=Math.max(5,Math.min(500,al+(+b.dataset.v)));const cur=Object.entries(fxAll()).find(([,x])=>x.kind==='alt'&&x.on===who);const cost=Math.abs(nv-al);if(!cost)return;
      if(K.inCombat()&&K.curId()===who){if(K.leftFt(who)<cost){H().toast(`Flying ${cost} ft ${nv>al?'up':'down'} takes ${cost} ft of movement; ${nameOf(who)} has ${K.leftFt(who)} ft left.`,true);return}const p=posOf(who);const okm=await K.pMove(who,{x:p.x,z:p.z,face:p.face||0,fly:true,cost});if(okm===false)return}
      act({who,label:`${nameOf(who)} flies ${nv>al?'up':'down'} to ${nv} ft${K.inCombat()&&K.curId()===who?` (${cost} ft of movement)`:''}`,fx:{add:[{id:cur?cur[0]:'al'+rid(),kind:'alt',on:who,ft:nv,climb:0}]},noundo:true})})();break;
    case 'x-climb':(async()=>{const cl=climbOf(who),sf=surfaceNear(who);const h0=cl?+cl[1].ft||0:0;const dir=+b.dataset.v;const top=sf?sf.h:h0;const nv=dir>0?Math.min(top,h0+10):Math.max(0,h0-10);const ft=Math.abs(nv-h0);if(!ft){if(dir>0&&!sf)H().toast('Nothing to climb here: stand next to a tree, boulder or the shack wall.',true);return}
      const per=climbSp(who)?1:2;const cost=ft*per;const turn=K.inCombat()&&K.curId()===who;
      if(turn){if(K.leftFt(who)<cost){H().toast(`Climbing ${ft} ft costs ${cost} ft of movement${per===2?' (no climb speed)':''}; ${nameOf(who)} has ${K.leftFt(who)} ft left.`,true);return}const p=posOf(who);const okm=await K.pMove(who,{x:p.x,z:p.z,face:p.face||0,fly:false,cost});if(okm===false)return}
      act({who,label:`${nameOf(who)} climbs ${dir>0?'up':'down'}${sf&&dir>0?' the '+sf.n:''} to ${nv?nv+' ft':'the ground'}${turn?` (${cost} ft of movement)`:''}`,fx:nv?{add:[{id:cl?cl[0]:'al'+rid(),kind:'alt',on:who,ft:nv,climb:1}]}:{del:[cl[0]]},noundo:true})})();break;
    case 'x-dive':(async()=>{const dv=diveOf(who);const down=b.dataset.v==='down';const cost=swimSp(who)?5:10;const turn=K.inCombat()&&K.curId()===who;if(down&&dv||!down&&!dv)return;
      if(turn){if(K.leftFt(who)<cost){H().toast(`That takes ${cost} ft of movement; ${nameOf(who)} has ${K.leftFt(who)} ft left.`,true);return}const p=posOf(who);const okm=await K.pMove(who,{x:p.x,z:p.z,face:p.face||0,fly:false,cost});if(okm===false)return}
      if(down){act({who,label:`${nameOf(who)} dives under the water${breathes(who)?` (can hold breath ${breathRounds(who)} rounds)`:''}`,fx:{add:[{id:'dv_'+who,kind:'dive',on:who,r0:round(),sx:0}]},noundo:true});return}
      act({who,label:`${nameOf(who)} surfaces${(+dv[1].sx||0)?` and breathes again (loses the ${dv[1].sx} Exhaustion from suffocating)`:''}`,fx:surfaceFx(who),noundo:true})})();break;
    case 'x-water':act({label:deepOn()?'The river is shallow: wading, difficult terrain':'The river is deep: swimming, diving and underwater combat',fx:{add:[{id:'cfgwater',kind:'cfg',deep:!deepOn()}]},noundo:true});break;
    case 'x-haste':hasteMenu=hasteMenu===who?null:who;menu=null;K.panel();break;
    case 'x-hastego':(async()=>{const k=b.dataset.v;const rd=round();const used={id:'hu_'+who,kind:'mark',k:'hasteused',on:who,src:who,r0:rd,turnOf:who};hasteMenu=null;
      if(k==='attack'){hasteMode=who;menu='attack';K.panel();H().toast('Haste action: pick a weapon for one weapon attack.');return}
      if(k==='dash'){await act({who,label:`${nameOf(who)} uses the Haste action to Dash`,fx:{add:[used,{id:'hd_'+who,kind:'mark',k:'hdash',on:who,src:who,r0:rd,turnOf:who}]}});K.panel();return}
      if(k==='disengage'){await act({who,label:`${nameOf(who)} uses the Haste action to Disengage`,fx:{add:[used,{id:'m'+rid(),kind:'mark',on:who,k:'disengaged',src:who,r0:rd,label:'Disengaged',turnOf:who}]}});K.panel();return}
      hasteNext=who;try{await more(k,who)}finally{hasteNext=null}K.panel()})();break;
    case 'x-mswap':if(act0){act0.mswap=b.dataset.v===act0.w.mastery?null:b.dataset.v;K.panel()}break;
    case 'x-heroic':if(act0&&act0.res){atkCount().once.heroic=1;act0.reroll=1;act0.step='confirm';if(act0.res.typed){act0.res=null;K.panel();H().toast('Heroic Inspiration: roll the d20 again and type the new number.')}else rollAttack()}break;
    case 'x-umode':if(act0){act0.umode=b.dataset.v;K.panel()}break;
    case 'x-utype':if(act0){act0.utype=b.dataset.v;K.panel()}break;
    case 'x-adv':if(act0){act0.adv=b.dataset.v;K.panel()}break;
    case 'x-opt':if(act0){act0.opt=b.dataset.v;K.panel()}break;
    case 'x-rider':if(act0){act0.riders=act0.riders||{};if(['addle','ohpush','topple'].includes(b.dataset.v)&&b.checked)['addle','ohpush','topple'].forEach(k=>act0.riders[k]=false);act0.riders[b.dataset.v]=b.checked;if(b.dataset.v==='firearm'&&!b.checked)act0.riders.firearm=false;K.panel()}return true;
    case 'x-roll':rollAttack();break;
    case 'x-reroll':if(act0&&act0.res){act0.res.dmg=rollWeaponDamage(act0);K.panel()}break;
    case 'x-apply':applyAttack();break;
    case 'x-castgo':castSpell();break;
    case 'x-castapply':applySpell();break;
    case 'x-pr':resolvePrompt(+b.dataset.i);break;
    case 'x-prskip':resolvePrompt(+b.dataset.i,true);break;
    case 'x-ds':deathSave(b.dataset.id);break;
    default:return false}
  return true}
function breakConc(id){const c=concOf(id);if(!c)return [];return []}
async function deathSave(id){const typed=+((K.el.querySelector('#tx-ds-'+id)||{}).value||0);const st=circle()?'adv':'';const r=typed?{kept:typed,vals:[]}:d20(st);const v=r.kept;const ds={...(((B().pcs||{})[id]||{}).ds||{s:0,f:0})};let txt='';const hp=[];
  if(v===20){hp.push({id,set:1});ds.s=0;ds.f=0;txt='rolls a 20 and wakes with 1 HP'}else if(v===1){ds.f=Math.min(3,ds.f+2);txt='rolls a 1: two failures'}else if(v>=10){ds.s=Math.min(3,ds.s+1);txt=`succeeds (${v})`}else{ds.f=Math.min(3,ds.f+1);txt=`fails (${v})`}
  if(ds.s>=3)txt+=': stable';if(ds.f>=3)txt+=': dies';await act({who:id,label:`${nameOf(id)} death save ${txt}`,hp,pcset:[{id,ds}]})}
const circle=()=>{try{return party().filter(c=>(c.entries||[]).some(e=>/Twin King/i.test(e.name))).every(c=>{const p=(B().pcs||{})[c.id];return p&&party().every(o=>{const q=(B().pcs||{})[o.id];return !q||gapFt(c.id,o.id)<=60})})}catch(e){return false}};

/* ======================= sync: new data from the table ======================= */
let lastRev=null,ending=0;
async function autoEnd(){if(!K.isDM()||!K.CB()||ending)return;const all=K.allFoes();const ids=Object.keys(all);if(!ids.length)return;const hidden=ids.some(i=>all[i].hidden);if(hidden)return;
  if(!ids.every(i=>(+all[i].hp||0)<=0))return;ending=1;
  // short effects end with the fight; concentration and long spells stay
  const del=Object.entries(fxAll()).filter(([,f])=>{if(f.grp&&Object.values(fxAll()).some(x=>x.kind==='conc'&&x.grp===f.grp))return false;if(f.kind==='chk')return true;if(f.kind==='mark'&&(f.turnOf||(f.dur&&f.dur<=10)))return true;if(f.kind==='cond'&&f.dur&&f.dur<=10)return true;if(f.kind==='zone'&&f.dur&&f.dur<=10&&!f.c)return true;return false}).map(([k])=>k);
  try{if(del.length)await act({who:'dm',fx:{del},noundo:true});await H().rpc('dm_board',{pin:H().pin(),bid:K.BID(),op:'combat_end',a:{}});H().toast('Every monster is down: combat is over. Search the bodies for loot.');await K.poll(true)}catch(e){}
  setTimeout(()=>{ending=0},4000)}
// opportunity attacks: someone you can reach walks out of your reach
let prevPos={},opps=[];
function meleeReach(id){const ws=weaponList(id).filter(w=>w.reach);if(!ws.length)return 0;return Math.max(...ws.map(w=>w.reach))}
function watchOpps(){if(!K.inCombat()){prevPos={};opps=[];return}const C=K.CB();const now=Date.now();opps=opps.filter(o=>now-o.at<45000&&exists(o.att)&&exists(o.tgt));
  const ids=Object.keys(K.minis);ids.forEach(id=>{const p=posOf(id);if(!p)return;const old=prevPos[id];prevPos[id]={x:p.x,z:p.z};if(!old||(old.x===p.x&&old.z===p.z))return;
    if(marks(id).has('disengaged'))return;
    ids.forEach(x=>{if(x===id||sideOf(x)===sideOf(id)||incap(x)||(C.react||{})[x]||!sees(x,id))return;const mine=K.isDM()?isFoe(x):canControl(x);if(!mine)return;const r=meleeReach(x);if(!r)return;
      if(gapFt(x,id,null,old)<=r&&gapFt(x,id)>r&&!opps.some(o=>o.att===x&&o.tgt===id))opps.push({att:x,tgt:id,at:now})})})}
function oppsHTML(){if(!opps.length)return '';return opps.map((o,i)=>`<div class="tx-prompt"><span>${esc(nameOf(o.tgt))} moved out of ${esc(nameOf(o.att))}’s reach. Opportunity attack?</span><div class="tt-row"><button class="btn sm primary" data-tt="x-opp" data-i="${i}">Attack</button><button class="btn sm" data-tt="x-oppno" data-i="${i}">Let it go</button></div></div>`).join('')}
let lastCur=null;
function turnReminders(cur){if(!(K.isDM()&&!K.tv||canControl(cur)&&!K.isDM()))return;const L=[];const w=cmdWord(cur);
  if(w)L.push({Approach:'Commanded: Approach. Move toward the caster by the shortest route; the turn ends within 5 ft of them.',Drop:'Commanded: Drop. Drop whatever it’s holding, then the turn ends.',Flee:'Commanded: Flee. Move away from the caster by the fastest route.',Grovel:'Commanded: Grovel. It falls Prone and the turn ends.',Halt:'Commanded: Halt. It doesn’t move and takes no action or Bonus Action this turn.'}[w]||'Commanded: '+w);
  if(fxOn(cur).some(([,x])=>x.k==='frightened'&&x.spell==='Fear'))L.push('Frightened by Fear: it drops what it holds and must Dash away from the caster by the safest route (unless there’s nowhere to go).');
  if(marks(cur).has('hasted'))L.push('Hasted: one extra action this turn, only for one weapon attack, Dash, Disengage, Hide or Utilize.');
  if(L.length)H().toast(`${nameOf(cur)}: ${L.join(' ')}`)}
function onTurnChange(){const cur=K.curId();if(cur===lastCur)return;const prevC=lastCur;lastCur=cur;if(K.isDM()&&!K.tv&&prevC&&exists(prevC))turnEnded(prevC);if(!cur)return;actorPick=null;menu=null;hasteMenu=null;hasteMode=null;if(K.isDM()&&!K.tv)passiveNotice(cur);if(foeOf(cur))monTurnStart(cur);turnReminders(cur);
  {const rd=Object.entries(fxAll()).filter(([,x])=>(x.kind==='ready'&&x.on===cur)||(x.kind==='conc'&&x.on===cur&&/\(readied\)/.test(x.spell||''))).map(([k])=>k);if(rd.length&&(K.isDM()&&!K.tv||canControl(cur)&&!K.isDM()))act({who:cur,label:`${nameOf(cur)}’s readied action lapses`,fx:{del:rd},noundo:true})}
  if(K.isDM()&&!K.tv||K.tv&&!hideInOrder(cur)||canControl(cur)){const c=center(cur);if(c)K.flyTo(c.x,c.z)}}
// end of a creature's turn: out of breath underwater means 1 Exhaustion level (removed when it can breathe again)
function turnEnded(id){const dv=diveOf(id);if(!dv||!K.inCombat()||!breathes(id)||!underwater(id))return;const held=round()-(+dv[1].r0||round())+1;if(held<=breathRounds(id))return;
  const ex=fxOn(id).find(([,f])=>f.k==='exhaustion');const lv=Math.min(6,(ex?+ex[1].lv||1:0)+1);act({who:ownerOf(id),label:`${nameOf(id)} is out of breath and suffocating: Exhaustion ${lv}`,fx:{add:[ex?{...ex[1],id:ex[0],lv}:{id:'x'+rid(),kind:'cond',on:id,k:'exhaustion',src:'drown',r0:round(),lv:1},{...dv[1],id:dv[0],sx:(+dv[1].sx||0)+1}]},noundo:true})}
// start of a creature's turn: it notices hidden enemies whose Stealth total its passive Perception meets
function passiveNotice(id){if(incap(id)||tokOf(id))return;const del=[],who=[];let pv0=0;Object.entries(fxAll()).forEach(([k,f])=>{if(f.kind!=='cond'||!f.hide||!exists(f.on)||sideOf(f.on)===sideOf(id))return;if(!cellsOf(f.on).some(([x,z])=>seesCell(id,x,z)))return;const ob=obsFor(id,f.on);const pv=passivePer(id)-(ob?5:0);if(pv>=(+f.dc||15)){del.push(k);who.push(nameOf(f.on));pv0=pv}});
  if(del.length)act({who:'dm',label:`${nameOf(id)} notices ${who.join(', ')} (passive Perception ${pv0})`,fx:{del},noundo:true})}
// deep water: leave the water (or the DM makes it shallow) and you're breathing again
function waterClean(){if(!K.isDM()||K.tv||!K.MAP||!K.ready)return;const del=[],add=[];Object.entries(fxAll()).forEach(([k,f])=>{if(f.kind!=='dive')return;if(!exists(f.on)||!deepOn()||!inWater(f.on)){const r=surfaceFx(f.on);del.push(...(r.del||[k]));add.push(...(r.add||[]))}});if(del.length&&!waterClean.busy){waterClean.busy=1;act({who:'dm',fx:{del,add},noundo:true}).finally(()=>{waterClean.busy=0})}}
async function sync(wasCur){if(!K.ready)return;onTurnChange();waterClean();
  // party HP and spell slots live on the character sheets
  try{const r=await H().api('/rest/v1/docs?kind=eq.char&select=id,hp:data->hp,slotUsed:data->slotUsed,entries:data->entries,hdUsed:data->hdUsed');(r||[]).forEach(x=>{const c=pcOf(x.id);if(c){if(x.hp!=null)c.hp=x.hp;c.slotUsed=x.slotUsed||{};if(Array.isArray(x.entries))c.entries=x.entries;c.hdUsed=+x.hdUsed||0}});K.syncMinis()}catch(e){}
  drawFx();watchOpps();K.panel();autoEnd();
  const an=B().anim;if(an&&lastAnimN!==null&&an.n!==lastAnimN)playAnims(an.list||[]);lastAnimN=an?an.n:0;
  if(act0&&!exists(act0.who))act0=null
  // auto-clear: markers that ended at the start of this creature's turn, effects of finished concentration
  autoClean()}
let cleaning=0;
async function autoClean(){if(cleaning)return;const P=prompts().filter(p=>p.silent);if(!P.length)return;cleaning=Date.now();await act({who:ownerOf(P[0].f.on),fx:{del:P.map(p=>p.k)},noundo:true});cleaning=0}
// the turn bar: Undo action alongside Undo move
function turnBtns(cur){return ''}

function change(e){const t=e.target;if(mbEdit&&(t.dataset.mba||t.dataset.mb||t.dataset.mbs)){if(t.tagName==='SELECT'||t.dataset.mbs){mbRead();K.panel()}return true}if(t.dataset&&t.dataset.tt==='x-who'){actorPick=t.value;menu=null;K.panel();return true}if(t.id==='tx-opt'&&act0){act0.opt=t.value;return true}if(t.id==='tx-dtype'&&act0){act0.dtype=t.value;return true}return false}

/* ======================= monster builder (DM) =======================
   A library of prepared monsters, saved behind the PIN (dm_docs "monsters"). Each one carries a full stat block:
   AC, HP, speed, scores, saves, resistances, condition immunities, traits and attacks. Add any number to the table,
   hidden until revealed. Paste a stat block from a book or D&D Beyond and it fills itself in. */
const LOOKS=[['humanoid','Humanoid'],['beast','Beast'],['brute','Brute (giant, monstrosity, fiend)'],['dragon','Dragon'],['undead','Undead'],['ooze','Ooze or elemental'],['spider','Spider or insect'],['flyer','Flying creature']];
const RIDERS=[['','No rider'],['prone','Knocks Prone'],['push5','Pushes 5 ft'],['push10','Pushes 10 ft'],['grapple','Grapples (escape DC)'],['restrained','Restrains'],['poisoned','Poisons (CON save DC)'],['paralyzed','Paralyzes (until its next turn ends)'],['frightened','Frightens'],['blinded','Blinds'],['stunned','Stuns']];
const AREAS=[['','One target'],['cone','Cone'],['line','Line'],['sphere','Sphere']];
const RARITY=[['coins','Coins',8],['common','Common',10],['uncommon','Uncommon',13],['rare','Rare',15],['very rare','Very rare',18],['legendary','Legendary',20]];
const newMon=()=>({loot:[],id:'m'+rid(),name:'New monster',look:'humanoid',col:'#7a4a3a',size:'M',cr:'',ac:12,hp:11,hd:'2d8+2',speed:30,fly:0,scores:{str:10,dex:10,con:10,int:10,wis:10,cha:10},saves:{},res:[],imm:[],vul:[],cimm:[],traits:'',atks:[{n:'Attack',kind:'melee',hit:3,dmg:'1d6+1',type:'slashing',reach:5}]});
// starters from the 2024 Monster Manual / SRD 5.2: check the numbers against your book before a big fight
const STARTERS=[
 {name:'Goblin Warrior',look:'humanoid',col:'#4a6a2a',size:'S',cr:'1/4',ac:15,hp:10,hd:'3d6',speed:30,scores:{str:8,dex:15,con:10,int:10,wis:8,cha:8},traits:'Nimble Escape: Disengage or Hide as a bonus action.',atks:[{n:'Scimitar',kind:'melee',hit:4,dmg:'1d6+2',type:'slashing',reach:5},{n:'Shortbow',kind:'ranged',hit:4,dmg:'1d6+2',type:'piercing',range:'80/320'}]},
 {name:'Skeleton',look:'undead',col:'#5a5040',size:'M',cr:'1/4',ac:14,hp:13,hd:'2d8+4',speed:30,scores:{str:10,dex:16,con:15,int:6,wis:8,cha:5},vul:['bludgeoning'],imm:['poison'],cimm:['exhaustion','poisoned'],atks:[{n:'Shortsword',kind:'melee',hit:5,dmg:'1d6+3',type:'piercing',reach:5},{n:'Shortbow',kind:'ranged',hit:5,dmg:'1d6+3',type:'piercing',range:'80/320'}]},
 {name:'Zombie',look:'undead',col:'#4a5a3a',size:'M',cr:'1/4',ac:8,hp:15,hd:'2d8+6',speed:20,scores:{str:13,dex:6,con:16,int:3,wis:6,cha:5},saves:{wis:0},imm:['poison'],cimm:['exhaustion','poisoned'],traits:'Undead Fortitude: if damage drops it to 0 HP, CON save (DC 5 + damage) to drop to 1 instead, unless the damage is radiant or a critical hit.',atks:[{n:'Slam',kind:'melee',hit:3,dmg:'1d8+1',type:'bludgeoning',reach:5}]},
 {name:'Ogre',look:'brute',col:'#8a6a4a',size:'L',cr:'2',ac:11,hp:68,hd:'8d10+24',speed:40,scores:{str:19,dex:8,con:16,int:5,wis:7,cha:7},atks:[{n:'Greatclub',kind:'melee',hit:6,dmg:'2d8+4',type:'bludgeoning',reach:5},{n:'Javelin',kind:'ranged',hit:6,dmg:'2d6+4',type:'piercing',range:'30/120'}]},
 {name:'Owlbear',look:'brute',col:'#6a5a3a',size:'L',cr:'3',ac:13,hp:59,hd:'7d10+21',speed:40,scores:{str:20,dex:12,con:17,int:3,wis:12,cha:7},traits:'Multiattack: two Rend attacks.',atks:[{n:'Rend',kind:'melee',hit:7,dmg:'2d8+5',type:'slashing',reach:5,multi:2}]},
 {name:'Giant Spider',look:'spider',col:'#2a2a2a',size:'L',cr:'1',ac:14,hp:26,hd:'4d10+4',speed:30,scores:{str:14,dex:16,con:12,int:2,wis:11,cha:4},traits:'Spider Climb. Web Walker.',atks:[{n:'Bite',kind:'melee',hit:5,dmg:'1d8+3',type:'piercing',dmg2:'2d6',type2:'poison',reach:5},{n:'Web (Recharge 5–6)',kind:'save',save:'dex',dc:13,dmg:'',type:'',rider:'restrained',range:'60',note:'DEX save or Restrained by webbing.'}]},
 {reacts:[{n:'Parry',kind:'parry',v:2,text:'Adds 2 to its AC against one melee attack that would hit it. It must see the attacker and be holding a weapon.'}],name:'Bandit Captain',look:'humanoid',col:'#5a2a2a',size:'M',cr:'2',ac:15,hp:52,hd:'8d8+16',speed:30,scores:{str:15,dex:16,con:14,int:14,wis:11,cha:14},saves:{str:4,dex:5,wis:2},traits:'Multiattack: two attacks. Parry (reaction): +2 AC against one melee attack.',atks:[{n:'Scimitar',kind:'melee',hit:5,dmg:'1d6+3',type:'slashing',reach:5,multi:2},{n:'Pistol',kind:'ranged',hit:5,dmg:'1d10+3',type:'piercing',range:'30/90'}]},
 {name:'Dire Wolf',look:'beast',col:'#4e4840',size:'L',cr:'1',ac:14,hp:22,hd:'3d10+6',speed:50,scores:{str:17,dex:15,con:15,int:3,wis:12,cha:7},traits:'Pack Tactics: Advantage on an attack if an ally is within 5 ft of the target.',atks:[{n:'Bite',kind:'melee',hit:5,dmg:'1d10+3',type:'piercing',reach:5,rider:'prone',note:'If the target is Large or smaller, it has the Prone condition.'}]}];
let lootFor=null,lootFound=[];
function invBonus(c){const sk=(c.dnd&&c.dnd.skills)||{};const k=Object.keys(sk).find(x=>/invest/i.test(x));const p=k?(typeof sk[k]==='object'?+(sk[k].prof??0):+sk[k]||0):0;const half=c.dnd&&c.dnd.half&&!p?Math.floor(R.profOf(c)/2):0;return R.abMod(c,'int')+p*R.profOf(c)+half}
function lootHTML(){const id=lootFor;const f=foeOf(id);if(!f){lootFor=null;return ''}const me=K.myId();const c=pcOf(me);const found=((B().loot||{})[id]||[]);const tried=((B().searched||{})[id]||{})[me];
  return `<div class="tx-actcard" style="--ac:#8a6a2a"><div class="tt-row" style="justify-content:space-between"><b>${esc(f.name)}</b><button class="btn sm" data-tt="x-lootx">Close</button></div>
    ${K.isDM()?'<span class="sub">Players click a fallen monster to search it. What they find shows here.</span>':`<span>Search the body: Investigation ${sg(c?invBonus(c):0)}${tried!=null?` (you rolled ${tried} last time)`:''}.</span>
    <div class="tt-row"><button class="btn primary" data-tt="x-search">Roll Investigation</button><input class="tx-num" id="tx-inv" placeholder="total"></div>`}
    ${found.length?`<ul class="tx-loot">${found.map(x=>`<li><b>${esc(x.name)}</b>${x.qty>1?' ×'+x.qty:''} <em>${esc(x.rarity||'')}</em>${x.desc?`<span>${esc(x.desc)}</span>`:''}${x.taken?`<em>taken by ${esc(K.nameOf(x.takenBy))}</em>`:me&&!K.isDM()?`<button class="btn sm primary" data-tt="x-take" data-i="${x.i}">Take</button>`:''}</li>`).join('')}</ul>`:'<span class="sub">Nothing found yet.</span>'}</div>`}
let mbRollHP=false,mbOpen=false,mbLib=null,mbEdit=null,mbPaste=false,mbCount={};
async function mbLoad(){try{const g=await H().rpc('dm_get',{pin:H().pin()});mbLib=((g&&g.docs&&g.docs.monsters)||{}).list||[];window._ttLoot=(g&&g.docs&&g.docs.loot)||{}}catch(e){mbLib=[]}K.panel()}
async function mbSave(msg){try{const r=await H().rpc('dm_put',{pin:H().pin(),doc_id:'monsters',doc_kind:'dm',doc_data:{list:mbLib},secret:true});if(msg)H().toast(msg)}catch(e){H().toast(String(e.message||e),true)}}
const modOf=v=>Math.floor(((+v||10)-10)/2);
let mbText='';
function mbHTML(){if(K.el){const ta=K.el.querySelector('#tx-mbtext');if(ta)mbText=ta.value;K.el.querySelectorAll('[data-mbc]').forEach(i=>mbCount[i.dataset.mbc]=+i.value||1)}if(mbEdit)mbRead();if(!mbLib)return `<div class="tx-actcard tx-mb" style="--ac:#5a2a2a"><b>Monsters</b><span class="sub">Loading your library…</span></div>`;
  if(mbEdit)return mbForm();
  const row=m=>`<div class="tx-mrow"><div><b>${esc(m.name)}</b><span>${esc([m.size,LOOKS.find(l=>l[0]===m.look)?.[1].split(' ')[0],m.cr?'CR '+m.cr:'','AC '+m.ac,m.hp+' HP'].filter(Boolean).join(' · '))}</span></div>
    <div class="tt-row"><input class="tx-num" type="number" min="1" max="12" value="${mbCount[m.id]||1}" data-mbc="${esc(m.id)}" title="How many"><button class="btn sm primary" data-tt="x-mbadd" data-id="${esc(m.id)}">Add hidden</button><button class="btn sm" data-tt="x-mbedit" data-id="${esc(m.id)}">Edit</button><button class="btn sm" data-tt="x-mbdup" data-id="${esc(m.id)}" title="Duplicate">⧉</button><button class="btn sm" data-tt="x-mbdel" data-id="${esc(m.id)}" title="Delete">×</button></div></div>`;
  return `<div class="tx-actcard tx-mb" style="--ac:#5a2a2a"><div class="tt-row" style="justify-content:space-between"><b>Monsters</b><button class="btn sm" data-tt="x-mb">Close</button></div>
    <span class="sub">Build them ahead of time. They go on the table hidden; reveal them from the DM panel.</span><label class="tx-chk2"><input type="checkbox" id="tx-mbroll"${mbRollHP?' checked':''} data-tt="x-mbrollhp"> Roll HP from hit dice when adding</label>
    <div class="tt-row"><button class="btn sm primary" data-tt="x-mbnew">+ New monster</button><button class="btn sm" data-tt="x-mbpaste">Paste a stat block</button></div>
    ${mbPaste?`<textarea id="tx-mbtext" rows="8" placeholder="Paste a full stat block here (from the Monster Manual, D&D Beyond or a PDF). Name on the first line.">${esc(mbText)}</textarea><div class="tt-row"><button class="btn sm primary" data-tt="x-mbparse">Read it</button><button class="btn sm" data-tt="x-mbpaste">Cancel</button></div>`:''}
    ${mbLib.length?`<div class="tx-mlist">${mbLib.map(row).join('')}</div>`:'<span class="sub">Your library is empty. Start from a template below, paste a stat block, or build one.</span>'}
    <details class="tx-starters"><summary>Templates (2024 Monster Manual; check the numbers)</summary>${STARTERS.map((m,i)=>`<button class="tx-sp util" data-tt="x-mbstart" data-i="${i}">${esc(m.name)}</button>`).join('')}</details></div>`}
function mbForm(){const m=mbEdit;const inp=(k,v,cls='tx-num',ph='')=>`<input class="${cls}" data-mb="${k}" value="${esc(v??'')}" placeholder="${esc(ph)}">`;
  const sel=(k,v,opts)=>`<select data-mb="${k}">${opts.map(([a,b])=>`<option value="${a}"${String(v)===String(a)?' selected':''}>${esc(b)}</option>`).join('')}</select>`;
  const chips=(k,list,all,col)=>`<div class="tx-cbs">${all.map(t=>`<button class="tx-cb${(m[k]||[]).includes(t)?' on':''}" style="--bc:${col}" data-tt="x-mbchip" data-k="${k}" data-v="${t}">${t}</button>`).join('')}</div>`;
  const atk=(x,i)=>`<div class="tx-matk"><div class="tt-row"><input class="tx-mid" data-mba="${i}:n" value="${esc(x.n)}" placeholder="Name">${`<select data-mba="${i}:kind">${[['melee','Melee'],['ranged','Ranged'],['save','Save']].map(([a,b])=>`<option value="${a}"${x.kind===a?' selected':''}>${b}</option>`).join('')}</select>`}
      ${x.kind==='save'?`<select data-mba="${i}:save">${R.ABIL.map(a=>`<option value="${a}"${x.save===a?' selected':''}>${AB[a]}</option>`).join('')}</select><input class="tx-num" data-mba="${i}:dc" value="${esc(x.dc??'')}" placeholder="DC">`:`<input class="tx-num" data-mba="${i}:hit" value="${esc(x.hit??'')}" placeholder="+hit">`}
      <button class="btn sm" data-tt="x-mbatkdel" data-i="${i}" title="Remove">×</button></div>
    <div class="tt-row"><input class="tx-mid" data-mba="${i}:dmg" value="${esc(x.dmg||'')}" placeholder="2d6+3"><select data-mba="${i}:type">${['',...DT].map(t=>`<option${x.type===t?' selected':''}>${t}</option>`).join('')}</select>
      <input class="tx-mid" data-mba="${i}:dmg2" value="${esc(x.dmg2||'')}" placeholder="+ extra dice"><select data-mba="${i}:type2">${['',...DT].map(t=>`<option${x.type2===t?' selected':''}>${t}</option>`).join('')}</select></div>
    <div class="tt-row">${x.kind==='ranged'?`<input class="tx-mid" data-mba="${i}:range" value="${esc(x.range||'')}" placeholder="80/320">`:x.kind==='save'?`<select data-mba="${i}:area">${AREAS.map(([a,b])=>`<option value="${a}"${(x.area||'')===a?' selected':''}>${b}</option>`).join('')}</select><input class="tx-num" data-mba="${i}:asize" value="${esc(x.asize||'')}" placeholder="ft"><input class="tx-num" data-mba="${i}:range" value="${esc(x.range||'')}" placeholder="range">`:`<input class="tx-num" data-mba="${i}:reach" value="${esc(x.reach||5)}" placeholder="reach">`}
      <select data-mba="${i}:rider">${RIDERS.map(([a,b])=>`<option value="${a}"${(x.rider||'')===a?' selected':''}>${b}</option>`).join('')}</select>${['grapple','poisoned','paralyzed','frightened','blinded','stunned'].includes(x.rider)?`<input class="tx-num" data-mba="${i}:rdc" value="${esc(x.rdc||'')}" placeholder="DC">`:''}
      <label class="tt-in">×<input class="tx-num" data-mba="${i}:multi" value="${esc(x.multi||1)}" title="Attacks with this per turn (Multiattack)"></label><select data-mba="${i}:rech" title="How often it can be used">${RECH.map(([a,b])=>`<option value="${a}"${String(x.rech||'')===a?' selected':''}>${b}</option>`).join('')}</select></div>
    <input class="tx-wide" data-mba="${i}:note" value="${esc(x.note||'')}" placeholder="Note shown on a hit (optional)"></div>`;
  const dexm=modOf(m.scores.dex);
  return `<div class="tx-actcard tx-mb" style="--ac:#5a2a2a"><div class="tt-row" style="justify-content:space-between"><b>${esc(m.name||'Monster')}</b><span><button class="btn sm primary" data-tt="x-mbsave">Save</button> <button class="btn sm" data-tt="x-mbback">Back</button></span></div>
    <div class="tt-row">${inp('name',m.name,'tx-wide','Name')}</div>
    <div class="tt-row">${sel('look',m.look,LOOKS)}<input type="color" data-mb="col" value="${esc(m.col||'#7a4a3a')}">${sel('size',m.size,[['S','Small'],['M','Medium'],['L','Large'],['H','Huge'],['G','Gargantuan']])}<label class="tt-in">CR ${inp('cr',m.cr)}</label></div>
    <div class="tt-row"><label class="tt-in">AC ${inp('ac',m.ac)}</label><label class="tt-in">HP ${inp('hp',m.hp)}</label><label class="tt-in">Hit dice ${inp('hd',m.hd,'tx-mid','2d8+2')}</label></div>
    <div class="tt-row"><label class="tt-in">Speed ${inp('speed',m.speed)}</label><label class="tt-in">Fly ${inp('fly',m.fly||'')}</label><label class="tt-in">Swim ${inp('swim',m.swim||'')}</label><label class="tt-in">Climb ${inp('climb',m.climb||'')}</label><label class="tt-in" title="Passive Perception from the stat block (blank: 10 + WIS)">Passive Perc. ${inp('pp',m.pp||'')}</label><span class="sub">Initiative ${sg(dexm)}</span></div>
    <span class="sub">Ability scores</span><div class="tt-row tx-abil">${R.ABIL.map(a=>`<label class="tt-in">${AB[a]} <input class="tx-num" data-mbs="${a}" value="${m.scores[a]}"> <em>${sg(modOf(m.scores[a]))}</em></label>`).join('')}</div>
    <span class="sub">Saving throws (leave blank to use the ability modifier)</span><div class="tt-row tx-abil">${R.ABIL.map(a=>`<label class="tt-in">${AB[a]} <input class="tx-num" data-mbv="${a}" value="${m.saves[a]??''}" placeholder="${sg(modOf(m.scores[a]))}"></label>`).join('')}</div>
    <span class="sub">Resistances</span>${chips('res',m.res,DT,'#3a7ab8')}<span class="sub">Immunities</span>${chips('imm',m.imm,DT,'#3a3a3a')}<span class="sub">Vulnerabilities</span>${chips('vul',m.vul,DT,'#c0392b')}
    <span class="sub">Condition immunities</span>${chips('cimm',m.cimm,Object.keys(R.COND),'#555')}
    <span class="sub">Traits (Pack Tactics, Undead Fortitude… written out; "Pack Tactics" is applied automatically)</span><textarea data-mb="traits" rows="3">${esc(m.traits||'')}</textarea>
    <div class="tt-row" style="justify-content:space-between"><b class="tx-mh">Loot (hidden until someone searches the body)</b><button class="btn sm" data-tt="x-mbloot">+ Add</button></div>
    ${(m.loot||[]).map((x,i)=>`<div class="tt-row tx-lootrow"><input class="tx-mid" data-mbl="${i}:name" value="${esc(x.name||'')}" placeholder="Item, or 25 gp"><input class="tx-num" data-mbl="${i}:qty" value="${esc(x.qty||1)}" title="How many"><select data-mbl="${i}:rarity">${RARITY.map(([a,b])=>`<option value="${a}"${(x.rarity||'common')===a?' selected':''}>${b}</option>`).join('')}</select><input class="tx-num" data-mbl="${i}:dc" value="${esc(x.dc||'')}" placeholder="DC" title="Investigation DC (blank: by rarity)"><button class="btn sm" data-tt="x-mblootdel" data-i="${i}">×</button><input class="tx-wide" data-mbl="${i}:desc" value="${esc(x.desc||'')}" placeholder="What it is (shows in their inventory)"></div>`).join('')}
    <div class="tt-row" style="justify-content:space-between"><b class="tx-mh">Attacks and actions</b><button class="btn sm" data-tt="x-mbatk">+ Add</button></div>${m.atks.map(atk).join('')}
    <div class="tt-row" style="justify-content:space-between"><b class="tx-mh">Reactions</b><button class="btn sm" data-tt="x-mbr">+ Add</button></div>
    ${(m.reacts||[]).map((x,i)=>`<div class="tx-matk"><div class="tt-row"><input class="tx-mid" data-mbr="${i}:n" value="${esc(x.n||'')}" placeholder="Parry"><select data-mbr="${i}:kind">${[['parry','+AC against one melee hit'],['atk','Makes an attack'],['text','Something else']].map(([a,b])=>`<option value="${a}"${(x.kind||'text')===a?' selected':''}>${b}</option>`).join('')}</select>${x.kind==='parry'?`<input class="tx-num" data-mbr="${i}:v" value="${esc(x.v||2)}" title="AC bonus">`:''}${x.kind==='atk'?`<select data-mbr="${i}:use">${m.atks.map(y=>`<option${x.use===y.n?' selected':''}>${esc(y.n)}</option>`).join('')}</select>`:''}<button class="btn sm" data-tt="x-mbrdel" data-i="${i}">×</button></div><input class="tx-wide" data-mbr="${i}:text" value="${esc(x.text||'')}" placeholder="What it does (shown when used)"></div>`).join('')}
    <div class="tt-row" style="justify-content:space-between"><b class="tx-mh">Legendary</b><span><label class="tt-in">Actions per round ${inp('leg',m.leg||'')}</label> <label class="tt-in">Legendary Resistance per day ${inp('lres',m.lres||'')}</label> <button class="btn sm" data-tt="x-mbla">+ Option</button></span></div>
    ${(m.legActs||[]).map((x,i)=>`<div class="tt-row tx-matk"><input class="tx-mid" data-mbla="${i}:n" value="${esc(x.n||'')}" placeholder="Name"><label class="tt-in">Cost <input class="tx-num" data-mbla="${i}:cost" value="${esc(x.cost||1)}"></label><select data-mbla="${i}:use"><option value="">Just a note</option>${m.atks.map(y=>`<option${x.use===y.n?' selected':''}>${esc(y.n)}</option>`).join('')}${((m.spells||{}).list||[]).map(y=>`<option${x.use===y.n?' selected':''}>${esc(y.n)}</option>`).join('')}</select><input class="tx-wide" data-mbla="${i}:text" value="${esc(x.text||'')}" placeholder="What it does"><button class="btn sm" data-tt="x-mbladel" data-i="${i}">×</button></div>`).join('')}
    <div class="tt-row" style="justify-content:space-between"><b class="tx-mh">Spellcasting</b><span><label class="tt-in">DC <input class="tx-num" data-mbsp="dc" value="${esc((m.spells||{}).dc||'')}"></label> <label class="tt-in">To hit <input class="tx-num" data-mbsp="hit" value="${esc((m.spells||{}).hit??'')}"></label></span></div>
    <textarea data-mbsp="txt" rows="2" placeholder="At will: Mage Hand, Minor Illusion&#10;1/day each: Fireball, Hold Person">${esc((m.spells||{}).txt||'')}</textarea>
    <div class="tt-row"><label class="tt-in">Regeneration: HP at the start of its turn ${inp('regen',m.regen||'')}</label><span class="sub">Acid or fire damage turns it off for its next turn (change the notes if yours stops on something else).</span></div>
    <div class="tt-row"><button class="btn sm primary" data-tt="x-mbsave">Save</button><button class="btn sm" data-tt="x-mbback">Back</button></div></div>`}
// pull the form into the monster being edited
const spellList=txt=>{const out=[];String(txt||'').replace(/\r/g,'').split(/\n|(?=(?:At will|\d\/day)[^:]*:)/i).forEach(line=>{const mm=line.match(/^\s*(At will|(\d)\/day)[^:]*:\s*(.+)$/i);if(!mm)return;const per=mm[2]?'d'+mm[2]:'';mm[3].split(',').map(x=>x.replace(/\(.*?\)|\*/g,'').replace(/\.$/,'').trim()).filter(Boolean).forEach(n=>{const r=R.spellBy(n)||R.SPELLS.find(y=>y.n.toLowerCase()===n.toLowerCase());out.push({n:r?r.n:n.replace(/\b\w/g,c=>c.toUpperCase()),per})})});return out};
function mbRead(){if(!mbEdit||!K.el)return;const m=mbEdit;K.el.querySelectorAll('[data-mb]').forEach(i=>{const k=i.dataset.mb;let v=i.value;if(['ac','hp','speed','fly','swim','climb','pp','leg','lres','regen'].includes(k))v=+v||0;m[k]=v});
  m.reacts=m.reacts||[];K.el.querySelectorAll('[data-mbr]').forEach(i=>{const [n,k]=i.dataset.mbr.split(':');const x=m.reacts[+n];if(x)x[k]=k==='v'?+i.value||2:i.value});
  m.legActs=m.legActs||[];K.el.querySelectorAll('[data-mbla]').forEach(i=>{const [n,k]=i.dataset.mbla.split(':');const x=m.legActs[+n];if(x)x[k]=k==='cost'?+i.value||1:i.value});
  const spd=K.el.querySelector('[data-mbsp="dc"]');if(spd){const txt=K.el.querySelector('[data-mbsp="txt"]').value;const hit=K.el.querySelector('[data-mbsp="hit"]').value;m.spells={dc:+spd.value||'',hit:hit===''?'':+hit,txt,list:spellList(txt)}}
  K.el.querySelectorAll('[data-mbs]').forEach(i=>{m.scores[i.dataset.mbs]=+i.value||10});
  K.el.querySelectorAll('[data-mbv]').forEach(i=>{const a=i.dataset.mbv;if(i.value===''||isNaN(+i.value))delete m.saves[a];else m.saves[a]=+i.value});
  m.loot=m.loot||[];K.el.querySelectorAll('[data-mbl]').forEach(i=>{const [n,k]=i.dataset.mbl.split(':');const x=m.loot[+n];if(!x)return;x[k]=k==='qty'||k==='dc'?(i.value===''?'':+i.value):i.value});
  K.el.querySelectorAll('[data-mba]').forEach(i=>{const [n,k]=i.dataset.mba.split(':');const x=m.atks[+n];if(!x)return;let v=i.value;if(['hit','dc','multi','reach','asize','rdc'].includes(k))v=v===''?'':+v;x[k]=v})}
// what the table and combat need from a library monster
function mbToFoe(m){const atks=(m.atks||[]).map(x=>{const o={n:x.n||'Attack',dmg:x.dmg||'',type:x.type||'bludgeoning',multi:+x.multi||1};if(x.dmg2){o.dmg2=x.dmg2;o.type2=x.type2||o.type}if(x.rider){o.rider=x.rider;if(x.rdc)o.dc=+x.rdc}if(x.note)o.note=x.note;
    if(x.rech)o.rech=String(x.rech);
    if(x.kind==='save'){o.save=x.save||'dex';o.dc=+x.dc||12;if(x.area){const sz=+x.asize||15;o.area={t:x.area,s:x.area==='sphere'?Math.max(5,sz):sz}}else if(x.range)o.range=+String(x.range).split('/')[0]||60}
    else{o.hit=+x.hit||0;if(x.kind==='ranged'){const rr=String(x.range||'80/320').split('/').map(Number);o.range=[rr[0]||30,rr[1]||rr[0]||30]}else o.reach=+x.reach||5}return o});
  return {kind:m.look,size:m.size,col:m.col,ac:+m.ac||10,max:+m.hp||1,speed:+m.speed||30,fly:+m.fly||0,cr:m.cr,scores:m.scores,saves:Object.fromEntries(R.ABIL.map(a=>[a,m.saves[a]!=null&&m.saves[a]!==''?+m.saves[a]:modOf(m.scores[a])])),res:m.res||[],imm:m.imm||[],vul:m.vul||[],cimm:m.cimm||[],notes:m.traits||'',atks,dv:+m.dv||0,senses:m.senses||'',leg:+m.leg||0,legActs:(m.legActs||[]).filter(x=>x.n),lres:+m.lres||0,reacts:(m.reacts||[]).filter(x=>x.n),swim:+m.swim||0,climb:+m.climb||0,pp:+m.pp||0,aqua:/amphibious|water breathing|can breathe (?:air and )?water/i.test(m.traits||'')?1:0,spells:m.spells&&m.spells.list&&m.spells.list.length?{dc:+m.spells.dc||'',hit:m.spells.hit,list:m.spells.list}:null,regen:+m.regen||0}}
function freeCell(n){const occ=K.occupied();const out=[];for(let r=0;r<14&&out.length<n;r++)for(let dz=-r;dz<=r&&out.length<n;dz++)for(let dx=-r;dx<=r&&out.length<n;dx++){const x=16+dx,z=12+dz;if(K.canStand(x,z,1)&&!occ[K.key(x,z)]&&!out.some(p=>Math.abs(p.x-x)<2&&Math.abs(p.z-z)<2))out.push({x,z})}return out}
let lootAdd={};
async function mbAdd(id){const m=mbLib.find(x=>x.id===id);if(!m)return;const n=Math.max(1,Math.min(12,+(mbCount[id]||1)));const spots=freeCell(n);const have=Object.values(K.allFoes()).filter(f=>(f.name||'').startsWith(m.name)).length;const st=mbToFoe(m);
  const rollHP=()=>{if(!m.hd)return +m.hp||1;const p=R.parseDice(m.hd);const v=K.rollValues(p.dice.map(d=>({t:d.t,n:d.n}))).reduce((a,x)=>a+x.v,0)+p.mod;return Math.max(1,v)};
  for(let i=0;i<n;i++){const fid='f'+rid();const hp=mbRollHP?rollHP():(+m.hp||1);const nm=n>1||have?`${m.name} ${have+i+1}`:m.name;const pos=spots[i]||{x:16+i,z:12};
    await H().rpc('dm_board',{pin:H().pin(),bid:K.BID(),op:'foe_add',a:{id:fid,name:nm,kind:m.look==='humanoid'||m.look==='beast'||m.look==='brute'?m.look:m.look,size:m.size,hp,ac:st.ac,speed:st.speed,init:modOf(m.scores.dex),col:m.col,x:pos.x,z:pos.z,face:-Math.PI/2}});
    await H().rpc('dm_board_act',{pin:H().pin(),bid:K.BID(),a:{foeset:{id:fid,patch:{...st,hp,max:hp}}}});
    if((m.loot||[]).some(x=>x.name))lootAdd[K.BID()+':'+fid]=(m.loot||[]).filter(x=>x.name).map(x=>({name:x.name,qty:+x.qty||1,rarity:x.rarity||'common',desc:x.desc||'',dc:+x.dc||(RARITY.find(r=>r[0]===(x.rarity||'common'))||[0,0,10])[2]}))}
  if(Object.keys(lootAdd).length){try{const g=await H().rpc('dm_get',{pin:H().pin()});const cur=((g&&g.docs&&g.docs.loot)||{});Object.assign(cur,lootAdd);await H().rpc('dm_put',{pin:H().pin(),doc_id:'loot',doc_kind:'dm',doc_data:cur,secret:true});window._ttLoot=cur}catch(e){H().toast('Loot not saved: '+(e.message||e),true)}lootAdd={}}
  H().toast(`${n} ${m.name}${n>1?'s':''} added, hidden`);await K.poll(true)}
// read a stat block pasted as text (2014 or 2024 layout)
function mbParse(txt){const t=String(txt||'').replace(/\r/g,'').replace(/[−–—]/g,'-');const lines=t.split('\n').map(x=>x.trim()).filter(Boolean);const m=newMon();if(!lines.length)return m;
  m.name=lines[0].replace(/\s*\(.*\)$/,'');const all=t.replace(/\n/g,' ');
  const szm=all.match(/\b(Tiny|Small|Medium|Large|Huge|Gargantuan)\b[^,.\n]*?\b(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)/i);
  if(szm){m.size=({tiny:'S',small:'S',medium:'M',large:'L',huge:'H',gargantuan:'G'})[szm[1].toLowerCase()];const ty=szm[2].toLowerCase();m.look=({beast:'beast',dragon:'dragon',undead:'undead',ooze:'ooze',elemental:'ooze',humanoid:'humanoid',giant:'brute',monstrosity:'brute',fiend:'brute',aberration:'brute',construct:'brute',celestial:'humanoid',fey:'humanoid',plant:'ooze'})[ty]||'humanoid';if(/spider|insect|swarm/i.test(m.name))m.look='spider'}
  const g=(re)=>{const x=all.match(re);return x?x[1]:null};
  m.ac=+(g(/(?:Armor Class|\bAC)\s*(\d+)/i)||m.ac);m.hp=+(g(/(?:Hit Points|\bHP)\s*(\d+)/i)||m.hp);m.hd=(g(/(?:Hit Points|\bHP)\s*\d+\s*\(([^)]+)\)/i)||'').replace(/\s/g,'');
  m.speed=+(g(/Speed\s*(\d+)\s*ft/i)||30);m.fly=+(g(/fly\s*(\d+)\s*ft/i)||0);m.swim=+(g(/swim\s*(\d+)\s*ft/i)||0);m.climb=+(g(/climb\s*(\d+)\s*ft/i)||0);m.cr=g(/(?:Challenge|\bCR)\s*([\d/]+)/i)||'';
  R.ABIL.forEach(a=>{const re=new RegExp('\\b'+a+'\\s*(\\d{1,2})\\s*(?:\\(\\s*[+-]?\\d+\\s*\\)|[+-]\\d+)','i');const x=all.match(re);if(x)m.scores[a]=+x[1]});
  // 2024 table: "Str 14 +2 +2" (score, mod, save)
  R.ABIL.forEach(a=>{const re=new RegExp('\\b'+a+'\\s*(\\d{1,2})\\s*([+-]\\d+)\\s*([+-]\\d+)','i');const x=all.match(re);if(x){m.scores[a]=+x[1];if(+x[3]!==+x[2])m.saves[a]=+x[3]}});
  const sv=g(/Saving Throws\s*([^.]*?)(?=Skills|Damage|Condition|Senses|Languages|Challenge|$)/i);if(sv)sv.split(',').forEach(p=>{const x=p.trim().match(/^(Str|Dex|Con|Int|Wis|Cha)\w*\s*([+-]\d+)/i);if(x)m.saves[x[1].toLowerCase()]=+x[2]});
  const list=(re)=>{const v=g(re);return v?v.toLowerCase():''};
  const dtIn=v=>DT.filter(d=>v.includes(d));const condIn=v=>Object.keys(R.COND).filter(k=>v.includes(k));
  const res=list(/(?:Damage\s+)?Resistances\s*([^]*?)(?=Damage|Condition|Immunities|Vulnerabilities|Senses|Languages|Challenge|Gear|$)/i);m.res=dtIn(res);
  const vul=list(/(?:Damage\s+)?Vulnerabilities\s*([^]*?)(?=Damage|Condition|Immunities|Resistances|Senses|Languages|Challenge|Gear|$)/i);m.vul=dtIn(vul);
  const imm=list(/(?:Damage\s+)?Immunities\s*([^]*?)(?=Condition|Resistances|Vulnerabilities|Senses|Languages|Challenge|Gear|$)/i);m.imm=dtIn(imm.split(';')[0]);
  const ci=list(/Condition Immunities\s*([^]*?)(?=Senses|Languages|Challenge|$)/i);m.cimm=condIn(ci+' '+(imm.split(';')[1]||''));
  // actions: "Name. Melee Weapon Attack: +4 to hit ... Hit: 7 (2d4 + 2) piercing damage" and the 2024 "Melee Attack Roll: +4"
  const atks=[];const actText=(all.split(/\bActions\b/i)[1]||all);
  const re=/([A-Z][\w' ()\-–,/]{1,40}?)\.\s*(Melee or Ranged|Melee|Ranged)\s*(?:Weapon|Spell)?\s*Attack(?: Roll)?:\s*([+-]?\d+)(?: to hit)?[^.]*?(?:reach\s*(\d+)\s*ft|range\s*(\d+)(?:\/(\d+))?\s*ft)?[^]*?Hit:\s*\d+\s*\(([^)]+)\)\s*(\w+)\s*damage(?:[^.]*?plus\s*\d+\s*\(([^)]+)\)\s*(\w+)\s*damage)?([^]*?)(?=(?:[A-Z][\w' ()\-–,/]{1,40}?\.\s*(?:Melee|Ranged|[A-Z][a-z]+ Saving Throw))|Bonus Actions|Reactions|Legendary|$)/g;
  let x;while((x=re.exec(actText))){const o={n:x[1].trim(),kind:/^Ranged/i.test(x[2])?'ranged':'melee',hit:+x[3],dmg:x[7].replace(/\s/g,''),type:x[8].toLowerCase()};
    if(x[4])o.reach=+x[4];if(x[5]){o.range=x[5]+'/'+(x[6]||x[5]);if(o.kind==='melee'&&!x[4])o.kind='ranged'}if(x[9]){o.dmg2=x[9].replace(/\s/g,'');o.type2=x[10].toLowerCase()}
    const rest=x[11]||'';if(/Paralyzed/i.test(rest))o.rider='paralyzed';else if(/Frightened/i.test(rest))o.rider='frightened';else if(/Blinded/i.test(rest))o.rider='blinded';else if(/Stunned/i.test(rest))o.rider='stunned';else if(/Prone/i.test(rest))o.rider='prone';else if(/Grappled/i.test(rest)){o.rider='grapple';const d=rest.match(/escape DC (\d+)/i);if(d)o.rdc=+d[1]}else if(/Restrained/i.test(rest))o.rider='restrained';else if(/Poisoned/i.test(rest)){o.rider='poisoned';const d=rest.match(/DC (\d+)/);if(d)o.rdc=+d[1]}else{const pm=rest.match(/push(?:es|ed)?[^.]*?(\d+)\s*feet/i);if(pm)o.rider=+pm[1]>=10?'push10':'push5'}
    const nt=rest.trim().replace(/^[,;.\s]+/,'').split(/(?<=\.)\s/)[0];if(nt&&nt.length<160)o.note=nt;atks.push(o)}
  const re2=/([A-Z][\w' ()\-–,/]{1,40}?)\.\s*(?:(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:\s*DC\s*(\d+)|[^.]*?DC\s*(\d+)\s*(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw)[^]*?(?:(\d+)-foot[- ](Cone|Line|Sphere|Emanation|radius)|)[^]*?(?:\d+\s*\(([^)]+)\)\s*(\w+)\s*damage)?/g;
  while((x=re2.exec(actText))){const ab=(x[2]||x[5]||'Dexterity').slice(0,3).toLowerCase();const o={n:x[1].trim(),kind:'save',save:ab,dc:+(x[3]||x[4]),dmg:(x[8]||'').replace(/\s/g,''),type:(x[9]||'').toLowerCase()};
    if(x[6]){const a=x[7].toLowerCase();o.area=a==='cone'?'cone':a==='line'?'line':'sphere';o.asize=+x[6]}if(!atks.some(y=>y.n===o.n))atks.push(o)}
  atks.filter(o=>o.kind==='save').forEach(o=>{const i=actText.indexOf(o.n);if(i<0)return;const seg=actText.slice(i,i+260);const ar=seg.match(/(\d+)-foot[- ](Cone|Line|Sphere|Emanation|radius|Cube)/i);if(ar&&!o.area){const t=ar[2].toLowerCase();o.area=t==='cone'?'cone':t==='line'?'line':t==='cube'?'cube':'sphere';o.asize=+ar[1]}
    const dm=seg.match(/\d+\s*\(([^)]+)\)\s*(\w+)\s*damage/i);if(dm&&!o.dmg){o.dmg=dm[1].replace(/\s/g,'');o.type=dm[2].toLowerCase()}});
  const mm=all.match(/makes (two|three|four|five) (\w+)/i);if(mm){const n={two:2,three:3,four:4,five:5}[mm[1].toLowerCase()];const at=atks.find(a=>a.n.toLowerCase().startsWith(mm[2].toLowerCase()));if(at)at.multi=n;else if(atks[0])atks[0].multi=n}
  if(atks.length)m.atks=atks;
  const tr=[];const trm=all.match(/(?:Traits\s*)?((?:[A-Z][\w' ]{2,30}\.\s[^]*?)(?=Actions|$))/);
  ['Pack Tactics','Undead Fortitude','Keen Smell','Spider Climb','Magic Resistance','Regeneration','Sunlight Sensitivity','Amphibious','Legendary Resistance','Nimble Escape','Aggressive'].forEach(k=>{const z=all.match(new RegExp(k+'[^.]*\\.[^.]*\\.'));if(z)tr.push(z[0].trim())});
  // recharge and per-day on actions
  atks.forEach(o=>{const rr=o.n.match(/\((?:Recharge\s*(\d)(?:\s*-\s*6)?|(\d)\s*\/\s*Day)\)/i);if(rr){o.rech=rr[1]?rr[1]:'d'+rr[2];o.n=o.n.replace(/\s*\(.*?\)\s*/,'').trim()}});
  {const rr=all.match(/\(([^)]*?)\)[^(]*?/);void rr}
  for(const o of atks){const src=all.match(new RegExp(o.n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*\\((?:Recharge\\s*(\\d)(?:\\s*-\\s*6)?|(\\d)\\s*\\/\\s*Day)\\)','i'));if(src&&!o.rech)o.rech=src[1]?src[1]:'d'+src[2]}
  const lr=all.match(/Legendary Resistance\s*\((\d+)\s*\/\s*Day/i);if(lr)m.lres=+lr[1];
  const lsec=(all.split(/\bLegendary Actions\b/i)[1]||'');if(lsec){const n=lsec.match(/(?:Legendary Action Uses:\s*|can take\s*)(\d)/i);m.leg=n?+n[1]:3;const body=lsec.replace(/^[^]*?(?:regains? (?:all )?(?:expended uses|spent legendary actions)[^.]*\.|at the start of its turn\.)/i,'');
    const TN="(?:[A-Z][\\w'\\-]*)(?:\\s(?:[A-Z][\\w'\\-]*|of|the|and|a|an|in|to|on))*";const re3=new RegExp('('+TN+')(?:\\s*\\(Costs?\\s*(\\d)\\s*Actions?\\))?\\.\\s+([^]*?)(?=(?:\\s'+TN+'(?:\\s*\\(Costs?\\s*\\d\\s*Actions?\\))?\\.\\s)|Lair Actions|Regional|$)','g');let y;m.legActs=[];
    while((y=re3.exec(body))&&m.legActs.length<6){const text=y[3].trim();if(!text||/^(The|It|Immediately|Uses)$/i.test(y[1]))continue;const use=atks.find(a=>new RegExp('\\b'+a.n.split(' ')[0]+'\\b','i').test(text));m.legActs.push({n:y[1].trim(),cost:+y[2]||1,use:use?use.n:'',text:text.slice(0,180)})}}
  const rsec=(all.split(/\bReactions\b/i)[1]||'').split(/\bLegendary Actions\b|\bLair Actions\b/i)[0];if(rsec){const TN4="(?:[A-Z][\\w'\\-]*)(?:\\s(?:[A-Z][\\w'\\-]*|of|the|and|a|an|in|to|on))*";const re4=new RegExp('('+TN4+')\\.\\s+([^]*?)(?=(?:\\s'+TN4+'\\.\\s)|$)','g');let y;m.reacts=[];while((y=re4.exec(rsec))&&m.reacts.length<4){const text=y[2].trim();if(!text)continue;const pv=text.match(/adds?\s*(\d+)\s*to its AC/i);const use=atks.find(a=>new RegExp('\\b'+a.n+'\\b','i').test(text));m.reacts.push(pv?{n:y[1].trim(),kind:'parry',v:+pv[1],text:text.slice(0,180)}:use?{n:y[1].trim(),kind:'atk',use:use.n,text:text.slice(0,180)}:{n:y[1].trim(),kind:'text',text:text.slice(0,180)})}}
  const sc=all.match(/Spellcasting[^.]*\.([^]*?)(?=Actions|Bonus Actions|Reactions|Legendary|$)/i);if(sc||/At will:/i.test(all)){const blk=(sc?sc[0]:all);const dc=blk.match(/spell save DC\s*(\d+)/i),hit=blk.match(/([+-]\d+)\s*to hit with spell attacks/i);
    const txt=(blk.match(/(?:At will|\d\/day)[^:]*:[^]*?(?=(?:\s[A-Z][a-z]+(?: [A-Z][a-z]+)*\.\s)|$)/gi)||[]).join('\n');m.spells={dc:dc?+dc[1]:'',hit:hit?+hit[1]:'',txt,list:spellList(txt.replace(/\n/g,'\n'))}}
  const rg=all.match(/regains\s*(\d+)\s*Hit Points at the start of (?:its|each of its) turns?/i);if(rg)m.regen=+rg[1];
  {const se=all.match(/Senses\s*([^]*?)(?=Languages|Challenge|\bCR\b|Proficiency|Traits|Actions|$)/i);if(se){const pp=se[1].match(/Passive Perception\s*(\d+)/i);if(pp)m.pp=+pp[1];m.senses=se[1].replace(/Passive Perception\s*\d+/i,'').replace(/[;,\s]+$/,'').trim();const dv=m.senses.match(/Darkvision\s*(\d+)/i);if(dv)m.dv=+dv[1]}}
  m.traits=tr.join(' ');return m}

/* ======================= who's live ======================= */
let seen={},lastBeat=0,lastSeenFetch=0;
const LIVE_MS=30000;
function isLive(id){const t=seen[id];return !!t&&Date.now()-t<LIVE_MS}
async function presence(){const now=Date.now();if(!K.visible)return;
  if(!K.isDM()&&K.myId()&&now-lastBeat>8000){lastBeat=now;try{await H().rpc('p_seen',{p_bid:K.BID(),p_actor:K.myId()})}catch(e){}}
  if(now-lastSeenFetch>8000){lastSeenFetch=now;try{const r=await H().api('/rest/v1/board_seen?select=actor,seen,bid');const nowS=Date.now();const off=0;const before=JSON.stringify(Object.keys(seen).filter(isLive).sort());seen={};
    (r||[]).forEach(x=>{if(x.bid===K.BID())seen[x.actor]=new Date(x.seen).getTime()+off});
    if(K.myId()&&!K.isDM())seen[K.myId()]=nowS;const after=JSON.stringify(Object.keys(seen).filter(isLive).sort());if(before!==after)K.panel()}catch(e){}}}
setInterval(presence,2000);
// outside combat: the party along the top, live players filled in, the rest as shadows
function partyStrip(){if(K.tv&&!K.isDM())return '';const on=party().filter(c=>(B().pcs||{})[c.id]);if(!on.length)return '';
  return `<div class="tt-order tx-party"><span class="tt-ord-h">Party</span>${on.map(c=>{const live=isLive(c.id);const col=(H().crestCol&&H().crestCol(c.id))||'#888';
    return `<span class="tt-ochip ${live?'live':'away'}${c.id===K.myId()?' me':''}" style="--oc:${col}" title="${live?'Watching the map':'Not on the map: the DM moves and rolls for them'}"><b>${esc(K.nameOf(c.id))}</b></span>`}).join('')}${K.isDM()?`<span class="tt-ord-w">${on.filter(c=>isLive(c.id)).length} of ${on.length} live</span>`:''}</div>`}
function afterClear(){const del=Object.keys(fxAll()).filter(k=>!k.startsWith('cfg'));const add=fxAll().cfgfog?[{...fxAll().cfgfog,id:'cfgfog',rev:{}}]:[];act0=null;return act({label:'',fx:{del,add},noundo:true})}
const surprised=id=>((fxAll().cfgsurp||{}).ids||[]).includes(id);
function toggleSurp(id){const cur=(fxAll().cfgsurp||{}).ids||[];const ids=cur.includes(id)?cur.filter(x=>x!==id):cur.concat([id]);return act({label:'',fx:{add:[{id:'cfgsurp',kind:'cfg',ids}]},noundo:true})}
/* ======================= rests ======================= */
const HD={barbarian:12,fighter:10,paladin:10,ranger:10,sorcerer:6,wizard:6};
function hdOf(pc){const lv=R.levelOf(pc)||1;const die=HD[R.classOf(pc)]||8;const used=Math.min(lv,+pc.hdUsed||0);return {die,lv,used,left:lv-used,con:R.abMod(pc,'con')}}
const restOn=()=>fxAll().cfgrest||null;
async function rest(kind){if(!K.isDM())return;const ids=party().filter(c=>(B().pcs||{})[c.id]).map(c=>c.id);const all=ids.length?ids:party().map(c=>c.id);
  if(kind==='short'){if(restOn()){return act({label:'The short rest is over',fx:{del:['cfgrest']},noundo:true})}return act({label:'Short rest: everyone can spend hit dice',fx:{add:[{id:'cfgrest',kind:'cfg',rest:'short',done:[]}]},noundo:true})}
  if(!confirm(`Long rest for ${all.map(nameOf).join(', ')}?\n\nFull HP, all spell slots and uses back, half their hit dice back, one level of Exhaustion gone, spells and effects on the table end.`))return;
  try{const r=await H().rpc('dm_rest',{pin:H().pin(),p_ids:all,p_kind:'long',p_n:0,p_heal:0});const skipped=(r||[]).filter(x=>x.skipped).map(x=>nameOf(x.id));
    const del=[],add=[];Object.entries(fxAll()).forEach(([k,f])=>{if(k.startsWith('cfg'))return;if(f.kind==='cond'&&f.k==='exhaustion'){const lv=(+f.lv||1)-1;if(lv>0)add.push({...f,id:k,lv});else del.push(k);return}
      if(f.kind==='cond'&&f.src==='manual')return;if(['tok','light'].includes(f.kind)&&!f.on&&!f.src&&!f.owner)return;del.push(k)});
    await act({label:`Long rest: HP, spell slots and uses restored, hit dice back, one level of Exhaustion gone${skipped.length?` (${skipped.join(', ')} at 0 HP: no benefit)`:''}`,fx:{del,add},noundo:true})}
  catch(e){H().toast(/dm_rest|function/i.test(String(e.message||e))?'Run fix-32 in Supabase to turn on rests.':String(e.message||e),true)}}
async function shortRestSpend(id,n,typed){const pc=pcOf(id);if(!pc)return;const h=hdOf(pc);n=Math.max(0,Math.min(h.left,n|0));let heal=0,txt='';
  if(n){if(typed){heal=typed;txt=`${typed} (typed)`}else{const v=K.rollValues([{t:'d'+h.die,n}]);heal=v.reduce((a,x)=>a+x.v,0)+n*h.con;txt=`${v.map(x=>x.v).join('+')}${h.con?(h.con>0?' + ':' − ')+Math.abs(n*h.con):''} = ${heal}`}heal=Math.max(0,heal)}
  try{const args={p_n:n,p_heal:heal};const r=K.isDM()?(await H().rpc('dm_rest',{pin:H().pin(),p_ids:[id],p_kind:'short',...args}))[0]:await H().rpc('p_rest',{p_actor:id,...args});
    let sr='';const e=(pc.entries||[]).find(x=>/Sorcerous Restoration/i.test(x.name)&&+x.uses>0);if(e&&(e.left==null?+e.uses:+e.left)>0){const sp=useEntry(pc,/Sorcery Points/i);if(sp){const cur=sp.left==null?+sp.uses:+sp.left;const add=Math.min(5,+sp.uses-cur);if(add>0){await setUse(pc,/Sorcery Points/i,cur+add);await setUse(pc,/Sorcerous Restoration/i,0);sr=`, Sorcerous Restoration: +${add} Sorcery Points`}}}
    const cr=restOn();await act({who:id,label:`${nameOf(id)} rests${n?`: ${n} hit ${n>1?'dice':'die'} (d${h.die}) heals ${heal} [${txt}]`:''}, short-rest uses back${sr}`,fx:{add:cr?[{...cr,id:'cfgrest',done:[...(cr.done||[]),id]}]:[]},noundo:true})}
  catch(e){H().toast(/p_rest|dm_rest|function/i.test(String(e.message||e))?'Run fix-32 in Supabase to turn on rests.':String(e.message||e),true)}}
function costFor(id,t,v){if(v<=5)return v;if(marks(id).has('flying')||marks(id).has('dflight'))return 5;if(t==='water'&&(marks(id).has('waterwalk')||swimSp(id)||monkAcro(id)))return 5;return v}
window.TTX={rest,restOn,surprised,toggleSurp,costFor,trayInfo,afterClear,hideInOrder,_sight:{sees,coverOf,coverFromPt,seesCell,seenByParty,fogCompute,silenced,hears,illum,sensesOf},side,over,ui,down,move,up,sync,tick,esc:esc2,turnBtns,change,tools,key,tipExtra,isLive,partyStrip,speed,filterReach,canFly,_dbg:{get act0(){return act0},mbParse,mbToFoe,legLeft,lresLeft,abilReady,monSpells,rollDamage,weaponList,applyDef,saveRoll,spellDice,get opps(){return opps},get prev(){return prevPos},meleeReach,gapFt,advFor,passivePer,sizeOf,bigOf,act,obsFor,underwater,breathRounds,climbOf,surfaceNear,defenses,whyNot,get hasteMode(){return hasteMode},turnEnded,breathes,round}};
// refresh once the module is in
if(K.ready){K.poll(true)}
})();
