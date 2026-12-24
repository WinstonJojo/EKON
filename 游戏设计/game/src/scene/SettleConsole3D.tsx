import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { LanguageMode } from '../engine/types';
import { audioDirector } from '../audio/AudioDirector';
import { tableLabel } from '../components/tableLabel';
import { preloadDeskProps, useDeskProps } from './deskProps';
import { ANCHOR_POSITIONS } from './spatialAnchors';

export interface SettleConsole3DProps {
  lang: LanguageMode;
  /** The player may end the turn now */
  armed: boolean;
  /** From the pull until the next turn begins: the lever stays down */
  settling: boolean;
  /** Settling now would lose the game: the lever has to be held down against its spring */
  lethal: boolean;
  unitsLeft: number;
  policiesLeft: number;
  /** The first lessons have no institutions */
  withUnit?: boolean;
  /** The lamp the card under the pointer would use up */
  spends?: 'unit' | 'policy' | null;
  reducedMotion?: boolean;
  onPull?: () => void;
}

const LABEL = 'settle-console';
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const HOLD_SEC = 0.65;
/** Standing open; built lying shut */
const OPEN = -2.12;
/** A lethal pull stops here, on the spring, until it has been held long enough */
const CATCH = -0.52;

// Same numbers as scripts/props_console.py
const LEAN = THREE.MathUtils.degToRad(63.43);
const onSlope = (x: number, y: number, z: number): [number, number, number] => [
  x,
  0.33 + y * Math.cos(LEAN) + z * Math.sin(LEAN),
  0.14 - y * Math.sin(LEAN) + z * Math.cos(LEAN),
];
const HINGE = onSlope(0.23, 0.215, 0.062);
const CONTACTS = onSlope(0.23, -0.15, 0.07);
const LAMPS: ReadonlyArray<{ at: [number, number, number]; size: number; glass: string; light: string }> = [
  { at: onSlope(-0.5, 0.12, 0.024), size: 0.058, glass: '#0d2036', light: '#4d9dff' },
  { at: onSlope(-0.5, -0.09, 0.024), size: 0.058, glass: '#3a1a05', light: '#ff9226' },
  { at: onSlope(-0.33, -0.09, 0.024), size: 0.058, glass: '#3a1a05', light: '#ff9226' },
  { at: onSlope(-0.16, -0.09, 0.024), size: 0.058, glass: '#3a1a05', light: '#ff9226' },
  { at: onSlope(0.56, 0.2, 0.022), size: 0.042, glass: '#3a0805', light: '#ff2a18' },
];
const WARNING = 4;
const UNLIT = new THREE.Color(0, 0, 0);

