import * as THREE from 'three';
import {RGBELoader} from 'three/addons/loaders/RGBELoader.js';
import RAPIER from '@dimforge/rapier3d-compat';
import Peer from 'peerjs';

// ---------- deterministic noise / terrain height ----------
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), lerp=(a,b,t)=>a+(b-a)*t;
function hash(x,z){const s=Math.sin(x*127.1+z*311.7)*43758.5453;return s-Math.floor(s)}
function noise(x,z){const xi=Math.floor(x),zi=Math.floor(z),xf=x-xi,zf=z-zi,u=xf*xf*(3-2*xf),v=zf*zf*(3-2*zf);
 return lerp(lerp(hash(xi,zi),hash(xi+1,zi),u),lerp(hash(xi,zi+1),hash(xi+1,zi+1),u),v)}
function fbm(x,z){return noise(x,z)*.55+noise(x*2.1,z*2.1)*.28+noise(x*4.3,z*4.3)*.17}
// road loop control points (x,z), valley ~900m
const LOOP=[[0,-300],[150,-260],[240,-140],[210,10],[280,150],[160,260],[0,300],[-170,250],[-260,120],[-220,-30],[-280,-170],[-150,-270]];
const curve=new THREE.CatmullRomCurve3(LOOP.map(p=>new THREE.Vector3(p[0],0,p[1])),true,'catmullrom',.6);
const roadPts=curve.getSpacedPoints(400);
function distRoad(x,z){let m=1e9;for(let i=0;i<roadPts.length;i+=4){const dx=x-roadPts[i].x,dz=z-roadPts[i].z,d=dx*dx+dz*dz;if(d<m)m=d}return Math.sqrt(m)}
function terrainH(x,z){
 const d=Math.hypot(x,z);
 let h=fbm(x*.008+9,z*.008+3)*26-8 + fbm(x*.03,z*.03)*3.2;
 const rim=clamp((d-330)/170,0,1); h+=rim*rim*(120+fbm(x*.012,z*.012)*90); // mountain ring
 const rd=distRoad(x,z), flat=clamp((rd-14)/55,0,1);
 const roadH=fbm(x*.004+20,z*.004)*10-2;
 h=lerp(roadH,h,flat*flat*(3-2*flat));
 const lake=Math.hypot(x-120,z-190); if(lake<95)h=lerp(-3.2,h,clamp((lake-55)/40,0,1));
 return h;
}

// ---------- renderer / scene ----------
const isPhone=matchMedia('(pointer:coarse)').matches||innerWidth<760;
let quality=isPhone?'Med':'High';
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.28;
renderer.outputColorSpace=THREE.SRGBColorSpace;
document.getElementById('game').appendChild(renderer.domElement);
const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0xe9bd8a,.00085);
const camera=new THREE.PerspectiveCamera(62,innerWidth/innerHeight,.1,2400);
function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()}
addEventListener('resize',resize);
const Q={Low:{dpr:1,shadow:1024,trees:500,grass:900,post:false},Med:{dpr:1.25,shadow:1536,trees:1100,grass:2200,post:false},High:{dpr:Math.min(devicePixelRatio,1.75),shadow:2048,trees:1900,grass:4200,post:true}};
function applyQ(){const q=Q[quality];renderer.setPixelRatio(Math.min(devicePixelRatio,q.dpr));resize();
 if(sun){sun.shadow.mapSize.set(q.shadow,q.shadow);if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null}}}
new RGBELoader().load('assets/hdri/qwantani_sunset_2k.hdr',t=>{t.mapping=THREE.EquirectangularReflectionMapping;scene.background=t;scene.environment=t;scene.backgroundIntensity=1.15;scene.backgroundRotation=new THREE.Euler(0,2.4,0);scene.environmentRotation=new THREE.Euler(0,2.4,0);scene.environmentIntensity=.75});
const sun=new THREE.DirectionalLight(0xffc98a,3.1);sun.position.set(-320,210,-180);sun.castShadow=true;
sun.shadow.camera.left=-90;sun.shadow.camera.right=90;sun.shadow.camera.top=90;sun.shadow.camera.bottom=-90;sun.shadow.camera.far=900;sun.shadow.bias=-.0004;
scene.add(sun,sun.target);scene.add(new THREE.HemisphereLight(0xbfd6ff,0x8a6a45,.55));

// ---------- textures ----------
const TL=new THREE.TextureLoader();
function tex(name,rx=1,ry=1,srgb=true){const t=TL.load(`assets/tex/${name}`);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rx,ry);if(srgb)t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t}
function pbr(name,rx,ry,rough=1){return new THREE.MeshStandardMaterial({map:tex(name+'_diff.jpg',rx,ry),normalMap:tex(name+'_nor.jpg',rx,ry,false),roughnessMap:tex(name+'_arm.jpg',rx,ry,false),aoMap:tex(name+'_arm.jpg',rx,ry,false),roughness:rough,metalness:0})}

