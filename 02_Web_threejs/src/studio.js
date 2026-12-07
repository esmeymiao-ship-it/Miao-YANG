// Photo studio: a white infinity cove (cyclorama), a soft key-light shadow and
// a blurred contact shadow under the bike, so the bike sits on the floor the
// way it would in a real studio shoot.
// The same studio opens the race: on START the cove turns holographic (glossy
// floor, neon grid), splits open at eye height and dissolves into the world.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const STUDIO_LAYER = 5;          // meshes that cast the contact shadow

// ---------------------------------------------------------------- contact shadow
// Renders the bike's depth from below into a small target, blurs it, and shows
// it on a plane at floor level (the technique of three.js' contact-shadow demo).
export function createContactShadow(renderer, { width = 4.8, depth = 4.8, res = 512, height = 1.4, darkness = 1.35, blur = 2.4, opacity = 0.9 } = {}) {
  const group = new THREE.Group();
  const rt = new THREE.WebGLRenderTarget(res, res), rtB = new THREE.WebGLRenderTarget(res, res);
  rt.texture.generateMipmaps = rtB.texture.generateMipmaps = false;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: rt.texture, transparent: true, depthWrite: false, opacity, fog: false, color: '#000000' }));
  // map's alpha is the shadow; colour stays black
  plane.material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.a *= texture2D( map, vMapUv ).a;'); };
  plane.scale.y = -1; plane.position.y = 0.004; plane.renderOrder = 2; group.add(plane);

  const cam = new THREE.OrthographicCamera(-width / 2, width / 2, depth / 2, -depth / 2, 0, height);
  cam.rotation.x = Math.PI / 2; cam.layers.set(STUDIO_LAYER); group.add(cam);

  const depthMat = new THREE.MeshDepthMaterial({ depthTest: false, depthWrite: false });
  depthMat.userData.darkness = { value: darkness };
  depthMat.onBeforeCompile = (s) => {
    s.uniforms.darkness = depthMat.userData.darkness;
    s.fragmentShader = 'uniform float darkness;\n' + s.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );');
  };
  const blurMat = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uDir; varying vec2 vUv;
      void main(){ vec4 s = vec4(0.);
        s += texture2D(tDiffuse, vUv - 4.*uDir) * .051; s += texture2D(tDiffuse, vUv - 3.*uDir) * .0918; s += texture2D(tDiffuse, vUv - 2.*uDir) * .12245; s += texture2D(tDiffuse, vUv - uDir) * .1531;
        s += texture2D(tDiffuse, vUv) * .1633;
        s += texture2D(tDiffuse, vUv + uDir) * .1531; s += texture2D(tDiffuse, vUv + 2.*uDir) * .12245; s += texture2D(tDiffuse, vUv + 3.*uDir) * .0918; s += texture2D(tDiffuse, vUv + 4.*uDir) * .051;
        gl_FragColor = s; }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new FullScreenQuad(blurMat);
  const pass = (src, dst, dx, dy) => { blurMat.uniforms.tDiffuse.value = src.texture; blurMat.uniforms.uDir.value.set(dx, dy); renderer.setRenderTarget(dst); quad.render(renderer); };
  const clear = new THREE.Color(), prevClear = new THREE.Color();

  function update(scene) {
    if (!group.visible || plane.material.opacity <= 0.001) return;
    const bg = scene.background, ov = scene.overrideMaterial, auto = renderer.shadowMap.autoUpdate, alpha = renderer.getClearAlpha();
    renderer.getClearColor(prevClear);
    scene.background = null; scene.overrideMaterial = depthMat; renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(clear, 0);
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
    scene.overrideMaterial = ov; scene.background = bg;
    const b = blur / res;
    pass(rt, rtB, b, 0); pass(rtB, rt, 0, b);
    pass(rt, rtB, b * 0.45, 0); pass(rtB, rt, 0, b * 0.45);    // second, finer pass smooths the steps
    renderer.setRenderTarget(null); renderer.setClearColor(prevClear, alpha); renderer.shadowMap.autoUpdate = auto;
  }
  return { group, plane, update, setOpacity(o) { plane.material.opacity = o; } };
}

// ---------------------------------------------------------------- the cove
const COVE_VERT = /* glsl */`
  varying vec3 vW; varying vec3 vL;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main(){
    vL = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
    #include <logdepthbuf_vertex>
  }`;