/** Domes of coloured glass, each as bright as the game says */
function lampGlass() {
  const material = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 aGlass;
      attribute vec3 aLight;
      varying vec3 vGlass;
      varying vec3 vLight;
      varying vec3 vNormalView;
      varying vec3 vEye;
      void main() {
        vGlass = aGlass;
        vLight = aLight;
        vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vEye = normalize(-at.xyz);
        vNormalView = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * at;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vGlass;
      varying vec3 vLight;
      varying vec3 vNormalView;
      varying vec3 vEye;
      void main() {
        float face = max(dot(normalize(vNormalView), vEye), 0.0);
        // The filament shows through the middle, the rim keeps the colour of the glass
        vec3 lit = vLight * (0.55 + 1.5 * pow(face, 3.0)) + vec3(1.0, 0.92, 0.8) * dot(vLight, vec3(0.3)) * pow(face, 14.0) * 1.8;
        vec3 shine = vec3(0.30) * pow(max(dot(normalize(vNormalView), normalize(vec3(-0.25, 0.85, 0.45))), 0.0), 40.0);
        gl_FragColor = vec4(vGlass * (0.35 + 0.65 * face) + lit + shine, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return material;
}

/** The light each lamp throws on the paint around it */
function lampGlow() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aLight;
      varying vec3 vLight;
      varying vec2 vUv;
      void main() {
        vLight = aLight;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vLight;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 2.2) * 0.62;
        gl_FragColor = vec4(vLight * a, a);
        #include <colorspace_fragment>
      }
    `,
  });
}

const SIGN_FONT = '"Arial Narrow", "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

function signTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    draw(ctx, width, height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // These quads carry glTF texture coordinates
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
}

/** Hand-painted enamel: worn at the edges, a drip here and there */
function weather(ctx: CanvasRenderingContext2D, w: number, h: number, ink: string, seed: number) {
  let s = seed;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  ctx.fillStyle = ink;
  for (let i = 0; i < 90; i++) {
    const edge = next() < 0.6;
    const x = next() * w;
    const y = edge ? (next() < 0.5 ? next() * h * 0.1 : h - next() * h * 0.1) : next() * h;
    ctx.globalAlpha = 0.03 + next() * 0.13;
    ctx.fillRect(x, y, 1 + next() * (edge ? 9 : 3), 1 + next() * 3);
  }
  ctx.globalAlpha = 1;
}

function consoleSigns(lang: LanguageMode) {
  const en = lang === 'en';
  const plate = (ctx: CanvasRenderingContext2D, w: number, h: number, paint: string) => {
    ctx.fillStyle = paint;
    ctx.fillRect(0, 0, w, h);
  };
  return {
    sign: signTexture(480, 200, (ctx, w, h) => {
      plate(ctx, w, h, '#c9bd9f');
      ctx.strokeStyle = '#8a1f16';
      ctx.lineWidth = 9;
      ctx.strokeRect(13, 13, w - 26, h - 26);
      ctx.fillStyle = '#8a1f16';
      if (en) {
        ctx.font = `900 84px ${SIGN_FONT}`;
        ctx.fillText('END TURN', w / 2, h / 2 + 4, w - 64);
      } else {
        ctx.font = `900 112px ${SIGN_FONT}`;
        ctx.fillText('结', w * 0.32, h / 2 + 5);
        ctx.fillText('算', w * 0.68, h / 2 + 5);
      }
      weather(ctx, w, h, '#4b3a28', 7);
    }),
    labels: signTexture(280, 96, (ctx, w, h) => {
      plate(ctx, w, h, '#17191a');
      ctx.fillStyle = '#d8ceb8';
      ctx.font = `800 ${en ? 44 : 56}px ${SIGN_FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(en ? 'INSTITUTION' : '机构', 10, h / 2 + 3, w - 20);
      weather(ctx, w, h, '#050505', 11);
    }),
    policy: signTexture(500, 70, (ctx, w, h) => {
      plate(ctx, w, h, '#17191a');
      ctx.fillStyle = '#d8ceb8';
      ctx.font = `800 ${en ? 44 : 52}px ${SIGN_FONT}`;
      ctx.fillText(en ? 'POLICY' : '政 策', w / 2, h / 2 + 3, w - 20);
      weather(ctx, w, h, '#050505', 23);
    }),
  };
}

/**
 * The knife switch that settles the turn, with the lamps for the actions still left (scripts/props_console.py).
 * A click, E or Enter throws it. When settling would lose the game the red lamp burns and the lever has to be held down.
 */