// ---------- terrain ----------
const SEG=176,SIZE=1050;
const tGeo=new THREE.PlaneGeometry(SIZE,SIZE,SEG,SEG);tGeo.rotateX(-Math.PI/2);
{const p=tGeo.attributes.position,cols=[];
 const cGrass=new THREE.Color(0x7d9b4a),cDry=new THREE.Color(0xb59a5e),cRock=new THREE.Color(0x7d7a72),cSand=new THREE.Color(0xcbb27f),c=new THREE.Color();
 for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i),h=terrainH(x,z);p.setY(i,h);
  const slope=Math.abs(terrainH(x+4,z)-h)+Math.abs(terrainH(x,z+4)-h);
  c.copy(cGrass).lerp(cDry,clamp(fbm(x*.02,z*.02)*1.4-.25,0,1));
  if(h>26||slope>3.4)c.lerp(cRock,clamp((slope-2.6)/4+(h-26)/45,0,1));
  if(h<-1.2)c.lerp(cSand,.8);
  cols.push(c.r,c.g,c.b)}
 tGeo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));tGeo.computeVertexNormals()}
const terrainMat=pbr('grass',90,90);terrainMat.vertexColors=true;terrainMat.color.set(0xa8bd7e);
const terrain=new THREE.Mesh(tGeo,terrainMat);terrain.receiveShadow=true;scene.add(terrain);
// lake
const lake=new THREE.Mesh(new THREE.CircleGeometry(72,48),new THREE.MeshPhysicalMaterial({color:0x2e6f86,roughness:.06,metalness:0,transparent:true,opacity:.88,envMapIntensity:1.6}));
lake.rotation.x=-Math.PI/2;lake.position.set(120,-1.55,190);scene.add(lake);

// ---------- road ribbon ----------
function ribbon(width,mat,yOff=0.07,uvScale=1){
 const N=400,pos=[],uv=[],idx=[];
 for(let i=0;i<=N;i++){const t=i/N,p=curve.getPointAt(t%1),tan=curve.getTangentAt(t%1),side=new THREE.Vector3(-tan.z,0,tan.x).normalize();
  for(const s of[-1,1]){const x=p.x+side.x*width/2*s,z=p.z+side.z*width/2*s;pos.push(x,terrainH(x,z)+yOff,z);uv.push(s*.5+.5,t*220*uvScale)}}
 for(let i=0;i<N;i++){const a=i*2;idx.push(a,a+1,a+2,a+1,a+3,a+2)}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
 const m=new THREE.Mesh(g,mat);m.receiveShadow=true;scene.add(m);return m}
const roadMat=pbr('asphalt',1,1,.94);roadMat.color.set(0xb9a58c);
ribbon(11.5,roadMat,.07);
const edgeMat=new THREE.MeshStandardMaterial({color:0xf5f0e6,roughness:.7});
// edge lines as thin ribbons offset via second ribbon trick: narrow full-width underlay
ribbon(12.3,edgeMat,.045);
terrainMat.polygonOffset=true;

// ---------- instanced nature ----------
function scatter(count,minRoad,maxR=430){const out=[];let guard=0;
 while(out.length<count&&guard++<count*30){const a=Math.random()*Math.PI*2,r=40+Math.sqrt(Math.random())*maxR,x=Math.cos(a)*r,z=Math.sin(a)*r;
  if(distRoad(x,z)<minRoad)continue;const h=terrainH(x,z);if(h<-1||h>70)continue;out.push([x,h,z])}return out}
const dummy=new THREE.Object3D();
function instanced(geo,mat,pts,scaleFn,shadow=true){const m=new THREE.InstancedMesh(geo,mat,pts.length);
 pts.forEach((p,i)=>{dummy.position.set(p[0],p[1],p[2]);dummy.rotation.set(0,Math.random()*6.28,0);const s=scaleFn(i);dummy.scale.set(s[0],s[1],s[2]);dummy.updateMatrix();m.setMatrixAt(i,dummy.matrix)});
 m.castShadow=shadow;m.receiveShadow=true;scene.add(m);return m}
