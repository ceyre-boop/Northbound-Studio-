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
 *   buddy.pose({ t, sit, walk, phase, look, wave, waveT })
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
  function pose({ t = 0, sit = 0, walk = 0, phase = 0, look = null, wave = 0, waveT = 0, work = 0, hands = null, groove = 0, beat = 0, move = null }) {
    const yaw = look ? look.yaw : 0, pitch = look ? look.pitch : 0;
    // Pelvis: in the chair when seated, standing height otherwise, with a
    // small bob twice per step when walking.
    const bob = Math.abs(Math.cos(phase)) * 0.03 * walk;
    J.pelvis.position.set(0, lerp(lerp(seatHip - 0.02, seatHip - 0.06 + bob, walk), 0.6, sit) - 0.03 * work, lerp(0, -0.04, sit));
    J.waist.rotation.set(lerp(0.03 * walk, 0.1, sit) + 0.05 * work, yaw * 0.12, 0);
    J.chest.rotation.set(lerp(0, 0.04, sit) + 0.04 * work - pitch * 0.12, Math.sin(phase) * 0.06 * walk + yaw * 0.22, -wave * 0.05);
    // Head: on the monitor while typing, a little life in it.
    J.head.rotation.set(lerp(0.02, 0.12 + Math.sin(t * 0.8) * 0.03, sit) - pitch * 0.8, Math.sin(t * 0.37) * 0.05 * sit + yaw * 0.62, wave * 0.08);
    if (groove > 0) grooveBody(groove, beat, move);
    object.updateMatrixWorld(true);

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
      const foot = mix(mix(standFoot, walkFoot, walk), seatFoot, sit);
      const ankleTarget = foot.clone(); ankleTarget.y += piv['ankle_' + s].y - 0.02;
      const kneePole = hipP.clone().add(new T.Vector3(side * 0.05, -0.2, 1.5));
      twoBone(J['hip_' + s], J['knee_' + s], rest['thigh' + s], rest['shin' + s], ankleTarget, kneePole);
      netRotation(J['ankle_' + s], qFrom(0, 0, 0));

      // --- arms ---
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
      if (groove > 0) {
        const gh = grooveHand(s, side, shoulderP, beat, move);
        hand = mix(hand, gh.hand, groove);
        elbowPole = mix(elbowPole, gh.pole, groove);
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
      if (groove > 0) qRest.slerp(rigQuat(J['elbow_' + s], new T.Quaternion()), groove * 0.85);
      netRotation(J['wrist_' + s], qRest);
    }
  }

  // --- dancing (groove) ------------------------------------------------------------
  // groove: 0..1 how much he dances; beat: the music's phase, π per beat.
  // move: { name, k, u } an occasional flourish blended in by k (0..1), u its
  // progress 0..1: 'robot' (stiff stepped poses, a pose per beat), 'point',
  // 'celebrate' (both hands up), 'double' (double-time bounce). A spin is the
  // caller's (it turns buddy.object). With groove = 0 none of this runs.
  const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  const ROBOT = [            // per beat: arm shapes, head and chest snaps
    { L: 'level', R: 'level', head: 0, chest: 0 },
    { L: 'up', R: 'level', head: 0.35, chest: 0.12 },
    { L: 'level', R: 'up', head: -0.35, chest: -0.12 },
    { L: 'up', R: 'up', head: 0, chest: 0 },
    { L: 'cross', R: 'cross', head: 0.3, chest: 0.08 },
    { L: 'level', R: 'level', head: -0.3, chest: -0.08 },
    { L: 'up', R: 'level', head: 0.35, chest: 0.12 },
    { L: 'level', R: 'level', head: 0, chest: 0 },
  ];
  function robotStep(move) {  // current and previous pose, and how far the snap has got
    const f = move.u * ROBOT.length, i = Math.min(ROBOT.length - 1, Math.floor(f));
    return { cur: ROBOT[i], prev: ROBOT[Math.max(0, i - 1)], e: smooth((f - i) / 0.18) };
  }
  function grooveBody(g, beat, move) {
    const k = move ? move.k : 0, name = move && move.name;
    const robot = name === 'robot' ? k : 0, dbl = name === 'double' ? k : 0, cel = name === 'celebrate' ? k : 0;
    const loose = 1 - robot * 0.85;
    const dip = lerp(0.5 - 0.5 * Math.cos(2 * beat), 0.5 - 0.5 * Math.cos(4 * beat), dbl) * (0.08 + 0.03 * cel);
    J.pelvis.position.y -= g * dip * loose;
    J.pelvis.position.x += g * 0.06 * Math.sin(beat) * loose;
    J.pelvis.rotation.z = g * 0.07 * Math.sin(beat) * loose;
    J.waist.rotation.y += g * 0.12 * Math.sin(beat) * loose;
    J.chest.rotation.y -= g * 0.26 * Math.sin(beat) * loose;
    J.chest.rotation.z += g * 0.08 * Math.sin(beat + 0.6) * loose;
    J.head.rotation.x += g * 0.12 * (0.5 - 0.5 * Math.cos(2 * beat - 0.8)) * loose;
    J.head.rotation.z += g * 0.12 * Math.sin(beat + 0.5) * loose;
    if (robot > 0) {
      const r = robotStep(move);
      J.head.rotation.y += g * robot * lerp(r.prev.head, r.cur.head, r.e);
      J.chest.rotation.y += g * robot * lerp(r.prev.chest, r.cur.chest, r.e);
    }
  }
  function robotArm(shape, s, side, sh) {
    if (shape === 'up') return { hand: sh.clone().add(new T.Vector3(side * 0.42, 0.6, 0.04)), pole: sh.clone().add(new T.Vector3(side * 1.5, -0.2, -0.2)) };
    if (shape === 'cross') return { hand: sh.clone().add(new T.Vector3(-side * 0.55, s === 'L' ? -0.33 : -0.41, 0.45)), pole: sh.clone().add(new T.Vector3(side * 0.6, -1, -0.4)) };
    return { hand: sh.clone().add(new T.Vector3(side * 0.06, -0.42, 0.6)), pole: sh.clone().add(new T.Vector3(side * 0.5, -1, -0.5)) };
  }
  function grooveHand(s, side, sh, beat, move) {
    // The groove: elbows bent, fists pumping up in turn and swaying together
    // side to side, so it reads from the front.
    const pump = Math.max(0, Math.sin(2 * beat + (s === 'L' ? 0 : Math.PI)));
    let hand = sh.clone().add(new T.Vector3(side * 0.12 - 0.14 * Math.sin(beat), -0.62 + 0.22 * pump, 0.4));
    let pole = sh.clone().add(new T.Vector3(side * 0.9, -0.3, -0.9));
    if (!move || move.k <= 0) return { hand, pole };
    let to = null;
    if (move.name === 'robot') {
      const r = robotStep(move);
      const a = robotArm(r.prev[s], s, side, sh), b = robotArm(r.cur[s], s, side, sh);
      to = { hand: mix(a.hand, b.hand, r.e), pole: mix(a.pole, b.pole, r.e) };
    } else if (move.name === 'point') {
      to = s === 'L'
        ? { hand: sh.clone().add(new T.Vector3(side * 0.15, 1.0 + 0.04 * Math.sin(2 * beat), 0.15)), pole: sh.clone().add(new T.Vector3(side * 1.2, -0.4, 0.2)) }
        : { hand: sh.clone().add(new T.Vector3(side * 0.22, -0.7, -0.05)), pole: sh.clone().add(new T.Vector3(side * 1.5, -0.2, -0.6)) };
    } else if (move.name === 'celebrate') {
      to = { hand: sh.clone().add(new T.Vector3(side * 0.55, 0.8 + 0.06 * Math.sin(4 * beat + (s === 'L' ? 0 : 1.5)), 0.15)), pole: sh.clone().add(new T.Vector3(side * 1.4, -0.4, 0.1)) };
    }
    if (!to) return { hand, pole };
    return { hand: mix(hand, to.hand, move.k), pole: mix(pole, to.pole, move.k) };
  }

  // The console: where his hands rest when he works standing, in rig metres.
  const CONSOLE = { y: piv.shoulder_L.y - 0.8, z: 0.28, x: 0.33 };
  function consoleHand(s) { return new T.Vector3((s === 'L' ? 1 : -1) * CONSOLE.x, CONSOLE.y, CONSOLE.z); }

  pose({ sit: 1 });
  return { object, props, chair, screen, screenGlow, pose, STRIDE, HEIGHT, joints: J, CONSOLE, consoleHand };
}
