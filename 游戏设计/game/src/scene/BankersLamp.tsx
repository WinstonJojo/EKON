import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useDeskProps } from './deskProps';
import { ANCHOR_POSITIONS } from './spatialAnchors';

const noPicking = () => {};
/** The chain hangs from inside the shade; the prop is built around this point */
const CHAIN_TOP: [number, number, number] = [0.346, 1.48, 0.48];
const CHAIN_REST = 0.3;
const CHAIN_HOVER = 2.2;
const PULL_DECAY_DURATION = 2.5;
const PULL_STRETCH_DURATION = 0.24;

/** The player's work lamp (`lamp*` in scripts/props_desk.py). Pulling the chain switches it. */
export function BankersLamp({on, onPull}: {on:boolean; onPull?:()=>void}) {
  const pullAgeRef = useRef<number | null>(null);
  const swayPhaseRef = useRef(0);
  const { material, part } = useDeskProps('desk');
  const chain = useRef<THREE.Mesh>(null);
  // Its own copy, so that it can light up under the pointer
  const chainMaterial = useMemo(() => {
    const copy = material.clone();
    copy.emissive.set('#ffb34f');
    copy.emissiveMap = copy.map;
    copy.emissiveIntensity = CHAIN_REST;
    return copy;
  }, [material]);
  useEffect(() => () => chainMaterial.dispose(), [chainMaterial]);
  useFrame((_, delta) => {
    if (!chain.current) return;
    if (document.documentElement.dataset.reducedMotion === 'true') {
      pullAgeRef.current = null;
      chain.current.rotation.z = 0;
      chain.current.scale.y = 1;
      return;
    }

    const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.05) : 0;
    swayPhaseRef.current = (swayPhaseRef.current + dt * 1.15) % (Math.PI * 2);

    let pullOsc = 0;
    let pullStretch = 0;
    if (pullAgeRef.current !== null) {
      const t = Math.max(0, pullAgeRef.current + dt);
      if (t >= PULL_DECAY_DURATION) {
        pullAgeRef.current = null;
      } else {
        pullAgeRef.current = t;
        pullOsc = 0.21 * Math.sin(t * 16) * Math.exp(-4 * t);
        pullStretch = t < PULL_STRETCH_DURATION
          ? 0.23 * Math.sin((t / PULL_STRETCH_DURATION) * Math.PI)
          : 0;
      }
    }

    chain.current.rotation.z = Math.sin(swayPhaseRef.current) * 0.018 + pullOsc;
    chain.current.scale.y = 1 + pullStretch;
  });

  return (
    <group name="banker_lamp_scene" position={ANCHOR_POSITIONS.bankerLamp} rotation={[0, -0.78, 0]} scale={1.08}>
      <mesh name="lamp_body" geometry={part('lamp')} material={material} castShadow receiveShadow raycast={noPicking} />
      <mesh name="lamp_lining" geometry={part('lamp_lining')} raycast={noPicking}>
        <meshStandardMaterial color="#d8cdb0" roughness={0.42} emissive="#ffb765" emissiveIntensity={on ? .62 : 0} />
      </mesh>
      <mesh name="lamp_inner_bulb" geometry={part('lamp_bulb')} raycast={noPicking}>
        <meshStandardMaterial color="#ffefd0" emissive="#ffd08a" emissiveIntensity={on ? 2.4 : 0} roughness={0.32} />
      </mesh>
      <mesh ref={chain} name="pull_chain" geometry={part('lamp_chain')} material={chainMaterial} position={CHAIN_TOP} raycast={noPicking} />
      {onPull && <mesh name="chain_handle" position={[.346,1.07,.48]}
        onPointerOver={e=>{ e.stopPropagation(); document.body.style.cursor='pointer'; chainMaterial.emissiveIntensity = CHAIN_HOVER; }}
        onPointerOut={()=>{ document.body.style.cursor='auto'; chainMaterial.emissiveIntensity = CHAIN_REST; }}
        onClick={e => {
          e.stopPropagation();
          if (document.documentElement.dataset.reducedMotion !== 'true') {
            pullAgeRef.current = 0;
          }
          onPull();
        }}>
        <boxGeometry args={[.29,.73,.29]} />
        <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
      </mesh>}
    </group>
  );
}