let treePts=scatter(1500,25);
instanced(new THREE.CylinderGeometry(.22,.34,3.4,7),pbr('wood',1,2),treePts,()=>[1,1,1]);
const pineMat=new THREE.MeshStandardMaterial({color:0x2f4d33,roughness:.95,flatShading:true});
const pineMat2=new THREE.MeshStandardMaterial({color:0x3d6038,roughness:.95,flatShading:true});
instanced(new THREE.ConeGeometry(2.3,5.2,10),pineMat,treePts.map(p=>[p[0],p[1]+4.4,p[2]]),()=>[.75+Math.random()*.6,.8+Math.random()*.7,.75+Math.random()*.6]);
instanced(new THREE.ConeGeometry(1.75,4.4,10),pineMat,treePts.map(p=>[p[0],p[1]+6.6,p[2]]),()=>[.75+Math.random()*.6,.8+Math.random()*.7,.75+Math.random()*.6]);
instanced(new THREE.ConeGeometry(1.15,3.6,10),pineMat2,treePts.map(p=>[p[0],p[1]+8.7,p[2]]),()=>[.8+Math.random()*.5,.8+Math.random()*.6,.8+Math.random()*.5]);
const rockGeo=new THREE.DodecahedronGeometry(1.6,1);
{const p=rockGeo.attributes.position;for(let i=0;i<p.count;i++){const s=.75+hash(i,7)*.6;p.setXYZ(i,p.getX(i)*s,p.getY(i)*s*.75,p.getZ(i)*s)}rockGeo.computeVertexNormals()}
instanced(rockGeo,pbr('rock',2,2),scatter(420,15).map(p=>[p[0],p[1]-.5,p[2]]),()=>[.6+Math.random()*2.6,.6+Math.random()*1.8,.6+Math.random()*2.6]);
instanced(new THREE.CylinderGeometry(.62,.62,.42,18),new THREE.MeshStandardMaterial({color:0xd8b36a,roughness:1}),scatter(90,16,330),()=>[1,1,1]);
// grass tufts (cross planes, canvas alpha)
{const cv=document.createElement('canvas');cv.width=cv.height=128;const g=cv.getContext('2d');g.clearRect(0,0,128,128);
 for(let i=0;i<46;i++){g.strokeStyle=`hsl(${78+Math.random()*36},45%,${26+Math.random()*24}%)`;g.lineWidth=3;g.beginPath();const x=14+Math.random()*100;g.moveTo(x,128);g.quadraticCurveTo(x+Math.random()*18-9,70,x+Math.random()*36-18,8+Math.random()*38);g.stroke()}
 const gt=new THREE.CanvasTexture(cv);const gm=new THREE.MeshStandardMaterial({map:gt,color:0x71813f,alphaTest:.32,side:THREE.DoubleSide,roughness:1});
 const pts=scatter(4200,8,400).filter(p=>p[1]<16);
 instanced(new THREE.PlaneGeometry(1.25,.8),gm,pts.map(p=>[p[0],p[1]+.34,p[2]]),()=>[1,1,1],false);
 instanced(new THREE.PlaneGeometry(1.25,.8),gm,pts.map(p=>[p[0],p[1]+.34,p[2]]),()=>[1,1,1],false).rotation.y=0;
}
// village + gantry + barriers
const houseMat=pbr('cladding',2,1),woodMat=pbr('wood',2,2);
function house(x,z,ry,s=1){const grp=new THREE.Group();const h=terrainH(x,z);
 const base=new THREE.Mesh(new THREE.BoxGeometry(9*s,4.6*s,7*s),houseMat);base.position.y=2.3*s;base.castShadow=base.receiveShadow=true;grp.add(base);
 const roof=new THREE.Mesh(new THREE.CylinderGeometry(0,5.6*s,3*s,4,1),new THREE.MeshStandardMaterial({color:0x6e3b2a,roughness:.9,flatShading:true}));
 roof.rotation.y=Math.PI/4;roof.scale.set(1.18,1,.92);roof.position.y=6*s;roof.castShadow=true;grp.add(roof);
 grp.position.set(x,h,z);grp.rotation.y=ry;scene.add(grp)}
house(-60,-215,.4);house(-38,-228,-.2,1.2);house(-82,-202,.9,.85);house(178,96,-.7,1.1);house(196,78,.3,.9);
{const p=curve.getPointAt(0),tan=curve.getTangentAt(0);
 const gantry=new THREE.Group();
 for(const s of[-1,1]){const post=new THREE.Mesh(new THREE.BoxGeometry(.7,7,.7),woodMat);post.position.set(s*7.4,3.5,0);post.castShadow=true;gantry.add(post)}
 const beam=new THREE.Mesh(new THREE.BoxGeometry(15.6,1.5,.6),new THREE.MeshStandardMaterial({color:0x292524,roughness:.6}));beam.position.y=6.8;gantry.add(beam);
 const cv=document.createElement('canvas');cv.width=1024;cv.height=96;const g=cv.getContext('2d');g.fillStyle='#292524';g.fillRect(0,0,1024,96);
 g.fillStyle='#f59e0b';g.font='900 58px Arial';g.textAlign='center';g.fillText('DUSTLINE APEX',512,66);
 const sign=new THREE.Mesh(new THREE.PlaneGeometry(14,1.3),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(cv),side:THREE.DoubleSide}));sign.position.set(0,6.8,.36);gantry.add(sign);
 gantry.position.set(p.x,terrainH(p.x,p.z),p.z);gantry.rotation.y=Math.atan2(-tan.x,-tan.z);scene.add(gantry)}
// tyre stacks along corners
{const pts=[];for(let i=0;i<130;i++){const t=Math.random(),p=curve.getPointAt(t),tan=curve.getTangentAt(t),s=Math.random()<.5?-1:1;
 const x=p.x-tan.z*8.4*s,z=p.z+tan.x*8.4*s;pts.push([x,terrainH(x,z)+.35,z])}
 instanced(new THREE.TorusGeometry(.46,.2,10,20),new THREE.MeshStandardMaterial({color:0x1c1c1e,roughness:.95}),pts,()=>[1,1,1])}

// ---------- vehicles (extruded profile, bevelled, detailed) ----------
const CARS=[
 {name:'RIDGEBACK 4x4',color:0xb45309,kind:'truck',power:1.0,grip:1.0,top:52},
 {name:'APEX RALLY',color:0x1d4ed8,kind:'rally',power:1.14,grip:1.12,top:60},
 {name:'DUNEFORGE SUV',color:0x3f6212,kind:'suv',power:.94,grip:1.05,top:49}];
