import * as THREE from 'three';

type Tuple = [number,number,number];
type Finish = 'antiqueBrass'|'agedBronze'|'ebony'|'goldLeaf'|'smokedGlass'|'parchment'|'lensGlass'|'crimsonWax';
type Add = (key:Finish, geometry:THREE.BufferGeometry, frame:THREE.Matrix4, offset?:Tuple, rotation?:Tuple)=>void;
type Frame = (offset:Tuple, rotation?:Tuple, parent?:THREE.Matrix4)=>THREE.Matrix4;

// Shared by the contact shadows and every fitting, including the watch's dial.
export const instrumentLayout = {
  ink:[5.98,.011,-2.04] as Tuple,
  watch:[5.93,.011,-.34] as Tuple,
  pen:[5.6,.066,-1.21] as Tuple,
};

// Model the accessories in local coordinates. The original desk fused the metal
// trim of all five objects into one mesh, so moving the dial left its case behind.
export function addDeskInstruments(add:Add, frame:Frame, hideUnitLamp:boolean) {
  const side = Math.PI/2;
  const ring = (key:Finish, base:THREE.Matrix4, radius:number, thickness:number, y:number) =>
    add(key,new THREE.TorusGeometry(radius,thickness,10,64),base,[0,y,0],[side,0,0]);
  const lathe = (key:Finish, base:THREE.Matrix4, profile:[number,number][], segments=64) =>
    add(key, new THREE.LatheGeometry(profile.map(([x,y]) => new THREE.Vector2(x,y)),segments),base);
  const cylinder = (key:Finish, base:THREE.Matrix4, r:number, y:number, h:number) =>
    add(key,new THREE.CylinderGeometry(r,r,h,48),base,[0,y,0]);

  // Closed travelling ink bottle, with a recessed black glass foot, shoulder,
  // neck ferrule and a knurled screw cap. The base stops clear of the lamp.
  const ink=frame(instrumentLayout.ink);
  lathe('agedBronze',ink,[[0,0],[.275,0],[.291,.011],[.292,.02],[.281,.032],[.212,.034],[0,.034]]);
  ring('antiqueBrass',ink,.266,.007,.034);
  cylinder('ebony',ink,.195,.112,.155);
  lathe('smokedGlass',ink,[[0,.034],[.19,.034],[.215,.042],[.224,.063],[.209,.214],
    [.204,.241],[.193,.256],[.157,.282],[.127,.294],[.117,.308],[.117,.337],[0,.337]]);
  ring('goldLeaf',ink,.132,.007,.3);
  lathe('antiqueBrass',ink,[[0,.318],[.128,.318],[.145,.327],[.145,.384],[.14,.392],[.116,.398],[0,.398]]);
  for(let i=0;i<44;i++){
    const a=i*2*Math.PI/44;
    add('agedBronze',new THREE.BoxGeometry(.005,.038,.004),ink,[.145*Math.sin(a),.356,.145*Math.cos(a)],[0,a,0]);
  }
  ring('goldLeaf',ink,.098,.004,.4);
  cylinder('ebony',ink,.083,.4,.006);
  ring('antiqueBrass',ink,.052,.003,.405);

  // Watch case. The Roman enamel dial uses the existing dial artwork.
  const watch=frame(instrumentLayout.watch,[0,.25,0]);
  lathe('antiqueBrass',watch,[[0,0],[.26,0],[.303,.009],[.327,.028],[.334,.047],
    [.334,.068],[.323,.087],[.306,.096],[.289,.096],[.286,.086],[0,.086]]);
  ring('agedBronze',watch,.331,.004,.055);
  ring('goldLeaf',watch,.306,.008,.096);
  ring('agedBronze',watch,.292,.004,.094);
  const fob = frame([0,.054,-.361],[side,0,0],watch);
  cylinder('antiqueBrass',fob,.033,0,.083);
  ring('goldLeaf',fob,.034,.005,-.031);
  add('antiqueBrass',new THREE.TorusGeometry(.069,.009,10,52),watch,[0,.054,-.441],[side,0,0]);
  const chain = new THREE.CatmullRomCurve3([
    new THREE.Vector3(.045,.054,-.489),new THREE.Vector3(.21,.011,-.47),
    new THREE.Vector3(.45,.012,-.35),new THREE.Vector3(.51,.012,-.2),new THREE.Vector3(.44,.012,.1),
  ]);
  for(let i=0;i<32;i++){
    const p=chain.getPointAt(i/31);
    const d=chain.getTangentAt(i/31);
    const link=frame([p.x,Math.max(.02,p.y),p.z],[0,-Math.atan2(d.z,d.x),0],watch);
    const oval=new THREE.TorusGeometry(.0165,.0038,6,14);
    oval.scale(1.42,.86,1);
    add('antiqueBrass',oval,link,[0,0,0],[i%2 ? .1 : side,0,0]);
  }

  // Polished black pen barrel with stepped collars, feed, a split nib and clip.
  const pen=frame(instrumentLayout.pen,[0,.38,0]);
  const axis=frame([0,0,0],[0,0,-side],pen);
  lathe('ebony',axis,[[0,-.55],[.026,-.545],[.044,-.513],[.054,-.47],[.054,-.19],[.05,-.18],
    [.05,.08],[.046,.31],[.034,.39],[.027,.42],[0,.42]],40);
  for(const y of [-.478,-.225,-.201,.098,.372]) ring('antiqueBrass',axis,y>.3?.036:.052,.0048,y);
  add('goldLeaf', new THREE.BoxGeometry(.22,.007,.017),pen,[-.379,.057,0]);
  add('antiqueBrass',new THREE.SphereGeometry(.01,14,8),pen,[-.266,.058,0]);
  add('goldLeaf',new THREE.CylinderGeometry(.004,.031,.153,24),pen,[.488,0,0],[0,0,-side]);
  add('ebony',new THREE.BoxGeometry(.062,.002,.003),pen,[.534,.01,0],[0,0,-.175]);

  // Brass sockets support the four action lamps. Leave no empty unit socket
  // visible in the first two lessons.
  const panel=frame([-.1,.088,3.24]);
  add('agedBronze',new THREE.BoxGeometry(1.82,.016,.24),panel);
  for (const x of [-.86,.86]) for (const z of [-.09,.09])
    add('goldLeaf',new THREE.SphereGeometry(.012,14,8),panel,[x,.009,z]);
  for(const x of hideUnitLamp ? [-.1,.25,.6] : [-.6,-.1,.25,.6]){
    const socket=frame([x,0,0],undefined,panel);
    lathe('antiqueBrass',socket,[[.064,.008],[.102,.008],[.1,.019],[.084,.04],[.066,.04],[.064,.008]],36);
    ring('goldLeaf',socket,.078,.009,.043);
  }
  // Three separate stacks, with a struck border and a thin burnished rim.
  for(const [x,z,count] of [[5.7,.36,6],[6.09,.58,4],[5.61,.77,2]]){
    for(let i=0;i<count;i++){
      const coin=frame([x+Math.sin(3*i)*.009,.011+i*.039,z+Math.cos(5*i)*.008]);
      cylinder(i%2?'antiqueBrass':'goldLeaf',coin,.164,.017,.034);
      ring('goldLeaf',coin,.15,.0048,.034);
      if(i===count-1) ring('agedBronze',coin,.104,.002,.035);
    }
  }
}
