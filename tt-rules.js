/* Tabletop rules: conditions, the party's spells, weapons and monster attacks.
   Newest 5E rules (2024 Player's Handbook / SRD 5.2) where a spell was reprinted; its original book otherwise.
   Pure data and helpers: no drawing here. tt-combat.js uses it. */
(function(){
'use strict';

/* ---------------- conditions ---------------- */
// col: badge colour. Rules the map applies are in tt-combat.js (advFor, speedFor, canAct).
const COND={
  blinded:{n:'Blinded',col:'#555',d:'Can’t see. Its attacks have Disadvantage; attacks against it have Advantage.'},
  charmed:{n:'Charmed',col:'#d0569a',d:'Can’t attack the charmer. The charmer has Advantage on social checks against it.'},
  deafened:{n:'Deafened',col:'#777',d:'Can’t hear.'},
  exhaustion:{n:'Exhaustion',col:'#8a6a3a',d:'Each level: −2 to D20 Tests and −5 ft speed. Six levels: death.',lvl:true},
  frightened:{n:'Frightened',col:'#7a3ab8',d:'Disadvantage on checks and attacks while the source is in sight. Can’t move closer to it.'},
  grappled:{n:'Grappled',col:'#a86a2a',d:'Speed 0. Disadvantage attacking anyone but the grappler. Moves with the grappler.'},
  incapacitated:{n:'Incapacitated',col:'#666',d:'No actions, Bonus Actions or Reactions. Concentration breaks.'},
  invisible:{n:'Invisible',col:'#6ab0d8',d:'Its attacks have Advantage; attacks against it have Disadvantage. Can’t be seen.'},
  paralyzed:{n:'Paralyzed',col:'#3a7ab8',d:'Incapacitated, speed 0. Fails STR and DEX saves. Attacks against it have Advantage; hits from within 5 ft are critical.'},
  petrified:{n:'Petrified',col:'#8a8a80',d:'Turned to stone. Incapacitated, resistance to all damage, immune to poison.'},
  poisoned:{n:'Poisoned',col:'#4a9a3a',d:'Disadvantage on attack rolls and ability checks.'},
  prone:{n:'Prone',col:'#b8823a',d:'Standing up costs half its speed. Attacks from within 5 ft have Advantage; from farther, Disadvantage. Its own attacks have Disadvantage.'},
  restrained:{n:'Restrained',col:'#9a5a2a',d:'Speed 0. Its attacks and DEX saves have Disadvantage; attacks against it have Advantage.'},
  stunned:{n:'Stunned',col:'#d8b83a',d:'Incapacitated. Fails STR and DEX saves. Attacks against it have Advantage.'},
  unconscious:{n:'Unconscious',col:'#3a3a3a',d:'Incapacitated and prone. Fails STR and DEX saves. Attacks against it have Advantage; hits from within 5 ft are critical.'}
};
// markers that aren't conditions but change rolls or show on the mini
const MARK={
  dodging:{n:'Dodging',col:'#3aa5a0',d:'Attacks against it have Disadvantage; Advantage on DEX saves. Ends at the start of its next turn.'},
  outlined:{n:'Outlined',col:'#e0b8ff',d:'Faerie Fire: attacks against it have Advantage and it can’t be Invisible.'},
  hasted:{n:'Hasted',col:'#4ad0ff',d:'Haste: +2 AC, double speed, Advantage on DEX saves, one extra Attack (one weapon attack), Dash, Disengage, Hide or Utilize.'},
  lethargic:{n:'Lethargic',col:'#666',d:'Haste ended: can’t move or take actions until after its next turn.'},
  disnext:{n:'Off balance',col:'#c06a6a',d:'Disadvantage on its next attack roll.'},
  disweap:{n:'Frostbitten',col:'#7ab8e0',d:'Disadvantage on its next weapon attack roll.'},
  advnext:{n:'Exposed',col:'#d8a040',d:'The next attack against it has Advantage.'},
  slowed:{n:'Slowed',col:'#7a9ab8',d:'Speed reduced.'},
  noheal:{n:'No healing',col:'#4a3a5a',d:'Can’t regain Hit Points.'},
  sanctuary:{n:'Sanctuary',col:'#f0e6a0',d:'Attackers must pass a WIS save or pick a new target.'},
  heroism:{n:'Heroism',col:'#f0c040',d:'Immune to Frightened; temp HP at the start of each of its turns.'},
  guidance:{n:'Guidance',col:'#c0e0ff',d:'+1d4 to ability checks with the chosen skill.'},
  inspired:{n:'Inspired',col:'#f0a0d0',d:'Bardic Inspiration die to add to a D20 Test.'},
  enfeebled:{n:'Enfeebled',col:'#6a5a4a',d:'Ray of Enfeeblement: Disadvantage on STR rolls and −1d8 on its damage rolls.'},
  enlarged:{n:'Enlarged',col:'#d0a060',d:'Advantage on STR checks and saves; weapon hits +1d4.'},
  reduced:{n:'Reduced',col:'#80a0d0',d:'Disadvantage on STR checks and saves; weapon hits −1d4.'},
  barkskin:{n:'Barkskin',col:'#7a5a2a',d:'AC can’t be lower than 17.'},
  magearmor:{n:'Mage Armor',col:'#7a8ad0',d:'AC 13 + DEX while not wearing armor.'},
  longstrider:{n:'Longstrider',col:'#80c080',d:'+10 ft speed.'},
  flying:{n:'Flying',col:'#a0d0ff',d:'Has a fly speed.'},
  blinking:{n:'Blink',col:'#c0a0ff',d:'Rolls a d20 at the end of each turn: on 11+ it vanishes to the Ethereal Plane until its next turn.'},
  mindspike:{n:'Mind Spike',col:'#b05ad0',d:'Can’t hide from the caster.'},
  burning:{n:'Burning',col:'#ff7a2a',d:'Immolation: 4d6 fire at the end of each of its turns until it saves.'},
  acid:{n:'Acid',col:'#9ad03a',d:'Vitriolic Sphere: 5d4 acid at the end of its next turn.'},
  dancing:{n:'Dancing',col:'#ff80c0',d:'Otto’s Dance: uses all movement to dance; Disadvantage on DEX saves and attacks; attacks against it have Advantage.'},
  phantasm:{n:'Phantasm',col:'#9a7ad0',d:'Phantasmal Force: 2d8 psychic on the caster’s turn if near the illusion.'},
  killer:{n:'Phantasmal Killer',col:'#5a2a7a',d:'4d10 psychic and Disadvantage on checks and attacks; repeats the WIS save each turn.'},
  bleeding:{n:'Barbed',col:'#9a2a2a',d:'Taskmaster Whip: 2d6 piercing at the start of each of its turns while grappled.'},
  commanded:{n:'Commanded',col:'#d0a040',d:'Must follow the one-word command on its next turn.'},
  suggested:{n:'Suggestion',col:'#d0569a',d:'Charmed and following the suggestion.'},
  polymorphed:{n:'Polymorphed',col:'#60b080',d:'In beast form. Reverts at 0 HP.'},
  dragonbreath:{n:'Dragon’s Breath',col:'#ff9a3a',d:'Can use an action to exhale: 15-ft cone, DEX save, 3d6.'},
  vampiric:{n:'Vampiric Touch',col:'#7a2a4a',d:'Can repeat the touch as an action each turn.'},
  passwithout:{n:'Pass without Trace',col:'#5a7a5a',d:'+10 to Stealth for allies within 30 ft.'},
  altered:{n:'Alter Self',col:'#80b0a0',d:'Changed form.'},
  dispelgood:{n:'Dispel Evil and Good',col:'#f0f0d0',d:'Celestials, elementals, fey, fiends and undead have Disadvantage attacking her.'},
  invoked:{n:'Concentrating',col:'#4ad08a',d:'Holding a spell.'},
  sapped:{n:'Sapped',col:'#a06a4a',d:'Sap: Disadvantage on its next attack roll.'},
  vexed:{n:'Vexed',col:'#d0a04a',d:'Vex: the attacker has Advantage on its next attack against it.'},
  goaded:{n:'Goaded',col:'#d06a4a',d:'Disadvantage attacking anyone but the one who goaded it.'},
  waterbreath:{n:'Water Breathing',col:'#4a90c0',d:'Can breathe underwater.'},
  hasteused:{n:'Haste action used',col:'#4ad0ff',d:'The extra action from Haste is spent this turn.'},
  hdash:{n:'Dash (Haste)',col:'#4ad0ff',d:'Used the Haste action to Dash: extra movement equal to its speed.'},
  speed0:{n:'Speed 0',col:'#6a4a3a',d:'Can’t move until the end of the attacker’s next turn.'}
};

/* ---------------- spells ----------------
   l level · t time (A action, BA bonus, R reaction) · r range in ft (0 = self, 5 = touch) · c concentration
   area: {t:'sphere'|'cone'|'line'|'cube'|'cyl'|'aura', s:size ft} (sphere/cyl/aura s = radius; cube s = side; cone/line s = length)
   tg: targets {n, up (per slot above), side 'foe'|'ally'|'any'|'self', rep (same target can be picked again)}
   atk 'r'|'m' spell attack · save ability · half on a success · dmg [[dice, type]] · up extra dice per slot · cant: cantrip scaling
   heal {d, mod, up} · thp · cond conditions on a fail/hit · mark markers · dur rounds (10 = 1 minute) · rs repeat save at end of its turns
   zone: lingering area · tok: a token on the map · tp teleport ft · anim · note what the map can't do for you */
const S=(n,o)=>Object.assign({n},o);
const SPELLS=[
  // cantrips (dice shown are base; cant:true scales to 3x at level 11)
  S('Acid Splash',{l:0,r:60,area:{t:'sphere',s:5},save:'dex',half:false,dmg:[['1d6','acid']],cant:1,anim:'splash',col:'#9ad03a'}),
  S('Chill Touch',{l:0,r:5,atk:'m',tg:{n:1,side:'foe'},dmg:[['1d10','necrotic']],cant:1,mark:{k:'noheal',dur:1,hit:1},anim:'touch',col:'#6a5aa0'}),
  S('Fire Bolt',{l:0,r:120,atk:'r',tg:{n:1,side:'foe'},dmg:[['1d10','fire']],cant:1,anim:'bolt',col:'#ff7a2a'}),
  S('Frostbite',{l:0,r:60,save:'con',half:false,tg:{n:1,side:'foe'},dmg:[['1d6','cold']],cant:1,mark:{k:'disweap',dur:1,fail:1},anim:'frost',col:'#9ad8ff'}),
  S('Guidance',{l:0,r:5,c:1,tg:{n:1,side:'ally'},mark:{k:'guidance',dur:10},anim:'buff',col:'#c0e0ff',note:'Pick the skill: they add 1d4 to checks with it.'}),
  S('Light',{l:0,r:5,tg:{n:1,side:'any'},mark:{k:'light',dur:600,glow:1},anim:'buff',col:'#fff2a0',util:1,note:'Bright light 20 ft, dim 20 ft more.'}),
  S('Mage Hand',{l:0,r:30,tok:{n:'Mage Hand',dur:10,shape:'hand'},anim:'buff',col:'#a0c0ff',util:1}),
  S('Mending',{l:0,r:5,util:1}),S('Message',{l:0,r:120,util:1}),S('Prestidigitation',{l:0,r:10,util:1}),S('Thaumaturgy',{l:0,r:30,util:1}),
  S('Minor Illusion',{l:0,r:30,tok:{n:'Illusion',dur:10,shape:'illusion'},anim:'buff',col:'#c0a0ff',util:1,note:'A creature that studies it: Investigation vs your spell save DC.'}),
  S('Poison Spray',{l:0,r:30,atk:'r',tg:{n:1,side:'foe'},dmg:[['1d12','poison']],cant:1,anim:'spray',col:'#7ad03a'}),
  S('Ray of Frost',{l:0,r:60,atk:'r',tg:{n:1,side:'foe'},dmg:[['1d8','cold']],cant:1,mark:{k:'slowed',dur:1,hit:1,v:10},anim:'ray',col:'#9ad8ff'}),
  S('Sacred Flame',{noCover:1,l:0,r:60,save:'dex',half:false,tg:{n:1,side:'foe'},dmg:[['1d8','radiant']],cant:1,anim:'pillar',col:'#fff0a0',note:'Ignores half and three-quarters cover.'}),
  S('Sorcerous Burst',{l:0,r:120,atk:'r',tg:{n:1,side:'foe'},dmg:[['1d8','choose']],cant:1,explode:8,types:['acid','cold','fire','lightning','necrotic','poison','psychic','thunder'],anim:'bolt',col:'#d07aff',note:'Each 8 rolls another d8 (up to your spellcasting modifier).'}),
  S('Spare the Dying',{l:0,r:60,tg:{n:1,side:'ally'},stabilize:1,anim:'heal',col:'#a0ffa0'}),
  S('True Strike',{l:0,r:0,weapon:1,extra:[['1d6','radiant']],cant:1,anim:'swing',col:'#fff0a0',note:'A weapon attack using your spellcasting modifier; it can deal radiant instead.'}),
  S('Vicious Mockery',{hear:1,l:0,r:60,save:'wis',half:false,tg:{n:1,side:'foe'},dmg:[['1d6','psychic']],cant:1,mark:{k:'disnext',dur:1,fail:1},anim:'mock',col:'#f080c0'}),
  // 1st
  S('Burning Hands',{l:1,r:0,area:{t:'cone',s:15},save:'dex',half:true,dmg:[['3d6','fire']],up:[['1d6','fire']],anim:'cone',col:'#ff7a2a'}),
  S('Catapult',{l:1,r:60,save:'dex',half:false,tg:{n:1,side:'foe'},dmg:[['3d8','bludgeoning']],up:[['1d8','bludgeoning']],anim:'throw',col:'#a08060'}),
  S('Charm Person',{l:1,r:30,save:'wis',tg:{n:1,up:1,side:'foe'},cond:{k:'charmed',dur:600,fail:1},anim:'charm',col:'#f080c0',note:'Advantage on the save if you or allies are fighting it.'}),
  S('Chromatic Orb',{l:1,r:90,atk:'r',tg:{n:1,side:'foe'},dmg:[['3d8','choose']],up:[['1d8','choose']],types:['acid','cold','fire','lightning','poison','thunder'],leap:30,anim:'bolt',col:'#7ad0ff',note:'If two d8s match, the orb leaps to another creature within 30 ft.'}),
  S('Command',{hear:1,l:1,r:60,save:'wis',tg:{n:1,up:1,side:'foe'},opts:['Approach','Drop','Flee','Grovel','Halt'],mark:{k:'commanded',dur:1,fail:1},anim:'mock',col:'#d0a040'}),
  S('Cure Wounds',{l:1,r:5,tg:{n:1,side:'ally'},heal:{d:'2d8',mod:1,up:'2d8'},anim:'heal',col:'#7aff9a'}),
  S('Detect Magic',{l:1,r:0,c:1,zone:{t:'aura',s:30,dur:100,n:'Detect Magic'},anim:'buff',col:'#c0a0ff',util:1}),
  S('Faerie Fire',{l:1,r:60,c:1,area:{t:'cube',s:20},save:'dex',mark:{k:'outlined',dur:10,fail:1},anim:'sparkle',col:'#e0b8ff'}),
  S('False Life',{l:1,r:0,tg:{n:1,side:'self'},thp:{d:'2d4',add:4,up:5},anim:'buff',col:'#9a7ad0'}),
  S('Heroism',{l:1,r:5,c:1,tg:{n:1,up:1,side:'ally'},mark:{k:'heroism',dur:10},anim:'buff',col:'#f0c040'}),
  S('Longstrider',{l:1,r:5,tg:{n:1,up:1,side:'ally'},mark:{k:'longstrider',dur:600,v:10},anim:'buff',col:'#80c080'}),
  S('Mage Armor',{l:1,r:5,tg:{n:1,side:'ally'},mark:{k:'magearmor',dur:4800},anim:'buff',col:'#7a8ad0'}),
  S('Magic Missile',{l:1,r:120,tg:{n:3,up:1,side:'foe',rep:1},auto:1,dmg:[['1d4+1','force']],per:1,anim:'missile',col:'#b07aff',note:'Each dart hits automatically.'}),
  S('Sanctuary',{l:1,t:'BA',r:30,tg:{n:1,side:'ally'},mark:{k:'sanctuary',dur:10},anim:'buff',col:'#f0e6a0'}),
  // 2nd
  S('Alter Self',{l:2,r:0,c:1,tg:{n:1,side:'self'},opts:['Natural Weapons','Aquatic Adaptation','Change Appearance'],mark:{k:'altered',dur:600},anim:'buff',col:'#80b0a0',note:'Natural Weapons: Unarmed Strikes deal 1d6 (magical), +1 to hit and damage. Aquatic Adaptation: gills and a swim speed. Change Appearance: look like someone else.'}),
  S('Barkskin',{l:2,t:'BA',r:5,tg:{n:1,side:'ally'},mark:{k:'barkskin',dur:600},anim:'buff',col:'#7a5a2a'}),
  S('Dragon\'s Breath',{l:2,t:'BA',r:5,c:1,tg:{n:1,side:'ally'},mark:{k:'dragonbreath',dur:10},types:['acid','cold','fire','lightning','poison'],anim:'buff',col:'#ff9a3a',note:'The touched creature can use an action to exhale a 15-ft cone: DEX save, 3d6 (+1d6 per slot above 2nd).'}),
  S('Enlarge/Reduce',{l:2,r:30,c:1,save:'con',saveOnlyFoe:1,tg:{n:1,side:'any'},opts:['Enlarge','Reduce'],mark:{k:'enlarged',dur:10,fail:1},anim:'buff',col:'#d0a060'}),
  S('Find Traps',{l:2,r:120,util:1}),
  S('Invisibility',{l:2,r:5,c:1,tg:{n:1,up:1,side:'ally'},cond:{k:'invisible',dur:600},anim:'fade',col:'#a0d8ff',note:'Ends for a target that attacks, deals damage or casts a spell.'}),
  S('Mind Spike',{l:2,r:120,c:1,save:'wis',half:true,tg:{n:1,side:'foe'},dmg:[['3d8','psychic']],up:[['1d8','psychic']],mark:{k:'mindspike',dur:600,fail:1},anim:'mind',col:'#b05ad0'}),
  S('Misty Step',{l:2,t:'BA',r:0,tp:30,anim:'teleport',col:'#c0e0ff'}),
  S('Pass without Trace',{l:2,r:0,c:1,zone:{t:'aura',s:30,dur:600,n:'Pass without Trace',follow:1},anim:'buff',col:'#5a7a5a'}),
  S('Phantasmal Force',{l:2,r:60,c:1,save:'int',tg:{n:1,side:'foe'},mark:{k:'phantasm',dur:10,fail:1,tick:{when:'caster',dmg:[['2d8','psychic']]}},anim:'mind',col:'#9a7ad0',note:'The phantasm deals 2d8 psychic on each of your turns if the target is in or within 5 ft of it.'}),
  S('Ray of Enfeeblement',{l:2,r:60,c:1,save:'con',tg:{n:1,side:'foe'},mark:{k:'enfeebled',dur:10,fail:1,rs:'con'},markOk:{k:'disnext',dur:1},anim:'ray',col:'#6a5a4a'}),
  S('Scorching Ray',{l:2,r:120,atk:'r',tg:{n:3,up:1,side:'foe',rep:1},dmg:[['2d6','fire']],per:1,anim:'ray',col:'#ff7a2a',note:'Each ray is its own attack roll.'}),
  S('Suggestion',{hear:1,l:2,r:30,c:1,save:'wis',tg:{n:1,side:'foe'},mark:{k:'suggested',dur:4800,fail:1},anim:'charm',col:'#d0569a'}),
  // 3rd
  S('Blink',{l:3,r:0,tg:{n:1,side:'self'},mark:{k:'blinking',dur:10,tick:{when:'end',blink:1}},anim:'fade',col:'#c0a0ff'}),
  S('Dispel Magic',{l:3,r:120,tg:{n:1,side:'any'},dispel:1,anim:'burst',col:'#e0e0ff',note:'Ends spells of 3rd level or lower on the target. Higher: a spellcasting check, DC 10 + the spell’s level.'}),
  S('Fear',{l:3,r:0,c:1,area:{t:'cone',s:30},save:'wis',cond:{k:'frightened',dur:10,fail:1,rs:'wis',rsSight:1},anim:'cone',col:'#7a3ab8',note:'Frightened creatures drop what they hold and must Dash away by the safest route.'}),
  S('Fireball',{l:3,r:150,area:{t:'sphere',s:20},save:'dex',half:true,dmg:[['8d6','fire']],up:[['1d6','fire']],anim:'fireball',col:'#ff6a1a'}),
  S('Fly',{l:3,r:5,c:1,tg:{n:1,up:1,side:'ally'},mark:{k:'flying',dur:100,v:60},anim:'buff',col:'#a0d0ff'}),
  S('Haste',{l:3,r:30,c:1,tg:{n:1,side:'ally'},mark:{k:'hasted',dur:10,ac:2},anim:'buff',col:'#4ad0ff',endMark:'lethargic',note:'When it ends, the target can’t move or act until after its next turn.'}),
  S('Lightning Bolt',{l:3,r:0,area:{t:'line',s:100,w:5},save:'dex',half:true,dmg:[['8d6','lightning']],up:[['1d6','lightning']],anim:'lightning',col:'#a0e0ff'}),
  S('Mass Healing Word',{l:3,t:'BA',r:60,tg:{n:6,side:'ally'},heal:{d:'2d4',mod:1,up:'1d4'},anim:'heal',col:'#7aff9a'}),
  S('Revivify',{l:3,r:5,tg:{n:1,side:'ally'},revive:1,anim:'heal',col:'#fff0a0',note:'Only for a creature dead less than a minute. It returns with 1 HP.'}),
  S('Speak with Dead',{l:3,r:10,util:1}),S('Water Breathing',{l:3,r:30,tg:{n:10,side:'ally'},mark:{k:'waterbreath',dur:864000},anim:'buff',col:'#4a90c0',note:'Up to ten creatures can breathe underwater for 24 hours.'}),
  S('Tiny Servant',{l:3,r:5,tok:{n:'Tiny Servant',dur:480,shape:'servant'},anim:'buff',col:'#a08060',util:1}),
  S('Water Walk',{l:3,r:30,tg:{n:10,side:'ally'},mark:{k:'waterwalk',dur:600},anim:'buff',col:'#6ab0d8',note:'They can stand on the river.'}),
  S('Fog Cloud',{l:1,r:120,c:1,area:{t:'sphere',s:20},zone:{n:'Fog Cloud',dur:600,obscure:1},anim:'cloud',col:'#c8d0d8',util:1,note:'20-ft-radius sphere of fog: heavily obscured.'}),
  S('Darkness',{l:2,r:60,c:1,area:{t:'sphere',s:15},zone:{n:'Darkness',dur:100,obscure:1},anim:'cloud',col:'#14121e',util:1,note:'Magical darkness, 15-ft radius: darkvision can’t see through it.'}),
  S('Silence',{l:2,r:120,c:1,area:{t:'sphere',s:20},zone:{n:'Silence',dur:100,silence:1},anim:'cloud',col:'#8aa0c0',util:1,note:'20-ft radius: no sound. Creatures inside are Deafened and immune to thunder damage; no spells with a Verbal component.'}),
  S('Stinking Cloud',{l:3,r:90,c:1,area:{t:'sphere',s:20},zone:{n:'Stinking Cloud',dur:10,obscure:1,start:{save:'con',mark:'poisoned1',note:'Poisoned this turn: no action or Bonus Action.'}},anim:'cloud',col:'#a0c040'}),
  S('Vampiric Touch',{l:3,r:5,c:1,atk:'m',tg:{n:1,side:'foe'},dmg:[['3d6','necrotic']],up:[['1d6','necrotic']],drain:.5,selfMark:{k:'vampiric',dur:10},anim:'touch',col:'#7a2a4a'}),
  // 4th
  S('Arcane Eye',{l:4,r:30,c:1,tok:{n:'Arcane Eye',dur:600,shape:'eye'},anim:'buff',col:'#c0a0ff',util:1}),
  S('Blight',{l:4,r:30,save:'con',half:true,tg:{n:1,side:'foe'},dmg:[['8d8','necrotic']],up:[['1d8','necrotic']],anim:'wither',col:'#4a3a2a',note:'Plant creatures fail automatically.'}),
  S('Charm Monster',{l:4,r:30,save:'wis',tg:{n:1,up:1,side:'foe'},cond:{k:'charmed',dur:600,fail:1},anim:'charm',col:'#f080c0',note:'Advantage on the save if you or allies are fighting it.'}),
  S('Dimension Door',{l:4,r:0,tp:500,tpAlly:1,anim:'teleport',col:'#c0a0ff'}),
  S('Phantasmal Killer',{l:4,r:120,c:1,save:'wis',half:true,tg:{n:1,side:'foe'},dmg:[['4d10','psychic']],up:[['1d10','psychic']],mark:{k:'killer',dur:10,fail:1,rs:'wis',rsDmg:[['4d10','psychic']]},anim:'mind',col:'#5a2a7a'}),
  S('Polymorph',{l:4,r:60,c:1,save:'wis',saveOnlyFoe:1,tg:{n:1,side:'any'},mark:{k:'polymorphed',dur:600,fail:1},anim:'buff',col:'#60b080',note:'Pick the beast. The creature uses the beast’s HP and reverts at 0.'}),
  S('Vitriolic Sphere',{l:4,r:150,area:{t:'sphere',s:20},save:'dex',half:true,dmg:[['10d4','acid']],up:[['2d4','acid']],mark:{k:'acid',dur:1,fail:1,tick:{when:'end',dmg:[['5d4','acid']],once:1}},anim:'fireball',col:'#9ad03a'}),
  S('Wall of Fire',{l:4,r:120,c:1,area:{t:'wall',s:60},save:'dex',half:true,dmg:[['5d8','fire']],up:[['1d8','fire']],zone:{n:'Wall of Fire',dur:10,wall:1,end:{dmg:[['5d8','fire']],save:'dex',near:10}},anim:'wall',col:'#ff6a1a',note:'Anyone ending a turn within 10 ft of the burning side, or inside the wall, takes 5d8 fire.'}),
  // 5th
  S('Cone of Cold',{l:5,r:0,area:{t:'cone',s:60},save:'con',half:true,dmg:[['8d8','cold']],up:[['1d8','cold']],anim:'cone',col:'#9ad8ff'}),
  S('Dispel Evil and Good',{l:5,r:0,c:1,tg:{n:1,side:'self'},mark:{k:'dispelgood',dur:10},anim:'buff',col:'#f0f0d0'}),
  S('Flame Strike',{l:5,r:60,area:{t:'cyl',s:10},save:'dex',half:true,dmg:[['5d6','fire'],['5d6','radiant']],up:[['1d6','fire'],['1d6','radiant']],anim:'pillar',col:'#ffb04a'}),
  S('Hold Monster',{l:5,r:90,c:1,save:'wis',tg:{n:1,up:1,side:'foe'},cond:{k:'paralyzed',dur:10,fail:1,rs:'wis'},anim:'hold',col:'#3a7ab8'}),
  S('Immolation',{l:5,r:90,c:1,save:'dex',half:true,tg:{n:1,side:'foe'},dmg:[['8d6','fire']],mark:{k:'burning',dur:10,fail:1,rs:'dex',rsDmg:[['4d6','fire']],rsBefore:1},anim:'fireball',col:'#ff6a1a'}),
  S('Legend Lore',{l:5,r:0,util:1}),S('Seeming',{l:5,r:30,util:1}),
  S('Mass Cure Wounds',{l:5,r:60,area:{t:'sphere',s:30},heal:{d:'5d8',mod:1,up:'1d8'},tg:{n:6,side:'ally'},anim:'heal',col:'#7aff9a'}),
  S('Summon Dragon',{l:5,r:60,c:1,tok:{n:'Draconic Spirit',dur:600,shape:'dragon',creature:1},anim:'summon',col:'#d0b040',note:'The dragon takes its turn right after yours.'}),
  // 6th
  S('Disintegrate',{l:6,r:60,save:'dex',half:false,tg:{n:1,side:'foe'},dmg:[['10d6+40','force']],up:[['3d6','force']],dust:1,anim:'ray',col:'#7aff7a'}),
  S('Otto\'s Irresistible Dance',{l:6,r:30,c:1,save:'wis',tg:{n:1,side:'foe'},mark:{k:'dancing',dur:10,fail:1,rs:'wis'},markOk:{k:'dancing',dur:1},anim:'charm',col:'#ff80c0',note:'On a success it dances only until the end of its next turn.'})
];
const SPELL={};SPELLS.forEach(s=>{s.t=s.t||'A';SPELL[s.n.toLowerCase()]=s});
// tolerate small name differences between sheets ("Otto's" vs "Otto’s")
const spellBy=n=>SPELL[String(n||'').toLowerCase().replace(/[’‘]/g,'\'')]||null;

/* ---------------- dice ---------------- */
function parseDice(s){const out={dice:[],mod:0};String(s||'').replace(/\s/g,'').replace(/([+-]?)(\d*)d(\d+)|([+-]?\d+)/gi,(m,sg,n,f,k)=>{if(f){out.dice.push({n:(+n||1),t:'d'+f,neg:sg==='-'})}else if(k)out.mod+=+k;return''});return out}
function scaleCantrip(d,lvl){const k=lvl>=17?4:lvl>=11?3:lvl>=5?2:1;return d.replace(/^(\d*)d/,(m,n)=>(((+n)||1)*k)+'d')}
function addDice(a,b){const pa=parseDice(a),pb=parseDice(b);if(pa.dice[0]&&pb.dice[0]&&pa.dice[0].t===pb.dice[0].t)return (pa.dice[0].n+pb.dice[0].n)+pa.dice[0].t+(pa.mod?sgn(pa.mod):'');return a+'+'+b}
const sgn=n=>(n>=0?'+':'-')+Math.abs(n);

/* ---------------- characters ---------------- */
const ABIL=['str','dex','con','int','wis','cha'];
const mod=v=>Math.floor(((+v||10)-10)/2);
function levelOf(c){const m=String(c.cls||'').match(/(Artificer|Barbarian|Bard|Cleric|Druid|Fighter|Monk|Paladin|Ranger|Rogue|Sorcerer|Warlock|Wizard)\s+(\d+)/i);return m?+m[2]:1}
function classOf(c){const m=String(c.cls||'').match(/(Artificer|Barbarian|Bard|Cleric|Druid|Fighter|Monk|Paladin|Ranger|Rogue|Sorcerer|Warlock|Wizard)/i);return m?m[1].toLowerCase():''}
const CASTMOD={artificer:'int',bard:'cha',sorcerer:'cha',wizard:'int',cleric:'wis',druid:'wis',warlock:'cha',paladin:'cha',ranger:'wis'};
function profOf(c){return (c.dnd&&+c.dnd.pb)||Math.ceil(levelOf(c)/4)+1}
function scoreOf(c,a){const s=c.scores||{};if(s[a]!=null)return +s[a];return null}
// ability modifier: from the score; if the sheet has no score, from the save minus proficiency guess
function abMod(c,a){const s=scoreOf(c,a);if(s!=null)return mod(s);const sv=(c.saves||{})[a];return sv!=null?+sv:0}
function castMod(c){return abMod(c,CASTMOD[classOf(c)]||'cha')}
function spellAtk(c){return /spell/i.test(c.atkLabel||'')&&c.toHit!=null?+c.toHit:profOf(c)+castMod(c)}
function spellDC(c){return c.dc!=null&&c.dc!==''?+c.dc:8+profOf(c)+castMod(c)}
// spell slots by class level (full casters; artificer is a half caster that rounds up)
const FULL=[[],[2],[3],[4,2],[4,3],[4,3,2],[4,3,3],[4,3,3,1],[4,3,3,2],[4,3,3,3,1],[4,3,3,3,2],[4,3,3,3,2,1],[4,3,3,3,2,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]];
function slotsOf(c){const k=classOf(c),lv=levelOf(c);if(['bard','sorcerer','wizard','cleric','druid'].includes(k))return FULL[lv]||[];if(k==='artificer')return FULL[Math.ceil(lv/2)]||[];if(k==='paladin'||k==='ranger')return FULL[Math.ceil(lv/2)]||[];return[]}
function spellsOf(c){return ((c.dnd&&c.dnd.spells)||[]).map(s=>({sheet:s,rule:spellBy(s.n)})).sort((a,b)=>(a.sheet.l-b.sheet.l)||a.sheet.n.localeCompare(b.sheet.n))}

/* ---------------- weapons ----------------
   Every weapon the character owns on the site (equipped first), plus any on their D&D Beyond sheet the site doesn't list. */
const BASE={dagger:['1d4','piercing','finesse light thrown','nick',20,60],handaxe:['1d6','slashing','light thrown','vex',20,60],javelin:['1d6','piercing','thrown','slow',30,120],
  greatsword:['2d6','slashing','heavy two-handed','graze'],greataxe:['1d12','slashing','heavy two-handed','cleave'],battleaxe:['1d8','slashing','versatile:1d10','topple'],
  warhammer:['1d8','bludgeoning','versatile:1d10','push'],flail:['1d8','bludgeoning','','sap'],quarterstaff:['1d6','bludgeoning','versatile:1d8','topple'],
  shortbow:['1d6','piercing','ammunition two-handed ranged','vex',80,320],longsword:['1d8','slashing','versatile:1d10','sap'],shortsword:['1d6','piercing','finesse light','vex'],
  rapier:['1d8','piercing','finesse','vex'],mace:['1d6','bludgeoning','','sap'],whip:['1d4','slashing','finesse reach','slow'],spear:['1d6','piercing','thrown versatile:1d8','sap',20,60],
  longbow:['1d8','piercing','ammunition heavy two-handed ranged','slow',150,600],crossbow:['1d8','piercing','ammunition loading two-handed ranged','slow',80,320],club:['1d4','bludgeoning','light','slow'],
  sickle:['1d4','slashing','light','nick'],scimitar:['1d6','slashing','finesse light','nick'],glaive:['1d10','slashing','heavy reach two-handed','graze'],halberd:['1d10','slashing','heavy reach two-handed','cleave'],
  maul:['2d6','bludgeoning','heavy two-handed','topple'],morningstar:['1d8','piercing','','sap'],trident:['1d8','piercing','thrown versatile:1d10','topple',20,60],pike:['1d10','piercing','heavy reach two-handed','push']};
const MASTERY={graze:'Graze: on a miss, deal your ability modifier in damage.',push:'Push: push the target 10 ft straight away (Large or smaller).',topple:'Topple: CON save (DC 8 + ability mod + proficiency) or Prone.',
  sap:'Sap: Disadvantage on its next attack roll.',slow:'Slow: its speed drops 10 ft until the start of your next turn.',vex:'Vex: Advantage on your next attack against it.',
  nick:'Nick: the light extra attack is part of the Attack action.',cleave:'Cleave: once per turn, hit a second creature within 5 ft of the first.'};
function weaponKind(name){const n=String(name||'').toLowerCase();if(/whip/.test(n))return 'whip';const ks=Object.keys(BASE).sort((a,b)=>b.length-a.length);for(const k of ks)if(n.includes(k))return k;return null}
function magicBonus(name,desc,fx){const kinds=Object.keys(BASE).join('|');const m=String(name).match(/\+(\d)/)||String(desc||'').match(new RegExp('\\+(\\d)\\s+(?:'+kinds+')','i'))||String((fx||[]).map(f=>f.v).join(' ')).match(new RegExp('\\+(\\d)\\s+(?:'+kinds+')','i'));return m?+m[1]:0}
function weaponsOf(c){const out=[],seen=new Set();const ents=(c.entries||[]).filter(e=>(e.kind||'item')==='item');
  const isWeap=e=>{if(e.slot==='weap'||e.slot==='off')return true;const k=weaponKind(e.name+' '+(e.desc||'').slice(0,40));return !!k||/\d+d\d+\s*\+?\d*\s*(slashing|piercing|bludgeoning)/i.test(e.desc||'')};
  ents.filter(isWeap).forEach(e=>{const w=fromEntry(c,e);if(w&&!seen.has(w.key)){seen.add(w.key);out.push(w)}});
  ((c.dnd&&c.dnd.weapons)||[]).forEach(dw=>{const k=weaponKind(dw.n)||dw.n.toLowerCase();if([...seen].some(s=>s.startsWith(k+'|')||s===dw.n.toLowerCase()))return;
    const w=build(c,{name:dw.n,kind:weaponKind(dw.n),dice:dw.dmg,type:String(dw.dt||'').toLowerCase(),props:String(dw.props||'').toLowerCase(),range:dw.range,src:'D&D Beyond'});if(w){seen.add(w.key);out.push(w)}});
  out.sort((a,b)=>(b.held-a.held)||(a.off-b.off));return out}
function fromEntry(c,e){const d=e.desc||'';const k=weaponKind(e.name)||weaponKind(d.slice(0,60));
  const m=d.match(/(\d+d\d+)(?:\s*\+\s*(\d+))?\s*(slashing|piercing|bludgeoning)/i);const hitX=d.match(/\+(\d+)\s*to hit/i);const dX=hitX?d.match(/(\d+d\d+)(?:\s*\+\s*(\d+))?/):null;const tX=(d.match(/(slashing|piercing|bludgeoning)/i)||[])[1];
  const b=k?BASE[k]:null;
  if(!b&&!m&&!dX)return null;
  return build(c,{name:e.name,kind:k,dice:dX?dX[1]:m?m[1]:b[0],type:(dX&&tX?tX:m?m[3]:b?b[1]:'bludgeoning').toLowerCase(),props:(b?b[2]:'')+' '+(/two-handed/i.test(d)?'two-handed':'')+' '+(/reach\s*10/i.test(d)?'reach':''),bonusFixed:dX?+(dX[2]||0):null,hitFixed:hitX?+hitX[1]:null,
    magic:magicBonus(e.name,d,e.fx),held:(e.slot==='weap'||e.slot==='off')&&e.active!==false,off:e.slot==='off',entry:e,range:b&&b[4]?b[4]+'/'+b[5]:(/thrown\s*\((\d+)\/(\d+)\)/i.exec(d)||[]).slice(1).join('/')||null,mastery:(/(Graze|Push|Topple|Sap|Slow|Vex|Nick|Cleave)\s+mastery/i.exec(d)||[])[1]})}
function build(c,o){const k=o.kind,b=k?BASE[k]:null;const props=(o.props||'')+' '+(b?b[2]:'');const fin=/finesse/.test(props),ranged=/ranged|ammunition/.test(props)||k==='shortbow'||k==='longbow'||k==='crossbow';
  const sMod=abMod(c,'str'),dMod=abMod(c,'dex');const am=ranged?dMod:fin?Math.max(sMod,dMod):sMod;const magic=o.magic||magicBonus(o.name,'');
  const prof=profOf(c);const hit=o.hitFixed!=null?o.hitFixed:am+prof+magic;const dmgBonus=o.bonusFixed!=null?o.bonusFixed:am+magic;
  const rng=String(o.range||(b&&b[4]?b[4]+'/'+b[5]:'')).match(/(\d+)\s*\/\s*(\d+)/);const reach=/reach/.test(props)||/whip/i.test(o.name)?10:5;
  const mastery=String(o.mastery||(b?b[3]:'')||'').toLowerCase();const vers=(props.match(/versatile:(\d+d\d+)/)||[])[1]||(/versatile/.test(props)&&b?(b[2].match(/versatile:(\d+d\d+)/)||[])[1]:null);
  return {key:(k||o.name.toLowerCase())+'|'+o.name.toLowerCase(),name:o.name,kind:k,dice:o.dice,type:o.type||'bludgeoning',hit,dmgBonus,ability:ranged?'dex':fin&&dMod>sMod?'dex':'str',magic,
    reach:ranged?0:reach,range:rng?[+rng[1],+rng[2]]:null,thrown:/thrown/.test(props),ranged,heavy:/heavy/.test(props),twoH:/two-handed/.test(props),light:/light/.test(props),vers,
    mastery:MASTERY[mastery]?mastery:'',held:!!o.held,off:!!o.off,entry:o.entry||null,src:o.src||'site'}}
// unarmed strike (monks use Martial Arts)
function unarmedOf(c){const k=classOf(c),lv=levelOf(c),prof=profOf(c);if(k==='monk'){const die=lv>=17?'1d12':lv>=11?'1d10':lv>=5?'1d8':'1d6';const am=Math.max(abMod(c,'str'),abMod(c,'dex'));
  const dieUse=die; // 2024 Martial Arts table by monk level; the sheet's attack note is out of date
  return {key:'unarmed',name:'Unarmed Strike',kind:'unarmed',dice:dieUse,type:'bludgeoning',hit:am+prof,dmgBonus:am,reach:5,held:true,mastery:'',unarmed:1,monk:1}}
  const am=abMod(c,'str');return {key:'unarmed',name:'Unarmed Strike',kind:'unarmed',dice:'',type:'bludgeoning',hit:am+prof,dmgBonus:1+am,reach:5,held:true,unarmed:1}}
function attacksPerAction(c){const W={two:2,three:3,four:4};const n=String(c.atkNote||'').match(/(two|three|four) attacks/i);if(n&&classOf(c)!=='monk')return W[n[1].toLowerCase()];const k=classOf(c),lv=levelOf(c);if(k==='fighter')return lv>=20?4:lv>=11?3:lv>=5?2:1;if(['barbarian','monk','paladin','ranger'].includes(k)&&lv>=5)return 2;return 1}
// things on the sheet that change attacks: looked up by name so the site stays the source of truth
const has=(c,re)=>(c.entries||[]).some(e=>re.test(e.name||'')&&e.active!==false);
const entry=(c,re)=>(c.entries||[]).find(e=>re.test(e.name||''));
function critRange(c){const e=(c.entries||[]).find(x=>(x.fx||[]).some(f=>f.t==='crit'||/crit/.test(f.w||'')&&/19/.test(f.v||'')));if(e||has(c,/Improved Critical/i))return 19;return 20}

/* ---------------- monsters ---------------- */
// stat blocks for the DM's quick-add monsters (2024 Monster Manual where reprinted)
const MON={
  'wolf':{dv:60,pp:15,saves:{},scores:{str:14,dex:15,con:12,int:3,wis:12,cha:6},atks:[{n:'Bite',hit:4,dmg:'1d6+2',type:'piercing',rider:'prone',dc:null,note:'If the target is Medium or smaller, it has the Prone condition.'}],traits:'Pack Tactics: Advantage on attacks if an ally is within 5 ft of the target.'},
  'dire wolf':{dv:60,pp:15,scores:{str:17,dex:15,con:15,int:3,wis:12,cha:7},atks:[{n:'Bite',hit:5,dmg:'1d10+3',type:'piercing',rider:'prone',note:'If the target is Large or smaller, it has the Prone condition.'}],traits:'Pack Tactics.'},
  'bandit':{pp:10,scores:{str:11,dex:12,con:12,int:10,wis:10,cha:10},atks:[{n:'Scimitar',hit:3,dmg:'1d6+1',type:'slashing'},{n:'Light Crossbow',hit:3,dmg:'1d8+1',type:'piercing',range:[80,320]}]},
  'bandit captain':{pp:10,scores:{str:15,dex:16,con:14,int:14,wis:11,cha:14},saves:{str:4,dex:5,wis:2},atks:[{n:'Scimitar',hit:5,dmg:'1d6+3',type:'slashing',multi:2},{n:'Pistol',hit:5,dmg:'1d10+3',type:'piercing',range:[30,90]}],traits:'Multiattack: two attacks. Parry reaction: +2 AC against one melee attack.'},
  'owlbear':{dv:60,pp:15,climb:40,scores:{str:20,dex:12,con:17,int:3,wis:12,cha:7},atks:[{n:'Rend',hit:7,dmg:'2d8+5',type:'slashing',multi:2}],traits:'Multiattack: two Rend attacks.'}
};
function monOf(f){const b=MON[String(f.name||'').toLowerCase().replace(/\s*\d+$/,'')]||{};return {dv:+(f.dv||b.dv||0),pp:+(f.pp||b.pp||0),swim:+(f.swim||b.swim||0),climb:+(f.climb||b.climb||0),aqua:!!(f.aqua||b.aqua),senses:f.senses||'',leg:+(f.leg||b.leg||0),legActs:f.legActs||b.legActs||[],lres:+(f.lres||b.lres||0),reacts:f.reacts||b.reacts||[],spells:f.spells||b.spells||null,regen:+(f.regen||b.regen||0),scores:f.scores||b.scores||{},saves:f.saves||b.saves||{},atks:(f.atks&&f.atks.length?f.atks:b.atks)||[],res:f.res||[],imm:f.imm||[],vul:f.vul||[],cimm:f.cimm||[],traits:f.notes||b.traits||''}}
function monSave(f,a){const m=monOf(f);if(m.saves[a]!=null)return +m.saves[a];return mod(m.scores[a]||10)}

// a beast list for Polymorph (CR within reach at the party's level)
const BEASTS=[{name:'Giant Ape',hp:157,ac:12,speed:40,kind:'brute',size:'L',atks:[{n:'Fist',hit:9,dmg:'3d10+6',type:'bludgeoning',multi:2}]},{name:'Tyrannosaurus Rex',hp:136,ac:13,speed:50,kind:'beast',size:'L',atks:[{n:'Bite',hit:10,dmg:'4d12+7',type:'piercing'}]},
  {name:'Giant Eagle',hp:26,ac:13,speed:10,fly:80,kind:'beast',size:'L',atks:[{n:'Rend',hit:5,dmg:'2d6+3',type:'slashing',multi:2}]},{name:'Brown Bear',hp:22,ac:11,speed:40,kind:'beast',size:'L',atks:[{n:'Rend',hit:5,dmg:'1d8+3',type:'slashing',multi:2}]},
  {name:'Frog',hp:1,ac:11,speed:20,kind:'beast',size:'M',atks:[]},{name:'Snail (turn a foe)',hp:1,ac:8,speed:5,kind:'beast',size:'M',atks:[]}];

// Summon Dragon: Draconic Spirit (Fizban's), at slot level L
function dragonSpirit(L,c){return {name:'Draconic Spirit',hp:50+10*(L-5),ac:14+L,speed:30,fly:60,kind:'brute',size:'L',atks:[{n:'Rend',hit:spellAtk(c),dmg:'1d6+4+'+L,type:'piercing',multi:Math.floor(L/2)},{n:'Breath Weapon',save:'dex',dc:spellDC(c),dmg:'2d6',type:'fire',area:{t:'cone',s:30}}],traits:'Shared Resistances: resistant to the chosen damage type.'}}

window.TT_RULES={COND,MARK,SPELLS,SPELL,spellBy,parseDice,scaleCantrip,addDice,ABIL,mod,levelOf,classOf,profOf,abMod,castMod,spellAtk,spellDC,slotsOf,spellsOf,weaponsOf,unarmedOf,attacksPerAction,has,entry,critRange,MASTERY,MON,monOf,monSave,BEASTS,dragonSpirit};
})();