function profileMesh(pts,width,mat){const sh=new THREE.Shape();sh.moveTo(pts[0][0],pts[0][1]);
 for(let i=1;i<pts.length;i++)sh.lineTo(pts[i][0],pts[i][1]);
 const g=new THREE.ExtrudeGeometry(sh,{depth:width,bevelEnabled:true,bevelThickness:.09,bevelSize:.09,bevelSegments:3,steps:1});
 g.translate(0,0,-width/2);g.rotateY(Math.PI/2); // shape x = length -> world -z forward? length along z
 const m=new THREE.Mesh(g,mat);m.castShadow=true;return m}
function makeVehicle(spec){
 const grp=new THREE.Group();
 const paint=new THREE.MeshPhysicalMaterial({color:spec.color,roughness:.32,metalness:.15,clearcoat:1,clearcoatRoughness:.12,envMapIntensity:.85});
 const black=new THREE.MeshStandardMaterial({color:0x17181a,roughness:.85});
 const glass=new THREE.MeshPhysicalMaterial({color:0x0b1620,roughness:.05,metalness:.4,envMapIntensity:1.8});
 const chrome=new THREE.MeshStandardMaterial({color:0xd6d3d1,roughness:.25,metalness:.9});
 let body,cabin;
 if(spec.kind==='truck'){
  body=profileMesh([[-2.45,.55],[-2.5,1.02],[-1.2,1.12],[.6,1.12],[2.15,1.05],[2.5,.72],[2.45,.42],[-2.35,.38]],1.78,paint);
  cabin=profileMesh([[-.15,1.1],[.05,1.78],[1.05,1.82],[1.65,1.12]],1.62,glass);
 }else if(spec.kind==='rally'){
  body=profileMesh([[-2.3,.42],[-2.35,.78],[-1.1,.92],[.9,.95],[2.2,.82],[2.45,.5],[2.3,.3],[-2.15,.28]],1.8,paint);
  cabin=profileMesh([[-.7,.9],[-.25,1.42],[.75,1.45],[1.35,.92]],1.55,glass);
 }else{
  body=profileMesh([[-2.4,.5],[-2.45,1.05],[-1.4,1.16],[1.9,1.14],[2.45,.78],[2.4,.4],[-2.3,.36]],1.86,paint);
  cabin=profileMesh([[-1.55,1.12],[-1.25,1.86],[1.15,1.9],[1.8,1.14]],1.68,glass);
 }
 grp.add(body,cabin);
 // details: bumpers, grille, lights, mirrors, arches, rack/wing, snorkel
 const add=(geo,mat,x,y,z,rx=0,ry=0,rz=0)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.rotation.set(rx,ry,rz);m.castShadow=true;grp.add(m);return m};
 add(new THREE.BoxGeometry(1.86,.34,.28),black,0,.48,-2.48); // front bumper (-z fwd)
 add(new THREE.BoxGeometry(1.86,.3,.24),black,0,.5,2.48);
 add(new THREE.BoxGeometry(1.2,.34,.08),black,0,.82,-2.56);
 const lampMat=new THREE.MeshStandardMaterial({color:0xfff7d6,emissive:0xffedb5,emissiveIntensity:1.6,roughness:.2});
 const tailMat=new THREE.MeshStandardMaterial({color:0x7f1d1d,emissive:0xdc2626,emissiveIntensity:.9});
 for(const s of[-1,1]){add(new THREE.BoxGeometry(.42,.2,.07),lampMat,s*.62,.84,-2.57);
  add(new THREE.BoxGeometry(.4,.16,.07),tailMat,s*.64,.88,2.56);
  add(new THREE.BoxGeometry(.08,.22,.3),paint,s*1.0,1.32,-.55); // mirrors
  add(new THREE.TorusGeometry(.56,.11,10,22,Math.PI),black,s*.93,.62,-1.55,0,Math.PI/2,0);
  add(new THREE.TorusGeometry(.56,.11,10,22,Math.PI),black,s*.93,.62,1.55,0,Math.PI/2,0);}
 if(spec.kind==='truck'){add(new THREE.BoxGeometry(1.7,.1,1.5),black,0,1.92,.55); // roof rack
  add(new THREE.CylinderGeometry(.07,.07,1.1,10),black,.86,1.45,-1.15);
  add(new THREE.BoxGeometry(1.8,.16,.16),chrome,0,.62,-2.72);} // bull bar
 if(spec.kind==='rally'){add(new THREE.BoxGeometry(1.7,.07,.5),black,0,1.32,2.42,-.18);
  for(const s of[-1,1])add(new THREE.BoxGeometry(.08,.42,.3),black,s*.7,1.08,2.4);
  add(new THREE.BoxGeometry(1.5,.3,.06),new THREE.MeshStandardMaterial({color:0xf8fafc,roughness:.5}),0,.78,0,0,0,0).position.x=0;}
 if(spec.kind==='suv'){add(new THREE.BoxGeometry(1.6,.09,2.2),black,0,1.97,.1);
  add(new THREE.TorusGeometry(.44,.17,10,22),black,0,1.05,2.62);}
 // wheels with tread blocks + rims
 const wheels=[];
 const tyreMat=new THREE.MeshStandardMaterial({color:0x141414,roughness:.96});
 for(const [x,z] of [[-.93,-1.55],[.93,-1.55],[-.93,1.55],[.93,1.55]]){
  const w=new THREE.Group();
  const tyre=new THREE.Mesh(new THREE.CylinderGeometry(.5,.5,.42,28),tyreMat);tyre.rotation.z=Math.PI/2;tyre.castShadow=true;w.add(tyre);
  {const tread=new THREE.InstancedMesh(new THREE.BoxGeometry(.44,.09,.16),tyreMat,18);const d=new THREE.Object3D();
   for(let i=0;i<18;i++){const a=i/18*Math.PI*2;d.position.set(0,Math.sin(a)*.5,Math.cos(a)*.5);d.rotation.set(-a,0,0);d.updateMatrix();tread.setMatrixAt(i,d.matrix)}w.add(tread)}
  const rim=new THREE.Mesh(new THREE.CylinderGeometry(.27,.27,.44,18),chrome);rim.rotation.z=Math.PI/2;w.add(rim);
  {const spokes=new THREE.InstancedMesh(new THREE.BoxGeometry(.46,.09,.2),black,5);const d=new THREE.Object3D();
   for(let i=0;i<5;i++){const a=i/5*Math.PI*2;d.position.set(0,Math.sin(a)*.16,Math.cos(a)*.16);d.rotation.set(-a,0,0);d.updateMatrix();spokes.setMatrixAt(i,d.matrix)}w.add(spokes)}
  w.position.set(x,.5,z);grp.add(w);wheels.push(w)}
 grp.userData.wheels=wheels;return grp;
}

