/* js/home/buddy-model.js — the real Buddy, rigged and moving.
 *
 * brand/3d/buddy.glb is the artist's Buddy (Robot_typeA), rebuilt from the
 * artist's renders by brand-src/buddy/build_buddy.py: rigid armour parts,
 * each named for the joint it rides on. The file holds one pose, standing
 * with his arms down; the motion is made here. Each part is hung on a pivot
 * at its joint, and the limbs are solved with two-bone IK against real
 * targets, so his feet stay planted and his hands land where they are sent:
 *
 *   const buddy = await loadBuddy(T, loader);
 *   buddy.object        Buddy (origin between his feet, facing +Z)
 *   buddy.pose({ t, sit, walk, phase, look, wave, waveT, work, hands, dance, grip })
 *   buddy.STRIDE, buddy.HEIGHT, buddy.joints
 *   buddy.props, buddy.chair, buddy.screen, buddy.screenGlow
 *
 * The last four are for parts named prop_* (the old model's desk, chair and
 * monitor, which stood at his side, +X, and are turned -90° about Y to put
 * the desk in front of him). This model has none, so they are empty.
 */

export async function loadBuddy(T, loader, url = '/brand/3d/buddy.glb') {
  const gltf = await loader.loadAsync(url);
  const info = gltf.scene.userData.buddy || (gltf.parser.json.scenes[0].extras || {}).buddy;
  if (!info) throw new Error('buddy.glb has no rig data');
  const V = (a) => new T.Vector3(a[0], a[1], a[2]);
  const piv = Object.fromEntries(Object.entries(info.pivots).map(([k, v]) => [k, V(v)]));

  // --- the hierarchy: a group per joint, at its pivot ---------------------------
  const object = new T.Group();
  const J = {};
  const PARENT = {
    pelvis: null, waist: 'pelvis', chest: 'waist', neck: 'chest', head: 'neck',
    shoulder_L: 'chest', elbow_L: 'shoulder_L', wrist_L: 'elbow_L',
    shoulder_R: 'chest', elbow_R: 'shoulder_R', wrist_R: 'elbow_R',
    hip_L: 'pelvis', knee_L: 'hip_L', ankle_L: 'knee_L',
    hip_R: 'pelvis', knee_R: 'hip_R', ankle_R: 'knee_R',
  };
  for (const name of Object.keys(PARENT)) {
    const g = new T.Group();
    g.name = name;
    const parent = PARENT[name] ? J[PARENT[name]] : object;
    const parentPivot = PARENT[name] ? piv[PARENT[name]] : new T.Vector3();
    g.position.copy(piv[name]).sub(parentPivot);
    parent.add(g);
    J[name] = g;
  }
  object.updateMatrixWorld(true);

  // --- hang the meshes on their joints (keeping where they are), props aside ----
  const props = new T.Group();
  const chair = new T.Group();
  props.add(chair);
  let screen = null, screenGlow = null;
  const meshes = [];
  gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  gltf.scene.updateMatrixWorld(true);
  for (const m of meshes) {
    const joint = (m.userData && m.userData.joint) || m.name.split('|')[0];
    if (J[joint]) J[joint].attach(m);
    else if (joint === 'prop_chair') chair.attach(m);
    else if (joint.startsWith('prop_')) {
      props.attach(m);
      if (joint === 'prop_screen') { screen = m; screenGlow = m.material; }
    }
    // Emissive parts glow at full strength regardless of the scene's exposure.
    if (m.material && m.material.emissive && m.material.emissive.getHex() !== 0) m.material.toneMapped = false;
  }
  // The file has the desk at his side (+X); turn it to stand in front of him.
  props.rotation.y = -Math.PI / 2;
  if (screenGlow && screenGlow.emissive) screenGlow.color.setRGB(0, 0, 0);
  object.updateMatrixWorld(true);

  // --- rest-pose bone directions, for the IK ---------------------------------------
  const rest = {};
  for (const s of ['L', 'R']) {
    rest['upper' + s] = piv['elbow_' + s].clone().sub(piv['shoulder_' + s]);
    rest['fore' + s] = V(info.handTip[s]).sub(piv['elbow_' + s]);
    rest['thigh' + s] = piv['knee_' + s].clone().sub(piv['hip_' + s]);
    rest['shin' + s] = piv['ankle_' + s].clone().sub(piv['knee_' + s]);
  }
  const len = (v) => v.length();

  // --- two-bone IK ------------------------------------------------------------------
  // Solve in the rig's own space (object), then express each joint's rotation
  // in its parent's frame as the minimal turn from its rest direction.
  const _q = new T.Quaternion(), _qp = new T.Quaternion(), _qi = new T.Quaternion();
  const _a = new T.Vector3(), _b = new T.Vector3(), _d = new T.Vector3(), _p = new T.Vector3(), _e = new T.Vector3();
  const objQ = new T.Quaternion();
  function rigQuat(g, out) {                 // g's world rotation relative to the rig
    g.getWorldQuaternion(out);
    object.getWorldQuaternion(objQ);
    return out.premultiply(objQ.invert());
  }
  function rigPos(g, out) { g.getWorldPosition(out); return object.worldToLocal(out); }

  function twoBone(root, mid, restA, restB, target, pole) {
    const S = rigPos(root, new T.Vector3());
    const L1 = len(restA), L2 = len(restB);
    _d.copy(target).sub(S);
    let dist = _d.length();
    dist = Math.min(Math.max(dist, Math.abs(L1 - L2) + 1e-3), L1 + L2 - 1e-3);
    _d.normalize();
    const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    _p.copy(pole).sub(S);
    _p.addScaledVector(_d, -_p.dot(_d)).normalize();
    const E = _e.copy(S).addScaledVector(_d, a).addScaledVector(_p, h);
    const T2 = _b.copy(S).addScaledVector(_d, dist);
    // Upper bone: rest direction -> S->E, in the parent's frame.
    rigQuat(root.parent, _qp);
    _qi.copy(_qp).invert();
    _a.copy(E).sub(S).normalize().applyQuaternion(_qi);
    root.quaternion.setFromUnitVectors(_q.set(0, 0, 0, 1) && restA.clone().normalize(), _a);
    // Lower bone: rest direction -> E->T, in the upper bone's frame.
    root.updateMatrixWorld(true);
    rigQuat(root, _qp);
    _qi.copy(_qp).invert();
    _a.copy(T2).sub(E).normalize().applyQuaternion(_qi);
    mid.quaternion.setFromUnitVectors(restB.clone().normalize(), _a);
    mid.updateMatrixWorld(true);
  }
  // Set a joint so its net rotation in the rig is `q` (feet flat, hands posed).
  function netRotation(g, q) {
    g.parent.updateMatrixWorld(true);
    rigQuat(g.parent, _qp);
    g.quaternion.copy(_qp.invert().multiply(q));
  }

  const lerp = (a, b, u) => a + (b - a) * u;
  const mix = (a, b, u) => new T.Vector3().lerpVectors(a, b, u);
  const e = new T.Euler();
  const qFrom = (x, y, z) => new T.Quaternion().setFromEuler(e.set(x, y, z));

  const HEIGHT = info.height;
  const STRIDE = 1.35;            // metres per full walk cycle (2π of phase)
  const seatHip = piv.pelvis.y;   // rest pelvis height
  // Where things are in Buddy's frame once the props are turned: the keyboard
  // is in front of him on the desk, the monitor beyond it.
  const KEYS = new T.Vector3(0, 0.955, 0.47);

  // look: { yaw, pitch } in radians, yaw > 0 toward his left (+X), pitch > 0 up.
  // The head takes most of it and the chest and waist the rest, so a glance
  // reads as the whole body turning, not a head on a stick.
  // wave: 0..1, his left hand (L, +X) up and waving; waveT drives the wave.
  // work: 0..1, standing at a console, hands forward at CONSOLE height, palms
  // down; hands: { L, R } optional targets (rig metres) that replace the
  // console's rest spots, for working the cards (js/home/hero-buddy.js).
  // grip: { L, R: { tip, fingers, palm, pole } } (Vector3s, rig metres) puts
  // each fingertip on a spot with the hand turned a given way, and takes the
  // arms over from everything else (js/desk-scene.js).
  function pose({ t = 0, sit = 0, walk = 0, phase = 0, look = null, wave = 0, waveT = 0, work = 0, hands = null, dance = null, grip = null }) {
    const yaw = look ? look.yaw : 0, pitch = look ? look.pitch : 0;
    // Pelvis: in the chair when seated, standing height otherwise, with a
    // small bob twice per step when walking.
    const bob = Math.abs(Math.cos(phase)) * 0.03 * walk;
    J.pelvis.position.set(0, lerp(lerp(seatHip - 0.02, seatHip - 0.06 + bob, walk), 0.6, sit) - 0.03 * work, lerp(0, -0.04, sit));
    J.waist.rotation.set(lerp(0.03 * walk, 0.1, sit) + 0.05 * work, yaw * 0.12, 0);
    J.chest.rotation.set(lerp(0, 0.04, sit) + 0.04 * work - pitch * 0.12, Math.sin(phase) * 0.06 * walk + yaw * 0.22, -wave * 0.05);
    // Head: on the monitor while typing, a little life in it.
    J.head.rotation.set(lerp(0.02, 0.12 + Math.sin(t * 0.8) * 0.03, sit) - pitch * 0.8, Math.sin(t * 0.37) * 0.05 * sit + yaw * 0.62, wave * 0.08);
    J.pelvis.rotation.set(0, 0, 0);
    const dg = dance ? dance.g : 0;
    if (dg > 0) danceBody(dance, dg);
    object.updateMatrixWorld(true);
    const qChest = dg > 0 ? rigQuat(J.chest, new T.Quaternion()) : null;

    for (const s of ['L', 'R']) {
      const side = s === 'L' ? 1 : -1;
      // --- legs ---
      const hipP = rigPos(J['hip_' + s], new T.Vector3());
      const restFoot = V(info.footTip[s]);
      // Standing: foot under the hip. Walking: a gait ellipse, the far foot
      // lifting on its swing. Seated: feet planted forward of the chair.
      const ph = phase + (s === 'L' ? 0 : Math.PI);
      const walkFoot = new T.Vector3(restFoot.x, 0.02 + Math.max(0, -Math.sin(ph)) * 0.16, restFoot.z + Math.cos(ph) * STRIDE / 4);
      const standFoot = new T.Vector3(restFoot.x, 0.02, restFoot.z);
      const seatFoot = new T.Vector3(restFoot.x * 1.08, 0.02, 0.5);
      let foot = mix(mix(standFoot, walkFoot, walk), seatFoot, sit);
      const kneePole = hipP.clone().add(new T.Vector3(side * 0.05, -0.2, 1.5));
      if (dg > 0) {
        // Dancing, the feet go where the steps put them; on a wide stance the
        // knees open out over the toes.
        foot = mix(foot, dance.feet[s], dg);
        kneePole.x += side * Math.min(0.9, Math.max(0, side * foot.x - 0.2) * 2) * dg;
      }
      const ankleTarget = foot.clone(); ankleTarget.y += piv['ankle_' + s].y - 0.02;
      twoBone(J['hip_' + s], J['knee_' + s], rest['thigh' + s], rest['shin' + s], ankleTarget, kneePole);
      netRotation(J['ankle_' + s], qFrom(0, 0, 0));

      // --- arms ---
      if (grip) { holdAt(s, side, grip[s]); continue; }
      // Typing: hands on the keys, fingers busy (the hands tap in turn).
      const tap = Math.max(0, Math.sin(t * 11 + (s === 'L' ? 0 : 2.1))) * 0.018;
      const keyHand = KEYS.clone().add(new T.Vector3(side * 0.16 + Math.sin(t * 1.3 + side) * 0.02, 0.02 + tap, Math.sin(t * 0.9 + side) * 0.015));
      // Standing: hands hang a little forward of the hips. Walking: they swing
      // against the legs.
      const shoulderP = rigPos(J['shoulder_' + s], new T.Vector3());
      const hangHand = new T.Vector3(side * 0.44, shoulderP.y - 0.975, 0.07);
      const swing = Math.cos(ph + Math.PI) * 0.2;
      const walkHand = new T.Vector3(side * 0.43, shoulderP.y - 0.94, 0.06 + swing);
      let hand = mix(mix(hangHand, walkHand, walk), keyHand, sit);
      let elbowPole = shoulderP.clone().add(new T.Vector3(side * 0.9, -0.3, -0.9));
      if (work > 0) {
        const at = (hands && hands[s]) || consoleHand(s);
        hand = mix(hand, at, work);
        elbowPole = mix(elbowPole, shoulderP.clone().add(new T.Vector3(side * 0.8, -0.6, -0.7)), work);
      }
      // Waving (left hand only): the hand up beside the head, swinging side
      // to side from the elbow; the elbow points out and down.
      const w = s === 'L' ? wave : 0;
      const sw = Math.sin(waveT * 8.5);
      if (w > 0) {
        const waveHand = shoulderP.clone().add(new T.Vector3(side * (0.33 + sw * 0.09), 0.34, 0.17));
        hand = mix(hand, waveHand, w);
        elbowPole = mix(elbowPole, shoulderP.clone().add(new T.Vector3(side * 1.2, -1.0, 0.3)), w);
      }
      if (dg > 0) {
        // Dancing: the hand and elbow are given from the shoulder in the
        // chest's frame, so an arm shape turns with the torso.
        const a = dance.arms[s];
        hand = mix(hand, a.off.clone().applyQuaternion(qChest).add(shoulderP), dg);
        elbowPole = mix(elbowPole, a.pole.clone().applyQuaternion(qChest).add(shoulderP), dg);
      }
      twoBone(J['shoulder_' + s], J['elbow_' + s], rest['upper' + s], rest['fore' + s], hand, elbowPole);
      // Palms down on the keys; relaxed and inward when not typing. Waving,
      // the fingers run up the forearm and the palm, which hangs facing his
      // thigh, turns to face you, the wrist wagging side to side.
      const qType = qFrom(-0.25, 0, side * 0.1);
      const qRest = qFrom(0, 0, 0).slerp(qType, Math.max(sit, work));
      if (w > 0) {
        const d0 = piv['wrist_' + s].clone().sub(piv['elbow_' + s]).normalize();
        const n0 = new T.Vector3(-side, 0, 0).addScaledVector(d0, side * d0.x).normalize();
        const d1 = rigPos(J['wrist_' + s], new T.Vector3()).sub(rigPos(J['elbow_' + s], new T.Vector3())).normalize();
        const n1 = new T.Vector3(0, 0, 1).addScaledVector(d1, -d1.z).normalize();
        d1.applyAxisAngle(n1, sw * 0.35);
        // Fingers onto d1, then roll about d1 until the palm lands on n1.
        const qA = new T.Quaternion().setFromUnitVectors(d0, d1);
        const n0a = n0.applyQuaternion(qA);
        const roll = Math.atan2(new T.Vector3().crossVectors(n0a, n1).dot(d1), n0a.dot(n1));
        qRest.slerp(new T.Quaternion().setFromAxisAngle(d1, roll).multiply(qA), w);
      }
      // Dancing, the hand carries on from the forearm instead of hanging.
      if (dg > 0) qRest.slerp(rigQuat(J['elbow_' + s], new T.Quaternion()), dg * 0.85);
      netRotation(J['wrist_' + s], qRest);
    }
  }

  // One hand on a spot: the wrist is worked back from the fingertip, the arm
  // reaches for the wrist, and the hand turns so its fingers and palm face
  // the way they are told (at rest they hang down, palm to the thigh).
  function holdAt(s, side, h) {
    const toWrist = piv['wrist_' + s].clone().sub(piv['elbow_' + s]);
    const d0 = V(info.handTip[s]).sub(piv['wrist_' + s]);
    const d1 = h.fingers.clone().normalize();
    const wrist = h.tip.clone().addScaledVector(d1, -d0.length());
    twoBone(J['shoulder_' + s], J['elbow_' + s], rest['upper' + s], toWrist, wrist,
      h.pole.clone().add(rigPos(J['shoulder_' + s], new T.Vector3())));
    d0.normalize();
    const n0 = new T.Vector3(-side, 0, 0).addScaledVector(d0, side * d0.x).normalize();
    const n1 = h.palm.clone().addScaledVector(d1, -h.palm.dot(d1)).normalize();
    const qA = new T.Quaternion().setFromUnitVectors(d0, d1);
    const n0a = n0.applyQuaternion(qA);
    const roll = Math.atan2(new T.Vector3().crossVectors(n0a, n1).dot(d1), n0a.dot(n1));
    netRotation(J['wrist_' + s], new T.Quaternion().setFromAxisAngle(d1, roll).multiply(qA));
  }

  // --- dancing ---------------------------------------------------------------------
  // dance: { g, pelvis: [x, y, z, rx, ry, rz], waist, chest, head: [rx, ry, rz],
  // feet: { L, R } sole targets, arms: { L, R: { off, pole } } } — g (0..1) mixes
  // it in over the standing pose; the offsets and rotations are added. The
  // choreography is the caller's (js/playbook-buddy.js). Without dance none of
  // this runs.
  function danceBody(d, g) {
    const p = d.pelvis;
    J.pelvis.position.x += g * p[0]; J.pelvis.position.y += g * p[1]; J.pelvis.position.z += g * p[2];
    J.pelvis.rotation.set(g * p[3], g * p[4], g * p[5]);
    for (const n of ['waist', 'chest', 'head']) {
      const r = d[n];
      J[n].rotation.x += g * r[0]; J[n].rotation.y += g * r[1]; J[n].rotation.z += g * r[2];
    }
  }

  // The console: where his hands rest when he works standing, in rig metres.
  const CONSOLE = { y: piv.shoulder_L.y - 0.8, z: 0.28, x: 0.33 };
  function consoleHand(s) { return new T.Vector3((s === 'L' ? 1 : -1) * CONSOLE.x, CONSOLE.y, CONSOLE.z); }

  pose({ sit: 1 });
  return { object, props, chair, screen, screenGlow, pose, STRIDE, HEIGHT, joints: J, CONSOLE, consoleHand };
}
