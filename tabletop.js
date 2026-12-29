/* The tabletop: a 3D board for the Encounter tab.
   Step 1: the forest map, original minis for the party and monsters, movement with terrain costs,
   a ruler, the Unbroken Circle (all seven Gauntlet bands within 60 ft), and the DM's monster controls.
   One square = 5 ft = 1 world unit. x runs west to east, z north to south. */
(function(){
'use strict';
const H=()=>window.TT_HOST;
const BID=()=>window.BOARD_DOC;
const W=32,D=24,SQ=5;
let T=null,el=null,cv=null,ren=null,scene=null,cam=null,root=null,raf=0,booting=false,ready=false,visible=false,err='';
let MAP=null,B={pcs:{},foes:{},rev:-1,roof:true},HID={},minis={},sel=null,hov=null,reach=null,mode='move',meas=null,gridOn=true,tv=false;
let dmOpen=true,mmode='walk',jx2=false,overlay=null,pathObj=null,measObj=null,circleObj=null,roofObj=null,waterTex=null,hoverTile=null,tipEl=null,pollT=0,lastRev=-1,busy=false,anims=[],dirty=true;
const cam3={tx:W/2,tz:D/2,yaw:-0.35,pitch:0.95,dist:30};

/* ---------------- the map ---------------- */
const TER={
  grass:{n:'Grass',cost:5,c:'#5f8a3a'},
  path:{n:'Dirt path',cost:5,c:'#9a7a4e'},
  water:{n:'River',cost:10,tip:'Difficult terrain: swimming, 10 ft per square. Heavy armor wearers may need an Athletics check in the fast water.'},
  bridge:{n:'Bridge',cost:5,tip:'Planks over the river.'},
  tree:{n:'Tree',block:true,tip:'Blocks movement. A trunk between you and the target is three-quarters cover.'},
  bush:{n:'Bushes',cost:10,tip:'Difficult terrain, 10 ft per square. Lightly obscured: Perception that relies on sight has disadvantage.'},
  rock:{n:'Boulder',block:true,tip:'Blocks movement. Half cover for anyone behind it.'},
  wall:{n:'Shack wall',block:true,tip:'Solid log wall. Blocks movement and sight.'},
  floor:{n:'Shack floor',cost:5,tip:'Inside the shack.'},
  door:{n:'Doorway',cost:5,tip:'The shack door, hanging open.'}
};
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
function riverX(z){return Math.round(21+2.2*Math.sin(z*.35)+.8*Math.sin(z*.9))}
function buildForest(){
  const g=Array.from({length:D},()=>Array(W).fill('grass')),R=rng(7);
  const set=(x,z,t)=>{if(x>=0&&x<W&&z>=0&&z<D)g[z][x]=t};
  for(let z=0;z<D;z++){const cx=riverX(z);for(let x=cx-1;x<=cx+1;x++)set(x,z,'water')}
  for(let x=0;x<W;x++){if(g[12][x]==='water'){set(x,11,'bridge');set(x,12,'bridge')}else set(x,12,'path')}
  for(let x=0;x<W;x++)if(g[11][x]==='water')set(x,11,'bridge');
  for(let z=9;z<12;z++)set(7,z,'path');
  for(let x=4;x<=10;x++)for(let z=3;z<=8;z++)set(x,z,(x===4||x===10||z===3||z===8)?'wall':'floor');
  set(7,8,'door');
  const near=(x,z,r,ts)=>{for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){const row=g[z+dz];if(row&&ts.includes(row[x+dx]))return true}return false};
  const scatter=(n,t,ok)=>{let k=0,tries=0;while(k<n&&tries<4000){tries++;const x=Math.floor(R()*W),z=Math.floor(R()*D);if(g[z][x]!=='grass')continue;if(!ok(x,z))continue;g[z][x]=t;k++}};
  scatter(16,'tree',(x,z)=>(x>24||z<2||z>20||x<2)&&!near(x,z,1,['path','wall','floor','door','bridge','water','tree']));
  scatter(26,'tree',(x,z)=>!near(x,z,1,['path','wall','floor','door','bridge','water'])&&!near(x,z,1,['tree'])&&!(x>11&&x<18&&z>8&&z<17));
  scatter(26,'bush',(x,z)=>!near(x,z,0,['path','door'])&&!(x>12&&x<17&&z>10&&z<15));
  scatter(9,'rock',(x,z)=>near(x,z,1,['water'])&&!near(x,z,1,['bridge','path','rock']));
  return {name:'Forest crossing',sub:'A woodcutter’s shack by the river, and the only bridge for a mile',g,cell:(x,z)=>(g[z]&&g[z][x])||null,start:[[1,12],[1,11],[1,13],[2,11],[2,13],[0,11],[0,13]]};
}

/* ---------------- textures drawn on canvas ---------------- */
function canvasTex(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t}
function groundTex(){const P=48;return canvasTex(W*P,D*P,(x,w,h)=>{const R=rng(11);
  for(let z=0;z<D;z++)for(let c=0;c<W;c++){const t=MAP.g[z][c],X=c*P,Z=z*P;
    let base=t==='path'||t==='door'?'#8f7048':t==='floor'?'#7a5534':t==='water'?'#2d4f52':t==='bridge'?'#2d4f52':'#55803a';
    x.fillStyle=base;x.fillRect(X,Z,P,P);
    if(t==='grass'||t==='tree'||t==='bush'||t==='rock'){for(let i=0;i<26;i++){const g=R();x.fillStyle=g<.33?'#4b7432':g<.66?'#6a9645':'#5c8a3c';x.fillRect(X+R()*P,Z+R()*P,2+R()*3,2+R()*5)}
      if(R()<.12){x.fillStyle=R()<.5?'#e8d27a':'#d9e6f0';for(let i=0;i<3;i++)x.fillRect(X+R()*P,Z+R()*P,3,3)}}
    if(t==='path'||t==='door'){for(let i=0;i<18;i++){x.fillStyle=R()<.5?'#7f6140':'#a5845a';x.beginPath();x.arc(X+R()*P,Z+R()*P,1+R()*2.4,0,7);x.fill()}}
    if(t==='floor'){x.strokeStyle='#5a3c22';x.lineWidth=2;for(let i=0;i<4;i++){x.beginPath();x.moveTo(X,Z+i*12+6);x.lineTo(X+P,Z+i*12+6);x.stroke()}x.fillStyle='rgba(0,0,0,.08)';x.fillRect(X+(z%2?10:30),Z,2,P)}
    if(t==='water'||t==='bridge'){x.fillStyle='rgba(20,40,40,.5)';for(let i=0;i<6;i++)x.fillRect(X+R()*P,Z+R()*P,6,3)}
  }
  // soft edges of the river bank
  x.globalAlpha=.35;x.fillStyle='#6d5a3a';for(let z=0;z<D;z++){const cx=riverX(z);x.fillRect((cx-1)*P-8,z*P,10,P);x.fillRect((cx+2)*P-2,z*P,10,P)}x.globalAlpha=1;
})}
function logTex(){return canvasTex(128,128,(x)=>{for(let i=0;i<8;i++){const y=i*16;const g=x.createLinearGradient(0,y,0,y+16);g.addColorStop(0,'#8a5d34');g.addColorStop(.5,'#6b4424');g.addColorStop(1,'#43280f');x.fillStyle=g;x.fillRect(0,y,128,16);x.fillStyle='rgba(0,0,0,.18)';x.fillRect(((i*37)%100),y+5,22,2)}})}
function rippleTex(){const t=canvasTex(128,128,(x)=>{x.fillStyle='#3f7f86';x.fillRect(0,0,128,128);const R=rng(3);for(let i=0;i<60;i++){x.strokeStyle=R()<.5?'rgba(255,255,255,.35)':'rgba(20,60,80,.35)';x.lineWidth=1.5;x.beginPath();const a=R()*128,b=R()*128;x.moveTo(a,b);x.quadraticCurveTo(a+8,b-3,a+16,b);x.stroke()}});t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(3,8);return t}

/* ---------------- building the scene ---------------- */
const mat=(c,o={})=>new T.MeshStandardMaterial({color:c,roughness:o.r??.85,metalness:o.m??0,flatShading:o.flat??true,emissive:o.e||'#000',emissiveIntensity:o.ei??1,transparent:!!o.op,opacity:o.op??1});
function shadowAll(o,cast=true,recv=true){o.traverse(m=>{if(m.isMesh){m.castShadow=cast;m.receiveShadow=recv}})}
function tree(x,z,R){const g=new T.Group();const pine=R()<.45,s=.85+R()*.45;
  const trunk=new T.Mesh(new T.CylinderGeometry(.11*s,.17*s,1.1*s,7),mat('#5a3a1f'));trunk.position.y=.55*s;g.add(trunk);
  if(pine){[[.62,1.0,1.0],[.5,.85,1.55],[.34,.7,2.05]].forEach(([r,hh,y])=>{const c=new T.Mesh(new T.ConeGeometry(r*s,hh*s,7),mat(R()<.5?'#2f5e33':'#356a3a'));c.position.y=y*s;c.rotation.y=R()*3;g.add(c)})}
  else{for(let i=0;i<4;i++){const b=new T.Mesh(new T.IcosahedronGeometry((.42+R()*.18)*s,0),mat(['#4f7d34','#5d8c3b','#45722e'][i%3]));b.position.set((R()-.5)*.5*s,(1.25+R()*.45)*s,(R()-.5)*.5*s);b.rotation.set(R()*3,R()*3,R()*3);g.add(b)}}
  g.position.set(x+.5,0,z+.5);g.rotation.y=R()*6;shadowAll(g);return g}
function bush(x,z,R){const g=new T.Group();for(let i=0;i<4;i++){const b=new T.Mesh(new T.IcosahedronGeometry(.2+R()*.12,0),mat(['#3f6b2c','#4d7d33','#5a8a3a'][i%3]));b.position.set((R()-.5)*.55,.16+R()*.12,(R()-.5)*.55);b.rotation.set(R()*3,R()*3,0);g.add(b)}
  if(R()<.4){for(let i=0;i<3;i++){const f=new T.Mesh(new T.SphereGeometry(.035,6,4),mat('#c03a4a',{e:'#3a0a10'}));f.position.set((R()-.5)*.5,.36,(R()-.5)*.5);g.add(f)}}
  g.position.set(x+.5,0,z+.5);shadowAll(g);return g}
function rock(x,z,R){const g=new T.Group();const r=new T.Mesh(new T.DodecahedronGeometry(.38,0),mat(R()<.5?'#8a8780':'#7a776f'));r.scale.set(1.1,.7+R()*.3,.9);r.position.y=.22;r.rotation.set(R(),R()*3,R());g.add(r);
  const m=new T.Mesh(new T.DodecahedronGeometry(.16,0),mat('#5d7a3a'));m.position.set(.1,.42,.05);m.scale.set(1.4,.35,1.2);g.add(m);g.position.set(x+.5,0,z+.5);shadowAll(g);return g}
function shack(){const g=new T.Group(),lt=logTex();lt.wrapS=lt.wrapT=T.RepeatWrapping;const lm=new T.MeshStandardMaterial({map:lt,roughness:.9});
  for(let z=0;z<D;z++)for(let x=0;x<W;x++){if(MAP.g[z][x]!=='wall')continue;const w=new T.Mesh(new T.BoxGeometry(1,1.5,1),lm);w.position.set(x+.5,.75,z+.5);g.add(w)}
  // door frame and the open door
  const fr=mat('#3e2714');const p1=new T.Mesh(new T.BoxGeometry(.12,1.5,.2),fr);p1.position.set(7.05,.75,8.5);const p2=p1.clone();p2.position.x=7.95;const top=new T.Mesh(new T.BoxGeometry(1,.16,.22),fr);top.position.set(7.5,1.45,8.5);g.add(p1,p2,top);
  const door=new T.Mesh(new T.BoxGeometry(.82,1.3,.07),mat('#6b4424'));door.geometry.translate(.41,0,0);door.position.set(7.1,.68,8.55);door.rotation.y=1.2;g.add(door);
  // the roof, lifted off when the DM wants to show inside
  const roof=new T.Group(),rm=mat('#7a3a26',{r:.95});const len=7.6,half=3.4;
  const sh=new T.Shape();sh.moveTo(-3.35,0);sh.lineTo(0,1.35);sh.lineTo(3.35,0);sh.lineTo(-3.35,0);
  const gable=new T.Mesh(new T.ExtrudeGeometry(sh,{depth:6.6,bevelEnabled:false}),lm);gable.rotation.y=Math.PI/2;gable.position.set(4.2,1.5,6);roof.add(gable);
  [-1,1].forEach(sd=>{const p=new T.Mesh(new T.BoxGeometry(len,.12,3.75),rm);p.position.set(7.5,2.2,6+sd*1.68);p.rotation.x=sd*.385;roof.add(p);
    for(let i=0;i<5;i++){const st=new T.Mesh(new T.BoxGeometry(len,.04,.08),mat('#5e2a1a'));st.position.set(7.5,2.29-i*.13*1.1+.0,6+sd*(.35+i*.68));st.rotation.x=sd*.385;roof.add(st)}});
  const ridge=new T.Mesh(new T.BoxGeometry(len+.2,.16,.24),mat('#4e2416'));ridge.position.set(7.5,2.88,6);roof.add(ridge);
  const ch=new T.Mesh(new T.BoxGeometry(.5,1.2,.5),mat('#7d776d'));ch.position.set(9.4,2.6,4.6);roof.add(ch);
  roofObj=roof;g.add(roof);
  // a table and a lantern inside
  const tb=new T.Mesh(new T.BoxGeometry(1.2,.08,.7),mat('#6b4424'));tb.position.set(6.5,.55,5.5);const lg=new T.Mesh(new T.BoxGeometry(1.05,.5,.55),mat('#3e2714'));lg.position.set(6.5,.27,5.5);g.add(tb,lg);
  const lan=new T.Mesh(new T.SphereGeometry(.08,8,6),mat('#ffd27a',{e:'#ffb340',ei:2}));lan.position.set(6.3,.68,5.4);g.add(lan);
  shadowAll(g);return g}
function bridge(){const g=new T.Group(),pm=mat('#8a6238');const xs=[];for(let x=0;x<W;x++)if(MAP.g[11][x]==='bridge')xs.push(x);if(!xs.length)return g;
  const x0=xs[0]-.25,x1=xs[xs.length-1]+1.25;for(let x=x0;x<x1;x+=.34){const p=new T.Mesh(new T.BoxGeometry(.3,.08,2.1),pm);p.position.set(x+.17,.12,12);p.rotation.y=(Math.sin(x*7)*.03);g.add(p)}
  [10.9,13.1].forEach(z=>{const rail=new T.Mesh(new T.BoxGeometry(x1-x0,.07,.07),mat('#5d3e20'));rail.position.set((x0+x1)/2,.65,z);g.add(rail);for(let x=x0;x<=x1;x+=1.2){const post=new T.Mesh(new T.BoxGeometry(.1,.62,.1),mat('#5d3e20'));post.position.set(x,.35,z);g.add(post)}});
  shadowAll(g);return g}
function water(){const geo=new T.BufferGeometry(),pos=[],uv=[],idx=[];
  const ext=z=>{const zz=Math.max(0,Math.min(D-1,z));const row=MAP.g[zz];let a=W,b=0;row.forEach((t,x)=>{if(t==='water'||t==='bridge'){a=Math.min(a,x);b=Math.max(b,x+1)}});return [a,b]};
  const rows=[];for(let i=0;i<=D*2;i++){const zf=i/2;const z0=Math.floor(zf-.5),z1=Math.ceil(zf-.5);const e0=ext(z0),e1=ext(z1),u=(zf-.5)-z0;rows.push([zf,e0[0]+(e1[0]-e0[0])*u,e0[1]+(e1[1]-e0[1])*u])}
  rows.forEach(([z,a,b],i)=>{pos.push(a-.08,0,z,b+.08,0,z);uv.push(0,z/4,1,z/4);if(i){const n=i*2;idx.push(n-2,n,n-1,n-1,n,n+1)}});
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();
  waterTex=rippleTex();waterTex.repeat.set(1,1);const m=new T.Mesh(geo,new T.MeshStandardMaterial({map:waterTex,color:'#a8d4d0',transparent:true,opacity:.8,roughness:.2,metalness:.05}));m.position.y=.04;m.receiveShadow=true;return m}
function gridLines(){const p=[];for(let x=0;x<=W;x++)p.push(x,.02,0,x,.02,D);for(let z=0;z<=D;z++)p.push(0,.02,z,W,.02,z);const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));const l=new T.LineSegments(g,new T.LineBasicMaterial({color:'#000',transparent:true,opacity:.16}));l.name='grid';return l}