// ---------- particles (Effekseer-style layered) ----------
const PMAX=2600,pPos=new Float32Array(PMAX*3),pCol=new Float32Array(PMAX*3),pVel=[],pLife=new Float32Array(PMAX);let pHead=0;
for(let i=0;i<PMAX;i++){pVel.push(new THREE.Vector3());pPos[i*3+1]=-50}
const pGeo=new THREE.BufferGeometry();pGeo.setAttribute('position',new THREE.BufferAttribute(pPos,3));pGeo.setAttribute('color',new THREE.BufferAttribute(pCol,3));
const points=new THREE.Points(pGeo,new THREE.PointsMaterial({size:.55,vertexColors:true,transparent:true,opacity:.55,depthWrite:false}));
scene.add(points);
function spawnP(x,y,z,vx,vy,vz,life,r,g,b){const i=pHead;pHead=(pHead+1)%PMAX;
 pPos.set([x,y,z],i*3);pCol.set([r,g,b],i*3);pVel[i].set(vx,vy,vz);pLife[i]=life}
function updateP(dt){for(let i=0;i<PMAX;i++){if(pLife[i]<=0)continue;pLife[i]-=dt;
  pVel[i].y+=1.6*dt;pVel[i].multiplyScalar(1-1.4*dt);
  pPos[i*3]+=pVel[i].x*dt;pPos[i*3+1]+=pVel[i].y*dt;pPos[i*3+2]+=pVel[i].z*dt;
  if(pLife[i]<=0)pPos[i*3+1]=-50}
 pGeo.attributes.position.needsUpdate=true;pGeo.attributes.color.needsUpdate=true}

// ---------- audio (synth engine) ----------
let AC=null,osc=null,oscGain=null;
function initAudio(){if(AC)return;try{AC=new (window.AudioContext||window.webkitAudioContext)();
 osc=AC.createOscillator();osc.type='sawtooth';const f=AC.createBiquadFilter();f.type='lowpass';f.frequency.value=900;
 oscGain=AC.createGain();oscGain.gain.value=0;osc.connect(f).connect(oscGain).connect(AC.destination);osc.start()}catch(e){}}

// ---------- game state ----------
let selCar=0,mode='menu',camMode=0,dash=1,dashCd=0,lap=1,raceT=0,lastT=0,score=0;
const keys={};
addEventListener('keydown',e=>{keys[e.code]=true;if(e.code==='KeyC')camMode=(camMode+1)%3;if(e.code==='KeyR')resetCar()});
addEventListener('keyup',e=>keys[e.code]=false);
document.querySelectorAll('.touch button').forEach(b=>{const k=b.dataset.k;
 const on=e=>{e.preventDefault();keys[k]=true},off=e=>{e.preventDefault();keys[k]=false};
 b.addEventListener('pointerdown',on);b.addEventListener('pointerup',off);b.addEventListener('pointerleave',off)});
const player=makeVehicle(CARS[0]);scene.add(player);
let playerSpec=CARS[0];
function setPlayerCar(i){selCar=i;playerSpec=CARS[i];const old=player;const nv=makeVehicle(playerSpec);
 nv.position.copy(old.position);nv.quaternion.copy(old.quaternion);scene.remove(old);scene.add(nv);
 Object.assign(player,nv);player.children=nv.children;player.userData=nv.userData;
 document.querySelectorAll('#cars button').forEach((b,j)=>b.classList.toggle('sel',j===i))}
const rivals=[];
const RIVAL_NAMES=['KAI','MIRA','DEV','SARA','ROHAN'];
for(let i=0;i<5;i++){const spec={...CARS[i%3],color:[0xdc2626,0xfacc15,0x0ea5e9,0xe7e5e4,0x7c3aed][i]};
 const m=makeVehicle(spec);scene.add(m);
 rivals.push({mesh:m,t:.012+i*.014,speed:24+Math.random()*7,lat:(i%2?3.4:-3.4),spin:0,spinV:0,name:RIVAL_NAMES[i],lap:1})}
