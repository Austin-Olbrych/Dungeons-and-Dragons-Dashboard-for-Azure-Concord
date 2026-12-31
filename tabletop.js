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
const CAMO={fov:32,dist:42,minDist:6,maxDist:72,minPitch:Math.PI/12,maxPitch:Math.PI*88/180};
const cam3={tx:W/2,tz:D/2,yaw:0,pitch:Math.PI/4,dist:CAMO.dist};

/* ---------------- the map ---------------- */
const TER={
  grass:{n:'Grass',cost:5,c:'#5f8a3a'},
  path:{n:'Dirt path',cost:5,c:'#9a7a4e'},
  water:{n:'River',cost:10,tip:'Each foot of movement costs 1 extra foot (10 ft a square) unless you have a swim speed.'},
  bridge:{n:'Bridge',cost:5,tip:'Planks over the river.'},
  tree:{n:'Tree',block:true,tip:'Blocks movement. A trunk between you and the target is three-quarters cover. Climbable.'},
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
  body.scale.setScalar(sc);g.add(body);g.userData.body=body;
  // base in the player's colour
  const base=new T.Mesh(new T.CylinderGeometry(.42,.45,.08,28),mat(col,{flat:false,r:.6}));base.position.y=.04;g.add(base);
  const rim=new T.Mesh(new T.TorusGeometry(.44,.025,6,32),mat('#d8c48a',{m:.6,r:.4,flat:false}));rim.rotation.x=Math.PI/2;rim.position.y=.08;g.add(rim);
  shadowAll(g,true,false);g.userData={body,rim,base,arms};return g}
function monster(f){const g=new T.Group(),big=SZ(f.size),col=f.col||'#7a4a3a',fur=mat(f.kind==='beast'?'#6b6258':col),dk=mat('#2a241e');
  const body=new T.Group();
  if(f.kind==='beast'){const tor=new T.Mesh(new T.CapsuleGeometry(.17,.42,4,8),fur);tor.rotation.x=Math.PI/2;tor.position.y=.42;body.add(tor);
    const hd=new T.Group();hd.position.set(0,.55,.38);const sk=new T.Mesh(new T.SphereGeometry(.15,10,8),fur);hd.add(sk);const sn=new T.Mesh(new T.ConeGeometry(.08,.2,8),fur);sn.rotation.x=Math.PI/2;sn.position.z=.17;hd.add(sn);
    [-1,1].forEach(sd=>{const e=new T.Mesh(new T.ConeGeometry(.05,.12,4),fur);e.position.set(sd*.08,.13,-.02);hd.add(e);const ey=new T.Mesh(new T.SphereGeometry(.022,6,4),mat('#ffd24a',{e:'#a07010',ei:1.2}));ey.position.set(sd*.06,.04,.12);hd.add(ey)});body.add(hd);
    [[-1,1],[1,1],[-1,-1],[1,-1]].forEach(([sx,sz])=>{const l=new T.Mesh(new T.CylinderGeometry(.04,.035,.3,6),fur);l.position.set(sx*.1,.15,sz*.2);body.add(l)});
    const tl=new T.Mesh(new T.ConeGeometry(.05,.35,6),fur);tl.rotation.x=-2.2;tl.position.set(0,.5,-.4);body.add(tl)}
  else if(f.kind==='dragon'){const sc=mat(col),bel=mat('#e8c890');const tor=new T.Mesh(new T.CapsuleGeometry(.2,.5,6,10),sc);tor.rotation.x=Math.PI/2;tor.position.y=.45;body.add(tor);
    const nk=new T.Mesh(new T.CylinderGeometry(.07,.11,.42,8),sc);nk.position.set(0,.72,.36);nk.rotation.x=.6;body.add(nk);const hd=new T.Mesh(new T.BoxGeometry(.16,.13,.3),sc);hd.position.set(0,.92,.55);body.add(hd);
    [-1,1].forEach(sd=>{const hn=new T.Mesh(new T.ConeGeometry(.03,.18,5),bel);hn.position.set(sd*.06,1.02,.45);hn.rotation.x=-.9;body.add(hn);const ey=new T.Mesh(new T.SphereGeometry(.022,6,4),mat('#ffd24a',{e:'#c08010',ei:1.4}));ey.position.set(sd*.07,.95,.66);body.add(ey);
      const w=new T.Mesh(new T.ShapeGeometry(new T.Shape([new T.Vector2(0,0),new T.Vector2(.7,.35),new T.Vector2(.62,-.05),new T.Vector2(.45,-.18),new T.Vector2(.2,-.12)])),new T.MeshStandardMaterial({color:col,side:T.DoubleSide,flatShading:true}));w.position.set(sd*.12,.6,.05);w.rotation.set(-.2,sd>0?0:Math.PI,sd*.5);body.add(w)});
    [[-1,1],[1,1],[-1,-1],[1,-1]].forEach(([sx,sz])=>{const l=new T.Mesh(new T.CylinderGeometry(.05,.04,.3,6),sc);l.position.set(sx*.13,.15,sz*.2);body.add(l)});
    const tl=new T.Mesh(new T.ConeGeometry(.07,.6,6),sc);tl.rotation.x=-1.9;tl.position.set(0,.38,-.58);body.add(tl)}
  else if(f.kind==='undead'){const bone=mat('#d9d2bc');[-1,1].forEach(sd=>{const l=new T.Mesh(new T.CylinderGeometry(.035,.035,.44,6),bone);l.position.set(sd*.08,.27,0);body.add(l);const a=new T.Mesh(new T.CylinderGeometry(.03,.03,.42,6),bone);a.position.set(sd*.2,.75,.06);a.rotation.z=sd*.25;a.rotation.x=-.5;body.add(a)});
    const rib=new T.Mesh(new T.CylinderGeometry(.16,.12,.36,8,1,true),bone);rib.position.y=.7;body.add(rib);const cl=new T.Mesh(new T.CylinderGeometry(.15,.22,.34,8,1,true),new T.MeshStandardMaterial({color:col,side:T.DoubleSide,transparent:true,opacity:.85}));cl.position.y=.55;body.add(cl);
    const sk=new T.Mesh(new T.SphereGeometry(.13,10,8),bone);sk.position.y=1.03;body.add(sk);[-1,1].forEach(sd=>{const ey=new T.Mesh(new T.SphereGeometry(.028,6,4),mat('#7affd0',{e:'#20d0a0',ei:1.6}));ey.position.set(sd*.05,1.05,.11);body.add(ey)})}
  else if(f.kind==='ooze'){const om=new T.MeshStandardMaterial({color:col,transparent:true,opacity:.75,roughness:.2});const o=new T.Mesh(new T.SphereGeometry(.36,16,12),om);o.scale.set(1.1,.7,1.1);o.position.y=.3;body.add(o);
    for(let i=0;i<4;i++){const b=new T.Mesh(new T.SphereGeometry(.08,8,6),om);b.position.set(Math.cos(i*1.6)*.22,.5+i*.04,Math.sin(i*1.6)*.22);body.add(b)}}
  else if(f.kind==='spider'){const sc=mat(col);const ab=new T.Mesh(new T.SphereGeometry(.22,12,10),sc);ab.position.set(0,.35,-.18);ab.scale.set(1,.85,1.2);body.add(ab);const th=new T.Mesh(new T.SphereGeometry(.14,10,8),sc);th.position.set(0,.3,.14);body.add(th);
    for(let i=0;i<4;i++)[-1,1].forEach(sd=>{const l=new T.Mesh(new T.CylinderGeometry(.018,.014,.5,5),sc);l.position.set(sd*.25,.25,.2-i*.13);l.rotation.z=sd*1.0;l.rotation.y=(i-1.5)*.3*sd;body.add(l)});
    [-1,1].forEach(sd=>{const ey=new T.Mesh(new T.SphereGeometry(.02,6,4),mat('#ff3a3a',{e:'#c01010',ei:1.5}));ey.position.set(sd*.04,.35,.27);body.add(ey)})}
  else if(f.kind==='flyer'){const sc=mat(col);const tor=new T.Mesh(new T.SphereGeometry(.17,10,8),sc);tor.scale.set(1,.9,1.4);tor.position.y=.75;body.add(tor);const hd=new T.Mesh(new T.SphereGeometry(.1,10,8),sc);hd.position.set(0,.88,.22);body.add(hd);
    const bk=new T.Mesh(new T.ConeGeometry(.04,.12,6),mat('#e8c060'));bk.rotation.x=Math.PI/2;bk.position.set(0,.86,.34);body.add(bk);
    [-1,1].forEach(sd=>{const w=new T.Mesh(new T.PlaneGeometry(.6,.26),new T.MeshStandardMaterial({color:col,side:T.DoubleSide,flatShading:true}));w.position.set(sd*.38,.8,0);w.rotation.z=sd*.35;body.add(w)});
    const st=new T.Mesh(new T.CylinderGeometry(.015,.015,.6,5),mat('#5a4a3a'));st.position.y=.3;body.add(st)}
  else if(f.kind==='brute'){const tor=new T.Mesh(new T.SphereGeometry(.32,12,10),mat(col));tor.scale.set(1.1,1.2,.9);tor.position.y=.62;body.add(tor);const hd=new T.Mesh(new T.SphereGeometry(.17,10,8),mat(col));hd.position.set(0,1.0,.12);body.add(hd);
    const bk=new T.Mesh(new T.ConeGeometry(.06,.14,6),mat('#e8d48a'));bk.rotation.x=Math.PI/2;bk.position.set(0,.98,.3);body.add(bk);[-1,1].forEach(sd=>{const ey=new T.Mesh(new T.SphereGeometry(.03,6,4),mat('#ff5a3a',{e:'#a02010'}));ey.position.set(sd*.07,1.04,.27);body.add(ey);const a=new T.Mesh(new T.CylinderGeometry(.08,.06,.5,7),mat(col));a.position.set(sd*.36,.6,.08);a.rotation.z=sd*.3;body.add(a);const l=new T.Mesh(new T.CylinderGeometry(.09,.08,.32,7),dk);l.position.set(sd*.14,.16,0);body.add(l)})}
  else{const om=mat(col);[-1,1].forEach(sd=>{const l=new T.Mesh(new T.CylinderGeometry(.07,.075,.42,8),dk);l.position.set(sd*.09,.29,0);body.add(l)});const tor=new T.Mesh(new T.CylinderGeometry(.2,.17,.44,10),om);tor.position.y=.7;body.add(tor);
    const hd=new T.Mesh(new T.SphereGeometry(.15,12,10),mat('#d9a882'));hd.position.y=1.08;body.add(hd);const hood=new T.Mesh(new T.SphereGeometry(.17,12,8,0,Math.PI*2,0,Math.PI*.6),om);hood.position.y=1.09;hood.rotation.x=-.3;body.add(hood);
    const mask=new T.Mesh(new T.BoxGeometry(.24,.08,.05),dk);mask.position.set(0,1.04,.13);body.add(mask);const a=new T.Mesh(new T.CylinderGeometry(.05,.045,.38,7),om);a.position.set(.25,.72,.12);a.rotation.x=-.8;body.add(a);
    const bl=new T.Mesh(new T.BoxGeometry(.045,.5,.015),mat('#c9ced6',{m:.7,r:.3}));bl.position.set(.26,.72,.5);bl.rotation.x=Math.PI/2.3;body.add(bl)}
  body.scale.setScalar(1+(big-1)*.75);g.add(body);g.userData.body=body;
  const base=new T.Mesh(new T.CylinderGeometry(.42*big+(big-1)*.08,.45*big+(big-1)*.08,.08,28),mat('#3a1f1f',{flat:false}));base.position.y=.04;g.add(base);
  const rim=new T.Mesh(new T.TorusGeometry(.44*big+(big-1)*.08,.025,6,32),mat('#b8423a',{flat:false,m:.4,r:.4}));rim.rotation.x=Math.PI/2;rim.position.y=.08;g.add(rim);
  shadowAll(g,true,false);g.userData={body,rim,base,big};return g}

/* ---------------- geometry rules ---------------- */
const key=(x,z)=>x+','+z;
const dist=(a,b)=>Math.max(Math.abs(a.x-b.x),Math.abs(a.z-b.z))*SQ;
function occupied(exceptId){const o={};const add=(id,p,big,foe)=>{for(let i=0;i<big;i++)for(let j=0;j<big;j++)o[key(p.x+i,p.z+j)]={id,foe}};
  const bg=(id,d)=>minis[id]&&minis[id].big||d;Object.entries(B.pcs||{}).forEach(([id,p])=>{if(id!==exceptId)add(id,p,bg(id,1),false)});Object.entries(allFoes()).forEach(([id,f])=>{if(id!==exceptId)add(id,f,bg(id,SZ(f.size)),true)});return o}