/* ---------------- minis ---------------- */
const SKIN={human:'#e2b48c',elf:'#f0d2b2',orc:'#7fa36a',tiefling:'#b4545a',dragonborn:'#b98a3a',dwarf:'#d9a27a',gnome:'#e8bf98'};
const raceOf=c=>{const r=((c.cls||'').split('·')[0]||'').toLowerCase();return /dragonborn/.test(r)?'dragonborn':/tiefling/.test(r)?'tiefling':/half-orc|orc/.test(r)?'orc':/elf/.test(r)?'elf':/dwarf/.test(r)?'dwarf':/gnome|halfling/.test(r)?'gnome':'human'};
const classOf=c=>{const m=(c.cls||'').match(/(Barbarian|Bard|Cleric|Druid|Fighter|Monk|Paladin|Ranger|Rogue|Sorcerer|Warlock|Wizard|Artificer)/i);return m?m[1].toLowerCase():'fighter'};
function speedOf(c){if(c.speed)return +c.speed;const r=raceOf(c),k=classOf(c),lv=+((c.cls||'').match(/(\d+)/)||[0,1])[1];let s=r==='dwarf'||r==='gnome'?25:30;if(k==='monk')s+=lv>=18?30:lv>=14?25:lv>=10?20:lv>=6?15:lv>=2?10:0;return s}
const flyer=c=>((H().items?H().items(c):c.entries)||[]).some(e=>/winged boots|draconic flight|wings of flying|broom of flying|carpet of flying|\bfly speed\b/i.test((e.name||'')+' '+(e.desc||'')));
const jumpFt=c=>{const st=+((c.scores||{}).str)||10;return st*(jx2?2:1)};
function heldNames(c){const its=(H().items?H().items(c):c.entries||[])||[];return its.filter(e=>e&&(e.slot==='weap'||e.slot==='off'||e.slot==='body')).map(e=>(e.slot)+':'+(e.name||'')).join(' | ').toLowerCase()}
function weaponOf(c){const h=heldNames(c),k=classOf(c);
  if(/weap:[^|]*(great ?axe|berserker axe|axe)/.test(h))return 'axe';if(/weap:[^|]*hammer|maul/.test(h))return 'hammer';if(/weap:[^|]*(sword|blade|scimitar|rapier)/.test(h))return 'sword';
  if(/weap:[^|]*(bow)/.test(h))return 'bow';if(/weap:[^|]*(whip)/.test(h))return 'whip';if(/weap:[^|]*(dagger)/.test(h))return 'dagger';if(/weap:[^|]*(staff|quarterstaff)/.test(h))return 'staff';
  return {monk:'fists',bard:'lute',sorcerer:'orb',wizard:'staff',artificer:'wrench',fighter:'sword',paladin:'sword',rogue:'dagger',cleric:'mace',druid:'staff',ranger:'bow',warlock:'orb',barbarian:'axe'}[k]||'sword'}