function placeOnRoad(obj,t,lat){const p=curve.getPointAt(t%1),tan=curve.getTangentAt(t%1);
 const x=p.x-tan.z*lat,z=p.z+tan.x*lat;obj.position.set(x,terrainH(x,z)+.55,z);
 obj.rotation.set(0,Math.atan2(-tan.x,-tan.z),0);return tan}

// ---------- Rapier physics ----------
let world=null,body=null,vehicle=null,physReady=false;
async function initPhysics(){
 await RAPIER.init();world=new RAPIER.World({x:0,y:-9.81,z:0});
 // heightfield collider from terrain samples
 const N=129,heights=new Float32Array(N*N);
 for(let j=0;j<N;j++)for(let i=0;i<N;i++){const x=(i/(N-1)-.5)*SIZE,z=(j/(N-1)-.5)*SIZE;
  heights[i*N+j]=terrainH(x,z)}
 const ground=world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
 world.createCollider(RAPIER.ColliderDesc.heightfield(N-1,N-1,heights,{x:SIZE,y:1,z:SIZE}),ground);
 const p=curve.getPointAt(0),tan=curve.getTangentAt(0);
 body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x,terrainH(p.x,p.z)+.85,p.z)
  .setLinearDamping(.12).setAngularDamping(.6));
 const yaw=Math.atan2(-tan.x,-tan.z);
 body.setRotation({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)},true);
 world.createCollider(RAPIER.ColliderDesc.cuboid(.95,.55,2.45).setTranslation(0,.55,0).setDensity(115),body);
 vehicle=world.createVehicleController(body);
 for(const [x,z] of [[-.93,-1.55],[.93,-1.55],[-.93,1.55],[.93,1.55]]){
  vehicle.addWheel({x,y:.5,z},{x:0,y:-1,z:0},{x:-1,y:0,z:0},.42,.5)}
 for(let i=0;i<4;i++){vehicle.setWheelSuspensionStiffness(i,32);vehicle.setWheelSuspensionCompression(i,2.4);
  vehicle.setWheelSuspensionRelaxation(i,3.2);vehicle.setWheelMaxSuspensionTravel(i,.45);
  vehicle.setWheelFrictionSlip(i,2.6)}
 physReady=true;
}
function resetCar(){if(!body)return;const t=nearestT(player.position),p=curve.getPointAt(t),tan=curve.getTangentAt(t);
 body.setTranslation({x:p.x,y:terrainH(p.x,p.z)+1.6,z:p.z},true);
 const yaw=Math.atan2(-tan.x,-tan.z);body.setRotation({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)},true);
 body.setLinvel({x:0,y:0,z:0},true);body.setAngvel({x:0,y:0,z:0},true)}
function nearestT(pos){let best=0,bd=1e18;for(let i=0;i<400;i++){const p=roadPts[i],d=(p.x-pos.x)**2+(p.z-pos.z)**2;if(d<bd){bd=d;best=i}}return best/400}

// ---------- PeerJS multiplayer ----------
let peer=null,conn=null,pingMs=null,pingEMA=null,remoteMesh=null,remoteBuf=[];
function setupConn(c){conn=c;c.on('data',d=>{
 if(d.type==='ping'){c.send({type:'pong',ts:d.ts});return}
 if(d.type==='pong'){const rtt=performance.now()-d.ts;pingEMA=pingEMA==null?rtt:pingEMA*.75+rtt*.25;pingMs=Math.round(pingEMA);return}
 if(d.type==='state'){remoteBuf.push({t:performance.now(),...d});if(remoteBuf.length>30)remoteBuf.shift();
  if(!remoteMesh){remoteMesh=makeVehicle({...CARS[1],color:0xf8fafc});scene.add(remoteMesh)}}});
 setInterval(()=>{if(conn&&conn.open)conn.send({type:'ping',ts:performance.now()})},1000)}
function hostRoom(){peer=new Peer('dustline-'+Math.random().toString(36).slice(2,7).toUpperCase());
 peer.on('open',id=>{document.getElementById('room').textContent='ROOM CODE: '+id.replace('dustline-','')+' — share it, race starts now';startRace()});
 peer.on('connection',setupConn);peer.on('error',e=>toast('HOST ERROR'))}
function joinRoom(code){peer=new Peer();peer.on('open',()=>{const c=peer.connect('dustline-'+code.trim().toUpperCase());
 c.on('open',()=>{setupConn(c);startRace()});c.on('error',()=>toast('JOIN FAILED'))})}
let netT=0;
function netSync(dt){if(!conn||!conn.open||!body)return;netT+=dt;if(netT<.055)return;netT=0;
 const tr=body.translation(),r=body.rotation();
 conn.send({type:'state',x:tr.x,y:tr.y,z:tr.z,q:[r.x,r.y,r.z,r.w]});
 if(remoteMesh&&remoteBuf.length){const s=remoteBuf[remoteBuf.length-1];
  remoteMesh.position.lerp(new THREE.Vector3(s.x,s.y,s.z),.45);
  remoteMesh.quaternion.slerp(new THREE.Quaternion(...s.q),.45)}}

// ---------- UI ----------
const $=id=>document.getElementById(id);
CARS.forEach((c,i)=>{const b=document.createElement('button');b.textContent=c.name;if(i===0)b.classList.add('sel');
 b.onclick=()=>setPlayerCar(i);$('cars').appendChild(b)});
