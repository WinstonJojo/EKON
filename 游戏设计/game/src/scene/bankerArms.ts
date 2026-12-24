import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const DEG = Math.PI / 180;
/** Upper arm and forearm of `banker_arm.glb` (scripts/build_arms.py), in units of the opponent's scaled group */
const UPPER = 0.6;
export const FORE = 0.62;
/** The shoulder joints inside the coat, measured from the coat's own origin; x points away from his chest */
const SHOULDER = new THREE.Vector3(0.45, -0.07, -0.03);
/**
 * The way each forearm points at rest: inwards from straight ahead, and up. On his right (the screen's left) it comes up from
 * behind the edge of the table beside the machine, on his left it lies on the table with the elbow out. Coat and sleeves are
 * modelled and lit in this pose: after a change here, scripts/banker_rest.json has to be written anew and both baked again.
 */
const FOREARM_AT_REST = { [-1]: [16 * DEG, 18 * DEG], 1: [24 * DEG, 3 * DEG] } as const;
/** How far each part of the sleeve goes along when he turns his hand over: nearly all the way at the wrist, not at all up here */
const TWIST = { upper: 0, fore: 0.35, cuff: 0.75 } as const;

export interface BankerArm {
  scene: THREE.Object3D;
  /** His right arm is on the screen's left */
  side: -1 | 1;
  bones: Record<'upper' | 'bend' | 'fore' | 'cuff', THREE.Object3D>;
  /** Wrist joint of the glove, the way it points and the way its back faces, all in the hand group's own space */
  wristLocal: THREE.Vector3;
  pointLocal: THREE.Vector3;
  backLocal: THREE.Vector3;
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
  /** The way his upper arm points at rest, as the coat sees it */
  restWay: THREE.Vector3;
}

function mirrored(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = source.clone();
  for (const name of ['position', 'normal']) {
    const attribute = geometry.getAttribute(name);
    for (let i = 0; i < attribute.count; i++) attribute.setX(i, -attribute.getX(i));
  }
  const index = geometry.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      index.setX(i, index.getX(i + 2));
      index.setX(i + 2, a);
    }
  }
  return geometry;
}

/** `orient` turns the glove model into the hand group, where the fingers point at the player. */
export function prepareBankerArm(
  source: THREE.Object3D,
  hand: THREE.Object3D,
  isAnatomicalRight: boolean,
  orient: readonly [number, number, number],
  material: THREE.Material,
): BankerArm {
  const scene = cloneSkinned(source);
  scene.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    if (!isAnatomicalRight) part.geometry = mirrored(part.geometry);
    part.material = material;
    part.castShadow = true;
    part.receiveShadow = true;
    part.frustumCulled = false;
    part.raycast = () => {};
  });
  const bone = (name: string) => scene.getObjectByName(name)!;
  const joint = (name: string) => hand.getObjectByName(name)!.position;
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(...orient));
  const wrist = joint('wrist');
  const point = joint('middle-finger-phalanx-proximal').clone().sub(wrist).normalize();
  const across = joint('index-finger-phalanx-proximal').clone().sub(joint('pinky-finger-phalanx-proximal'));
  const back = new THREE.Vector3().crossVectors(point, across).multiplyScalar(isAnatomicalRight ? 1 : -1).normalize();
  return {
    scene,
    side: isAnatomicalRight ? -1 : 1,
    bones: { upper: bone('upper'), bend: bone('bend') ?? new THREE.Object3D(), fore: bone('fore'), cuff: bone('cuff') },
    wristLocal: wrist.clone().applyQuaternion(turn),
    pointLocal: point.applyQuaternion(turn),
    backLocal: back.applyQuaternion(turn),
    shoulder: new THREE.Vector3(),
    elbow: new THREE.Vector3(),
    wrist: new THREE.Vector3(),
    restWay: new THREE.Vector3(0, -1, 0),
  };
}

/** Puts `out` at the elbow of a forearm of this length that points `yaw` inwards from straight ahead and `pitch` up at the wrist. */
export function elbowBehind(wrist: THREE.Vector3, side: number, yaw: number, pitch: number, length: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(
    wrist.x + side * Math.sin(yaw) * Math.cos(pitch) * length,
    wrist.y - Math.sin(pitch) * length,
    wrist.z - Math.cos(yaw) * Math.cos(pitch) * length,
  );
}

export const restingElbow = (arm: BankerArm, wrist: THREE.Vector3, length: number, out: THREE.Vector3): THREE.Vector3 =>
  elbowBehind(wrist, arm.side, FOREARM_AT_REST[arm.side][0], FOREARM_AT_REST[arm.side][1], length, out);