function labelSprite(txt,col,sub,opt){const c=document.createElement('canvas');c.width=512;c.height=sub?150:110;const x=c.getContext('2d');x.font='600 54px "Alegreya Sans",system-ui,sans-serif';const w=Math.min(500,Math.max(sub?x.measureText(sub.t).width*.75+40:0,x.measureText(txt).width+56));
  x.fillStyle='rgba(20,16,12,.82)';const r=26,X=(512-w)/2;x.beginPath();x.roundRect(X,8,w,80,r);x.fill();x.fillStyle=col;x.fillRect(X+14,28,10,40);x.fillStyle='#fff';x.textAlign='center';x.textBaseline='middle';x.fillText(txt,256+8,50);
  if(sub){x.font='600 38px "Alegreya Sans",system-ui,sans-serif';x.fillStyle=sub.c||'#ffd774';x.fillText(sub.t,256,122)}
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;const s=new T.Sprite(new T.SpriteMaterial({map:t,depthWrite:false,depthTest:false,transparent:true,sizeAttenuation:false}));const k=opt&&opt.tag?.11:.16;s.scale.set(k,k*c.height/512,1);s.renderOrder=10;s.userData.wf=w/512;s.userData.k=k;s.userData.tag=!!(opt&&opt.tag);return s}
function figure(c){const g=new T.Group(),r=raceOf(c),k=classOf(c),col=(H().crestCol&&H().crestCol(c.id))||'#55607a',skin=mat(SKIN[r]||SKIN.human);
  const sc=r==='gnome'?.66:r==='dwarf'?.8:r==='dragonborn'||r==='orc'?1.06:1,wide=r==='dwarf'?1.25:r==='orc'?1.15:1;
  const outfit={monk:'#c8752e',bard:col,sorcerer:'#3c3a6a',artificer:'#6b5a3a',fighter:'#8b929b',paladin:'#b8bec6'}[k]||col,heavy=k==='fighter'||k==='paladin';
  const om=mat(outfit,{m:heavy?.5:0,r:heavy?.45:.85}),dark=mat('#2f2a24');
  const body=new T.Group();
  [-1,1].forEach(sd=>{const l=new T.Mesh(new T.CylinderGeometry(.07*wide,.075*wide,.42,8),dark);l.position.set(sd*.09*wide,.29,0);body.add(l);const b=new T.Mesh(new T.BoxGeometry(.11*wide,.07,.18),mat('#3a2614'));b.position.set(sd*.09*wide,.1,.03);body.add(b)});
  const torso=new T.Mesh(new T.CylinderGeometry(.2*wide,.17*wide,.44,10),om);torso.position.y=.7;body.add(torso);
  if(k==='monk'||k==='sorcerer'||k==='bard'){const skirt=new T.Mesh(new T.ConeGeometry(.24*wide,.4,10,1,true),om);skirt.position.y=.42;skirt.material=om.clone();skirt.material.side=T.DoubleSide;body.add(skirt)}
  const belt=new T.Mesh(new T.CylinderGeometry(.18*wide,.18*wide,.05,10),mat('#3a2614'));belt.position.y=.52;body.add(belt);
  if(heavy){[-1,1].forEach(sd=>{const p=new T.Mesh(new T.SphereGeometry(.11,8,6,0,Math.PI*2,0,Math.PI/2),om);p.position.set(sd*.22*wide,.88,0);body.add(p)})}
  // arms: right holds the weapon out front
  const armM=heavy?om:skin;const arms=[];[-1,1].forEach(sd=>{const a=new T.Group();const up=new T.Mesh(new T.CylinderGeometry(.05,.045,.38,7),armM);up.position.y=-.19;a.add(up);const hd=new T.Mesh(new T.SphereGeometry(.055,8,6),skin);hd.position.y=-.4;a.add(hd);a.position.set(sd*.25*wide,.88,0);a.rotation.z=sd*.22;a.rotation.x=sd>0?-.95:-.2;body.add(a);arms.push(a)});
  // head
  const head=new T.Group();head.position.y=1.08;const hs=new T.Mesh(new T.SphereGeometry(.15,14,10),skin);head.add(hs);
  const eye=mat('#1b1410');[-1,1].forEach(sd=>{const e=new T.Mesh(new T.SphereGeometry(.018,6,4),eye);e.position.set(sd*.055,.02,.135);head.add(e)});
  if(r==='elf'){[-1,1].forEach(sd=>{const e=new T.Mesh(new T.ConeGeometry(.04,.2,5),skin);e.position.set(sd*.16,.04,0);e.rotation.z=-sd*1.15;head.add(e)})}
  if(r==='orc'){[-1,1].forEach(sd=>{const t=new T.Mesh(new T.ConeGeometry(.018,.07,5),mat('#f1e6c8'));t.position.set(sd*.05,-.07,.12);head.add(t)})}
  if(r==='tiefling'){[-1,1].forEach(sd=>{const h=new T.Mesh(new T.TorusGeometry(.09,.025,6,10,Math.PI*.9),mat('#3a2228'));h.position.set(sd*.07,.13,-.02);h.rotation.set(0,sd>0?-.4:.4+Math.PI,sd*.3);head.add(h)});const tail=new T.Mesh(new T.TorusGeometry(.2,.02,5,10,Math.PI),skin);tail.position.set(0,.3,-.2);tail.rotation.y=Math.PI/2;body.add(tail)}
  if(r==='dragonborn'){const sn=new T.Mesh(new T.BoxGeometry(.13,.09,.16),skin);sn.position.set(0,-.03,.15);head.add(sn);[-1,1].forEach(sd=>{const h=new T.Mesh(new T.ConeGeometry(.03,.22,5),mat('#d8c78a'));h.position.set(sd*.08,.12,-.1);h.rotation.x=-1.1;head.add(h)})}
  if(r==='dwarf'){const bd=new T.Mesh(new T.ConeGeometry(.13,.3,8),mat('#8a5a33'));bd.position.set(0,-.17,.08);bd.rotation.x=Math.PI;head.add(bd);const hm=new T.Mesh(new T.SphereGeometry(.16,12,8,0,Math.PI*2,0,Math.PI/2),mat('#8b929b',{m:.6,r:.4}));hm.position.y=.02;head.add(hm)}
  if(r==='gnome'){const ns=new T.Mesh(new T.SphereGeometry(.04,8,6),skin);ns.position.set(0,-.01,.15);head.add(ns)}
  if(r==='human'&&k==='monk'){const band=new T.Mesh(new T.TorusGeometry(.15,.02,6,16),mat('#9c2a2a'));band.rotation.x=Math.PI/2;band.position.y=.06;head.add(band)}
  // hats and hair by class
  if(k==='bard'&&r!=='dwarf'){const hat=new T.Mesh(new T.CylinderGeometry(.12,.2,.08,12),mat(col));hat.position.y=.13;head.add(hat);const cr=new T.Mesh(new T.CylinderGeometry(.1,.12,.12,12),mat(col));cr.position.y=.2;head.add(cr);const fe=new T.Mesh(new T.ConeGeometry(.025,.3,5),mat('#f0e2b0'));fe.position.set(.08,.28,-.04);fe.rotation.z=-.6;head.add(fe)}
  else if(k==='sorcerer'){const hood=new T.Mesh(new T.SphereGeometry(.17,12,8,0,Math.PI*2,0,Math.PI*.62),om);hood.position.y=.01;hood.rotation.x=-.25;head.add(hood)}
  else if(k==='artificer'){const gg=new T.Mesh(new T.TorusGeometry(.15,.025,6,16),mat('#5a4a30',{m:.4}));gg.rotation.x=Math.PI/2;gg.position.y=.07;head.add(gg);[-1,1].forEach(sd=>{const l=new T.Mesh(new T.CylinderGeometry(.04,.04,.04,10),mat('#9fd8ff',{e:'#2a6a8a',ei:.6,m:.3}));l.rotation.x=Math.PI/2;l.position.set(sd*.06,.08,.14);head.add(l)})}
  else if(r!=='dwarf'&&r!=='dragonborn'&&!(r==='human'&&k==='monk')){const hair=new T.Mesh(new T.SphereGeometry(.155,12,8,0,Math.PI*2,0,Math.PI*.45),mat(r==='elf'?'#e8d48a':r==='tiefling'?'#2a1e2a':'#4a3020'));head.add(hair)}
  if(r==='human'&&k==='monk'){const hair=new T.Mesh(new T.SphereGeometry(.152,12,8,0,Math.PI*2,0,Math.PI*.35),mat('#2a1e14'));head.add(hair)}
  body.add(head);
  // what they hold
  const w=weaponOf(c),hand=arms[1],wm=mat('#c9ced6',{m:.7,r:.3}),wood=mat('#6b4424');let it=null;
  const at=(o,y=-.42)=>{o.position.y=y;hand.add(o);it=o};
  if(w==='axe'){const g2=new T.Group();const h=new T.Mesh(new T.CylinderGeometry(.02,.02,.85,6),wood);g2.add(h);const bl=new T.Mesh(new T.CylinderGeometry(.16,.16,.03,12,1,false,0,Math.PI),wm);bl.rotation.set(Math.PI/2,0,Math.PI/2);bl.position.set(.02,.33,0);g2.add(bl);g2.rotation.x=1.15;at(g2)}
  else if(w==='hammer'){const g2=new T.Group();g2.add(new T.Mesh(new T.CylinderGeometry(.02,.02,.7,6),wood));const hd=new T.Mesh(new T.BoxGeometry(.24,.12,.12),wm);hd.position.y=.32;g2.add(hd);g2.rotation.x=1.15;at(g2)}
  else if(w==='sword'){const g2=new T.Group();const bl=new T.Mesh(new T.BoxGeometry(.05,.62,.015),wm);bl.position.y=.36;g2.add(bl);const gd=new T.Mesh(new T.BoxGeometry(.18,.03,.04),mat('#c8a04a',{m:.6}));gd.position.y=.05;g2.add(gd);g2.rotation.x=1.15;at(g2)}
  else if(w==='dagger'||w==='whip'){const bl=new T.Mesh(new T.BoxGeometry(.035,.24,.012),wm);bl.position.y=.12;const g2=new T.Group();g2.add(bl);g2.rotation.x=1.15;at(g2)}
  else if(w==='staff'){const s=new T.Mesh(new T.CylinderGeometry(.02,.025,1.25,6),wood);s.rotation.x=.95;s.position.z=.0;at(s,-.42)}
  else if(w==='orb'){const o=new T.Mesh(new T.SphereGeometry(.08,12,10),mat('#9b7bff',{e:'#6a3cff',ei:1.8,flat:false}));at(o,-.5)}
  else if(w==='wrench'){const g2=new T.Group();g2.add(new T.Mesh(new T.CylinderGeometry(.025,.025,.38,6),mat('#8a7a5a',{m:.6})));const tub=new T.Mesh(new T.CylinderGeometry(.05,.07,.3,8),mat('#5a4a30',{m:.5}));tub.rotation.z=Math.PI/2;tub.position.y=.2;g2.add(tub);g2.rotation.x=1.15;at(g2)}
  if(w==='lute'||k==='bard'){const lute=new T.Group();const bdy=new T.Mesh(new T.SphereGeometry(.13,10,8),mat('#a8743c'));bdy.scale.set(1,1.2,.45);lute.add(bdy);const nk=new T.Mesh(new T.BoxGeometry(.04,.32,.03),mat('#5a3a1f'));nk.position.y=.26;lute.add(nk);lute.position.set(0,.72,-.2);lute.rotation.z=.5;body.add(lute)}
  if(/off:[^|]*shield/.test(heldNames(c))){const sh=new T.Mesh(new T.CylinderGeometry(.2,.2,.04,14),mat(col,{m:.3,r:.5}));sh.rotation.z=Math.PI/2;sh.position.set(-.1,-.25,.05);arms[0].add(sh);arms[0].rotation.x=-.9}
  if(k==='artificer'){const pk=new T.Mesh(new T.BoxGeometry(.26,.3,.14),mat('#5a4a30'));pk.position.set(0,.74,-.2);body.add(pk)}
  body.scale.setScalar(sc);g.add(body);
  // base in the player's colour
  const base=new T.Mesh(new T.CylinderGeometry(.42,.45,.08,28),mat(col,{flat:false,r:.6}));base.position.y=.04;g.add(base);
  const rim=new T.Mesh(new T.TorusGeometry(.44,.025,6,32),mat('#d8c48a',{m:.6,r:.4,flat:false}));rim.rotation.x=Math.PI/2;rim.position.y=.08;g.add(rim);
  shadowAll(g,true,false);g.userData={body,rim,base,arms};return g}