function canStand(x,z,big){for(let i=0;i<big;i++)for(let j=0;j<big;j++){const t=MAP.cell(x+i,z+j);if(!t||TER[t].block)return false}return true}
function cellCost(x,z,big,id){let c=5;for(let i=0;i<big;i++)for(let j=0;j<big;j++){const t=MAP.cell(x+i,z+j);if(!t||TER[t].block)return Infinity;let v=TER[t].cost||5;if(id&&window.TTX&&TTX.costFor)v=TTX.costFor(id,t,v);c=Math.max(c,v)}return c}
function reachFrom(id,start,speed,big,isFoe){const occ=occupied(id),best={},len={},prev={},q=[[0,start.x,start.z,0]];best[key(start.x,start.z)]=0;len[key(start.x,start.z)]=0;
  while(q.length){q.sort((a,b)=>a[0]-b[0]||a[3]-b[3]);const [d,x,z,L]=q.shift();if(d>best[key(x,z)]||(d===best[key(x,z)]&&L>len[key(x,z)]+1e-9))continue;
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){if(!dx&&!dz)continue;const nx=x+dx,nz=z+dz;if(!canStand(nx,nz,big))continue;
      if(dx&&dz&&(!canStand(x+dx,z,big)||!canStand(x,z+dz,big)))continue;
      const o=occ[key(nx,nz)];if(o&&o.foe!==isFoe)continue;          // you can pass allies, not enemies
      const nd=d+cellCost(nx,nz,big,id);if(nd>speed)continue;const k=key(nx,nz);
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
const canMove=id=>isDM()||(id===myId()&&!CB());
const canWalk=id=>isDM()||(id===myId()&&(!CB()||(inCombat()&&curId()===id)));
async function poll(force){if(!visible||busy)return;try{const r=await H().api(`/rest/v1/docs?id=eq.${encodeURIComponent(BID())}&select=data`);const d=r&&r[0]&&r[0].data;if(!d){err='The table isn’t set up yet: run fix-23 in Supabase.';panel();return}
    if(force||d.rev!==lastRev){const was=curId();lastRev=d.rev;B=d;if(isDM())await pullHidden();syncMinis();seeRoll();if(window.TTX)window.TTX.sync(was);panel();const now=curId();if(now&&now!==was&&now===myId())banner('Your turn')}}catch(e){}}
let lastRollN=null;const thrown=new Set();
function seeRoll(){const r=B.roll;if(!r){lastRollN=lastRollN??0;return}if(lastRollN===null){lastRollN=r.n;return}if(r.n===lastRollN)return;lastRollN=r.n;
  if(thrown.has(r.seed))return;if(r.phys&&(r.dice||[]).length)throwDice(r);else typedShow(r)}
function banner(t){const b=el&&el.querySelector('.tt-banner');if(!b)return;b.textContent=t;b.classList.remove('on');void b.offsetWidth;b.classList.add('on')}
// throw dice now on this screen and send the roll so every screen plays it
function rollAndSend(spec,mod,why,opts={}){const dice=opts.values?opts.values:rollValues(spec);const me=myId(),p=opts.at||(opts.whoId&&posOf(opts.whoId))||(me&&(B.pcs||{})[me])||{x:cam3.tx-.5,z:cam3.tz-.5};
  const seed=1+Math.floor(Math.random()*2e9),col=opts.col||(me&&H().crestCol?H().crestCol(me):'#7a2a2a');
  dice.forEach((d,i)=>{d.tx=p.x+.5;d.tz=p.z+.5;if(opts.cols)d.col=opts.cols[i];if(opts.names)d.nm=opts.names[i]});
  const roll={who:opts.who||(me?nameOf(me):'DM'),whoId:opts.whoId||me||'',why,dice,mod:mod||0,seed,col,phys:!opts.typed,kind:opts.kind||'check',adv:opts.adv||'',target:opts.target||''};
  finishRoll(roll,opts);if(opts.from){roll.sx=opts.from.x;roll.sz=opts.from.z}thrown.add(seed);if(roll.phys)throwDice(roll);else typedShow(roll);return roll}
// work out the total and whether it hit, saved or how much damage by type
function finishRoll(r,o){const ds=r.dice,mod=r.mod||0;
  if(r.kind==='dmg'){const by={};ds.forEach(d=>{const t=d.dt||o.dtype||'slashing';by[t]=(by[t]||0)+d.v});const first=ds[0]&&(ds[0].dt||o.dtype||'slashing');if(mod&&first)by[first]=(by[first]||0)+mod;
    r.parts=Object.entries(by).map(([t,v])=>({t,v}));r.total=Math.max(0,r.parts.reduce((a,p)=>a+p.v,0));r.crit=!!o.crit;return}
  const d20s=ds.filter(d=>d.t==='d20').map(d=>d.v),rest=ds.filter(d=>d.t!=='d20').reduce((a,d)=>a+d.v,0);
  const kept=!d20s.length?0:r.adv==='adv'?Math.max(...d20s):r.adv==='dis'?Math.min(...d20s):d20s[0];r.total=kept+rest+mod;
  if(r.kind==='hit'){r.vs=o.vs??null;r.crit=kept===20;r.ok=kept===20?true:kept===1?false:(r.vs!=null?r.total>=r.vs:null)}
  else if(r.kind==='save'){r.vs=o.vs??null;r.ok=r.vs!=null?r.total>=r.vs:null}}
function typedShow(r){clearOld();const st=rollStages(r),tx=st[0];const p=(r.whoId&&posOf(r.whoId))||{x:cam3.tx,z:cam3.tz};const g=new T.Group();const lab=onTop(labelSprite(tx.main,tx.col,{t:tx.sub+' (real dice)',c:'#ffe08a'}));lab.position.set(p.x+.5,2.6,p.z+.5);g.add(lab);root.add(g);rolling.push({roll:r,sim:{frames:[[]],hits:[],ups:[]},grp:g,meshes:[],t:0,fi:0,hitI:0,shown:true,end:0,lab,stage2:st[1]||null})}
const nameOf=id=>{const c=(H().party()||[]).find(x=>x.id===id);return c?(H().first?H().first(c.name):c.name):(allFoes()[id]||{}).name||id};
async function pullHidden(){try{const g=await H().rpc('dm_get',{pin:H().pin()});HID=(g&&g.docs&&g.docs[BID()+'-dm'])||{foes:{}}}catch(e){}}
async function send(fn,args,ok){busy=true;try{const r=await H().rpc(fn,args);if(typeof r==='string'&&r!=='ok')throw new Error(r);busy=false;await poll(true);if(ok)H().toast(ok);return true}catch(e){busy=false;H().toast(e.message||String(e),true);await poll(true);return false}}
const CB=()=>B.combat||null,inCombat=()=>!!(CB()&&CB().phase==='on'),curId=()=>inCombat()&&CB().cur?CB().cur.id:null;
const isPC=id=>(H().party()||[]).some(c=>c.id===id);
const SZ=s=>({L:2,H:3,G:4})[s]||1;
const rawSpeed=id=>{if(isPC(id))return speedOf((H().party()||[]).find(c=>c.id===id)||{});const f=allFoes()[id];return (f&&f.speed)||30};
const baseSpeed=id=>{const r=rawSpeed(id);return window.TTX&&TTX.speed?TTX.speed(id,r):r};
const leftFt=id=>{if(!inCombat()||curId()!==id)return baseSpeed(id);const c=CB().cur;return Math.max(0,baseSpeed(id)*(c.dash?2:1)-(c.move||0))};
const pMove=(id,p,free)=>{const turn=!free&&inCombat()&&curId()===id;const a={id,...p,speed:baseSpeed(id)};
  if(isDM())return send('dm_board',{pin:H().pin(),bid:BID(),op:isPC(id)?'pc_move':'foe_move',a:{...a,turn}});
  return send('p_board',{bid:BID(),actor:myId(),op:free?'place':'move',a})};
const pOp=(op,a,ok)=>isDM()?send('dm_board',{pin:H().pin(),bid:BID(),op,a:a||{}},ok):send('p_board',{bid:BID(),actor:myId(),op,a:a||{}},ok);
const dm=(op,a,ok)=>send('dm_board',{pin:H().pin(),bid:BID(),op,a:a||{}},ok);

/* ---------------- syncing minis with the data ---------------- */
function pcHpSub(c){if(!CB())return null;const mx=+c.hpMax||+c.hp||1,hp=+c.hp||0,t=+(((B.pcs||{})[c.id]||{}).thp)||0;return {t:`${hp}/${mx} HP${t?' +'+t:''}`,c:hp<=0?'#ff8a7a':hp<=mx/4?'#ffb07a':'#9be7a8'}}
function syncMinis(){if(!ready)return;const want={};const party=H().party()||[];
  party.forEach(c=>{const p=(B.pcs||{})[c.id];if(p)want[c.id]={kind:'pc',p,c}});
  Object.entries(allFoes()).forEach(([id,f])=>want[id]={kind:'foe',p:f,f});
  Object.keys(minis).forEach(id=>{if(!want[id]){root.remove(minis[id].g);delete minis[id];if(sel===id)deselect()}});
  Object.entries(want).forEach(([id,w])=>{let m=minis[id];const sig=w.kind==='foe'?[w.f.kind,w.f.size,w.f.col,w.f.name,!!w.f.hidden,hpWord(w.f)].join('|'):'pc';
    if(m&&m.sig!==sig){root.remove(m.g);delete minis[id];m=null}
    if(m&&w.kind==='pc'){const hs=pcHpSub(w.c);const ls=hs?hs.t:'';if(m.labSig!==ls){const old=m.g.userData.lab;const lab=labelSprite(H().first?H().first(w.c.name):w.c.name,(H().crestCol&&H().crestCol(w.c.id))||'#fff',hs,{tag:true});lab.position.copy(old.position);m.g.remove(old);m.g.add(lab);m.g.userData.lab=lab;m.labSig=ls;dirty=true}}
    if(!m){const g=w.kind==='pc'?figure(w.c):monster(w.f);const big=w.kind==='foe'?SZ(w.f.size):1;g.position.set(w.p.x+big/2,0,w.p.z+big/2);g.rotation.y=w.p.face||0;
      const lab=w.kind==='pc'?labelSprite(H().first?H().first(w.c.name):w.c.name,(H().crestCol&&H().crestCol(w.c.id))||'#fff',pcHpSub(w.c),{tag:true}):labelSprite(w.f.name+(w.f.hidden?' (hidden)':''),'#b8423a',hpWord(w.f)?{t:hpWord(w.f),c:w.f.hp<=0?'#ff8a7a':'#ffd774'}:null,{tag:true});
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
  const zoomK=Math.max(.55,Math.min(1,29/cam3.dist)),hideAll=cam3.dist>58;const placed=[];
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
/* ---------------- camera: slide, turn, tilt and zoom around a point on the table ---------------- */
const clampN=(v,a,b)=>Math.min(b,Math.max(a,v)),wrapA=a=>Math.atan2(Math.sin(a),Math.cos(a));
function placeCam(){cam3.tx=clampN(cam3.tx,0,W);cam3.tz=clampN(cam3.tz,0,D);cam3.dist=clampN(cam3.dist,CAMO.minDist,CAMO.maxDist);cam3.pitch=clampN(cam3.pitch,CAMO.minPitch,CAMO.maxPitch);
  const r=cam3.dist,p=cam3.pitch,y=cam3.yaw,flat=r*Math.cos(p);cam.position.set(cam3.tx+Math.sin(y)*flat,r*Math.sin(p),cam3.tz+Math.cos(y)*flat);cam.lookAt(cam3.tx,.5,cam3.tz);
  cam.fov=CAMO.fov;cam.near=Math.max(.5,r*.1);cam.far=r*4+60;if(cv&&cv.clientHeight)cam.aspect=cv.clientWidth/cv.clientHeight;cam.updateProjectionMatrix();
  if(scene&&scene.fog){scene.fog.near=r+14;scene.fog.far=r*2+50}dirty=true}
function camSlide(dx,dy){const h=(cv&&cv.clientHeight)||600;const k=2*cam3.dist*Math.tan(CAMO.fov*Math.PI/360)/h;const x=-dx*k,z=-dy*k/Math.max(.35,Math.sin(cam3.pitch));
  cam3.tx+=x*Math.cos(cam3.yaw)+z*Math.sin(cam3.yaw);cam3.tz+=-x*Math.sin(cam3.yaw)+z*Math.cos(cam3.yaw);placeCam()}
let camRun=0;
function camAnim(to,ms){const id=++camRun,from={...cam3},t0=performance.now();if(matchMedia('(prefers-reduced-motion: reduce)').matches){Object.assign(cam3,to);placeCam();return}
  const step=t=>{if(id!==camRun)return;const k=clampN((t-t0)/ms,0,1),e=1-(1-k)**3;for(const q in to)cam3[q]=from[q]+(to[q]-from[q])*e;placeCam();if(k<1)requestAnimationFrame(step)};requestAnimationFrame(step)}
const flyTo=(x,z,dist)=>camAnim(dist==null?{tx:x,tz:z}:{tx:x,tz:z,dist},380);
const camTurn=r=>camAnim({yaw:cam3.yaw+r},260);
function resize(){if(!ren||!el)return;const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;ren.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();dirty=true}
const ray=()=>new T.Raycaster();
function ndc(ev){const r=cv.getBoundingClientRect();return new T.Vector2(((ev.clientX-r.left)/r.width)*2-1,-((ev.clientY-r.top)/r.height)*2+1)}
function cellAt(ev){const rc=ray();rc.setFromCamera(ndc(ev),cam);const pl=new T.Plane(new T.Vector3(0,1,0),0),v=new T.Vector3();if(!rc.ray.intersectPlane(pl,v))return null;const x=Math.floor(v.x),z=Math.floor(v.z);return x>=0&&x<W&&z>=0&&z<D?{x,z}:null}
function miniAt(ev){const rc=ray();rc.setFromCamera(ndc(ev),cam);const hits=rc.intersectObjects(Object.values(minis).filter(m=>m.g.visible).map(m=>m.g),true);for(const h of hits){let o=h.object;while(o&&!o.userData.id)o=o.parent;if(o&&!o.isSprite)return o.userData.id}return null}
const posOf=id=>(B.pcs||{})[id]||allFoes()[id];

/* ---------------- input ---------------- */
let drag=null,hold=null,lift=null;
const fingers=new Map();let gest=null;
function onDown(ev){if(window.TTX&&window.TTX.down(ev))return;if(lift&&ev.button===2){cancelLift();return}camRun++;
  try{cv.setPointerCapture(ev.pointerId)}catch(e){}fingers.set(ev.pointerId,[ev.clientX,ev.clientY]);gest=null;
  if(fingers.size===1){drag={moved:0,btn:ev.button,piece:null};if(ev.button===0&&!ev.shiftKey&&mode==='move'){const id=miniAt(ev);if(id&&canMove(id)&&(isDM()||!inCombat()))drag.piece=id}}
  else if(drag){if(lift)dropLift();drag.piece=null}}
function pickUp(id,ev){const m=minis[id];if(!m)return;deselect();lift={id,m,ok:null,cell:null};drag=null;m.g.position.y=.55;m.g.scale.setScalar(1.08);cv.style.cursor='grabbing';
  const big=m.big||1;const ring=new T.Mesh(new T.PlaneGeometry(.96*big,.96*big),new T.MeshBasicMaterial({color:'#4aa3ff',transparent:true,opacity:.45,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.05;lift.mark=ring;root.add(ring);
  if(tipEl){tipEl.innerHTML='<b>Picked up</b><span>Let go on any open square. Outside combat this doesn’t use any movement. Right-click to put it back.</span>';tipEl.hidden=false}moveLift(ev);dirty=true}
function moveLift(ev){const c=cellAt(ev);if(!c||!lift)return;const big=lift.m.big||1,occ=occupied(lift.id);let ok=canStand(c.x,c.z,big);for(let i=0;i<big&&ok;i++)for(let j=0;j<big;j++)if(occ[key(c.x+i,c.z+j)])ok=false;
  lift.cell=c;lift.ok=ok;lift.m.g.position.set(c.x+big/2,.55,c.z+big/2);lift.mark.position.set(c.x+big/2,.05,c.z+big/2);lift.mark.material.color.set(ok?'#4aa3ff':'#e0463c');dirty=true}
function dropLift(){const L=lift;lift=null;cv.style.cursor='';if(tipEl)tipEl.hidden=true;if(!L)return;root.remove(L.mark);L.m.g.scale.setScalar(1);const big=L.m.big||1;L.m.p={...L.m.p,fly:false};
  if(!L.ok||!L.cell){L.m.g.position.set(L.m.p.x+big/2,0,L.m.p.z+big/2);H().toast('Can’t set it down there.',true);dirty=true;return}
  L.m.g.position.y=0;const p={x:L.cell.x,z:L.cell.z,face:L.m.g.rotation.y};L.m.p={...L.m.p,...p};
  const local=(B.pcs||{})[L.id]?B.pcs:(B.foes||{})[L.id]?B.foes:HID.foes;if(local&&local[L.id])local[L.id]={...local[L.id],...p};drawCircle();dirty=true;pMove(L.id,p,true)}
let mxy=[0,0];function onMove(ev){mxy=[ev.clientX,ev.clientY];if(window.TTX&&window.TTX.move(ev))return;const f0=fingers.get(ev.pointerId);
  if(f0&&drag){const dx=ev.clientX-f0[0],dy=ev.clientY-f0[1];drag.moved+=Math.abs(dx)+Math.abs(dy);fingers.set(ev.pointerId,[ev.clientX,ev.clientY]);
    if(fingers.size===1){if(drag.piece){if(!lift&&drag.moved>4)pickUp(drag.piece,ev);if(lift)moveLift(ev);return}
      const right=ev.buttons&2,middle=ev.buttons&4;if(right||(ev.shiftKey&&!middle)){cam3.yaw-=dx*.008;cam3.pitch+=dy*.006;placeCam()}else camSlide(dx,dy);return}
    if(fingers.size!==2)return;const [a,b]=[...fingers.values()];const n={d:Math.hypot(a[0]-b[0],a[1]-b[1]),a:Math.atan2(b[1]-a[1],b[0]-a[0]),x:(a[0]+b[0])/2,y:(a[1]+b[1])/2};
    if(!gest)gest={start:{...n},mode:'',last:n};
    else{const st=gest.start,l=gest.last;if(!gest.mode){if(Math.abs(n.d-st.d)>18||Math.abs(wrapA(n.a-st.a))>.14||Math.abs(n.x-st.x)>24)gest.mode='pinch';else if(Math.abs(n.y-st.y)>14)gest.mode='tilt'}
      else if(gest.mode==='tilt'){cam3.pitch+=(n.y-l.y)*.006;placeCam()}
      else{cam3.dist*=l.d/Math.max(20,n.d);cam3.yaw+=wrapA(n.a-l.a);camSlide(n.x-l.x,n.y-l.y)}gest.last=n}
    return}
  if(lift){moveLift(ev);return}
  const c=cellAt(ev);if(!c||(hov&&hov.x===c.x&&hov.z===c.z)){posTip(ev);return}hov=c;
  if(mode==='measure'&&meas&&meas.a&&!meas.b)showMeasure(meas.a,c);
  if(mode==='move'&&reach){const r=showPath(c);preview(r?c:null)}
  hoverInfo(c,ev)}
function onUp(ev){if(window.TTX&&window.TTX.up(ev)){fingers.delete(ev.pointerId);drag=null;return}if(!fingers.delete(ev.pointerId))return;gest=null;const d=drag;if(!fingers.size)drag=null;if(!d)return;
  const isClick=d.moved<(d.piece?5:7)&&ev.type==='pointerup';
  if(lift){if(ev.button!==2)dropLift();return}if(!isClick||fingers.size)return;
  if(ev.button===2||d.btn===2){if(mode==='measure'){meas=null;measObj=clearObj(measObj)}else deselect();return}if(d.btn===0)click(ev)}
function cancelLift(){const L=lift;lift=null;cv.style.cursor='';if(tipEl)tipEl.hidden=true;if(!L)return;root.remove(L.mark);L.m.g.scale.setScalar(1);const big=L.m.big||1;L.m.g.position.set(L.m.p.x+big/2,L.m.p.fly?1.1:0,L.m.p.z+big/2);dirty=true}
function onWheel(ev){ev.preventDefault();camRun++;cam3.dist*=Math.exp(clampN(ev.deltaY,-120,120)*.0016);placeCam()}
let touch={};
function click(ev){const c=cellAt(ev),id=miniAt(ev);
  if(mode==='measure'){if(!c)return;if(!meas||meas.b)meas={a:c};else{meas.b=c;showMeasure(meas.a,meas.b)}return}
  if(id&&id!==sel&&(canMove(id)||!sel)){select(id);return}
  if(sel&&c&&reach){const k=key(c.x,c.z);if(reach.best[k]!==undefined&&reach.best[k]>0){const pts=pathTo(reach,c.x,c.z,posOf(sel));const last=pts[pts.length-2]||pts[0],face=Math.atan2(c.x-last.x,c.z-last.z);
      const m=minis[sel],fly=!!reach.fly;animateTo(m,reach.jump?[pts[0],pts[pts.length-1]]:pts,face,{jump:!!reach.jump,fly});m.p={...m.p,x:c.x,z:c.z,fly};
      const local=(B.pcs||{})[sel]?B.pcs:(B.foes||{})[sel]?B.foes:HID.foes;if(local&&local[sel])local[sel]={...local[sel],x:c.x,z:c.z,face,fly};
      const id2=sel,cost=reach.best[k];deselect();pMove(id2,{x:c.x,z:c.z,face,fly,cost});return}
    if(c&&reach.best[key(c.x,c.z)]===undefined){const t=MAP.cell(c.x,c.z);H().toast(TER[t]&&TER[t].block?`${TER[t].n}: you can’t stand there.`:inCombat()&&curId()===sel?`Too far: ${leftFt(sel)} ft left this turn.`:'Too far for one move.',true)}}
  if(id&&!canWalk(id)){select(id,true);if(inCombat()&&id===myId())H().toast('Wait for your turn to move.');return}
  if(!id)deselect()}
function select(id,look){if(id!==sel){mmode=((B.pcs||{})[id]||allFoes()[id]||{}).fly?'fly':'walk';jx2=false}sel=id;const m=minis[id],p=posOf(id);reach=null;
  if(!look&&canWalk(id)&&p){const isFoe=m.g.userData.kind==='foe',c=(H().party()||[]).find(x=>x.id===id);const spd=leftFt(id);
    if(mmode==='fly'&&(isDM()||(c&&flyer(c))||(window.TTX&&TTX.canFly&&TTX.canFly(id))))reach=reachFly(id,p,spd,m.big||1,isFoe);
    else if(mmode==='jump'&&c)reach=reachJump(id,p,spd,m.big||1,jumpFt(c));
    else reach=reachFrom(id,p,spd,m.big||1,isFoe);if(reach&&window.TTX&&TTX.filterReach)TTX.filterReach(id,reach)}
  showReach();drawCircle();panel()}
function deselect(){sel=null;reach=null;overlay=clearObj(overlay);pathObj=clearObj(pathObj);drawCircle();panel()}
function preview(cell){const box=el&&el.querySelector('.tt-sel .tt-prev');if(!box)return;if(!cell||!sel||!(B.pcs||{})[sel]){box.innerHTML='';return}
  const now=circleState(),then=circleState(sel,cell);box.innerHTML=now.on&&!then.on?'<span class="tt-bad">This move breaks the Unbroken Circle.</span>':!now.on&&then.on?'<span class="tt-good">This move restores the Unbroken Circle.</span>':''}
function hoverInfo(c,ev){if(!tipEl)return;const t=MAP.cell(c.x,c.z),T2=TER[t];const id=Object.entries(occupied()).find(([k])=>k===key(c.x,c.z));
  tipEl.innerHTML=`<b>${T2.n}</b>${T2.tip?`<span>${T2.tip}</span>`:T2.cost>5?`<span>Difficult terrain, ${T2.cost} ft per square.</span>`:''}${reach&&reach.best[key(c.x,c.z)]!==undefined?`<span class="tt-ft">${reach.best[key(c.x,c.z)]} ft to get here</span>`:''}${window.TTX&&TTX.tipExtra?TTX.tipExtra(c):''}`;tipEl.hidden=false;posTip(ev)}
function posTip(){}

/* ---------------- the panels ---------------- */
const esc=s=>String(s??'').replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
const PRESET=[{name:'Wolf',kind:'beast',size:'M',hp:11,ac:13,speed:40,init:2,col:'#6b6258'},{name:'Dire wolf',kind:'beast',size:'L',hp:37,ac:14,speed:50,init:2,col:'#4e4840'},{name:'Bandit',kind:'humanoid',size:'M',hp:11,ac:12,speed:30,init:1,col:'#6a3a2a'},{name:'Bandit captain',kind:'humanoid',size:'M',hp:65,ac:15,speed:30,init:3,col:'#3a2a4a'},{name:'Owlbear',kind:'brute',size:'L',hp:59,ac:13,speed:40,init:1,col:'#7a5a3a'}];
let trayOpen=false,tray={purpose:'skill',sub:'',why:'',kind:'check',adv:'',advSet:false,crit:false,dice:{d4:0,d6:0,d8:0,d10:0,d12:0,d20:1},dt:{},mod:0,vs:'',target:'',as:'',real:'',key:''};
// what a character has that touches initiative: from their gear, feats and features on the site
function initNotes(c){const out=[];(c.entries||[]).filter(e=>e.active!==false||(e.kind&&e.kind!=='item')).forEach(e=>{const fx=(e.fx||[]).filter(x=>/initiative|surpris/i.test(x.n||''));
    if(fx.length)fx.forEach(x=>out.push({from:e.name,t:x.n}));else if(/initiative|surpris/i.test(e.desc||''))out.push({from:e.name,t:e.desc})});
  // allies near someone whose gear keeps them from being surprised
  const me=(B.pcs||{})[c.id];if(me)(H().party()||[]).forEach(o=>{if(o.id===c.id)return;const op=(B.pcs||{})[o.id];if(!op)return;(o.entries||[]).filter(e=>e.active!==false).forEach(e=>(e.fx||[]).forEach(x=>{if(x.w==='aura'&&/surpris/i.test(x.n||'')&&dist(me,op)<=(+x.r||30))out.push({from:`${H().first?H().first(o.name):o.name}’s ${e.name}`,t:`You’re within ${+x.r||30} ft: you can’t be surprised.`})}))});
  const seen=new Set();return out.filter(n=>{const k=n.from+'|'+n.t;if(seen.has(k))return false;seen.add(k);return true})}
const hasAdvInit=c=>initNotes(c).some(n=>/advantage on initiative/i.test(n.t));
const canSwap=c=>initNotes(c).some(n=>/swap initiative/i.test(n.t));
const sg=n=>(n>=0?'+':'−')+Math.abs(n);
const dexMod=c=>Math.floor(((+((c.scores||{}).dex)||10)-10)/2);
function panel(){if(!el)return;const P=el.querySelector('.tt-ui');if(!P)return;if(trayOpen&&el.querySelector('.tt-wtray'))readTray();const party=H().party()||[],me=myId(),st=circleState(),f=allFoes();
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
  const C=CB(),cur=curId(),mine=myId();
  const order=C&&C.order?C.order.filter(o=>(B.pcs||{})[o.id]||f[o.id]):[];
  const strip=!C&&window.TTX&&TTX.partyStrip?TTX.partyStrip():C?`<div class="tt-order">${C.phase==='init'?'<span class="tt-ord-h">Roll initiative</span>':`<span class="tt-ord-h">Round ${C.round||1}</span>`}${order.filter(o=>!(window.TTX&&TTX.hideInOrder&&TTX.hideInOrder(o.id))).map(o=>{const pc=o.kind==='pc',col=pc?(H().crestCol&&H().crestCol(o.id))||'#888':'#b8423a';return `<span class="tt-ochip${o.id===cur?' on':''}${o.id===mine?' me':''}${pc&&window.TTX&&TTX.isLive?(TTX.isLive(o.id)?' live':' away'):''}" style="--oc:${col}" title="${pc&&window.TTX&&TTX.isLive?(TTX.isLive(o.id)?'Watching the map':'Not on the map: the DM moves and rolls for them'):''}"><b>${esc(nameOf(o.id))}</b><i>${o.init}</i>${isDM()&&!tv?`<button class="tt-ox" data-tt="initdel" data-id="${esc(o.id)}" title="Take out of the order">×</button>`:''}</span>`}).join('')}
      ${C.phase==='init'?(()=>{const miss=party.filter(c=>(B.pcs||{})[c.id]&&!order.some(o=>o.id===c.id));return miss.length?`<span class="tt-ord-w">Waiting: ${esc(miss.map(c=>name(c.id)).join(', '))}</span>`:''})():''}</div>`:'';
  // your initiative, rolled here or typed from a real die
  const needInit=C&&mine&&(B.pcs||{})[mine]&&!(C.order||[]).some(o=>o.id===mine)&&!tv;const meC=party.find(c=>c.id===mine)||{};
  const notes=needInit?initNotes(meC):[],adv=needInit&&hasAdvInit(meC);
  const initCard=needInit?`<div class="tt-init"><b>Roll initiative</b><span>Your bonus is ${sg(+meC.init||0)}${adv?', with advantage':''}.</span>${notes.length?`<ul class="tt-notes">${notes.map(n=>`<li><b>${esc(n.from)}</b> ${esc(n.t)}</li>`).join('')}</ul>`:''}<div class="tt-row"><button class="btn primary" data-tt="initroll">${adv?'Roll 2d20, keep the higher':'Roll the d20'}</button></div>
      <div class="tt-row"><label class="tt-in">Rolled a real die? <input type="number" min="1" max="20" id="tt-d20" placeholder="${adv?'higher d20':'d20'}"></label><button class="btn sm" data-tt="inittype">Use it</button></div></div>`:'';
  const swapCard=C&&C.phase==='init'&&mine&&(C.order||[]).some(o=>o.id===mine)&&canSwap(meC)&&!tv?`<div class="tt-swap"><b>Alert</b><span class="sub">Swap initiative with a willing ally.</span><div class="tt-row"><select id="tt-swapw">${order.filter(o=>o.kind==='pc'&&o.id!==mine).map(o=>`<option value="${esc(o.id)}">${esc(nameOf(o.id))} (${o.init})</option>`).join('')}</select><button class="btn sm" data-tt="swap">Swap</button></div></div>`:'';
  // the turn bar: yours on your turn, the DM's for whoever is up
  let turnBar='';if(inCombat()&&cur&&(cur===mine||isDM())&&!tv){const c=C.cur,cap=baseSpeed(cur)*(c.dash?2:1),used=c.move||0,pct=cap?Math.min(100,used/cap*100):100,react=(C.react||{})[cur];
    const pip=(k,l,on)=>`<button class="tt-pip${on?' used':''}" data-tt="use" data-v="${k}" data-on="${!on}" title="${on?'Used':'Click to mark used'}">${l}</button>`;
    turnBar=`<div class="tt-turn"><div class="tt-tn"><b>${cur===mine?'Your turn':window.TTX&&TTX.hideInOrder&&TTX.hideInOrder(cur)?'Something unseen is taking its turn':esc(nameOf(cur))+'’s turn'}</b><span>Round ${C.round||1}</span></div>
      <div class="tt-mv"><div class="tt-mvbar"><i style="width:${100-pct}%"></i></div><span><b>${cap-used} ft</b> of ${cap} left${c.dash?` <button class="tt-chipx" data-tt="undash" title="Undo Dash: gives the Action back">Dashing ×</button>`:''}</span></div>
      <div class="tt-pips">${pip('action','Action',c.action)}${pip('bonus','Bonus',c.bonus)}${pip('reaction','Reaction',react)}</div>
      <div class="tt-row">${window.TTX?window.TTX.turnBtns(cur):''}${!c.dash&&!c.action?'<button class="btn sm" data-tt="dash" title="Uses your Action: double movement this turn">Dash</button>':''}${(c.log||[]).length?'<button class="btn sm" data-tt="undo">Undo move</button>':''}<button class="btn sm primary" data-tt="endturn">End turn</button></div></div>`}
  else if(inCombat()&&mine&&(B.pcs||{})[mine]&&cur!==mine&&!tv){const react=(C.react||{})[mine];turnBar=`<div class="tt-turn small"><span>${esc(nameOf(cur))} is up.</span><button class="tt-pip${react?' used':''}" data-tt="use" data-v="reaction" data-on="${!react}">Reaction</button></div>`}
  // the DM's combat card
  const foesOut=Object.entries(B.foes||{}).filter(([id])=>!(C&&(C.order||[]).some(o=>o.id===id)));
  const dmC=isDM()&&!tv?`<div class="tt-dmc"><b>Combat</b>${!C?`<span class="sub">Calls everyone on the table for initiative. Hidden monsters join when you reveal them.</span><button class="btn primary" data-tt="cstart">Start combat</button><div class="tt-row"><button class="btn sm${window.TTX&&TTX.restOn&&TTX.restOn()?' on':''}" data-tt="rest" data-v="short" title="Everyone can spend hit dice; short-rest uses come back">${window.TTX&&TTX.restOn&&TTX.restOn()?'End short rest':'Short rest'}</button><button class="btn sm" data-tt="rest" data-v="long" title="Full HP, slots, uses; half hit dice back; one Exhaustion level off">Long rest</button></div>`
      :`${foesOut.length?`<button class="btn sm" data-tt="foeinit">Roll for ${foesOut.length} monster${foesOut.length>1?'s':''}</button>`:''}
       ${C.phase==='init'?`<div class="tt-surp"><span class="sub">Surprised (Disadvantage on initiative):</span>${party.filter(c=>(B.pcs||{})[c.id]).map(c=>[c.id,name(c.id)]).concat(Object.entries(B.foes||{}).filter(([,x])=>!x.hidden).map(([id,x])=>[id,x.name])).map(([id,n])=>`<button class="tt-chipb${window.TTX&&TTX.surprised&&TTX.surprised(id)?' on':''}" data-tt="surp" data-id="${esc(id)}">${esc(n)}</button>`).join('')}</div>`:''}
       ${C.phase==='init'?party.filter(c=>(B.pcs||{})[c.id]&&!(C.order||[]).some(o=>o.id===c.id)).map(c=>`<div class="tt-row tt-dminit"><span>${esc(name(c.id))}</span><input type="number" id="tt-di-${esc(c.id)}" placeholder="total"><button class="btn sm" data-tt="dminit" data-id="${esc(c.id)}">Set</button></div>`).join(''):''}
       <div class="tt-row">${C.phase==='init'?'<button class="btn sm primary" data-tt="cbegin">Begin the fight</button>':'<button class="btn sm primary" data-tt="cnext">Next turn</button>'}<button class="btn sm" data-tt="cend">End combat</button></div>`}</div>`:'';
  // the dice tray
  const trayC=trayOpen&&!tv?trayHTML():'';
  P.classList.toggle('tray-on',!!trayC);P.innerHTML=`${strip}<div class="tt-banner"></div>${turnBar}${window.TTX?window.TTX.over():''}${trayC}<div class="tt-title"><b>${esc(MAP.name)}</b><span>${esc(MAP.sub)}</span></div><div class="tt-top"><span></span>
    <div class="tt-tools"><button class="btn sm${mode==='measure'?' on':''}" data-tt="measure" title="Click two squares">Measure (M)</button><button class="btn sm${gridOn?' on':''}" data-tt="grid">Grid (G)</button><button class="btn sm" data-tt="top">Top view (T)</button><button class="btn sm" data-tt="reset">Reset view (R)</button>${me&&(B.pcs||{})[me]?'<button class="btn sm" data-tt="me">Find me (F)</button>':''}${window.TTX?TTX.tools():''}<button class="btn sm${trayOpen?' on':''}" data-tt="tray">Dice (X)</button><button class="btn sm${tv?' on':''}" data-tt="tv" title="Full screen with nothing hidden on show">TV view</button></div></div>
    ${err?`<div class="tt-err">${esc(err)}</div>`:''}
    <div class="tt-side">${initCard}${swapCard}${window.TTX?window.TTX.side():''}${circ}${dmC}${me&&!(B.pcs||{})[me]?`<button class="btn primary" data-tt="placeme">Put ${esc(name(me))} on the table</button>`:''}
      ${off.length&&isDM()&&!tv?`<div class="tt-off"><span class="sub">Not on the table: ${esc(off.map(c=>name(c.id)).join(', '))}</span><button class="btn sm" data-tt="placeall">Place the party at the west road</button></div>`:''}
      ${selBox}
      ${isDM()&&!tv?`<details class="tt-dm"${dmOpen?' open':''}><summary>DM · monsters and the table</summary><div class="tt-row">${PRESET.map((p,i)=>`<button class="btn sm" data-tt="add" data-i="${i}">+ ${esc(p.name)}</button>`).join('')}</div>
        <span class="sub">New monsters start hidden in the clearing; drag them where you want, then reveal.</span>
        <ul class="tt-foes">${Object.entries(f).map(([id,x])=>`<li><button class="tt-fn" data-tt="pick" data-id="${esc(id)}">${esc(x.name)}</button><span class="sub">${x.hidden?'hidden':'on the table'} · ${x.hp}/${x.max}</span></li>`).join('')||'<li class="sub">No monsters yet.</li>'}</ul>
        <div class="tt-row">${Object.values(HID.foes||{}).length?'<button class="btn sm primary" data-tt="revealall">Reveal all</button>':''}<button class="btn sm" data-tt="roof">${B.roof===false?'Put the roof back':'Lift the shack roof'}</button><button class="btn sm" data-tt="clear">Clear the table</button></div></details>`:''}
    </div>
    <div class="tt-help sub">Drag to slide · right-drag or Shift-drag to turn and tilt · scroll to zoom · Q/E turn 45°${me||isDM()?' · click your mini to move · drag it to pick it up':''}</div>`;
  if(sel&&hov)preview(hov)}
const DSHAPE={d4:'<path d="M12 3 21 19H3z"/>',d6:'<rect x="4" y="4" width="16" height="16" rx="2.5"/>',d8:'<path d="M12 2 21 12 12 22 3 12z"/>',d10:'<path d="M12 2 21 10 12 22 3 10z"/>',d12:'<path d="M12 2 21 8.5 17.5 20h-11L3 8.5z"/>',d20:'<path d="M12 2 21 7v10l-9 5-9-5V7z"/>'};
// what the roller's sheet adds, so they can see (and tap) the right bonus
const ABL=[['str','Str'],['dex','Dex'],['con','Con'],['int','Int'],['wis','Wis'],['cha','Cha']];
function sheetMods(id,kind){const c=(H().party()||[]).find(x=>x.id===id);if(!c)return[];const sc=c.scores||{},sv=c.saves||{};
  const am=k=>sc[k]!=null?Math.floor((+sc[k]-10)/2):null;
  if(kind==='hit')return c.toHit!=null?[{l:c.atkLabel||'To hit',v:+c.toHit}]:[];
  if(kind==='save')return ABL.filter(([k])=>sv[k]!=null).map(([k,l])=>({l:l+' save',v:+sv[k]}));
  if(kind==='check'){const o=ABL.filter(([k])=>am(k)!=null).map(([k,l])=>({l,v:am(k)}));if(c.init!=null)o.push({l:'Initiative',v:+c.init});return o}
  return []}
const PURPOSES=[['skill','Skill check'],['ability','Ability check'],['save','Saving throw'],['attack','Attack roll'],['damage','Damage'],['init','Initiative'],['plain','Just dice']];
function trayWho(){return isDM()&&tray.as?tray.as:myId()}
function trayInfoNow(){const t=tray;return window.TTX&&TTX.trayInfo?TTX.trayInfo(trayWho(),t.purpose,t.sub,t.target):{parts:[],dice:[],opt:[],adv:[],dis:[],subs:[],base:[{t:'d20',n:1}],kind:'check',dt:{},label:'Roll',total:0}}
// a new purpose: set the dice it uses, clear the extra bonus
function traySet(){const t=tray,info=trayInfoNow();t.sub=info.sub;const key=t.purpose+'|'+info.sub+'|'+trayWho();if(t.key===key)return info;t.key=key;
  Object.keys(t.dice).forEach(k=>t.dice[k]=0);info.base.concat(info.dice).forEach(d=>t.dice[d.t]=(t.dice[d.t]||0)+d.n);t.dt={...info.dt};t.mod=0;t.real='';t.crit=false;t.advSet=false;
  t.adv=info.adv.length&&!info.dis.length?'adv':info.dis.length&&!info.adv.length?'dis':'';return info}
function trayHTML(){const t=tray,party=H().party()||[];const info=traySet();const who=trayWho();const d20k=info.kind!=='dmg'&&info.kind!=='plain';
  if(!t.advSet)t.adv=info.adv.length&&!info.dis.length?'adv':info.dis.length&&!info.adv.length?'dis':'';
  const tgtOpts=Object.entries(B.foes||{}).map(([id,x])=>[id,x.name,x.ac]).concat(party.filter(c=>(B.pcs||{})[c.id]&&c.id!==who).map(c=>[c.id,nameOf(c.id),c.ac]));
  const tot=info.total+(+t.mod||0);const picked=Object.entries(t.dice).filter(([,n])=>n);
  const dsum=picked.map(([d,n])=>`${d==='d20'&&d20k&&t.adv?'d20 ('+(t.adv==='adv'?'Advantage':'Disadvantage')+')':(n*(t.crit?2:1))+d}`).join(' + ')||'no dice';
  return `<div class="tt-wtray"><div class="tt-wt-rim">
    <div class="tt-wt-a"><div class="tt-wt-head"><b>Dice tray</b><button class="tt-wt-x" data-tt="tray" title="Close">×</button></div>
      ${isDM()?`<label class="tt-in">Roll as <select id="tt-as"><option value="">DM</option>${party.map(c=>`<option value="${esc(c.id)}"${t.as===c.id?' selected':''}>${esc(nameOf(c.id))}</option>`).join('')}${Object.entries(B.foes||{}).map(([id,x])=>`<option value="${esc(id)}"${t.as===id?' selected':''}>${esc(x.name)}</option>`).join('')}</select></label>`:''}
      <label class="tt-in">Rolling for <select id="tt-for">${PURPOSES.map(([k,l])=>`<option value="${k}"${t.purpose===k?' selected':''}>${l}</option>`).join('')}</select></label>
      ${info.subs.length?`<select id="tt-sub" class="tt-sub">${info.subs.map(([k,l])=>`<option value="${esc(k)}"${info.sub===k?' selected':''}>${esc(l)}</option>`).join('')}</select>`:''}
      ${info.kind==='hit'?`<label class="tt-in">Target <select id="tt-tgt"><option value="">Pick one</option>${tgtOpts.map(([id,n,ac])=>`<option value="${esc(id)}"${t.target===id?' selected':''}>${esc(n)}${isDM()?` (AC ${ac})`:''}</option>`).join('')}<option value="ac"${t.target==='ac'?' selected':''}>Type an AC</option></select>${t.target==='ac'?`<input type="number" id="tt-vs" value="${esc(t.vs)}" placeholder="AC" class="tt-small">`:''}</label>`:''}
      ${isDM()?`<label class="tt-chk" title="Roll behind the DM screen: players don’t see it"><input type="checkbox" data-tt="thide"${t.hidden?' checked':''}> Only me (secret roll)</label>`:''}
      ${info.kind==='save'&&info.sub!=='death'?`<label class="tt-in">DC <input type="number" id="tt-vs" value="${esc(t.vs)}" class="tt-small" placeholder="if you know it"></label>`:''}</div>
    <div class="tt-felt"><div class="tt-dicerow">${Object.keys(DIE).map(d=>`<button class="tt-wd${t.dice[d]?' on':''}" data-tt="tadd" data-v="${d}" title="Click to add, right-click to remove"><svg viewBox="0 0 24 24">${DSHAPE[d]}</svg><span>${d}</span>${t.dice[d]?`<i>${d==='d20'&&d20k&&t.adv&&t.dice[d]===1?2:t.dice[d]}</i>`:''}</button>`).join('')}</div>
      ${info.kind==='dmg'&&picked.length?`<div class="tt-dts">${picked.map(([d,n])=>`<label class="tt-dt"><span>${n*(t.crit?2:1)}${d}</span><select data-tt="tdt" data-v="${d}">${DTYPES.map(x=>`<option${(t.dt[d]||'slashing')===x?' selected':''}>${x}</option>`).join('')}</select></label>`).join('')}</div>`:''}
      ${d20k?`<div class="tt-seg">${[['','Normal'],['adv','Advantage'],['dis','Disadv.']].map(([k,l])=>`<button class="${t.adv===k?'on':''}" data-tt="tadv" data-v="${k}">${l}</button>`).join('')}</div>`:info.kind==='dmg'?`<label class="tt-chk"><input type="checkbox" data-tt="tcrit"${t.crit?' checked':''}> Critical hit (dice ×2)</label>`:''}</div>
    <div class="tt-wt-c"><div class="tt-sum"><b>${esc(info.label)}</b>: ${esc(dsum)}${info.parts.map(p=>` <span class="tt-pt">${p.v<0?'−':'+'} ${Math.abs(p.v)} ${esc(p.l)}</span>`).join('')}${+t.mod?` <span class="tt-pt">${t.mod<0?'−':'+'} ${Math.abs(t.mod)} other</span>`:''} <b class="tt-tot">= ${esc(dsum)} ${tot<0?'−':'+'} ${Math.abs(tot)}</b></div>
      ${info.adv.length||info.dis.length?`<div class="tt-why">${info.adv.length?`Advantage: ${esc(info.adv.join(', '))}. `:''}${info.dis.length?`Disadvantage: ${esc(info.dis.join(', '))}.`:''}</div>`:''}
      ${info.note?`<div class="tt-why">${esc(info.note)}</div>`:''}
      ${info.opt.length?`<div class="tt-mods">${info.opt.map((x,i)=>`<button class="tt-mod" data-tt="topt" data-v="${i}" title="${x.t?'Adds a '+x.t:'Turns on Advantage'}">${esc(x.l)}${x.t?' +'+x.t:''}</button>`).join('')}</div>`:''}
      <div class="tt-row"><label class="tt-in">Other bonus <input type="number" id="tt-mod" value="${t.mod}" class="tt-small"></label><label class="tt-in tt-grow">Real dice <input id="tt-real" value="${esc(t.real)}" placeholder="${d20k?(t.adv?'both d20s: 14, 6':'your d20'):'each die: 3, 5, 6'}"></label><button class="btn primary" data-tt="troll">${(t.real||'').trim()?'Add it up':'Roll'}</button></div></div>
  </div></div>`}
function readTray(){const q=s=>el.querySelector(s);const v=x=>q(x)?q(x).value:undefined;if(v('#tt-mod')!==undefined)tray.mod=+v('#tt-mod')||0;if(v('#tt-vs')!==undefined)tray.vs=v('#tt-vs');if(v('#tt-tgt')!==undefined)tray.target=v('#tt-tgt');if(v('#tt-as')!==undefined)tray.as=v('#tt-as');if(v('#tt-real')!==undefined)tray.real=v('#tt-real');if(v('#tt-for')!==undefined)tray.purpose=v('#tt-for');if(v('#tt-sub')!==undefined)tray.sub=v('#tt-sub')}
function trayRoll(){readTray();const t=tray;const who=trayWho();const party=H().party()||[];const info=trayInfoNow();const d20k=info.kind!=='dmg'&&info.kind!=='plain';
  let spec=Object.entries(t.dice).filter(([,n])=>n).map(([d,n])=>({t:d,n:d==='d20'&&d20k&&t.adv&&n===1?2:n*(info.kind==='dmg'&&t.crit?2:1)}));
  if(!spec.length){H().toast('Add some dice first.',true);return}
  let vs=null,target='';if(info.kind==='hit'){if(t.target==='ac')vs=+t.vs||null;else if(t.target){const f=(B.foes||{})[t.target];const c=party.find(x=>x.id===t.target);vs=f?f.ac:c?+c.ac:null;target=nameOf(t.target)}}
  if(info.kind==='save')vs=+t.vs||null;if(info.sub==='death')vs=10;
  let values=null;const real=(t.real||'').trim();if(real){const nums=real.split(/[ ,]+/).map(Number).filter(n=>n>0);const need=spec.reduce((a,x)=>a+x.n,0);if(nums.length!==need){H().toast(`Type ${need} number${need>1?'s':''}, one for each die (${spec.map(x=>x.n+x.t).join(' + ')}).`,true);return}
    let i=0;values=[];spec.forEach(x=>{for(let k=0;k<x.n;k++)values.push({t:x.t,v:Math.min(DIE[x.t].n,nums[i++])})})}
  const dice=values||rollValues(spec);dice.forEach(d=>{if(info.kind==='dmg')d.dt=t.dt[d.t]||'slashing'});
  const tr=el.querySelector('.tt-wtray'),from=tr?groundAt(tr):null;const tgtPos=t.target&&t.target!=='ac'?posOf(t.target):null;
  const col=who&&isPC(who)&&H().crestCol?H().crestCol(who):'#7a2a2a';const mod=info.total+(+t.mod||0);
  const why=info.label+(info.parts.length||+t.mod?' ('+info.parts.map(p=>`${sg(p.v)} ${p.l}`).concat(+t.mod?[`${sg(+t.mod)} other`]:[]).join(', ')+')':'');
  const r=rollAndSend([],mod,why,{values:dice,kind:info.kind==='plain'?'check':info.kind,adv:d20k?t.adv:'',vs,target,crit:t.crit,who:who?nameOf(who):'DM',whoId:who||'',col,typed:!!values,from,at:tgtPos||(who&&posOf(who))||null});
  t.real='';const ri=el.querySelector('#tt-real');if(ri)ri.value='';if(isDM()&&t.hidden)H().toast('Hidden roll: only you saw it.');else pOp('roll',{roll:r});panel()}
function groundAt(node){const r=node.getBoundingClientRect(),c=cv.getBoundingClientRect();const ev={clientX:Math.max(c.left+20,Math.min(c.right-20,r.left+r.width/2)),clientY:Math.max(c.top+20,Math.min(c.bottom-20,r.top-10))};const rc=ray();rc.setFromCamera(ndc(ev),cam);const v=new T.Vector3();if(!rc.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),v))return null;return {x:Math.max(.5,Math.min(W-.5,v.x)),z:Math.max(.5,Math.min(D-.5,v.z))}}
function freeNear(sx,sz){const occ=occupied();for(let r=0;r<8;r++)for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){const x=sx+dx,z=sz+dz;if(canStand(x,z,1)&&!occ[key(x,z)])return {x,z}}return {x:sx,z:sz}}
function onUI(ev){const b=ev.target.closest('[data-tt]');if(!b)return;const a=b.dataset.tt,id=b.dataset.id;if(window.TTX&&window.TTX.ui(a,b,ev))return;
  if(a==='measure'){mode=mode==='measure'?'move':'measure';meas=null;measObj=clearObj(measObj);if(mode==='measure')deselect();panel()}
  else if(a==='tray'){readTray&&trayOpen&&readTray();trayOpen=!trayOpen;panel()}
  else if(a==='tadd'){readTray();tray.dice[b.dataset.v]=Math.min(12,(tray.dice[b.dataset.v]||0)+1);panel()}
  else if(a==='thide'){readTray();tray.hidden=!tray.hidden;panel()}
  else if(a==='topt'){readTray();const x=trayInfoNow().opt[+b.dataset.v];if(x){if(x.t)tray.dice[x.t]=(tray.dice[x.t]||0)+1;if(x.adv){tray.adv='adv';tray.advSet=true}}panel()}
  else if(a==='tmod'){readTray();tray.mod=+b.dataset.v;tray.why=b.dataset.l;const mi=el.querySelector('#tt-mod');if(mi)mi.value=tray.mod;panel()}else if(a==='tadv'){readTray();tray.advSet=true;tray.adv=b.dataset.v;panel()}
  else if(a==='tcrit'){readTray();tray.crit=b.checked;panel()}
  else if(a==='tclear'){Object.keys(tray.dice).forEach(k=>tray.dice[k]=0);tray.real='';tray.mod=0;tray.vs='';tray.crit=false;panel()}
  else if(a==='troll')trayRoll();
  else if(a==='initroll'){const c=(H().party()||[]).find(x=>x.id===myId());const mod=+c.init||0,adv=hasAdvInit(c),sur=!!(window.TTX&&TTX.surprised&&TTX.surprised(myId()));const md=adv&&!sur?'adv':sur&&!adv?'dis':'';const r=rollAndSend([{t:'d20',n:md?2:1}],mod,sur?'Surprised: Disadvantage':'',{kind:'init',adv:md});setTimeout(()=>pOp('init',{total:r.total,dex:dexMod(c),roll:r}),300)}
  else if(a==='inittype'){const v=+((el.querySelector('#tt-d20')||{}).value||0);if(!(v>=1&&v<=20)){H().toast('Type the number on your d20 (1 to 20).',true);return}const c=(H().party()||[]).find(x=>x.id===myId());const mod=+c.init||0;
    const r=rollAndSend([],mod,'',{kind:'init',typed:true,values:[{t:'d20',v}]});pOp('init',{total:r.total,dex:dexMod(c),roll:r})}
  else if(a==='swap'){const w=(el.querySelector('#tt-swapw')||{}).value;if(w)pOp('swap',{id:myId(),with:w},`Swapped places with ${nameOf(w)}`)}
  else if(a==='dminit'){const v=+((el.querySelector('#tt-di-'+id)||{}).value||0);if(!v){H().toast('Type their initiative total.',true);return}const c=(H().party()||[]).find(x=>x.id===id)||{};dm('init',{id,kind:'pc',total:v,dex:dexMod(c)})}
  else if(a==='foeinit'){const C=CB();const out=Object.entries(B.foes||{}).filter(([fid])=>!(C.order||[]).some(o=>o.id===fid));if(!out.length)return;
    const r=rollAndSend(out.map(()=>({t:'d20',n:1})),0,'Initiative',{who:'DM',col:'#7a2a2a',names:out.map(([,x])=>x.name),cols:out.map(()=>'#8a2a2a'),at:{x:cam3.tx-.5,z:cam3.tz-.5}});
    const sur=out.map(([fid])=>!!(window.TTX&&TTX.surprised&&TTX.surprised(fid)));const second=rollValues(out.map(()=>({t:'d20',n:1})));
    r.dice.forEach((d,i)=>{d.mod=+out[i][1].init||0;if(sur[i])d.v=Math.min(d.v,second[i].v)});const list=out.map(([fid,x],i)=>({id:fid,kind:'foe',total:r.dice[i].v+(+x.init||0),dex:+x.init||0}));r.total=list.reduce((s,x)=>s+x.total,0);
    setTimeout(()=>dm('inits',{list,roll:r}),300)}
  else if(a==='initdel')dm('init_del',{id});
  else if(a==='rest'){if(window.TTX&&TTX.rest)TTX.rest(b.dataset.v)}
  else if(a==='surp'){if(window.TTX&&TTX.toggleSurp)TTX.toggleSurp(b.dataset.id)}
  else if(a==='cstart')dm('combat_start',{},'Initiative called');else if(a==='cbegin')dm('combat_begin',{},'The fight begins');else if(a==='cnext')dm('next');
  else if(a==='cend'){if(Date.now()-clearArm<4000){dm('combat_end',{},'Combat over');clearArm=0}else{clearArm=Date.now();H().toast('Click End combat again to finish the fight.')}}
  else if(a==='use'){pOp('use',{id:curId()&&b.dataset.v!=='reaction'?curId():(isDM()?curId():myId()),what:b.dataset.v,on:b.dataset.on==='true'})}
  else if(a==='undash'){pOp('use',{id:curId(),what:'dash',on:false,speed:baseSpeed(curId())},'Dash undone')}
  else if(a==='dash'){pOp('use',{id:curId(),what:'dash',on:true},'Dashing: double movement')}
  else if(a==='undo'){pOp('undo',{},'Move undone');deselect()}
  else if(a==='endturn'){deselect();if(isDM()&&curId()!==myId())dm('next');else pOp('end',{})}
  else if(a==='mm'){mmode=b.dataset.v;if(sel)select(sel)}
  else if(a==='jx2'){jx2=!jx2;if(sel)select(sel)}
  else if(a==='grid'){gridOn=!gridOn;const g=root.getObjectByName('grid');if(g)g.visible=gridOn;dirty=true;panel()}
  else if(a==='top'){camAnim({pitch:CAMO.maxPitch},260)}
  else if(a==='reset'){camAnim({tx:W/2,tz:D/2,yaw:cam3.yaw-wrapA(cam3.yaw),pitch:Math.PI/4,dist:CAMO.dist},380)}
  else if(a==='me'){const p=(B.pcs||{})[myId()];if(p)flyTo(p.x+.5,p.z+.5,Math.min(cam3.dist,22))}
  else if(a==='tv'){tv=!tv;if(tv&&el.requestFullscreen)el.requestFullscreen().catch(()=>{});else if(!tv&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});el.classList.toggle('tv',tv);deselect();syncMinis();panel();setTimeout(resize,200)}
  else if(a==='placeme'){const s=MAP.start[(H().party()||[]).findIndex(c=>c.id===myId())]||MAP.start[0];const p=freeNear(s[0],s[1]);pMove(myId(),{...p,face:Math.PI/2})}
  else if(a==='placeall'){(async()=>{for(const [i,c] of (H().party()||[]).entries()){if((B.pcs||{})[c.id])continue;const s=MAP.start[i%MAP.start.length];const p=freeNear(s[0],s[1]);B.pcs={...(B.pcs||{}),[c.id]:{...p}};await send('dm_board',{pin:H().pin(),bid:BID(),op:'pc_move',a:{id:c.id,...p,face:Math.PI/2}})}})()}
  else if(a==='add'){const p=PRESET[+b.dataset.i];const n=Object.values(allFoes()).filter(x=>x.name.startsWith(p.name)).length;const pos=freeNear(14,12);dm('foe_add',{...p,name:n?`${p.name} ${n+1}`:p.name,...pos,face:-Math.PI/2},`${p.name} added, hidden`)}
  else if(a==='reveal')dm('reveal',{id},'Revealed');else if(a==='revealall')dm('reveal',{id:'*'},'All revealed');else if(a==='hide')dm('hide',{id},'Hidden again');
  else if(a==='del'){dm('foe_del',{id},'Removed');deselect()}
  else if(a==='hp'){const f=allFoes()[id];if(f)dm('foe_hp',{id,hp:Math.max(0,Math.min(f.max,f.hp+(+b.dataset.d)))})}
  else if(a==='roof')dm('roof',{on:B.roof===false});else if(a==='clear'){if(confirmClear())Promise.resolve(window.TTX&&TTX.afterClear?TTX.afterClear():0).then(()=>dm('reset',{},'Table cleared'))}
  else if(a==='pick'){select(id);const p=posOf(id);if(p)flyTo(p.x+.5,p.z+.5)}}
let clearArm=0;function confirmClear(){if(Date.now()-clearArm<4000)return true;clearArm=Date.now();H().toast('Click Clear the table again to take every mini off.');return false}

/* ---------------- 3D dice ----------------
   The number is chosen first, fairly. Then the throw is simulated (tumbling, bouncing off the ground, trees, walls,
   boulders and minis), and the faces are numbered so the die comes to rest showing that number.
   Every screen runs the same throw from the same seed. */
const DIE={d4:{n:4,s:.34},d6:{n:6,s:.3},d8:{n:8,s:.32},d10:{n:10,s:.32},d12:{n:12,s:.34},d20:{n:20,s:.36}};
const dieGeoCache={};
function dieShape(t){if(dieGeoCache[t])return dieGeoCache[t];const s=DIE[t].s;let geo,faces=[];
  if(t==='d10'){const a=s*1.05,b=s*.105,P=[[0,a,0],[0,-a,0]];for(let k=0;k<5;k++){const u=k*2*Math.PI/5;P.push([Math.cos(u)*s,b,Math.sin(u)*s])}for(let k=0;k<5;k++){const u=k*2*Math.PI/5+Math.PI/5;P.push([Math.cos(u)*s,-b,Math.sin(u)*s])}
    const U=k=>2+(k%5),L=k=>7+(k%5),pos=[],fid=[];const tri=(i,j,k,f)=>{[i,j,k].forEach(v=>pos.push(...P[v]));fid.push(f)};
    for(let k=0;k<5;k++){tri(0,U(k+1),L(k),k);tri(0,L(k),U(k),k);tri(1,L(k),U(k+1),5+k);tri(1,L(k+1),U(k+1),5+k)}
    geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.computeVertexNormals();
    for(let f=0;f<10;f++){const vs=[];fid.forEach((ff,i)=>{if(ff===f)for(let j=0;j<3;j++)vs.push(new T.Vector3(pos[(i*3+j)*3],pos[(i*3+j)*3+1],pos[(i*3+j)*3+2]))});faces.push(vs)}}
  else{geo=t==='d4'?new T.TetrahedronGeometry(s):t==='d6'?new T.BoxGeometry(s*1.15,s*1.15,s*1.15):t==='d8'?new T.OctahedronGeometry(s):t==='d12'?new T.DodecahedronGeometry(s):new T.IcosahedronGeometry(s);
    geo=geo.toNonIndexed();geo.computeVertexNormals();const p=geo.attributes.position,groups=[];
    for(let i=0;i<p.count;i+=3){const a=new T.Vector3().fromBufferAttribute(p,i),b=new T.Vector3().fromBufferAttribute(p,i+1),c=new T.Vector3().fromBufferAttribute(p,i+2);const n=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      let g=groups.find(g=>g.n.dot(n)>.999);if(!g){g={n,vs:[]};groups.push(g)}[a,b,c].forEach(v=>{if(!g.vs.some(w=>w.distanceToSquared(v)<1e-8))g.vs.push(v)})}
    faces=groups.map(g=>g.vs)}
  const F=faces.map(vs=>{const c=vs.reduce((m,v)=>m.add(v),new T.Vector3()).multiplyScalar(1/vs.length);const n=c.clone().normalize();
    // a true face normal (the centre direction is close enough for every die here, and exact for the regular solids)
    return {c,n,vs}});
  const verts=[];const p=geo.attributes.position;for(let i=0;i<p.count;i++){const v=new T.Vector3().fromBufferAttribute(p,i);if(!verts.some(w=>w.distanceToSquared(v)<1e-8))verts.push(v)}
  const R=Math.max(...verts.map(v=>v.length()));return dieGeoCache[t]={geo,F,verts,R}}
const numTex={};
function numberTex(txt,ink){const k=txt+'|'+ink;if(numTex[k])return numTex[k];const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');x.fillStyle=ink;x.font='800 92px "Alegreya Sans",system-ui,sans-serif';x.lineWidth=10;x.strokeStyle='rgba(0,0,0,.55)';x.strokeText(txt,64,70);x.textAlign='center';x.textBaseline='middle';x.fillText(txt,64,70);
  if(txt==='6'||txt==='9')x.fillRect(40,108,48,7);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return numTex[k]=t}
// dice show bigger than they roll, and bigger still when the camera is far away
const diceK=()=>Math.max(1.6,Math.min(3.4,cam3.dist/18));
function makeDie(t,col,labels){const S=dieShape(t),g=new T.Group();g.userData.R=S.R;const body=new T.Mesh(S.geo,new T.MeshStandardMaterial({color:col,roughness:.35,metalness:.05,flatShading:true}));body.castShadow=true;g.add(body);
  const ink='#fff8e0',sz=S.R*(t==='d20'?.55:t==='d12'?.62:t==='d4'?.42:t==='d10'?.6:.72);
  const put=(txt,pos,n,up)=>{const m=new T.Mesh(new T.PlaneGeometry(sz,sz),new T.MeshBasicMaterial({map:numberTex(txt,ink),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}));
    const z=n.clone().normalize(),y=up.clone().sub(z.clone().multiplyScalar(up.dot(z))).normalize(),x=y.clone().cross(z);m.matrix.makeBasis(x,y,z);m.matrix.setPosition(pos.clone().add(z.clone().multiplyScalar(.003)));m.matrixAutoUpdate=false;g.add(m)};
  if(t==='d4'){S.F.forEach(f=>{const n=f.vs[0].clone().sub(f.c).cross(f.vs[1].clone().sub(f.c)).normalize();const nn=n.dot(f.c)<0?n.negate():n;f.vs.forEach(v=>{const vi=S.verts.findIndex(w=>w.distanceToSquared(v)<1e-8);put(String(labels[vi]),f.c.clone().lerp(v,.55),nn,v.clone().sub(f.c))})})}
  else S.F.forEach((f,i)=>put(String(labels[i]),f.c,f.n,f.vs[0].clone().sub(f.c)));
  return g}
function obstacles(){const L=[];for(let z=0;z<D;z++)for(let x=0;x<W;x++){const t=MAP.g[z][x];if(t==='tree')L.push({k:'cyl',x:x+.5,z:z+.5,r:.24,h:2.4});else if(t==='rock')L.push({k:'cyl',x:x+.5,z:z+.5,r:.42,h:.5});else if(t==='wall')L.push({k:'box',x0:x,x1:x+1,z0:z,z1:z+1,h:1.5})}
  Object.entries(minis).forEach(([id,m])=>{const big=m.big||1;L.push({k:'cyl',x:m.g.position.x,z:m.g.position.z,r:.42*big,h:1.25*big,id,y0:m.g.position.y})});
  L.push({k:'box',x0:-5,x1:0,z0:-5,z1:D+5,h:6},{k:'box',x0:W,x1:W+5,z0:-5,z1:D+5,h:6},{k:'box',x0:-5,x1:W+5,z0:-5,z1:0,h:6},{k:'box',x0:-5,x1:W+5,z0:D,z1:D+5,h:6});return L}
function simulate(dice,seed,tx,tz,sx,sz){if(sx!=null){const dx=sx-tx,dz=sz-tz,L=Math.hypot(dx,dz);if(L>4.2){sx=tx+dx/L*4.2;sz=tz+dz/L*4.2}}const R=rng(seed||1),obs=obstacles(),dt=1/120,g=-30,frames=[],hits=[];
  const ang=R()*Math.PI*2,dir=new T.Vector3(Math.cos(ang),0,Math.sin(ang));
  const bods=dice.map((d,i)=>{const S=dieShape(d.t);const off=new T.Vector3((R()-.5)*1.4,0,(R()-.5)*1.4);let p=sx!=null?new T.Vector3(sx,2.4+R()*.5,sz).add(off.multiplyScalar(.5)):new T.Vector3(tx,2.6+R()*.6,tz).add(dir.clone().multiplyScalar(3.6)).add(off.multiplyScalar(.6));p.x=Math.max(.8,Math.min(W-.8,p.x));p.z=Math.max(.8,Math.min(D-.8,p.z));
    const v=new T.Vector3(tx,0,tz).sub(p).setY(0).normalize().multiplyScalar(5+R()*2.5);v.y=1.2+R()*1.5;
    const q=new T.Quaternion().setFromEuler(new T.Euler(R()*6,R()*6,R()*6));const w=new T.Vector3((R()-.5)*30,(R()-.5)*30,(R()-.5)*30);
    return {S,p,v,q,w,still:0,done:false,I:.4*S.R*S.R}});
  const wv=new T.Vector3(),r=new T.Vector3(),vr=new T.Vector3(),n=new T.Vector3(),tmp=new T.Vector3(),tmp2=new T.Vector3();
  const impulse=(b,r,n,e,mu)=>{vr.copy(b.w).cross(r).add(b.v);const vn=vr.dot(n);if(vn>=0)return 0;const rn=tmp.copy(r).cross(n);const den=1+rn.lengthSq()/b.I;const j=-(1+e)*vn/den;
    b.v.addScaledVector(n,j);b.w.add(tmp2.copy(r).cross(n).multiplyScalar(j/b.I));
    vr.copy(b.w).cross(r).add(b.v);const vt=vr.clone().sub(n.clone().multiplyScalar(vr.dot(n)));const vtl=vt.length();if(vtl>1e-4){const t=vt.multiplyScalar(1/vtl);const rt=tmp.copy(r).cross(t);const dent=1+rt.lengthSq()/b.I;const jt=Math.max(-mu*j,Math.min(mu*j,-vtl/dent));b.v.addScaledVector(t,jt);b.w.add(tmp2.copy(r).cross(t).multiplyScalar(jt/b.I))}return j};
  for(let step=0;step<1100;step++){let moving=false;
    for(const b of bods){if(b.done)continue;moving=true;b.v.y+=g*dt;b.p.addScaledVector(b.v,dt);const wl=b.w.length();if(wl>1e-6){const dq=new T.Quaternion().setFromAxisAngle(tmp.copy(b.w).multiplyScalar(1/wl),wl*dt);b.q.premultiply(dq).normalize()}
      // the ground: every corner of the die
      let pen=0;n.set(0,1,0);for(const lv of b.S.verts){wv.copy(lv).applyQuaternion(b.q).add(b.p);if(wv.y<0){pen=Math.max(pen,-wv.y);r.copy(wv).sub(b.p);impulse(b,r,n,.32,.55)}}if(pen)b.p.y+=pen;
      // trees, walls, boulders and minis: the die as a ball
      const rs=b.S.R*.8;for(const o of obs){if(o.k==='cyl'){if(b.p.y-rs>o.h+(o.y0||0))continue;const dx=b.p.x-o.x,dz=b.p.z-o.z,dd=Math.hypot(dx,dz),lim=o.r+rs;if(dd<lim&&dd>1e-6){n.set(dx/dd,0,dz/dd);b.p.addScaledVector(n,lim-dd);r.copy(n).multiplyScalar(-rs);if(impulse(b,r,n,.45,.3)>.6&&o.id)hits.push([frames.length,o.id,n.x,n.z])}}
        else{const cx=Math.max(o.x0,Math.min(o.x1,b.p.x)),cy=Math.max(0,Math.min(o.h,b.p.y)),cz=Math.max(o.z0,Math.min(o.z1,b.p.z));n.set(b.p.x-cx,b.p.y-cy,b.p.z-cz);const dd=n.length();if(dd<rs&&dd>1e-6){n.multiplyScalar(1/dd);b.p.addScaledVector(n,rs-dd);r.copy(n).multiplyScalar(-rs);impulse(b,r,n,.4,.3)}}}
      b.v.multiplyScalar(.999);b.w.multiplyScalar(.995);
      if(b.v.length()<.22&&b.w.length()<.6&&b.p.y<b.S.R*1.25)b.still++;else b.still=0;if(b.still>24||step>720)b.done=true}
    // dice knock into each other
    for(let i=0;i<bods.length;i++)for(let j=i+1;j<bods.length;j++){const a=bods[i],c=bods[j];n.copy(a.p).sub(c.p);const dd=n.length(),lim=(a.S.R+c.S.R)*.78;if(dd<lim&&dd>1e-6){n.multiplyScalar(1/dd);const push=(lim-dd)/2;a.p.addScaledVector(n,push);c.p.addScaledVector(n,-push);const rv=tmp.copy(a.v).sub(c.v).dot(n);if(rv<0){a.v.addScaledVector(n,-rv*.8);c.v.addScaledVector(n,rv*.8);a.done=c.done=false;a.still=c.still=0}}}
    if(step%2===0)frames.push(bods.map(b=>[b.p.x,b.p.y,b.p.z,b.q.x,b.q.y,b.q.z,b.q.w]));if(!moving)break}
  frames.push(bods.map(b=>[b.p.x,b.p.y,b.p.z,b.q.x,b.q.y,b.q.z,b.q.w]));
  // which face (or, for a d4, which corner) ended up on top
  const ups=bods.map((b,i)=>{const t=dice[i].t,S=b.S;if(t==='d4'){let best=0,by=-9;S.verts.forEach((v,k)=>{const y=v.clone().applyQuaternion(b.q).y;if(y>by){by=y;best=k}});return best}
    let best=0,by=-9;S.F.forEach((f,k)=>{const y=f.n.clone().applyQuaternion(b.q).y;if(y>by){by=y;best=k}});return best});
  return {frames,hits,ups}}
// number the faces so the top one shows the value
function labelsFor(t,up,v,seed){const n=DIE[t].n,R=rng(seed),others=[];for(let k=1;k<=n;k++)if(k!==v)others.push(k);for(let i=others.length-1;i>0;i--){const j=Math.floor(R()*(i+1));[others[i],others[j]]=[others[j],others[i]]}
  const L=[];let o=0;for(let k=0;k<n;k++)L.push(k===up?v:others[o++]);return L}
let rolling=[];
function clearOld(){rolling.forEach(R=>root.remove(R.grp));rolling.length=0}
function throwDice(roll,onDone){if(!ready)return;clearOld();const dice=roll.dice||[];if(!dice.length)return;const t0=dice[0];const tx=t0.tx??cam3.tx,tz=t0.tz??cam3.tz;
  const sim=simulate(dice,roll.seed,tx,tz,roll.sx??null,roll.sz??null);const grp=new T.Group();root.add(grp);
  const col=roll.col||'#7a2a2a';const meshes=dice.map((d,i)=>{const lab=labelsFor(d.t,sim.ups[i],d.v,(roll.seed||1)+i*7);const m=makeDie(d.t,d.col||col,lab);grp.add(m);return m});
  rolling.push({roll,sim,grp,meshes,t:0,fi:0,hitI:0,onDone,shown:false,end:null});dirty=true}
function stepDice(dt){for(let k=rolling.length-1;k>=0;k--){const R=rolling[k];R.t+=dt;const fi=Math.min(R.sim.frames.length-1,Math.floor(R.t*60));const fr=R.sim.frames[fi];
    {const dk=diceK();R.meshes.forEach((m,i)=>{const f=fr[i];if(f){const r=(m.userData.R||.35);m.scale.setScalar(dk);m.position.set(f[0],f[1]+r*(dk-1),f[2]);m.quaternion.set(f[3],f[4],f[5],f[6])}})}
    while(R.hitI<R.sim.hits.length&&R.sim.hits[R.hitI][0]<=fi){const [,id,nx,nz]=R.sim.hits[R.hitI++];const m=minis[id];if(m){m.wob={t:0,ax:nx,az:nz}}}
    if(fi>=R.sim.frames.length-1&&!R.shown&&(R.roll.dice||[]).some(d=>d.nm)){R.shown=true;R.end=R.t;R.roll.dice.forEach((d,i)=>{const m=R.meshes[i];const l=labelSprite(`${d.nm} ${d.v+(d.mod||0)}`,d.col||'#b8423a');l.position.set(m.position.x,m.position.y+.5*diceK(),m.position.z);R.grp.add(l)});R.onDone&&R.onDone()}
    if(fi>=R.sim.frames.length-1&&!R.shown){R.shown=true;R.end=R.t;const r=R.roll,st=rollStages(r),tx=st[0];R.stage2=st[1]||null;const lab=onTop(labelSprite(tx.main,tx.col,{t:tx.sub,c:'#ffe08a'}));R.lab=lab;
      const c=R.meshes.reduce((a,m)=>a.add(m.position),new T.Vector3()).multiplyScalar(1/R.meshes.length);lab.position.set(c.x,c.y+1.6,c.z);lab.scale.multiplyScalar(1.15);R.grp.add(lab);R.onDone&&R.onDone()}
    if(R.stage2&&R.end!=null&&R.t-R.end>1.8){const t2=R.stage2;R.stage2=null;const l2=onTop(labelSprite(t2.main,t2.col,{t:t2.sub,c:'#ffe08a'}));l2.position.copy(R.lab.position);l2.scale.copy(R.lab.scale);R.grp.remove(R.lab);R.grp.add(l2);R.lab=l2}
    if(R.end!=null&&R.t-R.end>6.5){root.remove(R.grp);rolling.splice(k,1)}dirty=true}
  Object.values(minis).forEach(m=>{if(!m.wob)return;m.wob.t+=dt;const a=Math.exp(-m.wob.t*5)*Math.sin(m.wob.t*28)*.18;m.g.children[0].rotation.set(-m.wob.az*a,0,m.wob.ax*a);if(m.wob.t>1.2){m.g.children[0].rotation.set(0,0,0);m.wob=null}dirty=true})}
const DTYPES=['slashing','piercing','bludgeoning','fire','cold','lightning','thunder','acid','poison','necrotic','radiant','force','psychic'];
// two stages: the arithmetic first, then the verdict a moment later
function rollStages(r){const ds=r.dice||[];const d20s=ds.filter(d=>d.t==='d20').map(d=>d.v);const kept=r.adv==='adv'?Math.max(...d20s):r.adv==='dis'?Math.min(...d20s):d20s[0];
  const m=+r.mod||0,ms=m?` ${m>0?'+':'−'} ${Math.abs(m)}`:'';const advTxt=r.adv&&d20s.length>1?` (${r.adv==='adv'?'adv':'dis'}: ${d20s.join(', ')})`:'';const who=r.who||'';
  if(r.kind==='hit'||r.kind==='save'){const a={main:`${kept}${ms} = ${r.total}`,col:'#ffe08a',sub:`${who}${r.kind==='hit'?' to hit'+(r.target?' '+r.target:''):' '+(r.why||'save')}${advTxt}`};return [a,rollText(r)]}
  if(r.kind==='dmg'){const dice=ds.map(d=>d.v).join(' + ');const tot=r.total;const a={main:`${dice}${ms} = ${tot}`,col:'#ffe08a',sub:`${who}: damage dice${r.target?' → '+r.target:''}`};return [a,rollText(r)]}
  return [rollText(r)]}
function onTop(l){l.renderOrder=999;l.material.depthTest=false;l.material.depthWrite=false;return l}
function rollText(r){const ds=r.dice||[],mod=r.mod?` ${r.mod>0?'+':'−'} ${Math.abs(r.mod)}`:'';const why=r.why?` · ${r.why}`:'';
  const d20s=ds.filter(d=>d.t==='d20').map(d=>d.v);const kept=r.adv==='adv'?Math.max(...d20s):r.adv==='dis'?Math.min(...d20s):d20s[0];
  const advTxt=r.adv&&d20s.length>1?` (${r.adv==='adv'?'advantage':'disadvantage'}: ${d20s.join(', ')})`:'';
  if(r.kind==='hit'){const showAC=isDM()&&!tv;return {main:r.crit?'CRITICAL HIT':r.ok?'HIT':'MISS',col:r.ok?'#3aa55a':'#c8402e',sub:`${r.who}: ${r.total} to hit${showAC&&r.vs?` vs AC ${r.vs}`:''}${r.target?' on '+r.target:''}${advTxt}`}}
  if(r.kind==='save')return {main:r.ok?'SAVED':'FAILED',col:r.ok?'#3aa55a':'#c8402e',sub:`${r.who}: ${r.total} vs DC ${r.vs}${why}${advTxt}`};
  if(r.kind==='dmg'){const parts=(r.parts||[]).filter(p=>p.v).map(p=>`${p.v} ${p.t}`).join(' + ');return {main:`${r.final!=null?r.final:r.total} damage${r.crit?' (crit)':''}`,col:'#e0703a',sub:`${parts||r.who}${r.final!=null&&r.final!==r.total?` (after ${r.why2||'resistance'})`:''}${r.target?' → '+r.target:''}`}}
  return {main:`${r.total}`,col:r.col||'#ffe08a',sub:`${r.who}: ${r.kind==='init'?'initiative ':''}${d20s.length&&r.adv?kept:ds.map(d=>d.v).join(' + ')}${mod}${why}${advTxt}`}}
function rollValues(spec){const out=[];spec.forEach(({t,n})=>{for(let i=0;i<n;i++){const a=new Uint32Array(1);crypto.getRandomValues(a);out.push({t,v:1+(a[0]%DIE[t].n)})}});return out}

/* ---------------- loop ---------------- */
let lastT=0,actRing=null;function loop(t){raf=requestAnimationFrame(loop);if(!visible)return;const dt=Math.min(.05,(t-lastT)/1000||0);lastT=t;
  if(waterTex){waterTex.offset.y-=dt*.08;dirty=true}
  for(let i=anims.length-1;i>=0;i--){const a=anims[i];a.t+=dt;const k=Math.min(1,a.t/a.dur),n=a.pts.length-1,f=k*n,s=Math.min(n-1,Math.floor(f)),u=f-s;const p=a.pts[s].clone().lerp(a.pts[s+1],u);
    const flyY=a.fly?1.1:0,baseY=a.from+(flyY-a.from)*Math.min(1,k*1.5);
    a.m.g.position.set(p.x,a.jump?Math.sin(k*Math.PI)*Math.min(2.2,.4+a.far*.22):baseY+(a.fly?Math.sin(t/300)*.05:Math.abs(Math.sin(u*Math.PI))*.18),p.z);const d=a.pts[s+1].clone().sub(a.pts[s]);if(d.lengthSq()>0)a.m.g.rotation.y=Math.atan2(d.x,d.z);if(k>=1){a.m.g.position.y=a.fly?1.1:0;setShadow(a.m);if(a.face!=null)a.m.g.rotation.y=a.face;anims.splice(i,1);drawCircle()}dirty=true}
  if(sel&&overlay){const r=overlay.getObjectByName('selring');if(r){r.material.opacity=.6+.35*Math.sin(t/220);dirty=true}}
  if(roofObj)roofObj.visible=B.roof!==false;
  {const id=curId(),m=id&&minis[id];if(m){if(!actRing){actRing=new T.Mesh(new T.RingGeometry(.5,.62,40),new T.MeshBasicMaterial({color:'#7dff9a',transparent:true,depthWrite:false}));actRing.rotation.x=-Math.PI/2;root.add(actRing)}
    const big=m.big||1;actRing.visible=true;actRing.scale.setScalar(big);actRing.position.set(m.g.position.x,.07,m.g.position.z);actRing.material.opacity=.55+.35*Math.sin(t/260);dirty=true}else if(actRing&&actRing.visible){actRing.visible=false;dirty=true}}
  if(rolling.length||Object.values(minis).some(m=>m.wob))stepDice(dt);
  if(window.TTX&&window.TTX.tick(dt,t))dirty=true;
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
  cam=new T.PerspectiveCamera(CAMO.fov,1,.5,260);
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
  cv.addEventListener('pointerdown',onDown);cv.addEventListener('pointermove',onMove);cv.addEventListener('pointerup',onUp);cv.addEventListener('pointercancel',onUp);cv.addEventListener('wheel',onWheel,{passive:false});cv.addEventListener('mousedown',e=>{if(e.button===1)e.preventDefault()});cv.style.touchAction='none';cv.addEventListener('contextmenu',e=>e.preventDefault());
  cv.addEventListener('pointerleave',()=>{if(tipEl)tipEl.hidden=true});
  window.addEventListener('resize',resize);document.addEventListener('keydown',e=>{if(!visible)return;
    if(!(e.ctrlKey||e.metaKey||e.altKey)&&!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'')&&!(document.activeElement||{}).isContentEditable){
      const arrow={ArrowLeft:[60,0],ArrowRight:[-60,0],ArrowUp:[0,60],ArrowDown:[0,-60]}[e.key];
      if(arrow){e.preventDefault();camRun++;if(!e.shiftKey)camSlide(...arrow);else if(arrow[0]){cam3.yaw-=Math.sign(arrow[0])*.09;placeCam()}else{cam3.pitch+=Math.sign(arrow[1])*.06;placeCam()}return}
      if(e.key==='+'||e.key==='='){e.preventDefault();cam3.dist*=.85;placeCam();return}if(e.key==='-'||e.key==='_'){e.preventDefault();cam3.dist*=1.18;placeCam();return}}
    if(window.TTX&&TTX.key&&TTX.key(e))return;if(e.key==='Escape'){if(window.TTX&&window.TTX.esc())return;deselect();if(mode==='measure'){mode='move';measObj=clearObj(measObj);panel()}}});
  document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&tv){tv=false;el.classList.remove('tv');syncMinis();panel()}setTimeout(resize,100)});
  ready=true;booting=false;resize();placeCam();await poll(true);panel();raf=requestAnimationFrame(loop)}
function mount(){if(el)return;el=document.createElement('div');el.id='tt';el.innerHTML='<div class="tt-ui"></div><div class="tt-tip" hidden></div><div class="tt-load">Setting up the table…</div>';document.body.appendChild(el);
  tipEl=el.querySelector('.tt-tip');el.addEventListener('click',onUI);el.addEventListener('change',e=>{const t=e.target;if(window.TTX&&TTX.change&&TTX.change(e))return;if(t.dataset&&t.dataset.tt==='tdt'){tray.dt[t.dataset.v]=t.value}else if(t.id==='tt-tgt'||t.id==='tt-as'||t.id==='tt-for'||t.id==='tt-sub'){readTray();if(t.id!=='tt-tgt')tray.key='';if(t.id==='tt-for')tray.sub='';tray.advSet=false;panel()}});el.addEventListener('contextmenu',e=>{const d=e.target.closest('[data-tt=tadd]');if(d){e.preventDefault();readTray();tray.dice[d.dataset.v]=Math.max(0,(tray.dice[d.dataset.v]||0)-1);panel()}});el.addEventListener('toggle',e=>{if(e.target.classList&&e.target.classList.contains('tt-dm'))dmOpen=e.target.open},true)}
function place(){if(!el)return;const h=document.querySelector('header.top');el.style.top=(h?Math.round(h.getBoundingClientRect().bottom):0)+'px';resize()}
window.Tabletop={
  show(){mount();visible=true;el.hidden=false;document.body.classList.add('tt-on');place();if(!ready)boot().then(()=>{const l=el.querySelector('.tt-load');l&&l.remove()});else{poll(true);dirty=true}
    clearInterval(pollT);pollT=setInterval(()=>poll(false),1200)},
  hide(){visible=false;if(el)el.hidden=true;document.body.classList.remove('tt-on');clearInterval(pollT)},
  refresh(){if(visible){place();poll(true)}},
  _cam(o){camRun++;if(o.dist!=null&&o.dist<CAMO.minDist)o.dist=CAMO.minDist;Object.assign(cam3,o);placeCam()},
  _k:{get T(){return T},get root(){return root},get scene(){return scene},get cam(){return cam},get cv(){return cv},get el(){return el},get B(){return B},get HID(){return HID},get MAP(){return MAP},get sel(){return sel},get tv(){return tv},get ready(){return ready},
    minis,TER,W,D,H,BID,cam3,monster,figure,SZ,posOf,allFoes,isDM,myId,nameOf,isPC,curId,inCombat,CB,send,pOp,pMove,labelSprite,rollAndSend,rollValues,finishRoll,rollText,throwDice,panel,cellAt,miniAt,occupied,canStand,reachFrom,reachFly,pathTo,dist,key,baseSpeed,leftFt,animateTo,
    dirty(){dirty=true},get visible(){return visible},banner,esc,sg,select,deselect,ndc,ray,poll,speedOf,clearObj,syncMinis,hpWord,placeCam,get _mx(){return mxy[0]},get _my(){return mxy[1]},flyTo,camTurn,camSlide,setLocal(id,p){const local=(B.pcs||{})[id]?B.pcs:(B.foes||{})[id]?B.foes:HID.foes;if(local&&local[id])local[id]={...local[id],...p};const m=minis[id];if(m)m.p={...m.p,...p}}}
};
})();
