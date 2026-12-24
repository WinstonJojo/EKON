import {useEffect, useMemo, useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const noPick=()=>{};
const wires=[
  [[0,1],[.82,.8],[1,0],[.82,-.8],[0,-1],[-.82,-.8],[-1,0],[-.82,.8],[0,1]],
  [[-.72,.55],[.12,1],[.14,.87],[.14,-1]],
  [[-.95,.51],[-.68,.88],[.22,1],[.96,.68],[.8,.24],[-.96,-.94],[-.81,-1],[1,-1]],
  [[-.98,.99],[.87,.99],[.96,.91],[-.26,.11],[.65,0],[1,-.45],[.72,-.86],[0,-1],[-.94,-.77]],
  [[.53,-1],[.53,.92],[.4,1],[-1,-.25],[-.93,-.32],[1,-.32]],
  [[.98,1],[-.76,1],[-.84,.93],[-.95,.06],[.33,.14],[1,-.3],[.78,-.84],[0,-1],[-.94,-.78]],
  [[.6,1],[-.43,.64],[-.97,-.15],[-.75,-.86],[0,-1],[.87,-.78],[.93,-.26],[.25,.09],[-.94,-.14]],
  [[-1,1],[.94,1],[1,.92],[-.5,-1]],
  [[0,0],[-.9,.48],[-.62,.9],[0,1],[.74,.87],[.91,.46],[0,0],[-1,-.51],[-.74,-.88],[0,-1],[.82,-.86],[.98,-.48],[0,0]],
  [[-.62,-1],[.4,-.55],[.98,.27],[.72,.9],[0,1],[-.86,.77],[-.94,.26],[-.25,-.07],[.95,.18]],
];

function lathe(points:number[][]){
  return new THREE.LatheGeometry(points.map(([r,y])=>new THREE.Vector2(r,y)),36);
}
function fittings(){
  const parts:THREE.BufferGeometry[]=[
    lathe([[0,-.282],[.162,-.282],[.169,-.269],[.169,-.255],[.155,-.25],[.155,-.225],[.162,-.219],[.159,-.203],[.132,-.196],[0,-.196]]),
    lathe([[.143,.167],[.147,.171],[.147,.178],[.14,.181]]),
  ];
  for(let i=0;i<36;i++) parts.push(new THREE.BoxGeometry(.007,.024,.008).translate(0,-.238,.156).rotateY(i*Math.PI/18));
  for(const x of [-.116,.116]) parts.push(new THREE.CylinderGeometry(.005,.005,.368,6).translate(x,-.012,0));
  const merged = mergeGeometries(parts);
  for(const p of parts) p.dispose();
  return merged;
}

function Tube({x,digit,heat}:{x:number;digit:number;heat:string}){
  const base=useMemo(fittings,[]);
  const glass=useMemo(()=>lathe([[.139,-.205],[.143,-.184],[.143,.168],[.137,.193],[.11,.217],[.063,.23],[.018,.235],[.009,.256],[0,.261]]),[]);
  const wire=useMemo(()=>{
    const curve=new THREE.CatmullRomCurve3(wires[digit].map(([x,y])=>new THREE.Vector3(x*.085,y*.14,.047)),false,'catmullrom',.26);
    return new THREE.TubeGeometry(curve,72,.012,8);
  },[digit]);
  useEffect(()=>()=>{ base.dispose(); glass.dispose(); },[base,glass]);
  useEffect(()=>()=>wire.dispose(),[wire]);
  const hazeUniforms = useMemo(
    () => ({ heat: { value: new THREE.Color(heat) }, flare: { value: 0 } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    hazeUniforms.heat.value.set(heat);
  }, [hazeUniforms, heat]);
  const pulse=useRef(0);
  const prev=useRef(digit);
  useFrame((_,rawDt)=>{
    const dt=Math.min(rawDt,0.05);
    if(prev.current!==digit){ prev.current=digit; pulse.current=1; }
    hazeUniforms.flare.value=pulse.current;
    pulse.current*=Math.exp(-10*dt);
  });
  return <group name="nixie" position={[x,0,0]}>
    <mesh geometry={base} raycast={noPick}>
      <meshStandardMaterial color="#e7ad60" roughness={.26} metalness={.78} emissive="#6e411b" emissiveIntensity={.32}/>
    </mesh>
    <mesh geometry={glass} raycast={noPick}>
      <meshPhysicalMaterial transparent opacity={.18} color="#efbf88" roughness={.1} clearcoat={1} depthWrite={false}/>
    </mesh>
    <mesh geometry={wire} raycast={noPick}>
      <meshBasicMaterial color="#fff3bf" toneMapped={false}/>
    </mesh>
    <mesh geometry={wire} raycast={noPick} renderOrder={2}>
      <shaderMaterial transparent depthWrite={false} blending={THREE.AdditiveBlending}
        vertexShader="void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position+normal*.014,1.);}"
        fragmentShader="void main(){gl_FragColor=vec4(1.,.25,.037,.54);}"/>
    </mesh>
    <mesh position={[0,0,.1]} renderOrder={3} raycast={noPick}>
      <planeGeometry args={[.43,.55]}/>
      <shaderMaterial uniforms={hazeUniforms}
        transparent depthWrite={false} blending={THREE.AdditiveBlending}
        vertexShader="varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}"
        fragmentShader="uniform vec3 heat;uniform float flare;varying vec2 v;
          void main(){float d=length(v-.5);float a=(1.-smoothstep(.0,.5,d))*(.4+.48*flare);
          gl_FragColor=vec4(heat,a);}"/>
    </mesh>
  </group>;
}

export function NixieDisplay({value,severity}:{value:number;severity:'safe'|'strained'|'uncontrolled'}){
  const heat={safe:'#ffb14b',strained:'#ff7921',uncontrolled:'#ff3720'}[severity];
  return <group position={[.095,.384,.288]} rotation={[-.68,0,0]}>
    <mesh position={[0,-.009,-.13]} raycast={noPick}>
      <boxGeometry args={[.683,.52,.046]}/>
      <meshStandardMaterial color="#1b110d" roughness={.65} />
    </mesh>
    <Tube x={-.177} digit={Math.floor(value/10)} heat={heat}/>
    <Tube x={.177} digit={value%10} heat={heat}/>
  </group>;
}
