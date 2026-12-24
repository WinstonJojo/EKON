import React, { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

/** Materials that write <= 0.45 alpha are background scenery: FilmGrade applies depth-scaled optical blur. */
export const SCENERY_ALPHA = 0;

/** Alpha for the seated Opponent Banker so he stays sharp without background DoF blur. */
export const BANKER_ALPHA = 0.55;

/** Native pixel resolution (1x1) eliminates coarse blocky pixelation while keeping smooth lens softness. */
const SCENERY_PIXEL = 1;

/**
 * Full-screen optical depth-of-field & cinema color grade:
 * - Foreground (alpha >= 0.85) and Opponent Banker (alpha ~ 0.55): 100% razor-sharp native resolution.
 * - Background vault hall (alpha < 0.48): depth-scaled Golden-Angle optical bokeh blur (foreground-preserving,
 *   never bleeding sharp foreground edges into the background) + deep neutral-obsidian tonal compression.
 */
export const FilmGrade: React.FC<{ reducedMotion?: boolean }> = ({ reducedMotion = false }) => {
  const film = useMemo(() => {
    const material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uFrame: { value: null as THREE.Texture | null },
        uSize: { value: new THREE.Vector2(1, 1) },
        uPixel: { value: 1 },
        uTick: { value: 0 },
      },
      vertexShader: /* glsl */ `
        void main() {
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uFrame;
        uniform vec2 uSize;
        uniform float uPixel;
        uniform float uTick;

        float bayer2(vec2 p) {
          p = floor(p);
          return fract(p.x * 0.5 + p.y * p.y * 0.75);
        }
        float bayer4(vec2 p) { return bayer2(p * 0.5) * 0.25 + bayer2(p); }

        float hash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }

        // Foreground-safe 9-tap Golden-Angle bokeh blur for distant vault background only
        vec3 sampleOpticalBokeh(vec2 uv, vec3 centerCol, float blurAmt) {
          float radius = mix(1.2, 6.0, blurAmt) * max(1.0, uPixel);
          vec2 texel = radius / max(uSize, vec2(1.0));
          vec3 sum = centerCol;
          float weightSum = 1.0;
          const float GOLDEN = 2.39996323;
          for (int i = 1; i <= 8; i++) {
            float fi = float(i);
            float r = sqrt(fi / 8.0);
            float angle = fi * GOLDEN;
            vec2 offset = vec2(cos(angle), sin(angle)) * r * texel;
            vec4 tap = texture2D(uFrame, clamp(uv + offset, vec2(0.001), vec2(0.999)));
            if (tap.a < 0.48) {
              float w = 1.0 - 0.35 * r;
              sum += tap.rgb * w;
              weightSum += w;
            }
          }
          return sum / weightSum;
        }

        void main() {
          vec2 uv = gl_FragCoord.xy / uSize;
          vec4 here = texture2D(uFrame, uv);
          vec3 col = here.rgb;
          float cell = max(1.0, floor(uPixel * ${SCENERY_PIXEL.toFixed(1)} + 0.5));
          float levels = 52.0;
          float drain = 0.16;

          if (here.a < 0.48) {
            float blurAmt = clamp((0.44 - here.a) / 0.44, 0.0, 1.0);
            col = sampleOpticalBokeh(uv, col, blurAmt);
            levels = 60.0;
            drain = 0.20;
          } else if (here.a < 0.85) {
            levels = 50.0;
            drain = 0.22;
          }

          // Neutral cool-obsidian shadows, warm-bone highlights (zero muddy maroon cast)
          float luma = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 stain = mix(vec3(0.92, 0.96, 1.03), vec3(1.03, 1.00, 0.95), smoothstep(0.05, 0.58, luma));
          col = mix(col, luma * stain, drain);
          col = max(col - 0.008, 0.0) * 1.02;

          vec2 grid = floor(gl_FragCoord.xy / cell);
          col += (hash(grid + uTick * 41.0) - 0.5) * (0.006 + 0.022 * sqrt(max(luma, 0.0)) * (1.0 - luma));

          float dither = bayer4(grid) + 1.0 / 32.0;
          col = floor(col * levels + dither) / levels;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(quad);
    return { material, quad, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), size: new THREE.Vector2() };
  }, []);

  useEffect(
    () => () => {
      film.material.uniforms.uFrame.value?.dispose();
      film.material.uniforms.uFrame.value = null;
      film.material.dispose();
      film.quad.geometry.dispose();
    },
    [film],
  );

  const stage = useThree((three) => three.scene);
  useLayoutEffect(() => {
    stage.userData.compiling = true;
  }, [stage]);

  useFrame(({ gl, scene, camera, clock }) => {
    if (scene.userData.compiling) return;
    const u = film.material.uniforms;
    gl.info.autoReset = false;
    gl.info.reset();
    gl.render(scene, camera);

    gl.getDrawingBufferSize(film.size);
    if (!u.uFrame.value || u.uSize.value.x !== film.size.x || u.uSize.value.y !== film.size.y) {
      u.uFrame.value?.dispose();
      const frame = new THREE.FramebufferTexture(film.size.x, film.size.y);
      frame.minFilter = frame.magFilter = THREE.LinearFilter;
      frame.generateMipmaps = false;
      u.uFrame.value = frame;
      u.uSize.value.copy(film.size);
    }
    gl.copyFramebufferToTexture(u.uFrame.value);
    u.uPixel.value = gl.getPixelRatio();
    if (!reducedMotion) u.uTick.value = Math.floor(clock.elapsedTime * 14) % 97;

    gl.autoClear = false;
    gl.render(film.scene, film.camera);
    gl.autoClear = true;
  }, 1);

  return null;
};