function monster(f){const g=new T.Group(),big=f.size==='L'?2:1,col=f.col||'#7a4a3a',fur=mat(f.kind==='beast'?'#6b6258':col),dk=mat('#2a241e');
  const body=new T.Group();
  if(f.kind==='beast'){const tor=new T.Mesh(new T.CapsuleGeometry(.17,.42,4,8),fur);tor.rotation.x=Math.PI/2;tor.position.y=.42;body.add(tor);
    const hd=new T.Group();hd.position.set(0,.55,.38);const sk=new T.Mesh(new T.SphereGeometry(.15,10,8),fur);hd.add(sk);const sn=new T.Mesh(new T.ConeGeometry(.08,.2,8),fur);sn.rotation.x=Math.PI/2;sn.position.z=.17;hd.add(sn);
    [-1,1].forEach(sd=>{const e=new T.Mesh(new T.ConeGeometry(.05,.12,4),fur);e.position.set(sd*.08,.13,-.02);hd.add(e);const ey=new T.Mesh(new T.SphereGeometry(.022,6,4),mat('#ffd24a',{e:'#a07010',ei:1.2}));ey.position.set(sd*.06,.04,.12);hd.add(ey)});body.add(hd);
    [[-1,1],[1,1],[-1,-1],[1,-1]].forEach(([sx,sz])=>{const l=new T.Mesh(new T.CylinderGeometry(.04,.035,.3,6),fur);l.position.set(sx*.1,.15,sz*.2);body.add(l)});
    const tl=new T.Mesh(new T.ConeGeometry(.05,.35,6),fur);tl.rotation.x=-2.2;tl.position.set(0,.5,-.4);body.add(tl)}
  else if(f.kind==='brute'){const tor=new T.Mesh(new T.SphereGeometry(.32,12,10),mat(col));tor.scale.set(1.1,1.2,.9);tor.position.y=.62;body.add(tor);const hd=new T.Mesh(new T.SphereGeometry(.17,10,8),mat(col));hd.position.set(0,1.0,.12);body.add(hd);
    const bk=new T.Mesh(new T.ConeGeometry(.06,.14,6),mat('#e8d48a'));bk.rotation.x=Math.PI/2;bk.position.set(0,.98,.3);body.add(bk);[-1,1].forEach(sd=>{const ey=new T.Mesh(new T.SphereGeometry(.03,6,4),mat('#ff5a3a',{e:'#a02010'}));ey.position.set(sd*.07,1.04,.27);body.add(ey);const a=new T.Mesh(new T.CylinderGeometry(.08,.06,.5,7),mat(col));a.position.set(sd*.36,.6,.08);a.rotation.z=sd*.3;body.add(a);const l=new T.Mesh(new T.CylinderGeometry(.09,.08,.32,7),dk);l.position.set(sd*.14,.16,0);body.add(l)})}
  else{const om=mat(col);[-1,1].forEach(sd=>{const l=new T.Mesh(new T.CylinderGeometry(.07,.075,.42,8),dk);l.position.set(sd*.09,.29,0);body.add(l)});const tor=new T.Mesh(new T.CylinderGeometry(.2,.17,.44,10),om);tor.position.y=.7;body.add(tor);
    const hd=new T.Mesh(new T.SphereGeometry(.15,12,10),mat('#d9a882'));hd.position.y=1.08;body.add(hd);const hood=new T.Mesh(new T.SphereGeometry(.17,12,8,0,Math.PI*2,0,Math.PI*.6),om);hood.position.y=1.09;hood.rotation.x=-.3;body.add(hood);
    const mask=new T.Mesh(new T.BoxGeometry(.24,.08,.05),dk);mask.position.set(0,1.04,.13);body.add(mask);const a=new T.Mesh(new T.CylinderGeometry(.05,.045,.38,7),om);a.position.set(.25,.72,.12);a.rotation.x=-.8;body.add(a);
    const bl=new T.Mesh(new T.BoxGeometry(.045,.5,.015),mat('#c9ced6',{m:.7,r:.3}));bl.position.set(.26,.72,.5);bl.rotation.x=Math.PI/2.3;body.add(bl)}
  body.scale.setScalar(big===2?1.75:1);g.add(body);
  const base=new T.Mesh(new T.CylinderGeometry(.42*big+(big-1)*.08,.45*big+(big-1)*.08,.08,28),mat('#3a1f1f',{flat:false}));base.position.y=.04;g.add(base);
  const rim=new T.Mesh(new T.TorusGeometry(.44*big+(big-1)*.08,.025,6,32),mat('#b8423a',{flat:false,m:.4,r:.4}));rim.rotation.x=Math.PI/2;rim.position.y=.08;g.add(rim);
  shadowAll(g,true,false);g.userData={body,rim,base,big};return g}

/* ---------------- geometry rules ---------------- */
const key=(x,z)=>x+','+z;
const dist=(a,b)=>Math.max(Math.abs(a.x-b.x),Math.abs(a.z-b.z))*SQ;
function occupied(exceptId){const o={};const add=(id,p,big,foe)=>{for(let i=0;i<big;i++)for(let j=0;j<big;j++)o[key(p.x+i,p.z+j)]={id,foe}};
  Object.entries(B.pcs||{}).forEach(([id,p])=>{if(id!==exceptId)add(id,p,1,false)});Object.entries(allFoes()).forEach(([id,f])=>{if(id!==exceptId)add(id,f,f.size==='L'?2:1,true)});return o}
function canStand(x,z,big){for(let i=0;i<big;i++)for(let j=0;j<big;j++){const t=MAP.cell(x+i,z+j);if(!t||TER[t].block)return false}return true}
function cellCost(x,z,big){let c=5;for(let i=0;i<big;i++)for(let j=0;j<big;j++){const t=MAP.cell(x+i,z+j);if(!t||TER[t].block)return Infinity;c=Math.max(c,TER[t].cost||5)}return c}
function reachFrom(id,start,speed,big,isFoe){const occ=occupied(id),best={},len={},prev={},q=[[0,start.x,start.z,0]];best[key(start.x,start.z)]=0;len[key(start.x,start.z)]=0;
  while(q.length){q.sort((a,b)=>a[0]-b[0]||a[3]-b[3]);const [d,x,z,L]=q.shift();if(d>best[key(x,z)]||(d===best[key(x,z)]&&L>len[key(x,z)]+1e-9))continue;
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){if(!dx&&!dz)continue;const nx=x+dx,nz=z+dz;if(!canStand(nx,nz,big))continue;
      if(dx&&dz&&(!canStand(x+dx,z,big)||!canStand(x,z+dz,big)))continue;
      const o=occ[key(nx,nz)];if(o&&o.foe!==isFoe)continue;          // you can pass allies, not enemies
      const nd=d+cellCost(nx,nz,big);if(nd>speed)continue;const k=key(nx,nz);
      // straight steps measure 1, diagonals 1.41: on a tie in feet the straighter route wins, so paths run in lines
      const nl=L+(dx&&dz?Math.SQRT2:1)+.001*Math.hypot(nx-start.x,nz-start.z);
      if(best[k]===undefined||nd<best[k]||(nd===best[k]&&nl<len[k]-1e-9)){best[k]=nd;len[k]=nl;prev[k]=key(x,z);q.push([nd,nx,nz,nl])}}}
  Object.keys(best).forEach(k=>{if(occ[k])delete best[k]});
  return {best,prev,speed}}
// flying: every square costs 5 ft whatever is below; only walls stop you
function reachFly(id,start,speed,big,isFoe){const occ=occupied(id),best={},prev={},len={},q=[[0,start.x,start.z,0]];best[key(start.x,start.z)]=0;len[key(start.x,start.z)]=0;
  const passable=(x,z)=>{for(let i=0;i<big;i++)for(let j=0;j<big;j++){const t=MAP.cell(x+i,z+j);if(!t||t==='wall')return false}return true};
  while(q.length){q.sort((a,b)=>a[0]-b[0]||a[3]-b[3]);const [d,x,z,L]=q.shift();if(d>best[key(x,z)])continue;
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){if(!dx&&!dz)continue;const nx=x+dx,nz=z+dz;if(!passable(nx,nz))continue;if(dx&&dz&&(!passable(x+dx,z)||!passable(x,z+dz)))continue;
      const nd=d+5;if(nd>speed)continue;const k=key(nx,nz),nl=L+(dx&&dz?Math.SQRT2:1)+.001*Math.hypot(nx-start.x,nz-start.z);if(best[k]===undefined||nd<best[k]||(nd===best[k]&&nl<len[k]-1e-9)){best[k]=nd;len[k]=nl;prev[k]=key(x,z);q.push([nd,nx,nz,nl])}}}
  Object.keys(best).forEach(k=>{if(occ[k])delete best[k]});return {best,prev,speed,fly:true}}
// jumping: a straight leap from where you stand, over anything low (bushes, water, boulders, creatures), never through trees or walls
function reachJump(id,start,speed,big,far){const occ=occupied(id),best={},prev={};best[key(start.x,start.z)]=0;const lim=Math.min(far,speed);
  for(let z=start.z-12;z<=start.z+12;z++)for(let x=start.x-12;x<=start.x+12;x++){const ft=dist(start,{x,z});if(!ft||ft>lim||!canStand(x,z,big)||occ[key(x,z)])continue;
    const n=Math.max(Math.abs(x-start.x),Math.abs(z-start.z));let ok=true;for(let i=1;i<n&&ok;i++){const cx=Math.round(start.x+(x-start.x)*i/n),cz=Math.round(start.z+(z-start.z)*i/n),t=MAP.cell(cx,cz);if(t==='tree'||t==='wall')ok=false}
    if(ok){best[key(x,z)]=ft;prev[key(x,z)]=key(start.x,start.z)}}
  return {best,prev,speed,jump:true}}