const COVE_FRAG = /* glsl */`
  uniform vec3 uWhite, uShade; uniform float uFloorR, uTime;
  uniform float uGloss, uGrid, uOpen, uFloorCut, uFade;
  varying vec3 vW; varying vec3 vL;
  #include <common>
  #include <logdepthbuf_pars_fragment>
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  void main(){
    #include <logdepthbuf_fragment>
    float r = length(vL.xz), y = vL.y, ang = atan(vL.z, vL.x);
    // soft light pool on the floor and up the cove, darker towards the rim like a real studio
    float pool = 1.0 - 0.16 * smoothstep(2.0, uFloorR + 3.0, r) - 0.10 * smoothstep(2.0, 12.0, y);
    vec3 col = mix(uShade, uWhite, pool);
    // ---- holographic transition
    float n = vn(vec2(ang * 6.0, y * 1.3) + uTime * 0.2) * 0.6 + vn(vec2(ang * 23.0, y * 5.0)) * 0.4;
    // walls split open from eye height outward
    float band = abs(y - 1.5) + 1.3 - uOpen * 21.0 + (n - 0.5) * 2.2;
    if (y > 0.06 && band < 0.0) discard;
    float wallEdge = (y > 0.06) ? (1.0 - smoothstep(0.0, 0.5, band)) * step(0.02, uOpen) : 0.0;
    // floor dissolves from the rim in to the bike
    float fn = vn(vL.xz * 1.7) * 0.6 + vn(vL.xz * 6.0) * 0.4;
    float fcut = r - uFloorCut + (fn - 0.5) * 1.4;
    if (y <= 0.06 && fcut > 0.0) discard;
    float floorEdge = (y <= 0.06) ? (1.0 - smoothstep(0.0, 0.35, -fcut)) * step(uFloorCut, 60.0) : 0.0;
    // wet, glossy floor with a neon grid running out from the bike
    float fl = 1.0 - smoothstep(0.0, 0.2, y);
    col = mix(col, col * vec3(0.30, 0.33, 0.40), uGloss * fl);
    vec2 g = abs(fract(vL.xz / 0.75) - 0.5);
    float line = 1.0 - smoothstep(0.0, 0.035, min(g.x, g.y));
    float reach = smoothstep(uGrid * 26.0, uGrid * 26.0 - 3.0, r);
    vec3 neon = mix(vec3(0.07, 0.85, 1.0), vec3(1.0, 0.18, 0.45), smoothstep(-1.0, 1.0, sin(ang * 3.0 + r * 0.25)));
    col += neon * line * reach * uGrid * fl * 1.4;
    col += neon * (1.0 - smoothstep(0.0, 1.0, abs(r - uGrid * 26.0))) * uGrid * fl * 0.8;   // running ring
    // scanlines on what is left of the walls while it is turning into light
    float holo = clamp(uOpen * 6.0, 0.0, 1.0) * (1.0 - fl);
    col = mix(col, col * (0.85 + 0.15 * sin(y * 70.0 + uTime * 12.0)), holo);
    col += neon * (wallEdge + floorEdge) * 2.2;
    gl_FragColor = vec4(col, 1.0 - uFade);
  }`;

function coveGeometry(R = 9, rc = 4, H = 18) {
  const pts = [new THREE.Vector2(0.001, 0)];
  for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector2(R * i / 8, 0));
  for (let i = 1; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; pts.push(new THREE.Vector2(R + Math.sin(a) * rc, rc - Math.cos(a) * rc)); }
  for (let i = 1; i <= 8; i++) pts.push(new THREE.Vector2(R + rc, rc + (H - rc) * i / 8));
  return new THREE.LatheGeometry(pts, 96);
}

