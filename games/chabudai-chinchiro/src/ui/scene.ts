// 3D描画。入力は ChinchiroView（自分の席から見えるもの）だけ。通信対戦のクライアントでもそのまま使える。

import * as THREE from 'three';
import { Figure3D, type FigureId } from '@ochanoma/kit/three/figure';
import { fusuma as fusumaTex, plaster, shoji as shojiTex, tatami as tatamiKit, wood as woodKit } from '@ochanoma/kit/three/tex';
import type { VesselKind, VesselSpec } from '../core/config';
import type { PropKind } from '../core/physics';
import type { ChinchiroView, Seat } from '../core/types';
import {
  bowlTexture,
  calicoTexture,
  dieFaceTexture,
  yunomiTexture,
  type Mood,
} from './textures';

const TABLE_R = 10;
/** 人形の拡大率と、座る高さ（正座した膝は床の下に隠れる） */
const FIG_SCALE = 12.5;
const FIG_Y = -6.0;
/** 半返しで傾く角度（見た目）。物理側の halfTilt と合わせる */
const HALF_TILT = 0.44;

export class Scene3D {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  /** 卓・サイコロ・小物をまとめた入れ物（半返しで丸ごと傾ける） */
  private world = new THREE.Group();
  private tablePivot = new THREE.Group();
  private zones: THREE.Mesh[] = [];
  private zoneKey = '';
  private family: THREE.Group;
  private familyFig: Figure3D | null = null;
  private familyId: string | null = null;
  private familyUntil = 0;
  private tiltNow = 0;
  /** 通信相手の画面：届く位置が飛び飛びなので、なめらかに追いかける */
  smooth = false;
  private fresh = new WeakSet<THREE.Object3D>();
  private tableGroup = new THREE.Group();
  private bowls: Record<VesselKind, THREE.Group> = {} as Record<VesselKind, THREE.Group>;
  private dice: THREE.Mesh[] = [];
  private props = new Map<number, THREE.Object3D>();
  private bulb: THREE.Group;
  private bulbLight: THREE.PointLight;
  private bulbSwing = { angle: 0.05, vel: 0 };
  private opp: THREE.Group;
  private oppFig: Figure3D;
  private oppId = 'tome';
  private okan: THREE.Group;
  private okanFig: Figure3D;
  private okanUntil = 0;
  private flip: { start: number; side: 1 | -1 } | null = null;
  private shakeUntil = 0;
  private shakeAmp = 0;
  private dieMaterials: THREE.Material[];
  private baseCam = new THREE.Vector3(0, 12.8, 18.5);
  private seatSign: 1 | -1 = 1;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    host.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200);
    this.scene.background = new THREE.Color('#120b06');
    this.scene.fog = new THREE.Fog('#120b06', 30, 60);

    this.buildRoom();
    this.buildTable();
    const b = this.buildBulb();
    this.bulb = b.group;
    this.bulbLight = b.light;
    this.dieMaterials = [2, 5, 1, 6, 3, 4].map((n) => new THREE.MeshStandardMaterial({ map: dieFaceTexture(n), roughness: 0.45 }));
    // 人物は3Dの人形（メートル単位で作ってあるので、この卓の大きさに合わせて拡大する）
    this.opp = new THREE.Group();
    this.opp.scale.setScalar(FIG_SCALE);
    this.opp.position.set(0, FIG_Y, -14.5);
    this.oppFig = new Figure3D('tome');
    this.opp.add(this.oppFig.group);
    this.scene.add(this.opp);
    this.okan = new THREE.Group();
    this.okan.scale.setScalar(FIG_SCALE);
    this.okan.position.set(-34, FIG_Y, -9);
    this.okanFig = new Figure3D('okan');
    this.okanFig.setMood('angry');
    this.okan.add(this.okanFig.group);
    this.scene.add(this.okan);
    this.family = new THREE.Group();
    this.family.scale.setScalar(FIG_SCALE * 0.95);
    this.family.position.set(34, FIG_Y, -4);
    this.scene.add(this.family);
    this.scene.add(this.world);
    this.resize();
  }

  setOpponent(id: string): void {
    if (this.oppId === id) return;
    this.oppId = id;
    this.opp.remove(this.oppFig.group);
    this.oppFig = new Figure3D(id as FigureId);
    this.opp.add(this.oppFig.group);
  }

  setMood(mood: Mood): void {
    this.oppFig.setMood(mood === 'calm' ? 'calm' : mood, mood === 'calm' ? 0 : 2.2);
  }

  /** 自分の席に合わせてカメラを置く（通信対戦で席1になっても手前が自分） */
  setSeat(seat: Seat): void {
    this.seatSign = seat === 0 ? 1 : -1;
    this.opp.position.z = -14.5 * this.seatSign;
    this.opp.rotation.y = seat === 0 ? 0 : Math.PI;
    this.okan.rotation.y = seat === 0 ? 0.6 : Math.PI + 0.6;
  }

  resize(): void {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ───────── 部屋 ─────────
  private buildRoom(): void {
    // 畳（1枚ずつ敷く。い草の目の凹凸つき）
    const tt = tatamiKit();
    const tMat = new THREE.MeshStandardMaterial({ map: tt.map, normalMap: tt.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.92 });
    const tg = new THREE.PlaneGeometry(19.5, 39);
    for (const [x, z, r] of [[-9.75, 0, 0], [9.75, 0, 0], [-29.25, -9.75, 1], [29.25, -9.75, 1], [-9.75, -39, 0], [9.75, -39, 0], [-9.75, 39, 0], [9.75, 39, 0], [-29.25, 29.25, 1], [29.25, 29.25, 1]] as const) {
      const m = new THREE.Mesh(tg, tMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = r ? Math.PI / 2 : 0;
      m.position.set(x, -3.2, z);
      m.receiveShadow = true;
      this.scene.add(m);
    }
    const pl = plaster();
    pl.map.repeat.set(8, 3);
    pl.normal.repeat.set(8, 3);
    pl.normal.wrapS = pl.normal.wrapT = THREE.RepeatWrapping;
    const wallMat = new THREE.MeshStandardMaterial({ map: pl.map, normalMap: pl.normal, roughness: 1 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(80, 30), wallMat);
    back.position.set(0, 10, -26);
    this.scene.add(back);
    const shoji = new THREE.MeshStandardMaterial({ map: shojiTex(4, 6), roughness: 1, emissive: new THREE.Color('#3a2c18'), emissiveIntensity: 0.35 });
    for (const x of [-19, -11]) {
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 13), shoji);
      sh.position.set(x, 3.3, -25.9);
      this.scene.add(sh);
    }
    for (const [x, seed] of [[-3.9, 2], [3.9, 5]] as const) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 15), new THREE.MeshStandardMaterial({ map: fusumaTex(seed), roughness: 0.85 }));
      f.position.set(x, 4.3, -25.9);
      if (x > 0) f.scale.x = -1;
      this.scene.add(f);
    }
    const sh2 = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 13), shoji);
    sh2.position.set(15, 3.3, -25.9);
    this.scene.add(sh2);
    const pillar = new THREE.MeshStandardMaterial({ map: woodKit({ seed: 7, base: [70, 40, 20], w: 256, h: 512, rings: 6 }).map, roughness: 0.6 });
    for (const x of [-23, -7.8, 7.8, 19]) {
      const pm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 30, 0.9), pillar);
      pm.position.set(x, 10, -25.6);
      this.scene.add(pm);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(60, 0.8, 0.9), pillar);
    beam.position.set(0, 12, -25.6);
    this.scene.add(beam);
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), wallMat);
      side.position.set(sx * 28, 10, 0);
      side.rotation.y = -sx * Math.PI / 2;
      this.scene.add(side);
    }
    this.scene.add(new THREE.HemisphereLight('#ffe6c0', '#2a1a0c', 0.55));
  }

  private buildTable(): void {
    this.world.add(this.tablePivot);
    this.tablePivot.add(this.tableGroup);
    const wt = woodKit({ seed: 3, base: [118, 60, 28], rings: 30, warp: 0.3 });
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(TABLE_R, TABLE_R, 0.6, 96),
      [
        new THREE.MeshPhysicalMaterial({ color: '#5a2e12', roughness: 0.45, clearcoat: 0.8 }),
        new THREE.MeshPhysicalMaterial({ map: wt.map, normalMap: wt.normal, normalScale: new THREE.Vector2(0.25, 0.25), roughnessMap: wt.rough, roughness: 0.55, clearcoat: 0.85, clearcoatRoughness: 0.22 }),
        new THREE.MeshStandardMaterial({ color: '#4a2a12' }),
      ],
    );
    const rim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_R, 0.3, 12, 120), new THREE.MeshPhysicalMaterial({ color: '#5a2e12', roughness: 0.4, clearcoat: 0.9, clearcoatRoughness: 0.2 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.3;
    rim.castShadow = true;
    this.tableGroup.add(rim);
    top.position.y = -0.3;
    top.receiveShadow = true;
    top.castShadow = true;
    this.tableGroup.add(top);
    const legMat = new THREE.MeshStandardMaterial({ color: '#3e2410' });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.6, 0.9), legMat);
      leg.position.set(Math.cos(a) * 6.5, -1.9, Math.sin(a) * 6.5);
      this.tableGroup.add(leg);
    }
  }

  private buildBulb(): { group: THREE.Group; light: THREE.PointLight } {
    const group = new THREE.Group();
    group.position.set(0, 17.5, 3.5);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 6), new THREE.MeshBasicMaterial({ color: '#1a120c' }));
    cord.position.y = -3;
    group.add(cord);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.5), new THREE.MeshStandardMaterial({ color: '#2b241d' }));
    socket.position.y = -6.1;
    group.add(socket);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 16), new THREE.MeshBasicMaterial({ color: '#ffe9b8' }));
    glass.position.y = -6.6;
    group.add(glass);
    const light = new THREE.PointLight('#ffcf8a', 420, 60, 1.6);
    light.position.y = -6.7;
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.bias = -0.002;
    group.add(light);
    this.scene.add(group);
    return { group, light };
  }

  // ───────── 器 ─────────
  private bowlMesh(kind: VesselKind, v: VesselSpec): THREE.Group {
    const g = new THREE.Group();
    const pts: THREE.Vector2[] = [];
    const n = 12;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // 底から縁へ：少し丸みをつけて開く
      const r = v.radius + 0.1 + Math.sin(v.flare) * v.height * t + (kind === 'nabe' ? 0 : Math.sin(t * Math.PI) * 0.08);
      pts.push(new THREE.Vector2(r, 0.24 + t * v.height));
    }
    const wall = new THREE.Mesh(
      new THREE.LatheGeometry(pts, 48),
      new THREE.MeshStandardMaterial({ map: bowlTexture(kind), side: THREE.DoubleSide, roughness: kind === 'nabe' ? 0.35 : 0.3, metalness: kind === 'nabe' ? 0.6 : 0 }),
    );
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);
    const bottomColor = kind === 'chawan' ? '#e8e2d3' : kind === 'donburi' ? '#1d1310' : '#8d8a82';
    const bottom = new THREE.Mesh(
      new THREE.CylinderGeometry(v.radius + 0.1, v.radius + 0.1, 0.24, 48),
      new THREE.MeshStandardMaterial({ color: bottomColor, roughness: 0.4, metalness: kind === 'nabe' ? 0.5 : 0 }),
    );
    bottom.position.y = 0.12;
    bottom.receiveShadow = true;
    g.add(bottom);
    if (kind === 'nabe') {
      for (const sx of [-1, 1]) {
        const h = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.1, 8, 16, Math.PI), new THREE.MeshStandardMaterial({ color: '#2a2622' }));
        h.position.set(sx * (v.radius + 0.5), v.height, 0);
        h.rotation.set(0, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
        g.add(h);
      }
    }
    return g;
  }

  setVessels(vessels: Record<VesselKind, VesselSpec>): void {
    for (const k of Object.keys(vessels) as VesselKind[]) {
      if (this.bowls[k]) continue;
      const m = this.bowlMesh(k, vessels[k]);
      m.visible = false;
      this.tableGroup.add(m);
      this.bowls[k] = m;
    }
  }

  // ───────── 小物 ─────────
  private propMesh(kind: PropKind): THREE.Object3D {
    const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });
    const g = new THREE.Group();
    switch (kind) {
      case 'mikan': {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 14), std('#f08a24', { roughness: 0.8 }));
        m.scale.y = 0.85;
        g.add(m);
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), std('#3f6b2a'));
        leaf.scale.set(1.4, 0.3, 0.7);
        leaf.position.y = 0.48;
        g.add(leaf);
        break;
      }
      case 'yunomi': {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.42, 1.1, 20, 1, true), new THREE.MeshStandardMaterial({ map: yunomiTexture(), side: THREE.DoubleSide, roughness: 0.4 }));
        g.add(m);
        const tea = new THREE.Mesh(new THREE.CircleGeometry(0.46, 20), std('#8a9b3a', { roughness: 0.2 }));
        tea.rotation.x = -Math.PI / 2;
        tea.position.y = 0.38;
        g.add(tea);
        const base = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), std('#5f7f6a'));
        base.rotation.x = Math.PI / 2;
        base.position.y = -0.55;
        g.add(base);
        break;
      }
      case 'shoyu': {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 1.5, 16), std('#2a1408', { roughness: 0.15, transparent: true, opacity: 0.9 }));
        g.add(m);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.4, 16), std('#b8261c'));
        cap.position.y = 0.95;
        g.add(cap);
        break;
      }
      case 'donabe': {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.5, 1.4, 28), std('#4a3326', { roughness: 0.9 }));
        g.add(m);
        const lid = new THREE.Mesh(new THREE.SphereGeometry(1.65, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2.6), std('#5a4030', { roughness: 0.85 }));
        lid.position.y = 0.55;
        lid.scale.y = 0.6;
        g.add(lid);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), std('#2a1c12'));
        knob.position.y = 1.2;
        g.add(knob);
        break;
      }
      case 'hashi': {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 3.2), std('#8e2419', { roughness: 0.3 }));
        g.add(m);
        break;
      }
      case 'misoshiru': {
        const pts: THREE.Vector2[] = [];
        for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector2(0.8 + (i / 8) * 0.35, (i / 8) * 0.95));
        const wall = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), std('#1f1310', { side: THREE.DoubleSide, roughness: 0.25 }));
        g.add(wall);
        const soup = new THREE.Mesh(new THREE.CircleGeometry(1.08, 24), std('#9a6a34', { roughness: 0.15 }));
        soup.rotation.x = -Math.PI / 2;
        soup.position.y = 0.72;
        g.add(soup);
        for (const [x, z] of [[0.3, 0.1], [-0.25, 0.3], [0, -0.35]]) {
          const tofu = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.22), std('#f2ecdc'));
          tofu.position.set(x, 0.75, z);
          g.add(tofu);
        }
        break;
      }
      case 'tamago': {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), std('#f7f1e1', { roughness: 0.5 }));
        m.scale.set(1, 1, 1.35);
        m.position.z = 0.02;
        g.add(m);
        break;
      }
      case 'biidama': {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), std('#7fd0e6', { roughness: 0.05, transparent: true, opacity: 0.75 }));
        g.add(m);
        const swirl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), std('#e04a3a'));
        swirl.scale.set(1.6, 0.4, 0.6);
        g.add(swirl);
        break;
      }
      case 'yoji': {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.9, 14), std('#c9b48a'));
        g.add(m);
        for (let i = 0; i < 7; i++) {
          const st = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5), std('#e6d3a8'));
          st.position.set(Math.cos(i) * 0.12, 0.6, Math.sin(i) * 0.12);
          g.add(st);
        }
        break;
      }
      case 'yojiStick': {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.8), std('#e6d3a8'));
        g.add(m);
        break;
      }
      case 'kingyo': {
        const pts: THREE.Vector2[] = [];
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI * 0.85;
          pts.push(new THREE.Vector2(0.6 + Math.sin(a) * 0.65, (1 - Math.cos(a)) * 0.6));
        }
        const glass = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), std('#bfe6f2', { transparent: true, opacity: 0.35, roughness: 0.05, side: THREE.DoubleSide }));
        g.add(glass);
        const water = new THREE.Mesh(new THREE.CircleGeometry(1.15, 24), std('#5aa7c9', { transparent: true, opacity: 0.6, roughness: 0.1 }));
        water.rotation.x = -Math.PI / 2;
        water.position.y = 0.85;
        g.add(water);
        for (const [x, z] of [[0.3, 0.2], [-0.35, -0.1]]) {
          const fish = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), std('#e8462a'));
          fish.scale.set(1.6, 0.8, 0.7);
          fish.position.set(x, 0.6, z);
          fish.name = 'fish';
          g.add(fish);
        }
        break;
      }
      case 'jubako': {
        for (let i = 0; i < 2; i++) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.58, 1.6), std(i ? '#1a0e0a' : '#8c1d16', { roughness: 0.2 }));
          box.position.y = -0.3 + i * 0.6;
          g.add(box);
        }
        const band = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.06, 1.64), std('#c8a24a', { metalness: 0.6, roughness: 0.3 }));
        g.add(band);
        break;
      }
      case 'kagami': {
        const low = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.8, 0.5, 24), std('#f4f0e4', { roughness: 0.7 }));
        low.position.y = 0.25;
        g.add(low);
        const up = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.6, 0.45, 24), std('#f4f0e4', { roughness: 0.7 }));
        up.position.y = 0.72;
        g.add(up);
        const dai = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 10), std('#f2861e', { roughness: 0.8 }));
        dai.position.y = 1.15;
        g.add(dai);
        break;
      }
      case 'suika': {
        const m = new THREE.Mesh(new THREE.SphereGeometry(1.05, 24, 18), std('#2d6a2a', { roughness: 0.5 }));
        g.add(m);
        for (let i = 0; i < 8; i++) {
          const stripe = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.06, 6, 30, Math.PI), std('#132a12'));
          stripe.rotation.y = (i / 8) * Math.PI;
          g.add(stripe);
        }
        break;
      }
      case 'kakigori': {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.45, 0.7, 16), std('#cfe9f2', { transparent: true, opacity: 0.6, roughness: 0.1 }));
        cup.position.y = -0.15;
        g.add(cup);
        const ice = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.9, 16), std('#ff5a6e', { roughness: 0.9 }));
        ice.position.y = 0.6;
        ice.name = 'ice';
        g.add(ice);
        break;
      }
      case 'keki': {
        const cake = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 1.0, 32), std('#fbf6ee', { roughness: 0.8 }));
        g.add(cake);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const st = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), std('#d81e2a', { roughness: 0.4 }));
          st.position.set(Math.cos(a) * 0.95, 0.58, Math.sin(a) * 0.95);
          g.add(st);
        }
        const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5), std('#f0d24a'));
        candle.position.y = 0.75;
        g.add(candle);
        break;
      }
      case 'ireba': {
        const gum = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.12, 8, 16, Math.PI), std('#e4828a', { roughness: 0.3 }));
        gum.rotation.x = -Math.PI / 2;
        g.add(gum);
        for (let i = 0; i < 6; i++) {
          const a = (i / 5) * Math.PI;
          const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.1), std('#fbf8ee', { roughness: 0.2 }));
          tooth.position.set(Math.cos(a) * 0.3, 0.1, -Math.sin(a) * 0.3);
          g.add(tooth);
        }
        break;
      }
      case 'biiru': {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 1.6, 16), std('#5a3410', { roughness: 0.1, transparent: true, opacity: 0.9 }));
        g.add(m);
        const label = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.33, 0.5, 16), std('#e8dcc0'));
        label.position.y = -0.1;
        g.add(label);
        break;
      }
      case 'neko': {
        const fur = new THREE.MeshStandardMaterial({ map: calicoTexture(), roughness: 1 });
        const body = new THREE.Mesh(new THREE.SphereGeometry(0.95, 20, 14), fur);
        body.scale.set(1.25, 0.7, 0.9);
        g.add(body);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), fur);
        head.position.set(0.95, 0.15, 0);
        head.name = 'head';
        g.add(head);
        for (const z of [-0.22, 0.22]) {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.3, 4), std('#d98a3a'));
          ear.position.set(1.0, 0.6, z);
          g.add(ear);
        }
        const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 1.2), std('#2b2420'));
        tail.position.set(-1.2, 0.1, 0.2);
        tail.rotation.z = 1.2;
        g.add(tail);
        break;
      }
    }
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return g;
  }

  // ───────── 毎フレーム ─────────
  update(v: ChinchiroView, t: number, dt: number): void {
    for (const k of Object.keys(this.bowls) as VesselKind[]) this.bowls[k].visible = k === v.vessel;

    // サイコロ
    while (this.dice.length < v.dice.length) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.dieMaterials);
      m.castShadow = true;
      this.world.add(m);
      this.dice.push(m);
      this.fresh.add(m);
    }
    this.dice.forEach((m, i) => {
      const d = v.dice[i];
      const wasVisible = m.visible;
      m.visible = !!d;
      if (d) this.place(m, d.p, d.q, dt, !wasVisible);
    });

    // 小物
    const seen = new Set<number>();
    for (const p of v.props) {
      seen.add(p.id);
      let o = this.props.get(p.id);
      if (!o) {
        o = this.propMesh(p.kind);
        this.world.add(o);
        this.props.set(p.id, o);
        this.fresh.add(o);
      }
      o.visible = !p.gone;
      this.place(o, p.t.p, p.t.q, dt, false);
      if (p.kind === 'kakigori') {
        const ice = o.getObjectByName('ice');
        if (ice) ice.scale.setScalar(Math.max(0.05, 1 - p.state * 0.24));
      }
      if (p.kind === 'kingyo') {
        o.children.filter((c) => c.name === 'fish').forEach((f, i) => {
          f.position.x = Math.cos(t * (0.9 + i * 0.4) + i * 2) * 0.4;
          f.position.z = Math.sin(t * (0.9 + i * 0.4) + i * 2) * 0.4;
          f.rotation.y = -(t * (0.9 + i * 0.4) + i * 2) - Math.PI / 2;
        });
      }
      if (p.kind === 'neko') {
        // 物理の球の中心から少し下げ、歩いている間はひょこひょこ揺らす
        o.position.y = p.t.p[1] - 0.2 + (p.walking ? Math.abs(Math.sin(t * 12)) * 0.25 : 0);
      }
    }
    for (const [id, o] of this.props) {
      if (!seen.has(id)) {
        this.world.remove(o);
        this.props.delete(id);
      }
    }

    // こぼれたお茶・醤油・溶けたかき氷
    const zk = v.zones.map((z) => `${z.kind}:${z.x.toFixed(1)}:${z.z.toFixed(1)}:${z.r.toFixed(1)}`).join('|');
    if (zk !== this.zoneKey) {
      this.zoneKey = zk;
      for (const m of this.zones) this.tableGroup.remove(m);
      this.zones = v.zones.map((z) => {
        const color = z.kind === 'soy' ? '#2a1206' : z.kind === 'tea' ? '#8f9a3c' : '#bfe3f0';
        const m = new THREE.Mesh(
          new THREE.CircleGeometry(z.r, 28),
          new THREE.MeshStandardMaterial({ color, transparent: true, opacity: z.kind === 'soy' ? 0.85 : 0.55, roughness: 0.05 }),
        );
        m.rotation.x = -Math.PI / 2;
        m.position.set(z.x, 0.02, z.z);
        m.scale.x = 1.2;
        m.receiveShadow = true;
        this.tableGroup.add(m);
        return m;
      });
    }

    // 半返し：卓ごと傾ける（物理は重力を傾けている）
    const tiltTarget = v.tilt ? v.tilt.side * HALF_TILT * Math.min(1, v.tilt.left * 4) : 0;
    this.tiltNow += (tiltTarget - this.tiltNow) * Math.min(1, dt * 10);
    this.world.rotation.x = this.tiltNow;

    // 家族
    const famX = this.familyId && t < this.familyUntil ? 12 : 34;
    this.family.position.x += (famX - this.family.position.x) * Math.min(1, dt * 4);
    this.family.position.z = -8.5 * this.seatSign;
    this.family.rotation.y = this.seatSign === 1 ? -0.6 : Math.PI - 0.6;
    this.familyFig?.update(dt);

    // ちゃぶ台返し
    if (this.flip) {
      const k = Math.min(1, (t - this.flip.start) / 0.35);
      const ease = 1 - (1 - k) * (1 - k);
      this.tablePivot.position.z = -this.flip.side * TABLE_R;
      this.tableGroup.position.z = this.flip.side * TABLE_R;
      this.tablePivot.rotation.x = -this.flip.side * ease * 1.95;
      this.tablePivot.position.y = ease * 1.5;
    }

    // 電球の揺れ
    const bs = this.bulbSwing;
    bs.vel += -9 * Math.sin(bs.angle) * dt - bs.vel * 0.3 * dt;
    bs.angle += bs.vel * dt;
    this.bulb.rotation.x = bs.angle;
    this.bulb.rotation.z = Math.sin(t * 0.7) * 0.02;
    this.bulbLight.intensity = 420 * (0.97 + Math.sin(t * 31) * 0.015 + Math.sin(t * 7) * 0.015);

    // おかん
    const okanTarget = t < this.okanUntil ? -9 : -34;
    this.okan.position.x += (okanTarget - this.okan.position.x) * Math.min(1, dt * 6);
    this.okan.position.z = -9 * this.seatSign;
    this.okanFig.update(dt);
    this.oppFig.lookAt(this.dice[0] ? this.dice[0].getWorldPosition(new THREE.Vector3()) : null);
    this.oppFig.update(dt);

    // カメラ
    const cam = this.baseCam.clone();
    cam.z *= this.seatSign;
    if (t < this.shakeUntil) {
      cam.x += (Math.random() - 0.5) * this.shakeAmp;
      cam.y += (Math.random() - 0.5) * this.shakeAmp;
    }
    this.camera.position.copy(cam);
    this.camera.lookAt(0, 1.2, -2.6 * this.seatSign);
    this.renderer.render(this.scene, this.camera);
  }

  private tv = new THREE.Vector3();
  private tq = new THREE.Quaternion();
  private place(o: THREE.Object3D, p: [number, number, number], q: [number, number, number, number], dt: number, snap: boolean): void {
    this.tv.set(...p);
    this.tq.set(...q);
    if (!this.smooth || snap || this.fresh.has(o) || o.position.distanceTo(this.tv) > 4) {
      this.fresh.delete(o);
      o.position.copy(this.tv);
      o.quaternion.copy(this.tq);
      return;
    }
    const a = 1 - Math.exp(-dt * 24);
    o.position.lerp(this.tv, a);
    o.quaternion.slerp(this.tq, a);
  }

  flipTable(t: number, returnerSide: 1 | -1): void {
    this.flip = { start: t, side: returnerSide };
    this.shake(t, 0.5, 1.4);
    this.bulbSwing.vel += 3;
  }

  resetTable(): void {
    this.flip = null;
    this.tablePivot.position.set(0, 0, 0);
    this.tablePivot.rotation.set(0, 0, 0);
    this.tableGroup.position.set(0, 0, 0);
  }

  shake(t: number, seconds: number, amp: number): void {
    this.shakeUntil = t + seconds;
    this.shakeAmp = amp;
    this.bulbSwing.vel += amp * 0.6;
  }

  showOkan(t: number): void {
    this.okanUntil = t + 2.4;
  }

  /** 家族が卓の横に座る（局のあいだ）。null で帰っていく */
  showFamily(id: string | null, t: number, seconds = 9999, mood: Mood = 'calm'): void {
    if (id) {
      if (this.familyFig?.id !== id) {
        if (this.familyFig) this.family.remove(this.familyFig.group);
        this.familyFig = new Figure3D(id as FigureId);
        this.family.add(this.familyFig.group);
      }
      this.familyFig.setMood(mood === 'calm' ? 'happy' : mood, 3);
    }
    this.familyId = id;
    this.familyUntil = id ? t + seconds : 0;
  }

  get familyHead(): { x: number; y: number; z: number } {
    const p = this.familyFig ? this.familyFig.headTop() : new THREE.Vector3(this.family.position.x, 10, this.family.position.z);
    return { x: p.x, y: p.y, z: p.z };
  }

  /** 画面上の位置（吹き出し用） */
  project(x: number, y: number, z: number): { x: number; y: number } {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (p.x + 1) / 2, y: (1 - p.y) / 2 };
  }

  get oppHead(): { x: number; y: number; z: number } {
    const p = this.oppFig.headTop();
    return { x: p.x, y: p.y, z: p.z };
  }
}