function pathTo(r,x,z,start){const out=[];let k=key(x,z);if(r.best[k]===undefined)return null;while(k){const [a,b]=k.split(',').map(Number);out.unshift({x:a,z:b});if(k===key(start.x,start.z))break;k=r.prev[k]}return out}
function circleState(overrideId,overridePos){const party=(H().party()||[]),wear=party.filter(c=>((H().items?H().items(c):c.entries)||[]).some(e=>/gauntlet band/i.test(e.name||'')&&e.active!==false));
  const pos=id=>id===overrideId&&overridePos?overridePos:(B.pcs||{})[id];const placed=wear.filter(c=>pos(c.id));
  const far=[];for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++){const d=dist(pos(placed[i].id),pos(placed[j].id));if(d>60)far.push([placed[i],placed[j],d])}
  const missing=wear.filter(c=>!pos(c.id));return {wear,placed,far,missing,on:wear.length>=7&&!missing.length&&!far.length,pos}}

/* ---------------- state from the server ---------------- */
const allFoes=()=>Object.assign({},B.foes||{},isDM()&&!tv?Object.fromEntries(Object.entries(HID.foes||{}).map(([k,v])=>[k,{...v,hidden:true}])):{});
const isDM=()=>H().me()==='dm'&&!!H().pin();
const myId=()=>{const m=H().me();return m&&m!=='dm'&&m!=='pin'?m:null};
const canMove=id=>isDM()||id===myId();
async function poll(force){if(!visible||busy)return;try{const r=await H().api(`/rest/v1/docs?id=eq.${encodeURIComponent(BID())}&select=data`);const d=r&&r[0]&&r[0].data;if(!d){err='The table isn’t set up yet: run fix-23 in Supabase.';panel();return}
    if(force||d.rev!==lastRev){lastRev=d.rev;B=d;if(isDM())await pullHidden();syncMinis();panel()}}catch(e){}}
async function pullHidden(){try{const g=await H().rpc('dm_get',{pin:H().pin()});HID=(g&&g.docs&&g.docs[BID()+'-dm'])||{foes:{}}}catch(e){}}
async function send(fn,args,ok){busy=true;try{const r=await H().rpc(fn,args);if(typeof r==='string'&&r!=='ok')throw new Error(r);busy=false;await poll(true);if(ok)H().toast(ok)}catch(e){busy=false;H().toast(e.message||String(e),true);await poll(true)}}
const pMove=(id,p)=>isDM()?send('dm_board',{pin:H().pin(),bid:BID(),op:(B.pcs||{})[id]||(H().party()||[]).some(c=>c.id===id)?'pc_move':'foe_move',a:{id,...p}}):send('p_board',{bid:BID(),actor:myId(),op:'move',a:p});
const dm=(op,a,ok)=>send('dm_board',{pin:H().pin(),bid:BID(),op,a:a||{}},ok);

/* ---------------- syncing minis with the data ---------------- */
function syncMinis(){if(!ready)return;const want={};const party=H().party()||[];
  party.forEach(c=>{const p=(B.pcs||{})[c.id];if(p)want[c.id]={kind:'pc',p,c}});
  Object.entries(allFoes()).forEach(([id,f])=>want[id]={kind:'foe',p:f,f});
  Object.keys(minis).forEach(id=>{if(!want[id]){root.remove(minis[id].g);delete minis[id];if(sel===id)deselect()}});
  Object.entries(want).forEach(([id,w])=>{let m=minis[id];const sig=w.kind==='foe'?[w.f.kind,w.f.size,w.f.col,w.f.name,!!w.f.hidden,hpWord(w.f)].join('|'):'pc';
    if(m&&m.sig!==sig){root.remove(m.g);delete minis[id];m=null}
    if(!m){const g=w.kind==='pc'?figure(w.c):monster(w.f);const big=w.kind==='foe'&&w.f.size==='L'?2:1;g.position.set(w.p.x+big/2,0,w.p.z+big/2);g.rotation.y=w.p.face||0;
      const lab=w.kind==='pc'?labelSprite(H().first?H().first(w.c.name):w.c.name,(H().crestCol&&H().crestCol(w.c.id))||'#fff',null,{tag:true}):labelSprite(w.f.name+(w.f.hidden?' (hidden)':''),'#b8423a',hpWord(w.f)?{t:hpWord(w.f),c:w.f.hp<=0?'#ff8a7a':'#ffd774'}:null,{tag:true});
      lab.position.set(0,.1,.62*big);g.add(lab);g.userData.lab=lab;
      if(w.f&&w.f.hidden)g.traverse(o=>{if(o.isMesh){o.material=o.material.clone();o.material.transparent=true;o.material.opacity=.45}});
      g.userData.id=id;g.userData.kind=w.kind;g.userData.big=big;root.add(g);m=minis[id]={g,sig,big,p:{...w.p}}}
    else if(m.p.x!==w.p.x||m.p.z!==w.p.z||!!m.p.fly!==!!w.p.fly){animateTo(m,[{x:m.p.x,z:m.p.z},{x:w.p.x,z:w.p.z}],w.p.face,{fly:!!w.p.fly});m.p={...w.p}}
    if(!anims.some(a=>a.m===m)){m.g.position.y=w.p.fly?1.1:0;setShadow(m)}});
  drawCircle();dirty=true}
function setShadow(m){let sh=m.g.userData.shadow;const fly=!!(m.p&&m.p.fly);if(fly&&!sh){sh=new T.Mesh(new T.CircleGeometry(.4*(m.big||1),24),new T.MeshBasicMaterial({color:'#000',transparent:true,opacity:.28,depthWrite:false}));sh.rotation.x=-Math.PI/2;root.add(sh);m.g.userData.shadow=sh}
  if(sh){sh.visible=fly;sh.position.set(m.g.position.x,.04,m.g.position.z)}}
const hpWord=f=>{if(!f||f.max==null)return '';if(isDM()&&!tv)return `${f.hp} / ${f.max} HP · AC ${f.ac}`;return f.hp<=0?'Down':f.hp<=f.max/2?'Bloodied':''};
function animateTo(m,path,face,o={}){const big=m.big||1;const pts=path.map(p=>new T.Vector3(p.x+big/2,0,p.z+big/2));const far=pts.length>1?pts[0].distanceTo(pts[pts.length-1]):0;anims.push({m,pts,t:0,dur:o.jump?Math.max(.5,far*.09):Math.max(.35,(pts.length-1)*.16),face,jump:!!o.jump,far,fly:o.fly!=null?o.fly:!!(m.p&&m.p.fly),from:m.g.position.y});dirty=true}