const _point = new THREE.Vector3();
const _back = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _side = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _along = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _basis = new THREE.Matrix4();

/** The model lies along -y with the back of its hand to +x (to -x once mirrored). */
function aimBone(bone: THREE.Object3D, at: THREE.Vector3, along: THREE.Vector3, back: THREE.Vector3, side: number, stretch: number) {
  _y.copy(along).negate();
  _x.copy(back).addScaledVector(along, -back.dot(along));
  if (_x.lengthSq() < 1e-6) _x.set(0, 1, 0).addScaledVector(along, -along.y);
  _x.normalize().multiplyScalar(-side);
  _z.crossVectors(_x, _y);
  bone.quaternion.setFromRotationMatrix(_basis.makeBasis(_x, _y, _z));
  bone.position.copy(at);
  bone.scale.set(1, stretch, 1);
}

/**
 * Hangs the sleeve between the shoulder and the glove, with the forearm coming from `towards`, an elbow in the scaled group's
 * space. The forearm keeps its length; the upper arm, mostly under the cape, gives as much as it has to. `turned` says how far
 * the hand is turned about its own length from the way it rests.
 */
export function poseBankerArm(
  arm: BankerArm,
  coat: THREE.Object3D,
  coatScale: number,
  hand: THREE.Object3D,
  turned: number,
  towards?: THREE.Vector3,
): void {
  const { side, shoulder, elbow, wrist } = arm;
  shoulder.set(
    (SHOULDER.x * side * coat.scale.x) / coatScale,
    (SHOULDER.y * coat.scale.y) / coatScale,
    (SHOULDER.z * coat.scale.z) / coatScale,
  );
  shoulder.applyQuaternion(coat.quaternion).add(coat.position);
  wrist.copy(arm.wristLocal).multiply(hand.scale).applyQuaternion(hand.quaternion).add(hand.position);
  if (towards) elbow.copy(towards).sub(wrist).setLength(FORE).add(wrist);
  else restingElbow(arm, wrist, FORE, elbow);
  _point.copy(arm.pointLocal).applyQuaternion(hand.quaternion);
  _back.copy(arm.backLocal).applyQuaternion(hand.quaternion);
  _axis.set(0, 0, 1).applyQuaternion(hand.quaternion);
  const backOf = (part: keyof typeof TWIST) => _side.copy(_back).applyAxisAngle(_axis, (TWIST[part] - 1) * turned);

  const { bones } = arm;
  _dir.copy(elbow).sub(shoulder);
  const reach = Math.max(0.08, _dir.length());
  aimBone(bones.upper, shoulder, _dir.divideScalar(reach), backOf('upper'), side, reach / UPPER);
  _along.copy(wrist).sub(elbow).normalize();
  aimBone(bones.fore, elbow, _along, backOf('fore'), side, 1);
  // Half way between the two, or the elbow would fold flat
  bones.bend.position.copy(elbow);
  bones.bend.quaternion.slerpQuaternions(bones.upper.quaternion, bones.fore.quaternion, 0.5);
  // The cuff follows the hand half way
  _dir.copy(_along).add(_point).normalize();
  aimBone(bones.cuff, wrist, _dir, backOf('cuff'), side, 1);
}

const _swing = new THREE.Quaternion();

/** The way the upper arm points, seen from the coat */
const wayInCoat = (arm: BankerArm, coat: THREE.Object3D, out: THREE.Vector3) =>
  out.copy(arm.elbow).sub(arm.shoulder).applyQuaternion(_swing.copy(coat.quaternion).invert()).normalize();

/** Poses an arm once the way he rests and remembers it as the pose the coat was modelled in. */
export function settleBankerArm(arm: BankerArm, coat: THREE.Object3D, coatScale: number, hand: THREE.Object3D): BankerArm {
  poseBankerArm(arm, coat, coatScale, hand, 0);
  wayInCoat(arm, coat, arm.restWay);
  return arm;
}

/** How far the cape over this shoulder has to swing: the joint and the turn from the resting pose, for createBankerCoat. */
export function swingCape(arm: BankerArm, coat: THREE.Object3D, coatScale: number, joint: THREE.Vector3, turn: THREE.Vector4): void {
  joint.set(SHOULDER.x * arm.side, SHOULDER.y, SHOULDER.z).divideScalar(coatScale);
  wayInCoat(arm, coat, _dir);
  _swing.setFromUnitVectors(arm.restWay, _dir);
  turn.setAxisAngleFromQuaternion(_swing);
}