export const SettleConsole3D: React.FC<SettleConsole3DProps> = ({
  lang,
  armed,
  settling,
  lethal,
  unitsLeft,
  policiesLeft,
  withUnit = true,
  spends = null,
  reducedMotion = false,
  onPull,
}) => {
  const { material, part } = useDeskProps('console');
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const en = lang === 'en';
  const lever = useRef<THREE.Mesh>(null);
  const glass = useRef<THREE.InstancedMesh>(null);
  const glow = useRef<THREE.InstancedMesh>(null);
  const flash = useRef<THREE.Mesh>(null);

  const latest = useRef({ armed, settling, lethal, onPull });
  latest.current = { armed, settling, lethal, onPull };
  const motion = useRef({
    angle: settling ? 0 : OPEN,
    speed: 0,
    /** Seconds the player has held a lethal lever, or -1 */
    held: -1,
    /** Thrown, but the game has not answered yet */
    thrown: 0,
    shut: settling,
    flash: 0,
    hover: 0,
    hovered: false,
    level: LAMPS.map(() => 0),
    relight: 0,
  });

  // Under the pointer the lever warms up a little, so it needs a material of its own
  const leverMaterial = useMemo(() => {
    const copy = material.clone();
    copy.emissive.set('#ffb070');
    copy.emissiveMap = copy.map;
    copy.emissiveIntensity = 0;
    return copy;
  }, [material]);
  useEffect(() => () => leverMaterial.dispose(), [leverMaterial]);

  const signs = useMemo(() => {
    const maps = consoleSigns(lang);
    const made = Object.values(maps).map((map) => new THREE.MeshStandardMaterial({ map, roughness: 0.62, metalness: 0.05, emissive: '#fff1dc', emissiveMap: map, emissiveIntensity: 0.3 }));
    return { sign: made[0], labels: made[1], policy: made[2] };
  }, [lang]);
  useEffect(
    () => () => {
      for (const m of Object.values(signs)) {
        m.map?.dispose();
        m.dispose();
      }
    },
    [signs],
  );

  const lamps = useMemo(() => {
    const dome = new THREE.SphereGeometry(1, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.rotateX(Math.PI / 2);
    dome.scale(1, 1, 0.62);
    const halo = new THREE.PlaneGeometry(2, 2);
    const light = new THREE.InstancedBufferAttribute(new Float32Array(LAMPS.length * 3), 3);
    light.setUsage(THREE.DynamicDrawUsage);
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(LAMPS.length * 3), 3);
    const colors = LAMPS.map((lamp, i) => {
      new THREE.Color(lamp.glass).toArray(tint.array as Float32Array, i * 3);
      return new THREE.Color(lamp.light);
    });
    dome.setAttribute('aGlass', tint);
    dome.setAttribute('aLight', light);
    halo.setAttribute('aLight', light);
    return { dome, halo, light, colors, glass: lampGlass(), glow: lampGlow() };
  }, []);
  useEffect(
    () => () => {
      lamps.dome.dispose();
      lamps.halo.dispose();
      lamps.glass.dispose();
      lamps.glow.dispose();
    },
    [lamps],
  );
  useEffect(() => {
    const place = new THREE.Object3D();
    place.rotation.x = -LEAN;
    LAMPS.forEach((lamp, i) => {
      const hidden = i === 0 && !withUnit;
      place.position.set(...lamp.at);
      place.scale.setScalar(hidden ? 0 : lamp.size);
      place.updateMatrix();
      glass.current?.setMatrixAt(i, place.matrix);
      place.position.set(...onSlope(lamp.at[0], 0, 0));
      place.position.set(lamp.at[0], lamp.at[1] + 0.006, lamp.at[2] + 0.004);
      place.scale.setScalar(hidden ? 0 : lamp.size * 3.4);
      place.updateMatrix();
      glow.current?.setMatrixAt(i, place.matrix);
    });
    if (glass.current) glass.current.instanceMatrix.needsUpdate = true;
    if (glow.current) glow.current.instanceMatrix.needsUpdate = true;
  }, [withUnit]);

  const release = useCallback(() => {
    const m = motion.current;
    if (m.held < 0) return;
    m.held = -1;
    audioDirector.playLeverRelease();
  }, []);

  const pull = useCallback(() => {
    const m = motion.current;
    if (!latest.current.armed || m.thrown > 0 || m.held >= 0) return;
    if (latest.current.lethal) {
      m.held = 0;
      audioDirector.playLeverStrain();
      return;
    }
    m.thrown = 1.2;
    audioDirector.playLeverPull();
  }, []);

  useEffect(() => {
    if (!armed) motion.current.held = -1;
  }, [armed]);

  // The same lever from the keyboard: E or Enter, held down when the pull is lethal
  useEffect(() => {
    if (!armed) return;
    const busy = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      return (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        Boolean(document.querySelector('[role="dialog"][aria-modal="true"]')) ||
        // Enter presses the button that has the focus; E is always the lever's, unless somebody is typing
        Boolean(target?.closest(e.key === 'Enter' ? 'input, textarea, select, button, a, [contenteditable="true"]' : 'input, textarea, select, [contenteditable="true"]'))
      );
    };
    const isLever = (e: KeyboardEvent) => e.key === 'e' || e.key === 'E' || e.key === 'Enter';
    const onDown = (e: KeyboardEvent) => {
      if (!isLever(e) || e.repeat || busy(e)) return;
      e.preventDefault();
      pull();
    };
    const onUp = (e: KeyboardEvent) => {
      if (isLever(e)) release();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', release);
    };
  }, [armed, pull, release]);

  const words = useMemo(() => {
    const left = en
      ? `${withUnit ? `Institutions ${unitsLeft} · ` : ''}Policies ${policiesLeft}`
      : `剩余行动：${withUnit ? `机构 ${unitsLeft} · ` : ''}政策 ${policiesLeft}`;
    if (lethal) {
      return {
        title: en ? 'Hold to end the turn  [E]' : '按住拉闸  [E]',
        note: en ? 'Settling now loses the game' : '现在结算会输掉本局',
      };
    }
    return { title: en ? 'End turn  [E]' : '拉闸结算  [E]', note: left };
  }, [en, lethal, policiesLeft, unitsLeft, withUnit]);
  useEffect(() => {
    if (!motion.current.hovered) return;
    if (armed) tableLabel.show(LABEL, words.title, words.note);
    else tableLabel.hide(LABEL);
  }, [armed, words]);
  useEffect(() => () => tableLabel.hide(LABEL), []);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const m = motion.current;
    const now = latest.current;
    m.hover = THREE.MathUtils.damp(m.hover, m.hovered && now.armed ? 1 : 0, 14, dt);
    leverMaterial.emissiveIntensity = 0.42 * m.hover;

    if (m.held >= 0) {
      m.held += dt;
      if (m.held >= HOLD_SEC) {
        m.held = -1;
        m.thrown = 1.2;
        audioDirector.playLeverPull();
      }
    }
    if (m.thrown > 0) m.thrown = now.settling ? 0 : Math.max(0, m.thrown - dt);
    const down = now.settling || m.thrown > 0;

    // Thrown: it falls with the hand behind it. Freed: the spring kicks it back up and it rings against its stop.
    if (reducedMotion) {
      if (down && !m.shut) {
        m.shut = true;
        audioDirector.playLeverSlam();
        now.onPull?.();
      } else if (!down && m.shut) {
        m.shut = false;
        audioDirector.playLeverUp();
      }
      m.angle = down ? 0 : m.held >= 0 ? CATCH : OPEN;
      m.speed = 0;
    } else if (down) {
      if (!m.shut) {
        m.speed += (46 + 30 * (1 + m.angle / -OPEN)) * dt;
        m.angle += m.speed * dt;
        if (m.angle >= 0) {
          m.angle = 0;
          m.speed = 0;
          m.shut = true;
          m.flash = 1;
          audioDirector.playLeverSlam();
          // The turn settles with the contact, not with the click
          if (!now.settling) now.onPull?.();
        }
      }
    } else if (m.held >= 0) {
      const reach = Math.min(1, m.held / 0.16);
      const shiver = Math.sin(clock.elapsedTime * 74) * 0.012 * (m.held / HOLD_SEC);
      m.angle = THREE.MathUtils.damp(m.angle, THREE.MathUtils.lerp(OPEN, CATCH, reach) + 0.36 * (m.held / HOLD_SEC) + shiver, 26, dt);
      m.speed = 0;
    } else {
      if (m.shut) {
        m.shut = false;
        m.relight = 0;
        audioDirector.playLeverUp();
      }
      const lean = OPEN + 0.1 * m.hover;
      m.speed += (lean - m.angle) * 190 * dt;
      m.speed *= Math.exp(-13 * dt);
      m.angle = Math.min(0, m.angle + m.speed * dt);
    }
    if (lever.current) lever.current.rotation.x = m.angle;

    m.flash = Math.max(0, m.flash - dt * 7);
    if (flash.current) {
      flash.current.visible = m.flash > 0.01;
      (flash.current.material as THREE.ShaderMaterial).uniforms.uStrength.value = m.flash * m.flash;
    }

    // Lamps come back one after another when the lever goes up
    m.relight = m.shut ? 0 : m.relight + dt;
    const t = clock.elapsedTime;
    LAMPS.forEach((_, i) => {
      let want: number;
      if (i === WARNING) {
        want = now.lethal && now.armed ? (reducedMotion ? 1 : 0.35 + 0.75 * Math.max(0, Math.sin(t * 7.4))) : 0;
      } else {
        const lit = !m.shut && m.relight > 0.1 + i * 0.09 && (i === 0 ? unitsLeft > 0 : i - 1 < policiesLeft);
        const next = i === 0 ? spends === 'unit' : spends === 'policy' && i === policiesLeft;
        want = lit ? (next && !reducedMotion ? 0.7 + 0.5 * Math.sin(t * 9) : 0.92) : 0;
      }
      m.level[i] = THREE.MathUtils.damp(m.level[i], want, want > m.level[i] ? 30 : 11, dt);
      const c = m.level[i] < 0.004 ? UNLIT : lamps.colors[i];
      lamps.light.setXYZ(i, c.r * m.level[i], c.g * m.level[i], c.b * m.level[i]);
    });
    lamps.light.needsUpdate = true;
  });

  const flashMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uStrength: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `,
        fragmentShader: /* glsl */ `
          uniform float uStrength;
          varying vec2 vUv;
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            // One flash at each contact
            float a = exp(-length((p - vec2(-0.34, 0.0)) * vec2(2.4, 1.7)) * 4.6) + exp(-length((p - vec2(0.34, 0.0)) * vec2(2.4, 1.7)) * 4.6);
            float glow = pow(max(0.0, 1.0 - length(p)), 2.0) * 0.35;
            gl_FragColor = vec4((vec3(0.72, 0.86, 1.0) * a * 1.9 + vec3(0.35, 0.55, 1.0) * glow) * uStrength, 1.0);
          }
        `,
      }),
    [],
  );
  useEffect(() => () => flashMaterial.dispose(), [flashMaterial]);

  const grab = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    pull();
  };

  const [x, y, z] = ANCHOR_POSITIONS.settleConsole;
  // Narrow windows see less of the right side of the table
  const inward = THREE.MathUtils.clamp((1.56 - aspect) * 1.5, 0, 0.42);
  return (
    <group
      name="settle_console"
      position={[x - inward, y, z]}
      rotation={[0, -0.28, 0]}
      scale={0.92}
      onPointerOver={(e) => {
        e.stopPropagation();
        motion.current.hovered = true;
        if (!armed) return;
        document.body.style.cursor = 'pointer';
        tableLabel.show(LABEL, words.title, words.note);
        audioDirector.playHover();
      }}
      onPointerOut={() => {
        motion.current.hovered = false;
        document.body.style.cursor = 'auto';
        tableLabel.hide(LABEL);
        release();
      }}
      onPointerDown={grab}
      onPointerUp={(e) => {
        e.stopPropagation();
        release();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <mesh geometry={part('console_body')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
      <mesh ref={lever} geometry={part('console_lever')} material={leverMaterial} position={HINGE} castShadow receiveShadow raycast={NOOP_RAYCAST}>
        {/* The lever is taken hold of wherever it stands, up to the end of its grip */}
        <mesh position={[0, -0.206, 0.411]} rotation={[-LEAN, 0, 0]}>
          <boxGeometry args={[0.46, 0.98, 0.3]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </mesh>
      <mesh geometry={part('console_sign')} material={signs.sign} receiveShadow raycast={NOOP_RAYCAST} />
      {withUnit && <mesh geometry={part('console_labels')} material={signs.labels} raycast={NOOP_RAYCAST} />}
      <mesh geometry={part('console_policy')} material={signs.policy} raycast={NOOP_RAYCAST} />
      <instancedMesh ref={glass} args={[lamps.dome, lamps.glass, LAMPS.length]} frustumCulled={false} raycast={NOOP_RAYCAST} />
      <instancedMesh ref={glow} args={[lamps.halo, lamps.glow, LAMPS.length]} frustumCulled={false} raycast={NOOP_RAYCAST} renderOrder={6} />
      <mesh ref={flash} position={CONTACTS} rotation={[-LEAN, 0, 0]} material={flashMaterial} visible={false} raycast={NOOP_RAYCAST} renderOrder={7}>
        <planeGeometry args={[0.95, 0.62]} />
      </mesh>
      <mesh position={[0, 0.46, 0.05]}>
        <boxGeometry args={[1.46, 0.96, 1.04]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
};

preloadDeskProps('console');
