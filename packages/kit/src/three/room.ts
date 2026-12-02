// 昭和の茶の間（3D）。卓を囲む部屋・明かり・カメラを用意し、ゲームは卓の上（table）に物を置くだけにする。
// 単位はメートル。卓の中心が原点、自分は +z 側、相手は -z 側に座る。

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { canvasTex, fusuma, glowSprite, makeCanvas, plaster, shoji, tatami, wood } from './tex';

export interface RoomOptions {
  /** 天井の明かり。pendant＝傘付きの電灯、none＝ゲーム側で用意する（裸電球など） */
  lamp?: 'pendant' | 'none';
  /** 卓。chabudai＝丸いちゃぶ台、kotatsu＝こたつ（四角・布団） */
  table?: 'chabudai' | 'kotatsu';
}

export const TABLE_Y = 0.34;
export const TABLE_R = 0.46;

export class Room3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** 卓の上の物（ここに置けば卓と一緒に揺れる） */
  readonly table = new THREE.Group();
  readonly tableY = TABLE_Y;
  /** 揺れ（相手の驚きなど）の強さ */
  private shakeAmp = 0;
  private pendulum: THREE.Object3D | null = null;
  private lampGroup: THREE.Group | null = null;
  private tvLight: THREE.PointLight | null = null;
  private time = 0;
  /** カメラの基準位置と見る点。setView で変える */
  private eye = new THREE.Vector3(0, 0.98, 1.12);
  private look = new THREE.Vector3(0, 0.5, -0.2);
  private camNow = { eye: new THREE.Vector3(), look: new THREE.Vector3() };
  private viewTarget: { eye: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private raycaster = new THREE.Raycaster();
  private disposed = false;
  readonly lamp: THREE.SpotLight | null = null;

  constructor(
    private host: HTMLElement,
    opts: RoomOptions = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const el = this.renderer.domElement;
    el.style.position = 'absolute';
    el.style.inset = '0';
    el.style.width = '100%';
    el.style.height = '100%';
    el.style.display = 'block';
    host.prepend(el);

    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.02, 30);
    this.camNow.eye.copy(this.eye);
    this.camNow.look.copy(this.look);
    this.scene.background = new THREE.Color('#0d0805');
    this.scene.fog = new THREE.Fog('#0d0805', 3.2, 7);

    // 映り込み用の環境（ごく弱く）。漆や十円玉に艶が出る
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.12;
    pm.dispose();

    this.buildRoom();
    if (opts.table === 'kotatsu') this.buildKotatsu();
    else this.buildChabudai();
    this.table.position.y = TABLE_Y;
    this.scene.add(this.table);
    if (opts.lamp !== 'none') this.lamp = this.buildPendant();

    // 部屋全体のほのかな明かり
    this.scene.add(new THREE.HemisphereLight('#ffe2b8', '#3a2414', 0.35));
    const moon = new THREE.DirectionalLight('#9fb4d8', 0.25);
    moon.position.set(-3, 2.5, 0.5);
    this.scene.add(moon);

    this.resize();
  }

  // ───────── 部屋 ─────────
  private buildRoom(): void {
    const s = this.scene;
    // 畳：6枚を敷く
    const tt = tatami();
    const tMat = new THREE.MeshStandardMaterial({ map: tt.map, normalMap: tt.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.92 });
    const tg = new THREE.PlaneGeometry(0.9, 1.8);
    const mats: [number, number, number][] = [
      [-0.45, 0, 0],
      [0.45, 0, 0],
      [-1.35, -0.45, Math.PI / 2],
      [1.35, -0.45, Math.PI / 2],
      [-0.45, -1.8, 0],
      [0.45, -1.8, 0],
      [-0.45, 1.8, 0],
      [0.45, 1.8, 0],
      [-1.35, 1.35, Math.PI / 2],
      [1.35, 1.35, Math.PI / 2],
    ];
    for (const [x, z, r] of mats) {
      const m = new THREE.Mesh(tg, tMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = r;
      m.position.set(x, 0, z);
      m.receiveShadow = true;
      s.add(m);
    }

    const pl = plaster();
    const wallMat = new THREE.MeshStandardMaterial({ map: pl.map, normalMap: pl.normal, roughness: 1 });
    const darkWood = wood({ seed: 7, base: [70, 40, 20], w: 256, h: 512, rings: 6 });
    const pillarMat = new THREE.MeshStandardMaterial({ map: darkWood.map, normalMap: darkWood.normal, roughness: 0.6 });

    // 奥の壁（相手の後ろ）：襖2枚と柱、左右に土壁
    const back = new THREE.Group();
    back.position.z = -1.55;
    s.add(back);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.6), wallMat);
    wall.position.set(0, 1.3, -0.02);
    wall.receiveShadow = true;
    back.add(wall);
    for (const [x, seed] of [[-0.46, 2], [0.46, 5]] as const) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.78), new THREE.MeshStandardMaterial({ map: fusuma(seed), roughness: 0.85 }));
      f.position.set(x, 0.89, 0);
      if (x > 0) f.scale.x = -1;
      f.receiveShadow = true;
      back.add(f);
    }
    // 鴨居・敷居・柱
    const beam = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), pillarMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      back.add(m);
      return m;
    };
    beam(2.1, 0.08, 0.1, 0, 1.82, 0.02);
    beam(2.1, 0.03, 0.1, 0, 0.015, 0.02);
    beam(0.11, 2.6, 0.11, -0.98, 1.3, 0.03);
    beam(0.11, 2.6, 0.11, 0.98, 1.3, 0.03);
    // 欄間（格子の明かり取り）
    const ranma = new THREE.Mesh(new THREE.PlaneGeometry(1.86, 0.36), new THREE.MeshStandardMaterial({ map: shoji(8, 2, '#3b2a1a'), roughness: 0.9 }));
    ranma.position.set(0, 2.05, 0);
    back.add(ranma);

    // 左右の壁：左は障子（月明かり）、右は土壁
    const left = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.6), wallMat);
    left.rotation.y = Math.PI / 2;
    left.position.set(-1.9, 1.3, 0);
    s.add(left);
    const shojiMat = new THREE.MeshStandardMaterial({ map: shoji(4, 6), emissive: new THREE.Color('#4a5a78'), emissiveIntensity: 0.35, roughness: 0.9 });
    for (const z of [-0.95, -0.05, 0.85]) {
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 1.76), shojiMat);
      sh.rotation.y = Math.PI / 2;
      sh.position.set(-1.88, 0.88, z);
      s.add(sh);
    }
    const right = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.6), wallMat);
    right.rotation.y = -Math.PI / 2;
    right.position.set(1.9, 1.3, 0);
    s.add(right);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshStandardMaterial({ map: wood({ seed: 4, base: [120, 90, 60], w: 256, h: 512, rings: 10 }).map, roughness: 0.9 }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 2.4;
    s.add(ceil);

    this.buildClock(pillarMat);
    this.buildTansu(pillarMat);
    this.buildTv();
  }

  /** 柱時計（振り子が揺れる） */
  private buildClock(woodMat: THREE.Material): void {
    const g = new THREE.Group();
    g.position.set(0.98, 1.35, -1.44);
    this.scene.add(g);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.52, 0.1), woodMat);
    body.castShadow = true;
    g.add(body);
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#efe6cf';
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1d1a17';
    ctx.font = 'bold 28px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const R = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    R.forEach((r, i) => {
      const a = (i / 12) * Math.PI * 2;
      ctx.fillText(r, 128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96);
    });
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + 50, 128 - 20);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 - 18, 128 - 76);
    ctx.stroke();
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.1, 40), new THREE.MeshStandardMaterial({ map: canvasTex(c), roughness: 0.4 }));
    face.position.set(0, 0.12, 0.051);
    g.add(face);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.2), new THREE.MeshPhysicalMaterial({ color: '#111', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0 }));
    glass.position.set(0, -0.13, 0.051);
    g.add(glass);
    const pend = new THREE.Group();
    pend.position.set(0, -0.04, 0.03);
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.16, 0.004), new THREE.MeshStandardMaterial({ color: '#b08a3a', metalness: 0.8, roughness: 0.3 }));
    rod.position.y = -0.08;
    const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.006, 24), new THREE.MeshStandardMaterial({ color: '#c99d3e', metalness: 0.9, roughness: 0.25 }));
    bob.rotation.x = Math.PI / 2;
    bob.position.y = -0.16;
    pend.add(rod, bob);
    g.add(pend);
    this.pendulum = pend;
  }

  /** 茶箪笥（左奥） */
  private buildTansu(woodMat: THREE.Material): void {
    const g = new THREE.Group();
    g.position.set(-1.45, 0, -1.25);
    g.rotation.y = 0.35;
    this.scene.add(g);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.1, 0.4), woodMat);
    body.position.y = 0.55;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.66, 0.42),
      new THREE.MeshPhysicalMaterial({ color: '#2a1e12', roughness: 0.05, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.8 }),
    );
    glass.position.set(0, 0.8, 0.201);
    g.add(glass);
    // 湯呑みと急須の影
    for (let i = 0; i < 4; i++) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.07, 16), new THREE.MeshStandardMaterial({ color: i % 2 ? '#3f5f5a' : '#e8dcc2', roughness: 0.4 }));
      cup.position.set(-0.24 + i * 0.13, 0.66, 0.08);
      g.add(cup);
    }
    for (let i = 0; i < 3; i++) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.01), woodMat);
      d.position.set(-0.26 + i * 0.26, 0.3, 0.205);
      g.add(d);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), new THREE.MeshStandardMaterial({ color: '#b08a3a', metalness: 0.8, roughness: 0.3 }));
      knob.position.set(-0.26 + i * 0.26, 0.3, 0.215);
      g.add(knob);
    }
  }

  /** ブラウン管テレビ（右奥。砂嵐がちらつく） */
  private buildTv(): void {
    const g = new THREE.Group();
    g.position.set(1.4, 0, -1.15);
    g.rotation.y = -0.5;
    this.scene.add(g);
    const woodT = wood({ seed: 12, base: [110, 70, 36], w: 256, h: 256, rings: 8 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.46), new THREE.MeshStandardMaterial({ map: woodT.map, roughness: 0.5 }));
    body.position.y = 0.45;
    body.castShadow = true;
    g.add(body);
    for (const x of [-0.25, 0.25]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.008, 0.2, 8), new THREE.MeshStandardMaterial({ color: '#222', metalness: 0.6, roughness: 0.4 }));
      leg.position.set(x, 0.1, 0);
      g.add(leg);
    }
    const [c, ctx] = makeCanvas(128, 96);
    const tex = canvasTex(c);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.9, roughness: 0.15 }));
    screen.position.set(-0.06, 0.47, 0.231);
    g.add(screen);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 16), new THREE.MeshStandardMaterial({ color: '#ddd', metalness: 0.5, roughness: 0.3 }));
    knob.rotation.x = Math.PI / 2;
    knob.position.set(0.22, 0.52, 0.235);
    g.add(knob);
    const light = new THREE.PointLight('#a8c4ff', 0.25, 2.5, 2);
    light.position.set(0, 0.5, 0.45);
    g.add(light);
    this.tvLight = light;
    // 砂嵐をときどき描き直す
    const img = ctx.createImageData(128, 96);
    const redraw = () => {
      if (this.disposed) return;
      for (let i = 0; i < img.data.length; i += 4) {
        const v = 70 + Math.random() * 150;
        img.data[i] = v * 0.9;
        img.data[i + 1] = v * 0.95;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      tex.needsUpdate = true;
      setTimeout(redraw, 90);
    };
    redraw();
  }

  // ───────── 卓 ─────────
  private buildChabudai(): void {
    const wt = wood({ seed: 3, base: [118, 60, 28], rings: 30, warp: 0.3 });
    const top = new THREE.MeshPhysicalMaterial({
      map: wt.map,
      normalMap: wt.normal,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughnessMap: wt.rough,
      roughness: 0.55,
      clearcoat: 0.85,
      clearcoatRoughness: 0.22,
    });
    const T = 0.028;
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R, TABLE_R, T, 96), top);
    disc.position.y = -T / 2;
    disc.receiveShadow = true;
    disc.castShadow = true;
    this.table.add(disc);
    // 丸めた縁
    const rim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_R, T / 2, 12, 120), new THREE.MeshPhysicalMaterial({ color: '#5a2e12', roughness: 0.4, clearcoat: 0.9, clearcoatRoughness: 0.2 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -T / 2;
    rim.castShadow = true;
    this.table.add(rim);
    // 幕板と脚
    const legMat = new THREE.MeshStandardMaterial({ color: '#3d2010', roughness: 0.6 });
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R * 0.8, TABLE_R * 0.8, 0.05, 48, 1, true), legMat);
    apron.position.y = -T - 0.025;
    this.table.add(apron);
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, TABLE_Y - T, 0.03), legMat);
      leg.position.set(Math.cos(a) * TABLE_R * 0.72, -(TABLE_Y + T) / 2, Math.sin(a) * TABLE_R * 0.72);
      leg.rotation.y = -a;
      leg.castShadow = true;
      this.table.add(leg);
    }
  }

  private buildKotatsu(): void {
    const wt = wood({ seed: 6, base: [160, 100, 52], rings: 14 });
    const S = TABLE_R * 1.9;
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(S, 0.03, S * 0.8),
      new THREE.MeshPhysicalMaterial({ map: wt.map, normalMap: wt.normal, normalScale: new THREE.Vector2(0.2, 0.2), roughness: 0.5, clearcoat: 0.7, clearcoatRoughness: 0.3 }),
    );
    top.position.y = -0.015;
    top.receiveShadow = true;
    this.table.add(top);
  }

  /** 傘付きの吊り電灯（引き紐つき）。卓の真上 */
  private buildPendant(): THREE.SpotLight {
    const g = new THREE.Group();
    g.position.set(0, 1.45, -0.05);
    this.scene.add(g);
    this.lampGroup = g;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.0, 6), new THREE.MeshStandardMaterial({ color: '#222' }));
    cord.position.y = 0.5;
    g.add(cord);
    // 乳白ガラスの傘（ゆるい円錐）
    const prof = [
      new THREE.Vector2(0.03, 0.06),
      new THREE.Vector2(0.06, 0.05),
      new THREE.Vector2(0.17, -0.02),
      new THREE.Vector2(0.24, -0.1),
      new THREE.Vector2(0.245, -0.115),
    ];
    const shade = new THREE.Mesh(
      new THREE.LatheGeometry(prof, 48),
      new THREE.MeshStandardMaterial({ color: '#f4ead2', emissive: new THREE.Color('#ffcf8a'), emissiveIntensity: 0.55, roughness: 0.6, side: THREE.DoubleSide }),
    );
    shade.castShadow = false;
    g.add(shade);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.006, 8, 64), new THREE.MeshStandardMaterial({ color: '#2a6b5a', roughness: 0.4 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.115;
    g.add(ring);
    // 丸い蛍光灯（グロー）
    const tube = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 12, 48), new THREE.MeshBasicMaterial({ color: '#fff4dc' }));
    tube.rotation.x = Math.PI / 2;
    tube.position.y = -0.03;
    g.add(tube);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(0.9, 0.9, 1);
    halo.position.y = -0.05;
    g.add(halo);
    // 引き紐
    const pull = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.35, 4), new THREE.MeshStandardMaterial({ color: '#ddd' }));
    pull.position.set(0.05, -0.2, 0);
    g.add(pull);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 8), new THREE.MeshStandardMaterial({ color: '#d33', roughness: 0.4 }));
    knob.position.set(0.05, -0.38, 0);
    g.add(knob);

    const spot = new THREE.SpotLight('#ffdcae', 7, 4, 1.05, 0.75, 1.6);
    spot.position.set(0, -0.04, 0);
    spot.target.position.set(0, -1.5, 0.05);
    spot.castShadow = true;
    spot.shadow.mapSize.set(2048, 2048);
    spot.shadow.bias = -0.0004;
    spot.shadow.normalBias = 0.004;
    spot.shadow.radius = 4;
    spot.shadow.camera.near = 0.2;
    spot.shadow.camera.far = 3;
    g.add(spot, spot.target);
    const fill = new THREE.PointLight('#ffc98f', 0.9, 5, 1.6);
    fill.position.set(0, 0.2, 0);
    g.add(fill);
    return spot;
  }

  // ───────── カメラ・表示 ─────────
  /** 見る位置を変える（ゆっくり寄る）。引数なしで元に戻す */
  setView(eye?: THREE.Vector3Like, look?: THREE.Vector3Like): void {
    if (!eye || !look) this.viewTarget = null;
    else this.viewTarget = { eye: new THREE.Vector3(eye.x, eye.y, eye.z), look: new THREE.Vector3(look.x, look.y, look.z) };
  }

  setBaseView(eye: THREE.Vector3Like, look: THREE.Vector3Like): void {
    this.eye.set(eye.x, eye.y, eye.z);
    this.look.set(look.x, look.y, look.z);
  }

  shake(amp = 0.012): void {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 縦長の画面では引いて卓全体を入れる
    this.camera.fov = w / h < 1.4 ? 62 : 50;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number): void {
    this.time += dt;
    const t = this.time;
    if (this.pendulum) this.pendulum.rotation.z = Math.sin(t * Math.PI) * 0.22;
    if (this.lampGroup) {
      this.lampGroup.rotation.z = Math.sin(t * 0.7) * 0.012;
      this.lampGroup.rotation.x = Math.sin(t * 0.53) * 0.01;
    }
    if (this.tvLight) this.tvLight.intensity = 0.18 + Math.random() * 0.12;
    const target = this.viewTarget ?? { eye: this.eye, look: this.look };
    const k = 1 - Math.exp(-dt * 4);
    this.camNow.eye.lerp(target.eye, k);
    this.camNow.look.lerp(target.look, k);
    // 座っている人の目線：ほんの少し揺れる
    const sway = new THREE.Vector3(Math.sin(t * 0.31) * 0.006, Math.sin(t * 0.47) * 0.004, 0);
    const sh = this.shakeAmp;
    if (sh > 0.0002) sway.add(new THREE.Vector3((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, 0));
    this.shakeAmp *= Math.exp(-dt * 6);
    this.camera.position.copy(this.camNow.eye).add(sway);
    this.camera.lookAt(this.camNow.look);
    this.renderer.render(this.scene, this.camera);
  }

  /** 画面の点（clientX/Y）の下にある物 */
  pick(clientX: number, clientY: number, objects: THREE.Object3D[], camera: THREE.Camera = this.camera, rect?: DOMRect): THREE.Intersection | null {
    const r = rect ?? this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, camera);
    const hit = this.raycaster.intersectObjects(objects, true);
    return hit[0] ?? null;
  }

  /** 3Dの点が画面のどこか（host 内の CSS px）。後ろなら null */
  toScreen(p: THREE.Vector3): { x: number; y: number } | null {
    const v = p.clone().project(this.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight };
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.dispose();
  }
}