/* ---------------- overlays ---------------- */
function clearObj(o){if(o){root.remove(o);o.traverse&&o.traverse(x=>{x.geometry&&x.geometry.dispose()})}return null}
function showReach(){overlay=clearObj(overlay);pathObj=clearObj(pathObj);if(!reach||!sel)return;const g=new T.Group();
  const tile=(x,z,c,o)=>{const m=new T.Mesh(new T.PlaneGeometry(.94,.94),new T.MeshBasicMaterial({color:c,transparent:true,opacity:o,depthWrite:false}));m.rotation.x=-Math.PI/2;m.position.set(x+.5,.05,z+.5);g.add(m)};
  Object.entries(reach.best).forEach(([k,d])=>{const [x,z]=k.split(',').map(Number);const t=MAP.cell(x,z);tile(x,z,TER[t]&&TER[t].cost>5?'#f0b43a':'#4aa3ff',d===0?0:.28)});
  const p=posOf(sel);if(p){const ring=new T.Mesh(new T.RingGeometry(.48*(minis[sel].big||1),.6*(minis[sel].big||1),40),new T.MeshBasicMaterial({color:'#ffe08a',transparent:true,opacity:.95,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.set(p.x+(minis[sel].big||1)/2,.06,p.z+(minis[sel].big||1)/2);ring.name='selring';g.add(ring)}
  overlay=g;root.add(g);dirty=true}
function showPath(cell){pathObj=clearObj(pathObj);if(!reach||!sel||!cell)return null;const st=posOf(sel),big=minis[sel].big||1;const pts=pathTo(reach,cell.x,cell.z,st);if(!pts||pts.length<2)return null;
  const g=new T.Group();const line=new T.BufferGeometry().setFromPoints(pts.map(p=>new T.Vector3(p.x+big/2,.12,p.z+big/2)));g.add(new T.Line(line,new T.LineBasicMaterial({color:'#ffe08a',linewidth:2})));
  pts.slice(1).forEach(p=>{const d=new T.Mesh(new T.CircleGeometry(.08,12),new T.MeshBasicMaterial({color:'#ffe08a'}));d.rotation.x=-Math.PI/2;d.position.set(p.x+big/2,.13,p.z+big/2);g.add(d)});
  const ft=reach.best[key(cell.x,cell.z)];const lab=labelSprite(`${ft} ft`,'#ffe08a');lab.position.set(cell.x+big/2,1.1,cell.z+big/2);lab.scale.multiplyScalar(.8);g.add(lab);
  pathObj=g;root.add(g);dirty=true;return {pts,ft}}
function drawCircle(){circleObj=clearObj(circleObj);const st=circleState();if(!st.placed.length)return;const g=new T.Group();
  const focus=sel&&(B.pcs||{})[sel]?sel:null;
  if(focus){const p=(B.pcs||{})[focus];const r=new T.Mesh(new T.RingGeometry(12.45,12.55,96),new T.MeshBasicMaterial({color:'#e8c25a',transparent:true,opacity:.55,depthWrite:false}));r.rotation.x=-Math.PI/2;r.position.set(p.x+.5,.03,p.z+.5);g.add(r)}
  const seg=(a,b,ok)=>{const pts=[new T.Vector3(a.x+.5,.35,a.z+.5),new T.Vector3(b.x+.5,.35,b.z+.5)];const ge=new T.BufferGeometry().setFromPoints(pts);const l=new T.Line(ge,ok?new T.LineBasicMaterial({color:'#f3cf6a',transparent:true,opacity:.7}):new T.LineDashedMaterial({color:'#ff6a5a',dashSize:.4,gapSize:.25}));if(!ok)l.computeLineDistances();g.add(l)};
  if(focus){st.placed.forEach(c=>{if(c.id!==focus)seg((B.pcs||{})[focus],(B.pcs||{})[c.id],dist((B.pcs||{})[focus],(B.pcs||{})[c.id])<=60)})}
  else st.far.forEach(([a,b])=>seg((B.pcs||{})[a.id],(B.pcs||{})[b.id],false));
  Object.entries(minis).forEach(([id,m])=>{if(m.g.userData.kind!=='pc'||!m.g.userData.rim)return;const inC=st.wear.some(c=>c.id===id);m.g.userData.rim.material.emissive=new T.Color(st.on&&inC?'#8a6a10':'#000')});
  circleObj=g;root.add(g);dirty=true}
function showMeasure(a,b){measObj=clearObj(measObj);if(!a||!b)return;const g=new T.Group();const pts=[new T.Vector3(a.x+.5,.3,a.z+.5),new T.Vector3(b.x+.5,.3,b.z+.5)];
  const l=new T.Line(new T.BufferGeometry().setFromPoints(pts),new T.LineDashedMaterial({color:'#fff',dashSize:.3,gapSize:.15}));l.computeLineDistances();g.add(l);
  [a,b].forEach(p=>{const d=new T.Mesh(new T.RingGeometry(.2,.3,20),new T.MeshBasicMaterial({color:'#fff',depthWrite:false}));d.rotation.x=-Math.PI/2;d.position.set(p.x+.5,.06,p.z+.5);g.add(d)});
  const lab=labelSprite(`${dist(a,b)} ft`,'#ffffff');lab.position.set((a.x+b.x)/2+.5,1,(a.z+b.z)/2+.5);g.add(lab);measObj=g;root.add(g);dirty=true}

/* ---------------- name tags ---------------- */
function placeTags(){if(!cam||!el)return;const Wpx=el.clientWidth,Hpx=el.clientHeight;if(!Wpx||!Hpx)return;const P11=cam.projectionMatrix.elements[5],asp=Wpx/Hpx;
  const zoomK=Math.max(.55,Math.min(1,24/cam3.dist)),hideAll=cam3.dist>44;const placed=[];
  const list=Object.values(minis).map(m=>({m,lab:m.g.userData.lab,d:m.g.position.distanceTo(cam.position)})).filter(o=>o.lab).sort((a,b)=>a.d-b.d);
  const cp=new T.Vector3(),v=new T.Vector3();
  for(const {m,lab} of list){lab.visible=!hideAll;if(hideAll)continue;const big=m.big||1,r=.62*big;
    lab.scale.set(lab.userData.k*zoomK,lab.userData.k*zoomK*lab.material.map.image.height/512,1);
    const hw=lab.scale.x*lab.userData.wf*P11/asp*Wpx/4+4,hh=lab.scale.y*.6*P11*Hpx/4+3;
    // toward the camera, then the sides, then behind
    cp.copy(cam.position).sub(m.g.position);const a0=Math.atan2(cp.x,cp.z)-m.g.rotation.y;let best=null;
    for(const da of [0,.9,-.9,1.6,-1.6,2.4,-2.4,Math.PI]){const a=a0+da,x=Math.sin(a)*r,z=Math.cos(a)*r;lab.position.set(x,.1,z);lab.updateMatrixWorld();v.setFromMatrixPosition(lab.matrixWorld).project(cam);
      const sx=(v.x+1)/2*Wpx,sy=(1-v.y)/2*Hpx,box=[sx-hw,sy-hh,sx+hw,sy+hh];const hit=placed.some(b=>box[0]<b[2]&&box[2]>b[0]&&box[1]<b[3]&&box[3]>b[1]);
      if(!best)best={x,z,box};if(!hit){best={x,z,box};break}}
    lab.position.set(best.x,.1,best.z);placed.push(best.box);if(m.g.userData.shadow)m.g.userData.shadow.position.set(m.g.position.x,.04,m.g.position.z)}}

/* ---------------- camera ---------------- */
function placeCam(){const r=cam3.dist,p=cam3.pitch,y=cam3.yaw;cam.position.set(cam3.tx+r*Math.cos(p)*Math.sin(y),r*Math.sin(p),cam3.tz+r*Math.cos(p)*Math.cos(y));cam.lookAt(cam3.tx,0,cam3.tz);dirty=true}
function resize(){if(!ren||!el)return;const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;ren.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();dirty=true}
const ray=()=>new T.Raycaster();
function ndc(ev){const r=cv.getBoundingClientRect();return new T.Vector2(((ev.clientX-r.left)/r.width)*2-1,-((ev.clientY-r.top)/r.height)*2+1)}
function cellAt(ev){const rc=ray();rc.setFromCamera(ndc(ev),cam);const pl=new T.Plane(new T.Vector3(0,1,0),0),v=new T.Vector3();if(!rc.ray.intersectPlane(pl,v))return null;const x=Math.floor(v.x),z=Math.floor(v.z);return x>=0&&x<W&&z>=0&&z<D?{x,z}:null}
function miniAt(ev){const rc=ray();rc.setFromCamera(ndc(ev),cam);const hits=rc.intersectObjects(Object.values(minis).map(m=>m.g),true);for(const h of hits){let o=h.object;while(o&&!o.userData.id)o=o.parent;if(o&&!o.isSprite)return o.userData.id}return null}
const posOf=id=>(B.pcs||{})[id]||allFoes()[id];

/* ---------------- input ---------------- */
let drag=null,hold=null,lift=null;
function onDown(ev){if(lift&&ev.button===2){cancelLift();return}if(ev.button===2||ev.shiftKey||ev.button===1){drag={pan:true,x:ev.clientX,y:ev.clientY,moved:0};}else drag={pan:false,x:ev.clientX,y:ev.clientY,moved:0};cv.setPointerCapture(ev.pointerId);
  clearTimeout(hold);if(!drag.pan&&mode==='move'){const id=miniAt(ev);if(id&&canMove(id))hold=setTimeout(()=>{if(drag&&drag.moved<=6)pickUp(id,ev)},420)}}
function pickUp(id,ev){const m=minis[id];if(!m)return;deselect();lift={id,m,ok:null,cell:null};drag=null;m.g.position.y=.55;m.g.scale.setScalar(1.08);cv.style.cursor='grabbing';
  const big=m.big||1;const ring=new T.Mesh(new T.PlaneGeometry(.96*big,.96*big),new T.MeshBasicMaterial({color:'#4aa3ff',transparent:true,opacity:.45,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.05;lift.mark=ring;root.add(ring);
  if(tipEl){tipEl.innerHTML='<b>Picked up</b><span>Let go on any open square. Outside combat this doesn’t use any movement. Right-click to put it back.</span>';tipEl.hidden=false}moveLift(ev);dirty=true}
function moveLift(ev){const c=cellAt(ev);if(!c||!lift)return;const big=lift.m.big||1,occ=occupied(lift.id);let ok=canStand(c.x,c.z,big);for(let i=0;i<big&&ok;i++)for(let j=0;j<big;j++)if(occ[key(c.x+i,c.z+j)])ok=false;
  lift.cell=c;lift.ok=ok;lift.m.g.position.set(c.x+big/2,.55,c.z+big/2);lift.mark.position.set(c.x+big/2,.05,c.z+big/2);lift.mark.material.color.set(ok?'#4aa3ff':'#e0463c');dirty=true}
function dropLift(){const L=lift;lift=null;cv.style.cursor='';if(tipEl)tipEl.hidden=true;if(!L)return;root.remove(L.mark);L.m.g.scale.setScalar(1);const big=L.m.big||1;L.m.p={...L.m.p,fly:false};
  if(!L.ok||!L.cell){L.m.g.position.set(L.m.p.x+big/2,0,L.m.p.z+big/2);H().toast('Can’t set it down there.',true);dirty=true;return}
  L.m.g.position.y=0;const p={x:L.cell.x,z:L.cell.z,face:L.m.g.rotation.y};L.m.p={...L.m.p,...p};
  const local=(B.pcs||{})[L.id]?B.pcs:(B.foes||{})[L.id]?B.foes:HID.foes;if(local&&local[L.id])local[L.id]={...local[L.id],...p};drawCircle();dirty=true;pMove(L.id,p)}
function onMove(ev){if(lift){moveLift(ev);return}if(drag){const dx=ev.clientX-drag.x,dy=ev.clientY-drag.y;drag.moved+=Math.abs(dx)+Math.abs(dy);drag.x=ev.clientX;drag.y=ev.clientY;if(drag.moved>6){
      if(drag.pan){const s=cam3.dist/600;cam3.tx-=(dx*Math.cos(cam3.yaw)+dy*Math.sin(cam3.yaw))*s;cam3.tz-=(-dx*Math.sin(cam3.yaw)+dy*Math.cos(cam3.yaw))*s;cam3.tx=Math.max(0,Math.min(W,cam3.tx));cam3.tz=Math.max(0,Math.min(D,cam3.tz))}
      else{cam3.yaw-=dx*.006;cam3.pitch=Math.max(.35,Math.min(1.45,cam3.pitch+dy*.005))}placeCam()}return}
  const c=cellAt(ev);if(!c||(hov&&hov.x===c.x&&hov.z===c.z)){posTip(ev);return}hov=c;
  if(mode==='measure'&&meas&&meas.a&&!meas.b)showMeasure(meas.a,c);
  if(mode==='move'&&reach){const r=showPath(c);preview(r?c:null)}
  hoverInfo(c,ev)}
function onUp(ev){clearTimeout(hold);if(lift){if(ev.button!==2)dropLift();return}const d=drag;drag=null;if(!d||d.moved>6)return;
  if(ev.button===2){if(mode==='measure'){meas=null;measObj=clearObj(measObj)}else deselect();return}click(ev)}
function cancelLift(){const L=lift;lift=null;cv.style.cursor='';if(tipEl)tipEl.hidden=true;if(!L)return;root.remove(L.mark);L.m.g.scale.setScalar(1);const big=L.m.big||1;L.m.g.position.set(L.m.p.x+big/2,L.m.p.fly?1.1:0,L.m.p.z+big/2);dirty=true}
function onWheel(ev){ev.preventDefault();const k=ev.deltaY>0?1.1:.9,nd=Math.max(7,Math.min(48,cam3.dist*k));
  const rc=ray();rc.setFromCamera(ndc(ev),cam);const v=new T.Vector3();if(rc.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),v)){const f=1-nd/cam3.dist;cam3.tx=Math.max(0,Math.min(W,cam3.tx+(v.x-cam3.tx)*f));cam3.tz=Math.max(0,Math.min(D,cam3.tz+(v.z-cam3.tz)*f))}
  cam3.dist=nd;placeCam()}
let touch={};
function click(ev){const c=cellAt(ev),id=miniAt(ev);
  if(mode==='measure'){if(!c)return;if(!meas||meas.b)meas={a:c};else{meas.b=c;showMeasure(meas.a,meas.b)}return}
  if(id&&id!==sel&&(canMove(id)||!sel)){select(id);return}
  if(sel&&c&&reach){const k=key(c.x,c.z);if(reach.best[k]!==undefined&&reach.best[k]>0){const pts=pathTo(reach,c.x,c.z,posOf(sel));const last=pts[pts.length-2]||pts[0],face=Math.atan2(c.x-last.x,c.z-last.z);
      const m=minis[sel],fly=!!reach.fly;animateTo(m,reach.jump?[pts[0],pts[pts.length-1]]:pts,face,{jump:!!reach.jump,fly});m.p={...m.p,x:c.x,z:c.z,fly};
      const local=(B.pcs||{})[sel]?B.pcs:(B.foes||{})[sel]?B.foes:HID.foes;if(local&&local[sel])local[sel]={...local[sel],x:c.x,z:c.z,face,fly};
      const id2=sel;deselect();pMove(id2,{x:c.x,z:c.z,face,fly});return}
    if(c&&reach.best[key(c.x,c.z)]===undefined){const t=MAP.cell(c.x,c.z);H().toast(TER[t]&&TER[t].block?`${TER[t].n}: you can’t stand there.`:'Too far for one move.',true)}}
  if(id&&!canMove(id)){select(id,true);return}
  if(!id)deselect()}
function select(id,look){if(id!==sel){mmode=((B.pcs||{})[id]||allFoes()[id]||{}).fly?'fly':'walk';jx2=false}sel=id;const m=minis[id],p=posOf(id);reach=null;
  if(!look&&canMove(id)&&p){const isFoe=m.g.userData.kind==='foe',c=(H().party()||[]).find(x=>x.id===id);const spd=isFoe?(allFoes()[id].speed||30):speedOf(c||{});
    if(mmode==='fly'&&(isDM()||(c&&flyer(c))))reach=reachFly(id,p,spd,m.big||1,isFoe);
    else if(mmode==='jump'&&c)reach=reachJump(id,p,spd,m.big||1,jumpFt(c));
    else reach=reachFrom(id,p,spd,m.big||1,isFoe)}
  showReach();drawCircle();panel()}
function deselect(){sel=null;reach=null;overlay=clearObj(overlay);pathObj=clearObj(pathObj);drawCircle();panel()}
function preview(cell){const box=el&&el.querySelector('.tt-sel .tt-prev');if(!box)return;if(!cell||!sel||!(B.pcs||{})[sel]){box.innerHTML='';return}
  const now=circleState(),then=circleState(sel,cell);box.innerHTML=now.on&&!then.on?'<span class="tt-bad">This move breaks the Unbroken Circle.</span>':!now.on&&then.on?'<span class="tt-good">This move restores the Unbroken Circle.</span>':''}
function hoverInfo(c,ev){if(!tipEl)return;const t=MAP.cell(c.x,c.z),T2=TER[t];const id=Object.entries(occupied()).find(([k])=>k===key(c.x,c.z));
  tipEl.innerHTML=`<b>${T2.n}</b>${T2.tip?`<span>${T2.tip}</span>`:T2.cost>5?`<span>Difficult terrain, ${T2.cost} ft per square.</span>`:''}${reach&&reach.best[key(c.x,c.z)]!==undefined?`<span class="tt-ft">${reach.best[key(c.x,c.z)]} ft to get here</span>`:''}`;tipEl.hidden=false;posTip(ev)}
function posTip(){}

/* ---------------- the panels ---------------- */
const esc=s=>String(s??'').replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
const PRESET=[{name:'Wolf',kind:'beast',size:'M',hp:11,ac:13,speed:40,col:'#6b6258'},{name:'Dire wolf',kind:'beast',size:'L',hp:37,ac:14,speed:50,col:'#4e4840'},{name:'Bandit',kind:'humanoid',size:'M',hp:11,ac:12,speed:30,col:'#6a3a2a'},{name:'Bandit captain',kind:'humanoid',size:'M',hp:65,ac:15,speed:30,col:'#3a2a4a'},{name:'Owlbear',kind:'brute',size:'L',hp:59,ac:13,speed:40,col:'#7a5a3a'}];
function panel(){if(!el)return;const P=el.querySelector('.tt-ui');if(!P)return;const party=H().party()||[],me=myId(),st=circleState(),f=allFoes();
  const name=id=>{const c=party.find(x=>x.id===id);return c?(H().first?H().first(c.name):c.name):(f[id]||{}).name||id};
  const off=party.filter(c=>!(B.pcs||{})[c.id]);
  const circ=st.on?`<div class="tt-circ on"><b>Unbroken Circle</b><span>All seven bands within 60 ft: +1 AC, advantage on death saves, Shared Burden.</span></div>`
    :`<div class="tt-circ"><b>The Circle is broken</b><span>${st.missing.length?`Not on the table: ${esc(st.missing.map(c=>name(c.id)).join(', '))}.`:''} ${st.far.length?esc(st.far.slice(0,3).map(([a,b,d])=>`${name(a.id)} is ${d} ft from ${name(b.id)}`).join('; '))+(st.far.length>3?'…':'')+'.':''} Everyone within 60 ft of each other restores it.</span></div>`;
  let selBox='';if(sel){const p=posOf(sel),c=party.find(x=>x.id===sel),fo=f[sel];const t=p?MAP.cell(p.x,p.z):null;
    selBox=`<div class="tt-sel"><b>${esc(name(sel))}</b>${c?`<span>${esc(c.cls||'')}</span><span>Speed ${speedOf(c)} ft${reach?' · blue squares you can reach, yellow cost double':''}</span>`:''}${fo?`<span>${esc(hpWord(fo)||'')}</span>`:''}${t?`<span class="sub">Standing on: ${esc(TER[t].n)}</span>`:''}
      ${reach&&c?`<div class="tt-row tt-mm"><button class="btn sm${mmode==='walk'?' on':''}" data-tt="mm" data-v="walk">Walk</button><button class="btn sm${mmode==='jump'?' on':''}" data-tt="mm" data-v="jump" title="Long jump: up to your Strength score in feet with a 10 ft run-up, half that standing">Jump</button>${flyer(c)||isDM()?`<button class="btn sm${mmode==='fly'?' on':''}" data-tt="mm" data-v="fly">Fly</button>`:''}${mmode==='jump'&&classOf(c)==='monk'?`<button class="btn sm${jx2?' on':''}" data-tt="jx2" title="Step of the Wind doubles your jump distance">Step of the Wind ×2</button>`:''}</div>
        <span class="sub">${mmode==='jump'?`Long jump up to ${jumpFt(c)} ft with a 10 ft run-up (standing, half). Clears bushes, water, boulders and creatures, not trees or walls. Every foot jumped is a foot of movement.`:mmode==='fly'?'Flying: 5 ft a square over anything but walls. You stay in the air until you walk again.':''}</span>`:''}
      ${reach?'<span class="sub">Left-click a square to move. Right-click or Esc to cancel.</span>':''}<div class="tt-prev"></div>
      ${isDM()&&fo&&!tv?`<div class="tt-row">${fo.hidden?`<button class="btn sm primary" data-tt="reveal" data-id="${esc(sel)}">Reveal</button>`:`<button class="btn sm" data-tt="hide" data-id="${esc(sel)}">Hide</button>`}<button class="btn sm" data-tt="hp" data-d="-5" data-id="${esc(sel)}">−5 HP</button><button class="btn sm" data-tt="hp" data-d="-1" data-id="${esc(sel)}">−1</button><button class="btn sm" data-tt="hp" data-d="1" data-id="${esc(sel)}">+1</button><button class="btn sm" data-tt="del" data-id="${esc(sel)}">Remove</button></div>`:''}</div>`}
  P.innerHTML=`<div class="tt-top"><div class="tt-title"><b>${esc(MAP.name)}</b><span>${esc(MAP.sub)}</span></div>
    <div class="tt-tools"><button class="btn sm${mode==='measure'?' on':''}" data-tt="measure" title="Click two squares">Measure</button><button class="btn sm${gridOn?' on':''}" data-tt="grid">Grid</button><button class="btn sm" data-tt="top">Top view</button><button class="btn sm" data-tt="reset">Reset view</button>${me&&(B.pcs||{})[me]?'<button class="btn sm" data-tt="me">Find me</button>':''}<button class="btn sm${tv?' on':''}" data-tt="tv" title="Full screen with nothing hidden on show">TV view</button></div></div>
    ${err?`<div class="tt-err">${esc(err)}</div>`:''}
    <div class="tt-side">${circ}${me&&!(B.pcs||{})[me]?`<button class="btn primary" data-tt="placeme">Put ${esc(name(me))} on the table</button>`:''}
      ${off.length&&isDM()&&!tv?`<div class="tt-off"><span class="sub">Not on the table: ${esc(off.map(c=>name(c.id)).join(', '))}</span><button class="btn sm" data-tt="placeall">Place the party at the west road</button></div>`:''}
      ${selBox}
      ${isDM()&&!tv?`<details class="tt-dm"${dmOpen?' open':''}><summary>DM · monsters and the table</summary><div class="tt-row">${PRESET.map((p,i)=>`<button class="btn sm" data-tt="add" data-i="${i}">+ ${esc(p.name)}</button>`).join('')}</div>
        <span class="sub">New monsters start hidden in the clearing; drag them where you want, then reveal.</span>
        <ul class="tt-foes">${Object.entries(f).map(([id,x])=>`<li><button class="tt-fn" data-tt="pick" data-id="${esc(id)}">${esc(x.name)}</button><span class="sub">${x.hidden?'hidden':'on the table'} · ${x.hp}/${x.max}</span></li>`).join('')||'<li class="sub">No monsters yet.</li>'}</ul>
        <div class="tt-row">${Object.values(HID.foes||{}).length?'<button class="btn sm primary" data-tt="revealall">Reveal all</button>':''}<button class="btn sm" data-tt="roof">${B.roof===false?'Put the roof back':'Lift the shack roof'}</button><button class="btn sm" data-tt="clear">Clear the table</button></div></details>`:''}
    </div>
    <div class="tt-help sub">Drag to turn · right-drag or Shift-drag to slide · scroll to zoom${me||isDM()?' · click your mini to move · press and hold it to pick it up':''}</div>`;
  if(sel&&hov)preview(hov)}
function freeNear(sx,sz){const occ=occupied();for(let r=0;r<8;r++)for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){const x=sx+dx,z=sz+dz;if(canStand(x,z,1)&&!occ[key(x,z)])return {x,z}}return {x:sx,z:sz}}
function onUI(ev){const b=ev.target.closest('[data-tt]');if(!b)return;const a=b.dataset.tt,id=b.dataset.id;
  if(a==='measure'){mode=mode==='measure'?'move':'measure';meas=null;measObj=clearObj(measObj);if(mode==='measure')deselect();panel()}
  else if(a==='mm'){mmode=b.dataset.v;if(sel)select(sel)}
  else if(a==='jx2'){jx2=!jx2;if(sel)select(sel)}
  else if(a==='grid'){gridOn=!gridOn;const g=root.getObjectByName('grid');if(g)g.visible=gridOn;dirty=true;panel()}
  else if(a==='top'){cam3.pitch=1.45;cam3.yaw=0;placeCam()}
  else if(a==='reset'){Object.assign(cam3,{tx:W/2,tz:D/2,yaw:-.35,pitch:.95,dist:30});placeCam()}
  else if(a==='me'){const p=(B.pcs||{})[myId()];if(p){cam3.tx=p.x+.5;cam3.tz=p.z+.5;cam3.dist=Math.min(cam3.dist,18);placeCam()}}
  else if(a==='tv'){tv=!tv;if(tv&&el.requestFullscreen)el.requestFullscreen().catch(()=>{});else if(!tv&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});el.classList.toggle('tv',tv);deselect();syncMinis();panel();setTimeout(resize,200)}
  else if(a==='placeme'){const s=MAP.start[(H().party()||[]).findIndex(c=>c.id===myId())]||MAP.start[0];const p=freeNear(s[0],s[1]);pMove(myId(),{...p,face:Math.PI/2})}
  else if(a==='placeall'){(async()=>{for(const [i,c] of (H().party()||[]).entries()){if((B.pcs||{})[c.id])continue;const s=MAP.start[i%MAP.start.length];const p=freeNear(s[0],s[1]);B.pcs={...(B.pcs||{}),[c.id]:{...p}};await send('dm_board',{pin:H().pin(),bid:BID(),op:'pc_move',a:{id:c.id,...p,face:Math.PI/2}})}})()}
  else if(a==='add'){const p=PRESET[+b.dataset.i];const n=Object.values(allFoes()).filter(x=>x.name.startsWith(p.name)).length;const pos=freeNear(14,12);dm('foe_add',{...p,name:n?`${p.name} ${n+1}`:p.name,...pos,face:-Math.PI/2},`${p.name} added, hidden`)}
  else if(a==='reveal')dm('reveal',{id},'Revealed');else if(a==='revealall')dm('reveal',{id:'*'},'All revealed');else if(a==='hide')dm('hide',{id},'Hidden again');
  else if(a==='del'){dm('foe_del',{id},'Removed');deselect()}
  else if(a==='hp'){const f=allFoes()[id];if(f)dm('foe_hp',{id,hp:Math.max(0,Math.min(f.max,f.hp+(+b.dataset.d)))})}
  else if(a==='roof')dm('roof',{on:B.roof===false});else if(a==='clear'){if(confirmClear())dm('reset',{},'Table cleared')}
  else if(a==='pick'){select(id);const p=posOf(id);if(p){cam3.tx=p.x+.5;cam3.tz=p.z+.5;placeCam()}}}
let clearArm=0;function confirmClear(){if(Date.now()-clearArm<4000)return true;clearArm=Date.now();H().toast('Click Clear the table again to take every mini off.');return false}

/* ---------------- loop ---------------- */
let lastT=0;function loop(t){raf=requestAnimationFrame(loop);if(!visible)return;const dt=Math.min(.05,(t-lastT)/1000||0);lastT=t;
  if(waterTex){waterTex.offset.y-=dt*.08;dirty=true}
  for(let i=anims.length-1;i>=0;i--){const a=anims[i];a.t+=dt;const k=Math.min(1,a.t/a.dur),n=a.pts.length-1,f=k*n,s=Math.min(n-1,Math.floor(f)),u=f-s;const p=a.pts[s].clone().lerp(a.pts[s+1],u);
    const flyY=a.fly?1.1:0,baseY=a.from+(flyY-a.from)*Math.min(1,k*1.5);
    a.m.g.position.set(p.x,a.jump?Math.sin(k*Math.PI)*Math.min(2.2,.4+a.far*.22):baseY+(a.fly?Math.sin(t/300)*.05:Math.abs(Math.sin(u*Math.PI))*.18),p.z);const d=a.pts[s+1].clone().sub(a.pts[s]);if(d.lengthSq()>0)a.m.g.rotation.y=Math.atan2(d.x,d.z);if(k>=1){a.m.g.position.y=a.fly?1.1:0;setShadow(a.m);if(a.face!=null)a.m.g.rotation.y=a.face;anims.splice(i,1);drawCircle()}dirty=true}
  if(sel&&overlay){const r=overlay.getObjectByName('selring');if(r){r.material.opacity=.6+.35*Math.sin(t/220);dirty=true}}
  if(roofObj)roofObj.visible=B.roof!==false;
  if(dirty){placeTags();ren.render(scene,cam);dirty=false}}

/* ---------------- start up ---------------- */
function loadThree(){return new Promise((ok,no)=>{if(window.THREE)return ok(window.THREE);const s=document.createElement('script');s.src='vendor/three.min.js';s.onload=()=>ok(window.THREE);s.onerror=()=>no(new Error('Could not load the 3D engine.'));document.head.appendChild(s)})}
async function boot(){if(ready||booting)return;booting=true;
  try{T=await loadThree()}catch(e){err=e.message;panel();booting=false;return}
  MAP=buildForest();
  cv=document.createElement('canvas');cv.className='tt-cv';el.prepend(cv);
  try{ren=new T.WebGLRenderer({canvas:cv,antialias:true,powerPreference:'high-performance'})}catch(e){err='This browser can’t draw 3D (WebGL is off).';panel();booting=false;return}
  ren.setPixelRatio(Math.min(2,window.devicePixelRatio||1));ren.shadowMap.enabled=true;ren.shadowMap.type=T.PCFSoftShadowMap;ren.toneMapping=T.ACESFilmicToneMapping;ren.toneMappingExposure=1.05;
  scene=new T.Scene();scene.background=new T.Color('#a9c9d6');scene.fog=new T.Fog('#a9c9d6',38,80);
  cam=new T.PerspectiveCamera(38,1,.1,200);
  scene.add(new T.HemisphereLight('#e3f0ff','#43502a',.85));
  const sun=new T.DirectionalLight('#fff1d6',2.1);sun.position.set(W/2-14,26,D/2-12);sun.target.position.set(W/2,0,D/2);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);const sc=sun.shadow.camera;sc.left=-24;sc.right=24;sc.top=24;sc.bottom=-24;sc.near=1;sc.far=80;sun.shadow.bias=-.0008;scene.add(sun,sun.target);
  root=new T.Group();scene.add(root);
  // the world outside the board: darker forest floor
  const out=new T.Mesh(new T.PlaneGeometry(200,200),new T.MeshStandardMaterial({color:'#3f5a2a',roughness:1}));out.rotation.x=-Math.PI/2;out.position.set(W/2,-.02,D/2);out.receiveShadow=true;root.add(out);
  const gt=groundTex();const ground=new T.Mesh(new T.PlaneGeometry(W,D),new T.MeshStandardMaterial({map:gt,roughness:.95}));ground.rotation.x=-Math.PI/2;ground.position.set(W/2,0,D/2);ground.receiveShadow=true;root.add(ground);
  const edge=new T.Mesh(new T.BoxGeometry(W+.6,.4,D+.6),new T.MeshStandardMaterial({color:'#4a3522',roughness:.9}));edge.position.set(W/2,-.21,D/2);root.add(edge);
  root.add(water(),gridLines(),shack(),bridge());
  const R=rng(42);for(let z=0;z<D;z++)for(let x=0;x<W;x++){const t=MAP.g[z][x];if(t==='tree')root.add(tree(x,z,R));else if(t==='bush')root.add(bush(x,z,R));else if(t==='rock')root.add(rock(x,z,R))}
  // a ring of forest beyond the edge so it doesn't end in nothing
  const R2=rng(5);for(let i=0;i<90;i++){const a=R2()*Math.PI*2,rad=19+R2()*10;const x=W/2+Math.cos(a)*rad*1.25,z=D/2+Math.sin(a)*rad;if(x>-1&&x<W+1&&z>-1&&z<D+1)continue;root.add(tree(Math.floor(x),Math.floor(z),R2))}
  cv.addEventListener('pointerdown',onDown);cv.addEventListener('pointermove',onMove);cv.addEventListener('pointerup',onUp);cv.addEventListener('wheel',onWheel,{passive:false});cv.addEventListener('contextmenu',e=>e.preventDefault());
  cv.addEventListener('pointerleave',()=>{if(tipEl)tipEl.hidden=true});
  window.addEventListener('resize',resize);document.addEventListener('keydown',e=>{if(!visible)return;if(e.key==='Escape'){deselect();if(mode==='measure'){mode='move';measObj=clearObj(measObj);panel()}}});
  document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&tv){tv=false;el.classList.remove('tv');syncMinis();panel()}setTimeout(resize,100)});
  ready=true;booting=false;resize();placeCam();await poll(true);panel();raf=requestAnimationFrame(loop)}
function mount(){if(el)return;el=document.createElement('div');el.id='tt';el.innerHTML='<div class="tt-ui"></div><div class="tt-tip" hidden></div><div class="tt-load">Setting up the table…</div>';document.body.appendChild(el);
  tipEl=el.querySelector('.tt-tip');el.addEventListener('click',onUI);el.addEventListener('toggle',e=>{if(e.target.classList&&e.target.classList.contains('tt-dm'))dmOpen=e.target.open},true)}
function place(){if(!el)return;const h=document.querySelector('header.top');el.style.top=(h?Math.round(h.getBoundingClientRect().bottom):0)+'px';resize()}
window.Tabletop={
  show(){mount();visible=true;el.hidden=false;document.body.classList.add('tt-on');place();if(!ready)boot().then(()=>{const l=el.querySelector('.tt-load');l&&l.remove()});else{poll(true);dirty=true}
    clearInterval(pollT);pollT=setInterval(()=>poll(false),1200)},
  hide(){visible=false;if(el)el.hidden=true;document.body.classList.remove('tt-on');clearInterval(pollT)},
  refresh(){if(visible){place();poll(true)}},
  _cam(o){Object.assign(cam3,o);placeCam()}
};
})();