['Low','Med','High'].forEach(q=>{const b=document.createElement('button');b.textContent=q.toUpperCase();
 if(q===quality)b.classList.add('sel');b.onclick=()=>{quality=q;applyQ();
  document.querySelectorAll('#quality button').forEach(x=>x.classList.toggle('sel',x===b))};$('quality').appendChild(b)});
function toast(msg){const t=$('toast');t.textContent=msg;t.style.opacity=1;setTimeout(()=>t.style.opacity=0,1600)}
let camSnap=true;function startRace(){mode='play';camSnap=true;$('menu').style.display='none';$('hud').style.display='block';
 document.querySelectorAll('.touch').forEach(e=>e.classList.add('on'));initAudio();raceT=0;lap=1}
$('solo').onclick=startRace;$('host').onclick=hostRoom;$('join').onclick=()=>joinRoom($('code').value);
placeOnRoad(player,0,0);rivals.forEach(r=>placeOnRoad(r.mesh,r.t,r.lat));
applyQ();initPhysics();

// ---------- main loop ----------
const clock=new THREE.Clock();let steer=0,fpsEMA=60,adaptT=0;
const camPos=new THREE.Vector3(0,8,-14);
function fmtT(s){return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')}
function animate(){requestAnimationFrame(animate);
 const dt=Math.min(clock.getDelta(),.05);fpsEMA=fpsEMA*.95+(1/Math.max(dt,.001))*.05;
 adaptT+=dt;if(adaptT>4&&mode==='play'){adaptT=0;
  if(fpsEMA<27&&quality!=='Low'){quality=quality==='High'?'Med':'Low';applyQ()}
  else if(fpsEMA>57&&quality==='Low'&&!isPhone){quality='Med';applyQ()}}
 const gas=(keys.KeyW||keys.ArrowUp||keys.gas)?1:0, brake=(keys.KeyS||keys.ArrowDown||keys.brake)?1:0;
 const left=(keys.KeyA||keys.ArrowLeft||keys.left)?1:0, right=(keys.KeyD||keys.ArrowRight||keys.right)?1:0;
 steer=lerp(steer,(left-right)*.52,1-Math.pow(.0015,dt));
 const dashing=(keys.ShiftLeft||keys.ShiftRight||keys.dash)&&dash>0&&mode==='play';
 if(dashing)dash=Math.max(0,dash-dt*.45);else dash=Math.min(1,dash+dt*.14);
 let speed=0;
 if(physReady&&mode==='play'){
  const vel=body.linvel();speed=Math.hypot(vel.x,vel.z);
  const fwd=new THREE.Vector3(0,0,-1).applyQuaternion(player.quaternion);
  const fSpeed=vel.x*fwd.x+vel.z*fwd.z;
  const engine=gas?-9500*playerSpec.power*(dashing?1.9:1):0; // Rapier axle -x: negative = forward (-z nose)
  for(let i=0;i<4;i++){
   vehicle.setWheelEngineForce(i,i>=2?engine:engine*.55);
   vehicle.setWheelSteering(i,i<2?steer:0);
   vehicle.setWheelBrake(i,brake?(fSpeed>1?90:0):(keys.Space&&i>=2?70:0));
   if(brake&&fSpeed<=1)vehicle.setWheelEngineForce(i,4200);
   vehicle.setWheelFrictionSlip(i,(keys.Space?1.15:2.6)*playerSpec.grip)}
  if(dashing){body.applyImpulse({x:fwd.x*260*dt*8,y:0,z:fwd.z*260*dt*8},true)}
  world.timestep=clamp(dt,.008,.033);vehicle.updateVehicle(world.timestep);world.step();
  const tr=body.translation(),r=body.rotation();
  player.position.set(tr.x,tr.y,tr.z);player.quaternion.set(r.x,r.y,r.z,r.w);
  // wheel spin/steer visual
  player.userData.wheels.forEach((w,i)=>{w.rotation.x-=fSpeed*dt/.5;if(i<2)w.rotation.y=steer});
  // dust / spray
  const wet=Math.hypot(tr.x-120,tr.z-190)<80;
  if(speed>6&&Math.random()<.85){const back=player.position.clone().addScaledVector(fwd,-2.4);
   for(let k=0;k<3;k++)spawnP(back.x+(Math.random()-.5)*1.6,back.y+.3,back.z+(Math.random()-.5)*1.6,
    -fwd.x*speed*.22+(Math.random()-.5)*3,1.6+Math.random()*2.4,-fwd.z*speed*.22+(Math.random()-.5)*3,
    .8+Math.random()*.8, wet?.75:.72, wet?.85:.6, wet?.9:.42)}
  raceT+=dt;
  const pt=nearestT(player.position);
  if(lastT>.9&&pt<.1){lap++;toast('LAP '+lap)}lastT=pt;
  // ram rivals
  for(const rv of rivals){const d=player.position.distanceTo(rv.mesh.position);
   if(d<4.6&&speed>11&&rv.spin<=0){rv.spin=1.6;rv.spinV=(Math.random()<.5?-1:1)*(2.4+speed*.06);
    score+=250;toast('RAM +250 · '+rv.name);
    for(let k=0;k<26;k++)spawnP(rv.mesh.position.x,rv.mesh.position.y+1,rv.mesh.position.z,
     (Math.random()-.5)*14,Math.random()*7,(Math.random()-.5)*14,.55,1,.72,.25)}}
  netSync(dt);
 }
 // rivals AI spline
 for(const rv of rivals){
  if(mode==='play'){const target=rv.speed*(rv.spin>0?.35:1);
   rv.t=(rv.t+target*dt/1850)%1;if(rv.spin>0)rv.spin-=dt}
  const tan=placeOnRoad(rv.mesh,rv.t,rv.lat+Math.sin(performance.now()*.0004+rv.lat)*1.1);
  rv.mesh.position.y+=Math.abs(Math.sin(performance.now()*.012+rv.lat*7))*.05;
  if(rv.spin>0)rv.mesh.rotation.y+=Math.sin(rv.spin*5)*rv.spinV*.16;
  rv.mesh.userData.wheels.forEach(w=>w.rotation.x-=rv.speed*dt/.5);
  if(mode==='play'&&Math.random()<.4){const p=rv.mesh.position;
   spawnP(p.x-tan.x*2.4,p.y+.3,p.z-tan.z*2.4,-tan.x*4,1.8,-tan.z*4,.9,.7,.58,.4)}}
 // camera
 const fwd=new THREE.Vector3(0,0,-1).applyQuaternion(player.quaternion);fwd.y=0;fwd.normalize();
 let desired,fov=62+(dashing?10:0)+clamp(speed*.12,0,7);
 if(mode==='menu'){const a=performance.now()*.00012;
  desired=new THREE.Vector3(player.position.x+Math.sin(a)*13,player.position.y+4.2,player.position.z+Math.cos(a)*13);
  camera.position.lerp(desired,.04);camera.lookAt(player.position.x,player.position.y+1.1,player.position.z)}
 else if(camMode===1){desired=player.position.clone().addScaledVector(fwd,1.4);desired.y+=1.55;
  camera.position.copy(desired);camera.lookAt(desired.clone().addScaledVector(fwd,30))}
 else if(camMode===2){desired=player.position.clone().addScaledVector(fwd,-16);desired.y+=8;
  camera.position.lerp(desired,1-Math.pow(.01,dt));camera.lookAt(player.position.clone().addScaledVector(fwd,10))}
 else{desired=player.position.clone().addScaledVector(fwd,-11.5);desired.y+=4.6;
  if(camSnap){camera.position.copy(desired);camSnap=false}else camera.position.lerp(desired,1-Math.pow(.002,dt));
  const look=player.position.clone().addScaledVector(fwd,13);look.y+=1.2;camera.lookAt(look)}
 camera.fov=lerp(camera.fov,fov,.06);camera.updateProjectionMatrix();
 sun.position.set(player.position.x-320,player.position.y+210,player.position.z-180);
 sun.target.position.copy(player.position);
 updateP(dt);
 // HUD
 if(mode==='play'){
  $('speed').innerHTML='<b>'+Math.round(speed*3.6)+'</b> <small>KM/H</small>';
  const pt=nearestT(player.position);let ahead=1;
  for(const rv of rivals){let d=rv.t-pt;if(d<-.5)d+=1;if(d>0&&d<.5)ahead++}
  $('pos').innerHTML=ahead+'/6<small>LAP '+lap+' · '+fmtT(raceT)+(score?' · '+score+' PTS':'')+'</small>';
  $('ping').textContent=conn?(pingMs==null?'-- ms':pingMs+' ms'):'SOLO';
  $('ping').style.color=pingMs==null||pingMs<60?'#86efac':pingMs<120?'#fbbf24':'#f87171';
  $('dashfill').style.width=(dash*100)+'%';
  const mc=$('map').getContext('2d');mc.clearRect(0,0,300,300);
  mc.strokeStyle='rgba(255,255,255,.75)';mc.lineWidth=7;mc.beginPath();
  roadPts.forEach((p,i)=>{const x=150+p.x*.42,y=150+p.z*.42;i?mc.lineTo(x,y):mc.moveTo(x,y)});mc.closePath();mc.stroke();
  mc.fillStyle='#38bdf8';mc.beginPath();mc.arc(150+120*.42,150+190*.42,26,0,7);mc.fill();
  for(const rv of rivals){mc.fillStyle='#ef4444';mc.beginPath();
   mc.arc(150+rv.mesh.position.x*.42,150+rv.mesh.position.z*.42,6,0,7);mc.fill()}
  mc.fillStyle='#f59e0b';mc.beginPath();mc.arc(150+player.position.x*.42,150+player.position.z*.42,8,0,7);mc.fill();
  if(osc){osc.frequency.value=55+speed*3.4+(gas?26:0);oscGain.gain.value=.028+clamp(speed/60,0,1)*.03}
 }
 renderer.render(scene,camera);
}
animate();
window.__game={startSolo:startRace,getState:()=>({mode,physReady,quality,
 tris:renderer.info.render.triangles,calls:renderer.info.render.calls,
 pos:player.position.toArray(),fps:Math.round(fpsEMA),vel:body?body.linvel():null,wheel:vehicle?[0,1,2,3].map(i=>vehicle.wheelIsInContact(i)):null})};
