import * as THREE from 'three';
import { BANKER_ALPHA } from './fx/FilmGrade';
import { getOrCreateMistNoiseTexture } from './shaders/blackMistShader';

/** Baked light per source, see scripts/build_banker.py: the pendant over the table, everything red, and his own eyes */
export const BANKER_LIGHT_URLS = [
  './assets/models/banker_main.webp',
  './assets/models/banker_red.webp',
  './assets/models/banker_eyes.webp',
];

/** Light left on the gloves: across the table, and from above, where the cards and the clock come first */
export const BANKER_GLOVE_LIGHT = { across: 0.92, above: 0.62 } as const;

/** Resting share of each light on him. Red climbs when he strikes. */
export const BANKER_MIX = { main: 1.5, red: 0.42, eyes: 0.9 } as const;

/** Undoes the encoding of the bakes (GAIN = 3), and the curve that turns the light into a colour */
const BAKED = /* glsl */ `
  vec3 light(sampler2D map, vec2 at) {
    return -log(max(vec3(1.0) - texture2D(map, at).rgb, vec3(0.003))) / 3.0;
  }
  vec3 develop(vec3 col) {
    return 1.0 - exp(-col * col / (col + 0.018));
  }
`;

const BANKER_FRAGMENT = /* glsl */ `
  uniform sampler2D uMainMap;
  uniform sampler2D uRedMap;
  uniform sampler2D uEyesMap;
  uniform float uMain;
  uniform float uRed;
  uniform vec3 uEyes;
  varying vec2 vUv;
  ${BAKED}
  void main() {
    gl_FragColor = vec4(develop(light(uMainMap, vUv) * uMain + light(uRedMap, vUv) * uRed + light(uEyesMap, vUv) * uEyes), ${BANKER_ALPHA.toFixed(2)});
    #include <colorspace_fragment>
  }
`;

/** Face, hat and coat are path-traced offline, so they cost no real-time light: this only mixes the baked passes. */
export function createBankerMaterial([main, red, eyes]: THREE.Texture[]): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMainMap: { value: main },
      uRedMap: { value: red },
      uEyesMap: { value: eyes },
      uMain: { value: BANKER_MIX.main },
      uRed: { value: BANKER_MIX.red },
      uEyes: { value: new THREE.Color(0, 0, 0) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: BANKER_FRAGMENT,
  });
}

/**
 * The coat, in the light of `like`. The cape over each shoulder swings along with that arm: `_follow` (scripts/build_banker.py)
 * says how much, negative for his right arm. Per arm: the shoulder joint, and the axis and angle it has turned from its rest.
 */
export function createBankerCoat(like: THREE.ShaderMaterial): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...like.uniforms,
      uJoint: { value: [new THREE.Vector3(), new THREE.Vector3()] },
      uSwing: { value: [new THREE.Vector4(1, 0, 0, 0), new THREE.Vector4(1, 0, 0, 0)] },
    },
    vertexShader: /* glsl */ `
      attribute float _follow;
      uniform vec3 uJoint[2];
      uniform vec4 uSwing[2];
      varying vec2 vUv;
      vec3 swing(vec3 joint, vec4 turn) {
        float angle = turn.w * abs(_follow);
        vec3 off = position - joint;
        return joint + off * cos(angle) + cross(turn.xyz, off) * sin(angle) + turn.xyz * dot(turn.xyz, off) * (1.0 - cos(angle));
      }
      void main() {
        vUv = uv;
        vec3 at = _follow < 0.0 ? swing(uJoint[0], uSwing[0]) : swing(uJoint[1], uSwing[1]);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
      }
    `,
    fragmentShader: BANKER_FRAGMENT,
  });
}

/** Worn leather baked by scripts/build_gloves.py. One set serves both hands: they share their UVs. */
export const BANKER_GLOVE_URLS = [
  './assets/models/banker_glove.webp',
  './assets/models/banker_glove_normal.webp',
];

export function createBankerGlove([map, normalMap]: THREE.Texture[]): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.48,
    metalness: 0,
    envMapIntensity: 0.10,
  });
}

/** The coat's sleeves with a finger's width of shirt, lit together with it by scripts/build_banker.py: his right one on the left half */
export const BANKER_ARM_URLS = [
  './assets/models/banker_arm_main.webp',
  './assets/models/banker_arm_red.webp',
];

/**
 * One material per sleeve, his right one first, in the light of `like`. The light was baked with his arms at rest; as they
 * move it changes with the distance and the angle to the lamp over the table (LAMP and lamp_light in the script; `uv1` holds
 * what each point got there).
 */