export function createStudio(renderer, { shadowCatcher = true, keyDir = [4.2, 5.6, 2.2] } = {}) {
  const group = new THREE.Group(); group.name = 'studio';
  const U = {
    uWhite: { value: new THREE.Color('#f7f7f4') }, uShade: { value: new THREE.Color('#d6d6d1') }, uFloorR: { value: 9 }, uTime: { value: 0 },
    uGloss: { value: 0 }, uGrid: { value: 0 }, uOpen: { value: 0 }, uFloorCut: { value: 99 }, uFade: { value: 0 },
  };
  const coveMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: COVE_VERT, fragmentShader: COVE_FRAG, side: THREE.DoubleSide, fog: false, transparent: false });
  const cove = new THREE.Mesh(coveGeometry(), coveMat); cove.renderOrder = -2; cove.frustumCulled = false; group.add(cove);

  // the key light's soft shadow, caught on an invisible floor
  const key = new THREE.DirectionalLight('#ffffff', 2.4);
  key.position.set(...keyDir); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 9; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -4.5, right: 4.5, top: 4.5, bottom: -4.5, near: 0.5, far: 20 });
  key.target.position.set(0, 0.4, 0); group.add(key, key.target);
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.42, color: '#1a1a24', depthWrite: false, fog: false }));
  catcher.position.y = 0.002; catcher.receiveShadow = true; catcher.renderOrder = 1; catcher.visible = shadowCatcher; group.add(catcher);
  const contact = createContactShadow(renderer); group.add(contact.group);

  // mist rings that ride the opening edges (only during the transition)
  const mistMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uA: { value: 0 }, uTime: U.uTime },
    vertexShader: 'varying vec2 vUv;\n#include <common>\n#include <logdepthbuf_pars_vertex>\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); \n#include <logdepthbuf_vertex>\n}',
    fragmentShader: `uniform float uA, uTime; varying vec2 vUv;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      void main(){
        #include <logdepthbuf_fragment>
        float v = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float n = 0.6 + 0.4 * sin(vUv.x * 40.0 + uTime * 0.7) * sin(vUv.x * 17.0 - uTime * 0.4);
        gl_FragColor = vec4(vec3(0.85, 0.95, 1.0) * v * v * n * uA, 1.0); }`,
  });
  const mists = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.CylinderGeometry(12.6, 12.6, 3.2, 96, 1, true), mistMat); m.visible = false; m.renderOrder = 3; group.add(m); return m; });
  const floorMist = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.6, 96, 1, true), mistMat); floorMist.visible = false; floorMist.renderOrder = 3; group.add(floorMist);
  // studio fill so the bike still reads as lit in the studio after it moves into the world
  const hemi = new THREE.HemisphereLight('#ffffff', '#cfcfca', 0); group.add(hemi);

  let t = 0, studioHemi = 0;
  return {
    group, cove, hemi,
    setStudioFill(v) { studioHemi = v; hemi.intensity = v; }, key, catcher, contact, uniforms: U,
    // light-weight hologram state: p 0..1 over the whole transition
    setTransition(p) {
      const seg = (a, b) => THREE.MathUtils.smoothstep(p, a, b);
      U.uGloss.value = seg(0.0, 0.25);
      U.uGrid.value = seg(0.05, 0.45);
      U.uOpen.value = seg(0.18, 0.72) ** 1.6;
      U.uFloorCut.value = p < 0.45 ? 99 : THREE.MathUtils.lerp(30, -0.5, seg(0.45, 0.92));
      const fade = seg(0.6, 0.95);
      catcher.material.opacity = 0.42 * (1 - fade); contact.setOpacity(0.9 * (1 - seg(0.75, 1.0)));
      key.intensity = 2.4 * (1 - fade);
      hemi.intensity = studioHemi * (1 - fade);
      // mist: upper edge climbs the wall, lower edge settles on the floor line, then a ring follows the floor cut
      const edge = Math.max(0, U.uOpen.value * 21.0 - 1.3), on = p > 0.16 && p < 0.98;
      mistMat.uniforms.uA.value = on ? Math.sin(Math.min(1, (p - 0.16) / 0.8) * Math.PI) * 1.1 : 0;
      mists[0].visible = mists[1].visible = on; mists[0].position.y = 1.5 + edge; mists[1].position.y = Math.max(0.6, 1.5 - edge);
      const fc = U.uFloorCut.value; floorMist.visible = on && fc < 29 && fc > 3.5; floorMist.scale.set(fc, THREE.MathUtils.clamp((fc - 3.5) / 6, 0.2, 1), fc); floorMist.position.y = 0.5;
      group.visible = p < 1;
    },
    update(dt, scene) { t += dt; U.uTime.value = t; contact.update(scene); },
  };
}

// mark every mesh under root as a contact-shadow caster
export function castContact(root) { root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) o.layers.enable(STUDIO_LAYER); }); }