export function createBankerSleeves([main, red]: THREE.Texture[], like: THREE.ShaderMaterial): THREE.ShaderMaterial[] {
  const maps = { uMainMap: { value: main }, uRedMap: { value: red } };
  return [0, 1].map((half) => new THREE.ShaderMaterial({
    uniforms: { ...maps, uMain: like.uniforms.uMain, uRed: like.uniforms.uRed, uHalf: { value: half } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      attribute vec2 uv1;
      uniform float uHalf;
      varying vec2 vUv;
      varying float vGain;
      const vec3 LAMP = vec3(0.26, 1.88, 2.00);
      void main() {
        vUv = vec2((uv.x + uHalf) * 0.5, uv.y);
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec3 to = LAMP - transformed;
        float far = length(to);
        float now = (0.3 + 0.7 * max(0.0, dot(normalize(objectNormal), to) / far)) / (far * far);
        vGain = clamp(now / max(0.01, mix(uv1.x, uv1.y, uHalf)), 0.5, 2.5);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMainMap;
      uniform sampler2D uRedMap;
      uniform float uMain;
      uniform float uRed;
      varying vec2 vUv;
      varying float vGain;
      ${BAKED}
      void main() {
        vec3 col = light(uMainMap, vUv) * uMain * vGain + light(uRedMap, vUv) * uRed;
        gl_FragColor = vec4(develop(gl_FrontFacing ? col : col * 0.1), ${BANKER_ALPHA.toFixed(2)});
        #include <colorspace_fragment>
      }
    `,
  }));
}

/** Leaves the alpha that FilmGrade reads alone, so whatever is drawn over scenery stays scenery. */
function overScenery<T extends THREE.Material>(material: T, dst: THREE.BlendingDstFactor): T {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = dst;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  return material;
}

/** Light through the holes of the mask. Coarse like the face it sits in. */
export function createBankerEye(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uGlow: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: /* glsl */ `
      varying float vFacing;
      void main() {
        vec4 at = modelViewMatrix * vec4(position, 1.0);
        vFacing = dot(normalize(normalMatrix * normal), normalize(-at.xyz));
        gl_Position = projectionMatrix * at;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlow;
      varying float vFacing;
      void main() {
        float hot = smoothstep(0.30, 0.95, vFacing);
        float power = max(uGlow.r, max(uGlow.g, uGlow.b));
        vec3 col = uGlow * (0.20 + 1.25 * hot) + mix(vec3(power), uGlow, 0.55) * 0.55 * hot * hot;
        gl_FragColor = vec4(1.0 - exp(-col * 1.5), ${BANKER_ALPHA.toFixed(2)});
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createBankerHalo(map: THREE.Texture): THREE.SpriteMaterial {
  return overScenery(new THREE.SpriteMaterial({ map, opacity: 0.2 }), THREE.OneFactor);
}

/** Glass: hardly there, until he leans in and the lit table slides across it. */
export function createBankerLens(): THREE.ShaderMaterial {
  return overScenery(
    new THREE.ShaderMaterial({
      uniforms: { uLight: { value: 1 } },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vNormalW;
        varying vec3 vEye;
        void main() {
          vec4 at = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vEye = normalize(at.xyz - cameraPosition);
          gl_Position = projectionMatrix * viewMatrix * at;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uLight;
        varying vec3 vNormalW;
        varying vec3 vEye;
        void main() {
          vec3 r = reflect(vEye, normalize(vNormalW));
          float table = pow(max(dot(r, normalize(vec3(0.05, -0.42, 0.90))), 0.0), 26.0);
          gl_FragColor = vec4(1.0, 0.80, 0.50, (0.012 + 0.30 * table) * uLight);
          #include <colorspace_fragment>
        }
      `,
    }),
    THREE.OneFactor,
  );
}

/** Slow smoke seeping out of the clothes: a few soft sprites eaten away by noise, lit from above. */
export function createBankerSmoke(): THREE.ShaderMaterial {
  return overScenery(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDensity: { value: 1 },
        uPulse: { value: 0 },
        /** Pixels that one unit of the figure covers at distance one */
        uScale: { value: 1000 },
        uNoise: { value: getOrCreateMistNoiseTexture() },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uScale;
        attribute vec4 aSeed; // phase, speed, size, spin
        attribute vec3 aDrift;
        varying float vLife;
        varying float vPhase;
        varying float vTurn;
        void main() {
          float life = fract(uTime * aSeed.y + aSeed.x);
          vLife = life;
          vPhase = aSeed.x;
          vTurn = aSeed.x * 6.2832 + aSeed.w * life;
          vec3 at = position + aDrift * pow(life, 0.85);
          at.x += sin(life * 5.0 + aSeed.x * 19.0) * 0.022 * life;
          at.z += cos(life * 4.2 + aSeed.x * 11.0) * 0.016 * life;
          vec4 mv = modelViewMatrix * vec4(at, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(aSeed.z * (0.50 + 0.80 * life) * uScale / -mv.z, 256.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uDensity;
        uniform float uPulse;
        uniform sampler2D uNoise;
        varying float vLife;
        varying float vPhase;
        varying float vTurn;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          vec2 q = mat2(cos(vTurn), -sin(vTurn), sin(vTurn), cos(vTurn)) * p;
          vec4 broad = texture2D(uNoise, q * 0.50 + vPhase * 7.3 + vec2(0.0, uTime * 0.02));
          vec4 fine = texture2D(uNoise, q * 1.25 + (broad.rg - 0.5) * 0.45 + vPhase * 3.1);
          float body = broad.r * 0.55 + fine.g * 0.45;
          float shape = smoothstep(1.0, 0.10, d + (0.55 - body) * 1.5);
          float age = smoothstep(0.0, 0.25, vLife) * smoothstep(1.0, 0.40, vLife);
          float alpha = shape * age * uDensity * 0.50;
          if (alpha < 0.008) discard;
          float lit = smoothstep(0.35, 0.80, body) * (1.05 - gl_PointCoord.y * 0.8);
          vec3 col = mix(vec3(0.006), vec3(0.105, 0.086, 0.074), lit);
          col += vec3(0.20, 0.012, 0.008) * uPulse * lit;
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
        }
      `,
    }),
    THREE.OneMinusSrcAlphaFactor,
  );
}
