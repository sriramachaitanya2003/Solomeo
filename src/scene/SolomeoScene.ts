import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ARCHIVE_LOOKS, type LookItem } from '../data/solomeoData';
import {
  createCashmereWeaveBump,
  createContactShadowDecal,
  createFallbackArtworkTexture,
  createFallbackRotundaMural,
  createHerringboneWalnutTextures,
  createLightConeTexture,
  createNeroMarquinaOverlayTexture,
  createVenetianWallTextures,
} from './textures';

export interface SceneCallbacks {
  onProgress: (loaded: number, total: number) => void;
  onHoverLook: (look: LookItem | null, clientX: number, clientY: number) => void;
  onSelectLook: (look: LookItem) => void;
  onScrollUpdate: (smoothProgress: number, isSalon: boolean) => void;
}

const HALL_HALF_W = 6.2;
const HALL_H = 7.6;
const RUNWAY_HALF_W = 2.15;
const SALON_ARCH_Z = -48.0;
const SALON_CENTER_Z = -60.5;
const SALON_R = 11.8;
const SALON_H = 8.4;

/** Custom GLSL Color Grading & Cinematic Finish ShaderPass (split-tone warm gold / cool obsidian + vignette + grain) */
const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    varying vec2 vUv;

    float rand(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      // Subtle radial optical micro-aberration at extreme corners
      vec2 center = vUv - 0.5;
      float r2 = dot(center, center);
      vec2 offset = center * r2 * 0.0045;
      vec3 col = vec3(
        texture2D(tDiffuse, vUv + offset).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv - offset).b
      );

      // Tone-safe gentle contrast curve (strictly clamped to [0,1] so HDR values never invert to cyan/blue!)
      vec3 cSafe = clamp(col, 0.0, 1.0);
      col = mix(cSafe, cSafe * cSafe * (3.0 - 2.0 * cSafe), 0.16);

      // Subtle warm editorial split-tone grading (rich espresso shadows, soft champagne highlights)
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(1.0, 0.985, 0.96);
      vec3 highlightTint = vec3(1.04, 1.0, 0.93);
      col *= mix(shadowTint, highlightTint, smoothstep(0.08, 0.76, lum));

      // Delicate filmic vignette
      float vig = smoothstep(0.96, 0.28, length(center * vec2(1.12, 0.95)));
      col *= mix(0.72, 1.0, vig);

      // Subtle animated 35mm grain
      float grain = (rand(vUv * 512.0 + fract(uTime)) - 0.5) * 0.016;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class SolomeoScene {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private gradePass: ShaderPass;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private loader = new GLTFLoader();
  private textureLoader = new THREE.TextureLoader();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-10, -10);

  private targetScroll = 0;
  private smoothScroll = 0;
  private arrivalOffset = 0;
  private mouseNdc = new THREE.Vector2(0, 0);
  private smoothMouse = new THREE.Vector2(0, 0);

  private flowParticleMat!: THREE.ShaderMaterial;
  private godRayMats: THREE.ShaderMaterial[] = [];
  private foliageGroups: THREE.InstancedMesh[] = [];
  private clickableMeshes: THREE.Mesh[] = [];
  private moniliParts: { obj: THREE.Object3D; speedY: number; speedX: number; speedZ: number }[] = [];
  private hoveredLookId: string | null = null;
  private focusedLook: LookItem | null = null;
  private curCamPos = new THREE.Vector3(0, 2.25, 2.4);
  private curCamLook = new THREE.Vector3(0, 2.35, -18);
  private frameAnchors = new Map<string, { pos: THREE.Vector3; look: THREE.Vector3 }>();
  private rafId = 0;
  private clock = new THREE.Clock();
  private interactive = false;
  private disposed = false;

  private knitBump: THREE.CanvasTexture;
  private contactShadowTex: THREE.CanvasTexture;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#07080b');
    this.scene.fog = new THREE.FogExp2('#07080c', 0.022);

    this.camera = new THREE.PerspectiveCamera(46, container.clientWidth / Math.max(1, container.clientHeight), 0.1, 160);
    this.camera.position.set(0, 2.26, 2.6);
    this.camera.lookAt(0, 2.35, -18);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // Subtle PBR environment reflections for brass, marble, walnut & glass
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.34;
    pmrem.dispose();

    // Post-processing pipeline: Render -> Selective Bloom -> ACES Output (clamps HDR cleanly to [0,1]) -> Color Grading
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(container.clientWidth, container.clientHeight), 0.22, 0.48, 0.88));
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(CinematicGradeShader);
    this.composer.addPass(this.gradePass);

    this.knitBump = createCashmereWeaveBump();
    this.contactShadowTex = createContactShadowDecal();

    this.setupLighting();
    this.buildDarkArchitecture();
    this.buildPlanarReflectorRunway();
    this.buildCircularSalon();
    this.buildFractalOliveTrees();
    this.buildVolumetricGodRays();
    this.buildFlowParticleSystem();
    void this.loadAssets();

    this.bindEvents();
    this.animate();
  }

  private setupLighting(): void {
    // Moody museum hemisphere fill
    this.scene.add(new THREE.HemisphereLight('#5c6778', '#14100d', 0.34));

    // Soft shadow-casting overhead gallery directional key light
    const dir = new THREE.DirectionalLight('#ffdfb0', 0.85);
    dir.position.set(8, 16, 4);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 75;
    dir.shadow.camera.left = -16;
    dir.shadow.camera.right = 16;
    dir.shadow.camera.top = 34;
    dir.shadow.camera.bottom = -34;
    dir.shadow.bias = -0.0005;
    this.scene.add(dir);

    // Warm golden beacon drawing the eye down to the Circular Salon archway
    const portalGlow = new THREE.PointLight('#ffdfaa', 30, 36, 1.45);
    portalGlow.position.set(0, 3.6, SALON_ARCH_Z + 1.8);
    this.scene.add(portalGlow);

    // Bright skylight key inside Circular Salon
    const salonKey = new THREE.PointLight('#ffe4b4', 58, 36, 1.35);
    salonKey.position.set(0, SALON_H - 0.8, SALON_CENTER_Z);
    this.scene.add(salonKey);
  }

  /** Helper: project a soft baked ambient-occlusion contact shadow decal underneath any floor prop */
  private addContactShadow(x: number, z: number, width: number, depth: number, y = 0.128): void {
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(x, y, z);
    this.scene.add(decal);
  }

  private buildDarkArchitecture(): void {
    const wallTex = createVenetianWallTextures();
    const walnut = createHerringboneWalnutTextures();

    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex.map,
      normalMap: wallTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      displacementMap: wallTex.displacementMap,
      displacementScale: 0.04,
      roughnessMap: wallTex.roughnessMap,
      aoMap: wallTex.aoMap,
      aoMapIntensity: 0.85,
      color: '#1b1d23',
      roughness: 0.82,
      metalness: 0.06,
    });

    const walkMat = new THREE.MeshStandardMaterial({
      map: walnut.map,
      normalMap: walnut.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: walnut.roughnessMap,
      aoMap: walnut.aoMap,
      aoMapIntensity: 0.9,
      color: '#a98966',
      roughness: 0.44,
      metalness: 0.06,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d4b06b',
      roughness: 0.2,
      metalness: 0.94,
    });

    const bronzeTrimMat = new THREE.MeshStandardMaterial({
      color: '#191411',
      roughness: 0.42,
      metalness: 0.65,
    });

    const corridorLen = Math.abs(SALON_ARCH_Z) + 8;
    const centerZ = SALON_ARCH_Z / 2 + 1.5;

    // Subdivided side walls so displacementMap produces genuine micro-relief under raking brass lamps!
    const wallGeo = new THREE.PlaneGeometry(corridorLen, HALL_H, 48, 16);
    wallGeo.setAttribute('uv1', wallGeo.attributes.uv);

    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      wall.position.set(side * HALL_HALF_W, HALL_H / 2, centerZ);
      wall.receiveShadow = true;
      this.scene.add(wall);
    }

    // Smoked-walnut walkways with per-tile color variation & AO
    const walkW = HALL_HALF_W - RUNWAY_HALF_W;
    const walkGeo = new THREE.PlaneGeometry(walkW, corridorLen);
    walkGeo.setAttribute('uv1', walkGeo.attributes.uv);

    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(walkGeo, walkMat);
      walk.rotation.x = -Math.PI / 2;
      walk.position.set(side * (RUNWAY_HALF_W + walkW / 2), 0.12, centerZ);
      walk.receiveShadow = true;
      this.scene.add(walk);

      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, corridorLen), bronzeTrimMat);
      curb.position.set(side * (RUNWAY_HALF_W + 0.06), 0.06, centerZ);
      this.scene.add(curb);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.032, corridorLen), brassMat);
      strip.position.set(side * (RUNWAY_HALF_W + 0.02), 0.142, centerZ);
      this.scene.add(strip);

      // Baseboard & recessed upper cornice
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.3, corridorLen), bronzeTrimMat);
      base.position.set(side * (HALL_HALF_W - 0.08), 0.27, centerZ);
      this.scene.add(base);
    }

    // Procedural architectural world dressing: rhythmic bronze wall pilasters + subtle warm floor uplight discs
    const pilGeo = new THREE.BoxGeometry(0.22, HALL_H, 0.38);
    const upGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.02, 20);
    const upEmissive = new THREE.MeshBasicMaterial({ color: '#ffd996' });

    for (let z = -0.5; z >= -42.5; z -= 10.5) {
      for (const side of [-1, 1]) {
        const pil = new THREE.Mesh(pilGeo, bronzeTrimMat);
        pil.position.set(side * (HALL_HALF_W - 0.1), HALL_H / 2, z);
        this.scene.add(pil);

        const brassInlay = new THREE.Mesh(new THREE.BoxGeometry(0.03, HALL_H - 0.6, 0.03), brassMat);
        brassInlay.position.set(side * (HALL_HALF_W - 0.22), HALL_H / 2, z);
        this.scene.add(brassInlay);

        // Emissive floor uplight disc grazing each pilaster
        const uplight = new THREE.Mesh(upGeo, upEmissive);
        uplight.position.set(side * (HALL_HALF_W - 0.48), 0.13, z);
        this.scene.add(uplight);
      }
      // Overhead dark architectural coffer rib
      const beam = new THREE.Mesh(new THREE.BoxGeometry(HALL_HALF_W * 2, 0.28, 0.34), bronzeTrimMat);
      beam.position.set(0, HALL_H - 0.14, z);
      this.scene.add(beam);
    }

    // Dark obsidian ceiling fading cleanly into exponential fog
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(HALL_HALF_W * 2, corridorLen),
      new THREE.MeshBasicMaterial({ color: '#040507' })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, HALL_H, centerZ);
    this.scene.add(ceiling);

    // End partition wall framing the glowing Circular Salon archway
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(3.6, HALL_H + 1.0, 0.9), wallMat);
      wing.position.set(side * 4.88, (HALL_H + 1.0) / 2, SALON_ARCH_Z);
      this.scene.add(wing);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(HALL_HALF_W * 2, 2.4, 0.95), wallMat);
    header.position.set(0, 7.6, SALON_ARCH_Z);
    this.scene.add(header);

    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(HALL_HALF_W * 2, HALL_H), wallMat);
    backWall.position.set(0, HALL_H / 2, 6.0);
    this.scene.add(backWall);

    // Curved travertine threshold step directly beneath the archway portal
    const step = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.08, 1.4),
      new THREE.MeshStandardMaterial({ color: '#b7a892', roughness: 0.55, metalness: 0.08 })
    );
    step.position.set(0, 0.04, SALON_ARCH_Z + 0.1);
    this.scene.add(step);
  }

  /** REAL-TIME PLANAR REFLECTION using Three.js Reflector underneath semi-transparent veined Nero Marquina marble! */
  private buildPlanarReflectorRunway(): void {
    const len = Math.abs(SALON_ARCH_Z) + 8;
    const width = RUNWAY_HALF_W * 2;
    const centerZ = SALON_ARCH_Z / 2 + 1.5;

    const reflector = new Reflector(new THREE.PlaneGeometry(width, len), {
      clipBias: 0.004,
      textureWidth: 1024,
      textureHeight: 1024,
      color: 0x625a50,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(0, 0.0, centerZ);
    this.scene.add(reflector);

    // Veined obsidian marble semi-transparent film resting 6mm above mirror for authentic dark polished stone reflection
    const overlayTex = createNeroMarquinaOverlayTexture();
    const overlay = new THREE.Mesh(
      new THREE.PlaneGeometry(width, len),
      new THREE.MeshStandardMaterial({
        map: overlayTex,
        transparent: true,
        opacity: 0.92,
        roughness: 0.16,
        metalness: 0.28,
        depthWrite: false,
      })
    );
    overlay.rotation.x = -Math.PI / 2;
    overlay.position.set(0, 0.008, centerZ);
    overlay.receiveShadow = true;
    this.scene.add(overlay);
  }

  private buildCircularSalon(): void {
    // Real-time circular mirror stone floor inside the Private Salon too!
    const salonMirror = new Reflector(new THREE.CircleGeometry(SALON_R - 0.1, 64), {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x4c443a,
    });
    salonMirror.rotation.x = -Math.PI / 2;
    salonMirror.position.set(0, 0.0, SALON_CENTER_Z);
    this.scene.add(salonMirror);

    const salonOverlay = new THREE.Mesh(
      new THREE.CircleGeometry(SALON_R + 0.2, 64),
      new THREE.MeshStandardMaterial({
        color: '#141210',
        transparent: true,
        opacity: 0.62,
        roughness: 0.18,
        metalness: 0.4,
        depthWrite: false,
      })
    );
    salonOverlay.rotation.x = -Math.PI / 2;
    salonOverlay.position.set(0, 0.012, SALON_CENTER_Z);
    this.scene.add(salonOverlay);

    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4b06b', metalness: 0.94, roughness: 0.18 });
    for (const r of [3.2, 6.2, 9.6]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.05, r + 0.05, 72), brassMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.025, SALON_CENTER_Z);
      this.scene.add(ring);
    }

    // Atmospheric Scattering Twilight Sky Dome behind the panoramic terrace window!
    const skyGeo = new THREE.SphereGeometry(SALON_R + 18, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.1, 0.12, -1.0).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uSunDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 zenith = vec3(0.05, 0.06, 0.10);
          vec3 horizon = vec3(0.76, 0.54, 0.31);
          vec3 sky = mix(horizon, zenith, pow(h, 0.45));
          // Mie forward atmospheric sun glow near horizon
          float mie = pow(max(0.0, dot(vDir, uSunDir)), 10.0);
          sky += vec3(1.0, 0.78, 0.45) * mie * 0.65;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.position.set(0, 0, SALON_CENTER_Z);
    this.scene.add(skyDome);

    // Panoramic Umbrian hills fresco band wrapped gracefully around the glass colonnade
    const fallbackMural = createFallbackRotundaMural();
    const muralMat = new THREE.MeshBasicMaterial({ map: fallbackMural, side: THREE.BackSide });
    this.textureLoader.load('/assets/rotunda_mural.jpg', (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      muralMat.map = tex;
      muralMat.needsUpdate = true;
    });
    const vista = new THREE.Mesh(new THREE.CylinderGeometry(SALON_R, SALON_R, SALON_H, 72, 1, true), muralMat);
    vista.position.set(0, SALON_H / 2, SALON_CENTER_Z);
    vista.rotation.y = Math.PI;
    this.scene.add(vista);

    const mulMat = new THREE.MeshStandardMaterial({ color: '#1b1612', metalness: 0.72, roughness: 0.35 });
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      if (Math.cos(ang) > 0.85) continue;
      const mul = new THREE.Mesh(new THREE.BoxGeometry(0.14, SALON_H, 0.14), mulMat);
      mul.position.set(Math.sin(ang) * (SALON_R - 0.16), SALON_H / 2, SALON_CENTER_Z + Math.cos(ang) * (SALON_R - 0.16));
      mul.lookAt(0, SALON_H / 2, SALON_CENTER_Z);
      this.scene.add(mul);
    }

    const dome = new THREE.Mesh(
      new THREE.CircleGeometry(SALON_R + 0.5, 64),
      new THREE.MeshBasicMaterial({ color: '#0d0b09', side: THREE.DoubleSide })
    );
    dome.rotation.x = Math.PI / 2;
    dome.position.set(0, SALON_H, SALON_CENTER_Z);
    this.scene.add(dome);

    const oculus = new THREE.Mesh(
      new THREE.TorusGeometry(4.0, 0.09, 16, 64),
      new THREE.MeshBasicMaterial({ color: '#ffebd0' })
    );
    oculus.rotation.x = Math.PI / 2;
    oculus.position.set(0, SALON_H - 0.14, SALON_CENTER_Z);
    this.scene.add(oculus);
  }

  /** Sculptural 4-level FRACTAL Mediterranean olive trees clothed in real photographic alpha-masked foliage PNGs */
  private buildFractalOliveTrees(): void {
    const barkMat = new THREE.MeshStandardMaterial({
      color: '#463829',
      roughness: 0.94,
      metalness: 0.02,
    });

    const loadAlphaLeafMat = (url: string, tint: string) => {
      const tex = this.textureLoader.load(url);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return new THREE.MeshStandardMaterial({
        map: tex,
        alphaTest: 0.34,
        side: THREE.DoubleSide,
        roughness: 0.82,
        metalness: 0.02,
        color: new THREE.Color(tint),
        emissive: new THREE.Color('#232018'),
        emissiveIntensity: 0.16,
      });
    };

    const leafMatA = loadAlphaLeafMat('/assets/olive_alpha_1.png', '#cfd3b4');
    const leafMatB = loadAlphaLeafMat('/assets/olive_alpha_2.png', '#b8be9c');

    const treeCoords: [number, number, number][] = [
      [-5.6, SALON_CENTER_Z - 4.4, 0.96],
      [5.6, SALON_CENTER_Z - 4.4, 1.04],
      [-7.8, SALON_CENTER_Z + 1.4, 0.84],
      [7.8, SALON_CENTER_Z + 1.4, 0.88],
    ];

    const dummy = new THREE.Object3D();

    treeCoords.forEach(([x, z, sc], idx) => {
      const tree = new THREE.Group();
      tree.position.set(x, 0.02, z);
      tree.scale.setScalar(sc);

      // Honed travertine planter drum + dark soil bed + warm bronze rim
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.88, 0.72, 0.82, 28),
        new THREE.MeshStandardMaterial({ color: '#8f8270', roughness: 0.68, metalness: 0.06 })
      );
      pot.position.set(0, 0.41, 0);
      pot.castShadow = true;
      pot.receiveShadow = true;
      tree.add(pot);

      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.88, 0.032, 12, 32),
        new THREE.MeshStandardMaterial({ color: '#c8a668', roughness: 0.28, metalness: 0.88 })
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, 0.82, 0);
      tree.add(rim);

      const soil = new THREE.Mesh(
        new THREE.CircleGeometry(0.84, 24),
        new THREE.MeshStandardMaterial({ color: '#1d1711', roughness: 0.96 })
      );
      soil.rotation.x = -Math.PI / 2;
      soil.position.set(0, 0.81, 0);
      tree.add(soil);

      // Soft warm uplight kissing the fractal bark & translucent alpha leaves from inside the planter!
      const uplight = new THREE.PointLight('#ffdca0', 9.5, 9.5, 1.6);
      uplight.position.set(0, 1.15, 0);
      tree.add(uplight);

      const localLeavesA: THREE.Matrix4[] = [];
      const localLeavesB: THREE.Matrix4[] = [];

      const growBranch = (
        origin: THREE.Vector3,
        dir: THREE.Vector3,
        len: number,
        radius: number,
        depth: number,
        seed: number
      ) => {
        const normDir = dir.clone().normalize();
        const end = origin.clone().addScaledVector(normDir, len);

        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(radius * 0.64, radius, len, depth >= 3 ? 8 : 6),
          barkMat
        );
        seg.position.copy(origin).add(end).multiplyScalar(0.5);
        seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normDir);
        seg.castShadow = depth >= 2;
        tree.add(seg);

        // Add subtle organic joint collar on primary/secondary forks
        if (depth >= 2) {
          const joint = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.72, 6, 5), barkMat);
          joint.position.copy(end);
          tree.add(joint);
        }

        // Clothe secondary twigs and terminal tips in crossed real photo alpha-masked olive sprigs!
        if (depth <= 1) {
          const sprigCount = depth === 0 ? 5 : 2;
          for (let k = 0; k < sprigCount; k++) {
            const ang = seed * 7.1 + k * ((Math.PI * 2) / sprigCount);
            const dist = depth === 0 ? 0.12 + (k % 3) * 0.09 : 0.14;
            dummy.position.set(
              end.x + Math.cos(ang) * dist,
              end.y + (Math.sin(seed + k * 2.1) * 0.14 + 0.16),
              end.z + Math.sin(ang) * dist
            );
            dummy.rotation.set(
              (Math.sin(ang * 1.3) - 0.5) * 0.55,
              ang + (k % 2) * Math.PI * 0.5,
              (Math.cos(ang) - 0.5) * 0.45
            );
            const leafScale = (depth === 0 ? 0.92 : 0.74) + ((k * 31) % 10) * 0.04;
            dummy.scale.set(leafScale, leafScale * 1.28, leafScale);
            dummy.updateMatrix();
            if ((k + depth) % 2 === 0) {
              localLeavesA.push(dummy.matrix.clone());
            } else {
              localLeavesB.push(dummy.matrix.clone());
            }
          }
        }

        if (depth <= 0) return;

        // Golden-angle asymmetric fractal branching (4 recursive levels!)
        const kids = depth === 4 ? 3 : depth === 3 ? 2 : 2;
        for (let i = 0; i < kids; i++) {
          const s = seed * 2.71 + i * 2.399 + depth * 1.13;
          const spread = depth >= 3 ? 0.56 + (Math.sin(s) * 0.5 + 0.5) * 0.24 : 0.44 + (Math.cos(s) * 0.5 + 0.5) * 0.34;
          const yaw = s * 1.7 + (i * Math.PI * 2) / kids;
          const bendUp = depth >= 3 ? 0.68 : 0.36;
          const nextDir = normDir
            .clone()
            .multiplyScalar(0.58)
            .add(new THREE.Vector3(Math.cos(yaw) * spread, bendUp, Math.sin(yaw) * spread))
            .normalize();
          growBranch(end, nextDir, len * (0.72 + (Math.sin(s) * 0.06)), radius * 0.66, depth - 1, s);
        }
      };

      // Trunk starts with slight sculptural lean like a real centuries-old Umbrian olive tree
      const lean = new THREE.Vector3((idx % 2 === 0 ? 1 : -1) * 0.08, 1, Math.sin(idx * 2.1) * 0.06);
      growBranch(new THREE.Vector3(0, 0.78, 0), lean, 1.32, 0.16, 4, idx * 3.7 + 1.1);

      const cardGeo = new THREE.PlaneGeometry(0.95, 1.25);
      // Slight gentle concave bow so each alpha-masked photo leaf sprig reads 3D from every camera angle!
      const posAttr = cardGeo.attributes.position;
      for (let vi = 0; vi < posAttr.count; vi++) {
        const px = posAttr.getX(vi);
        posAttr.setZ(vi, -Math.pow(px, 2) * 0.18);
      }
      cardGeo.computeVertexNormals();

      const canopyPivot = new THREE.Group();
      if (localLeavesA.length > 0) {
        const instA = new THREE.InstancedMesh(cardGeo, leafMatA, localLeavesA.length);
        localLeavesA.forEach((m, i) => instA.setMatrixAt(i, m));
        instA.instanceMatrix.needsUpdate = true;
        instA.castShadow = true;
        canopyPivot.add(instA);
        this.foliageGroups.push(instA);
      }
      if (localLeavesB.length > 0) {
        const instB = new THREE.InstancedMesh(cardGeo, leafMatB, localLeavesB.length);
        localLeavesB.forEach((m, i) => instB.setMatrixAt(i, m));
        instB.instanceMatrix.needsUpdate = true;
        instB.castShadow = true;
        canopyPivot.add(instB);
        this.foliageGroups.push(instB);
      }
      tree.add(canopyPivot);

      this.scene.add(tree);
      this.addContactShadow(x, z, 2.5 * sc, 2.5 * sc, 0.024);
    });
  }

  /** Custom GLSL Volumetric God Rays pouring through the Circular Salon skylight oculus & corridor */
  private buildVolumetricGodRays(): void {
    const createRayMat = (opacity: number) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: opacity },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          uniform float uTime;
          uniform float uOpacity;

          void main() {
            float fresnel = pow(abs(dot(vNormal, vViewDir)), 1.6);
            float verticalFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.08, vUv.y);
            float haze = 0.72 + 0.28 * sin(vUv.y * 8.0 - uTime * 0.45 + vUv.x * 12.0);
            float alpha = fresnel * verticalFade * haze * uOpacity;
            gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * alpha, alpha);
          }
        `,
      });

    // Grand central volumetric skylight shaft inside Circular Salon over the rotating Monili sculpture
    const salonMat = createRayMat(0.14);
    const salonShaft = new THREE.Mesh(new THREE.CylinderGeometry(3.9, 2.3, SALON_H, 32, 1, true), salonMat);
    salonShaft.position.set(0, SALON_H / 2, SALON_CENTER_Z);
    this.scene.add(salonShaft);
    this.godRayMats.push(salonMat);

    // Subtle angled ceiling god-ray shafts punctuating the dark corridor bays
    for (const z of [-10.5, -24.5, -38.0]) {
      const m = createRayMat(0.065);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(2.6, HALL_H + 1.2, 24, 1, true), m);
      beam.position.set(0, HALL_H / 2, z);
      beam.rotation.z = 0.14;
      this.scene.add(beam);
      this.godRayMats.push(m);
    }
  }

  /** Custom GLSL Flow-Field Dust Particle System drifting organically along curl-like vectors */
  private buildFlowParticleSystem(): void {
    const count = 480;
    const pos = new Float32Array(count * 3);
    const seeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      if (i > 340) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 1.6 + Math.random() * 8.4;
        pos[i * 3] = Math.cos(ang) * rad;
        pos[i * 3 + 1] = 0.6 + Math.random() * 6.8;
        pos[i * 3 + 2] = SALON_CENTER_Z + Math.sin(ang) * rad;
      } else {
        pos[i * 3] = (Math.random() - 0.5) * 10.6;
        pos[i * 3 + 1] = 0.4 + Math.random() * 6.6;
        pos[i * 3 + 2] = 3 - Math.random() * 50;
      }
      seeds[i] = Math.random() * 100.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    this.flowParticleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          // Smooth animated flow-map drift vector
          float t = uTime * 0.25 + aSeed;
          p.x += sin(t * 0.9 + p.y * 0.5) * 0.35;
          p.y += cos(t * 0.7 + p.x * 0.4) * 0.28;
          p.z += sin(t * 0.6 + p.y * 0.35) * 0.25;

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((16.0 / -mv.z) * (0.8 + 0.4 * sin(aSeed)), 1.5, 9.0);
          vAlpha = 0.28 + 0.45 * (0.5 + 0.5 * sin(uTime * 1.4 + aSeed * 2.7));
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float glow = exp(-d * d * 4.5);
          gl_FragColor = vec4(vec3(1.0, 0.89, 0.68), glow * vAlpha);
        }
      `,
    });

    this.scene.add(new THREE.Points(geo, this.flowParticleMat));
  }

  private createCashmereMaterial(hex: string): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: this.knitBump,
      bumpScale: 0.015,
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.82,
      sheenRoughness: 0.48,
      sheenColor: new THREE.Color('#fff5e4'),
    });
  }

  private createTintedGarment(base: THREE.Group, hex: string): THREE.Group {
    const g = base.clone(true);
    const fabricMat = this.createCashmereMaterial(hex);
    g.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        const nm = ((node.material as THREE.MeshStandardMaterial)?.name || '').toLowerCase();
        if (nm.includes('cashmere')) node.material = fabricMat;
        node.castShadow = true;
      }
    });
    return g;
  }

  private async loadAssets(): Promise<void> {
    const bayLooks = ARCHIVE_LOOKS.filter((l) => l.bayZ !== undefined && l.side);
    const total = 10 + bayLooks.length;
    let done = 0;
    const bump = () => {
      done++;
      this.callbacks.onProgress(done, total);
    };

    const loadGltf = (url: string) =>
      new Promise<THREE.Group>((resolve, reject) => {
        this.loader.load(url, (gltf) => resolve(gltf.scene), undefined, reject);
      });

    try {
      const [
        archGltf,
        frameGltf,
        lampGltf,
        rackGltf,
        garmentGltf,
        tableGltf,
        stackGltf,
        bustGltf,
        spoolGltf,
        moniliGltf,
      ] = await Promise.all([
        loadGltf('/models/solomeo_arch.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/picture_frame.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/picture_lamp.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/boutique_rack.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/hanging_garment.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/display_table.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/folded_stack.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/tailor_plinth.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/yarn_spool.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/monili_sculpture.glb').then((g) => { bump(); return g; }),
      ]);

      // Monumental travertine archway framing the Circular Salon & fractal olive trees
      const arch = archGltf.clone(true);
      arch.position.set(0, 0, SALON_ARCH_Z);
      arch.scale.set(1.26, 1.0, 1.15);
      this.scene.add(arch);

      const coneTex = createLightConeTexture();
      const artGeo = new THREE.PlaneGeometry(1.98, 2.48);

      bayLooks.forEach((look, idx) => {
        const side = look.side === 'left' ? -1 : 1;
        const bz = look.bayZ!;
        const tints = look.garmentTints || ['#dfd5c5', '#b99773', '#6a5d52', '#f0ebe1'];

        // A. Framed model campaign portrait + Sculta brass picture lamp + emissive glow + volumetric light cone
        const frameGroup = new THREE.Group();
        frameGroup.position.set(side * (HALL_HALF_W - 0.16), 3.25, bz);
        frameGroup.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        frameGroup.scale.setScalar(1.16);

        const frame = frameGltf.clone(true);
        frame.rotation.y = Math.PI;
        frameGroup.add(frame);

        const fallback = createFallbackArtworkTexture(look.title, look.year, look.palette, idx);
        const artMat = new THREE.MeshStandardMaterial({
          map: fallback,
          emissive: '#1e1812',
          emissiveMap: fallback,
          emissiveIntensity: 0.22,
          roughness: 0.78,
          metalness: 0.0,
        });

        this.textureLoader.load(
          look.image,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 4;
            artMat.map = tex;
            artMat.emissiveMap = tex;
            artMat.emissiveIntensity = 0.2;
            artMat.needsUpdate = true;
            bump();
          },
          undefined,
          () => bump()
        );

        const artMesh = new THREE.Mesh(artGeo, artMat);
        artMesh.position.set(0, 0, 0.046);
        artMesh.userData.look = look;
        frameGroup.add(artMesh);
        this.clickableMeshes.push(artMesh);

        const lamp = lampGltf.clone(true);
        lamp.position.set(0, 1.56, 0.02);
        lamp.rotation.y = Math.PI;
        lamp.scale.setScalar(1.08);
        // Make picture lamp diffuser genuinely emissive so selective bloom kisses the brass!
        lamp.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            const m = node.material as THREE.MeshStandardMaterial;
            if ((m?.name || '').toLowerCase().includes('glow')) {
              node.material = new THREE.MeshBasicMaterial({ color: '#ffecd0' });
            }
          }
        });
        frameGroup.add(lamp);

        const cone = new THREE.Mesh(
          new THREE.PlaneGeometry(2.3, 3.0),
          new THREE.MeshBasicMaterial({
            map: coneTex,
            transparent: true,
            opacity: 0.78,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        cone.position.set(0, 0.14, 0.24);
        frameGroup.add(cone);

        const pool = new THREE.PointLight('#ffdda2', 11.5, 11.0, 1.6);
        pool.position.set(0, 1.45, 1.65);
        frameGroup.add(pool);
        this.scene.add(frameGroup);

        // Register ideal museum close-up camera anchor directly facing this 3D frame on the wall
        const wallX = side * (HALL_HALF_W - 0.16);
        this.frameAnchors.set(look.id, {
          pos: new THREE.Vector3(side * 1.15, 3.28, bz),
          look: new THREE.Vector3(wallX, 3.28, bz),
        });

        // B. Spotlighted Brushed-Brass Garment Rack + 4 cashmere coats + baked AO contact shadow decal
        const rackX = side * 4.15;
        const rackZ = bz - 1.1;
        const rackGroup = new THREE.Group();
        rackGroup.position.set(rackX, 0.12, rackZ);
        rackGroup.rotation.y = side === -1 ? Math.PI * 0.36 : -Math.PI * 0.36;
        const rack = rackGltf.clone(true);
        rack.scale.setScalar(0.96);
        rack.traverse((n) => {
          if (n instanceof THREE.Mesh) n.castShadow = true;
        });
        rackGroup.add(rack);
        [-0.56, -0.19, 0.19, 0.56].forEach((gx, gi) => {
          const g = this.createTintedGarment(garmentGltf, tints[gi % tints.length]);
          g.position.set(gx, 1.65, 0);
          g.rotation.y = (gi % 2 === 0 ? 0.14 : -0.1) * side;
          g.scale.setScalar(0.96);
          rackGroup.add(g);
        });
        this.scene.add(rackGroup);
        this.addContactShadow(rackX, rackZ, 2.35, 1.35);

        // C. Walnut & Travertine Display Table + folded cashmere stack + bobbin + AO contact decal
        const tableX = side * 4.25;
        const tableZ = bz + 1.95;
        const tableGroup = new THREE.Group();
        tableGroup.position.set(tableX, 0.12, tableZ);
        tableGroup.rotation.y = side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
        const table = tableGltf.clone(true);
        table.scale.setScalar(0.84);
        table.traverse((n) => {
          if (n instanceof THREE.Mesh) n.castShadow = true;
        });
        tableGroup.add(table);

        const stack = stackGltf.clone(true);
        stack.position.set(-0.32, 0.73, 0.02);
        stack.scale.setScalar(0.95);
        tableGroup.add(stack);

        const spool = spoolGltf.clone(true);
        spool.position.set(0.45, 0.73, 0);
        spool.scale.setScalar(0.55);
        tableGroup.add(spool);
        this.scene.add(tableGroup);
        this.addContactShadow(tableX, tableZ, 1.4, 2.4);

        // D. Couture Tailor's Bust + AO contact shadow decal
        if (idx % 2 === 0) {
          const bx = side * 2.95;
          const bzv = bz - 2.65;
          const bust = bustGltf.clone(true);
          bust.position.set(bx, 0.12, bzv);
          bust.rotation.y = side === -1 ? Math.PI * 0.28 : -Math.PI * 0.28;
          bust.scale.setScalar(0.98);
          bust.traverse((n) => {
            if (n instanceof THREE.Mesh) n.castShadow = true;
          });
          this.scene.add(bust);
          this.addContactShadow(bx, bzv, 1.05, 1.05);
        }
      });

      // Rotating Monili Brass Orbital Sculpture at the heart of the Circular Salon
      const monili = moniliGltf.clone(true);
      monili.position.set(0, 0.03, SALON_CENTER_Z);
      monili.scale.setScalar(1.26);
      this.scene.add(monili);
      this.addContactShadow(0, SALON_CENTER_Z, 5.2, 5.2, 0.02);

      monili.traverse((child) => {
        const nm = child.name.toLowerCase();
        if (nm.includes('ring_outer') || nm.includes('monili_halo')) {
          this.moniliParts.push({ obj: child, speedY: 0.15, speedX: 0, speedZ: 0 });
        } else if (nm.includes('ring_mid')) {
          this.moniliParts.push({ obj: child, speedY: -0.22, speedX: 0.08, speedZ: 0 });
        } else if (nm.includes('ring_inner')) {
          this.moniliParts.push({ obj: child, speedY: 0.3, speedX: -0.09, speedZ: 0.05 });
        }
      });
    } catch (err) {
      console.error('[SolomeoScene] Failed loading assets:', err);
      this.callbacks.onProgress(total, total);
    }
  }

  public triggerSmoothArrival(): void {
    this.targetScroll = 0;
    this.smoothScroll = 0;
    this.arrivalOffset = 3.2;
    this.interactive = true;
  }

  public setScrollTarget(val: number): void {
    this.targetScroll = Math.max(0, Math.min(1, val));
  }

  public setInteractive(val: boolean): void {
    this.interactive = val;
  }

  /** Smoothly fly the 3D camera directly up to face a specific framed look on the gallery wall (Monet 100 style!) */
  public focusLook(look: LookItem | null): void {
    if (look && this.frameAnchors.has(look.id)) {
      this.focusedLook = look;
      this.renderer.domElement.style.cursor = 'default';
      this.callbacks.onHoverLook(null, 0, 0);
    } else {
      this.focusedLook = null;
    }
  }

  private onResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  };

  private onPointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointer.set(x, y);
    this.mouseNdc.set(x, y);

    if (!this.interactive || this.focusedLook) return;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.clickableMeshes, false);
    if (hits.length > 0) {
      const look = hits[0].object.userData.look as LookItem;
      this.hoveredLookId = look.id;
      this.renderer.domElement.style.cursor = 'pointer';
      this.callbacks.onHoverLook(look, e.clientX, e.clientY);
    } else if (this.hoveredLookId !== null) {
      this.hoveredLookId = null;
      this.renderer.domElement.style.cursor = 'default';
      this.callbacks.onHoverLook(null, e.clientX, e.clientY);
    }
  };

  private onClick = (): void => {
    if (!this.interactive || this.focusedLook) return;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.clickableMeshes, false);
    if (hits.length > 0) {
      const look = hits[0].object.userData.look as LookItem;
      this.callbacks.onSelectLook(look);
    }
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('click', this.onClick);
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    this.smoothScroll += (this.targetScroll - this.smoothScroll) * Math.min(1, dt * 3.4);
    this.arrivalOffset += (0 - this.arrivalOffset) * Math.min(1, dt * 1.9);
    this.smoothMouse.x += (this.mouseNdc.x - this.smoothMouse.x) * Math.min(1, dt * 3.0);
    this.smoothMouse.y += (this.mouseNdc.y - this.smoothMouse.y) * Math.min(1, dt * 3.0);

    const anchor = this.focusedLook ? this.frameAnchors.get(this.focusedLook.id) : null;
    if (anchor) {
      // Smoothly dolly straight up in front of the actual 3D wall frame with subtle living hover parallax!
      const sideSign = this.focusedLook?.side === 'left' ? -1 : 1;
      const goalPos = anchor.pos.clone();
      const isHoveringPortrait = Math.abs(this.mouseNdc.x) < 0.34 && Math.abs(this.mouseNdc.y) < 0.52;
      const pushIn = isHoveringPortrait ? 0.55 : 0.0;
      goalPos.x += sideSign * pushIn;
      goalPos.z += this.smoothMouse.x * 0.18;
      goalPos.y += this.smoothMouse.y * 0.14;

      this.curCamPos.lerp(goalPos, Math.min(1, dt * 3.2));
      this.curCamLook.lerp(anchor.look, Math.min(1, dt * 3.8));
      this.camera.position.copy(this.curCamPos);
      this.camera.lookAt(this.curCamLook);
    } else {
      const p = this.smoothScroll;
      let camX = 0;
      let camY = 2.25;
      let camZ = 2.4;
      let lookX = 0;
      let lookY = 2.35;
      let lookZ = -18;

      if (p <= 0.72) {
        const t = p / 0.72;
        camZ = THREE.MathUtils.lerp(2.2, -44.0, t) + this.arrivalOffset;
        camY = 2.26 + Math.sin(t * Math.PI * 3.2) * 0.04;
        camX = this.smoothMouse.x * 0.55;
        lookX = this.smoothMouse.x * 1.45;
        lookY = 2.38 + this.smoothMouse.y * 0.35;
        lookZ = camZ - 14.5;
      } else if (p <= 0.90) {
        const t = (p - 0.72) / 0.18;
        const e = t * t * (3 - 2 * t);
        camZ = THREE.MathUtils.lerp(-44.0, -52.5, e);
        camY = THREE.MathUtils.lerp(2.26, 2.66, e);
        camX = Math.sin(e * Math.PI) * 0.55 + this.smoothMouse.x * 0.8;
        lookX = this.smoothMouse.x * 1.65;
        lookY = THREE.MathUtils.lerp(2.38, 2.75, e) + this.smoothMouse.y * 0.35;
        lookZ = SALON_CENTER_Z - 3.5;
      } else {
        const t = (p - 0.90) / 0.10;
        camZ = THREE.MathUtils.lerp(-52.5, -53.4, t);
        camY = 2.66 + Math.sin(elapsed * 0.35) * 0.05;
        camX = Math.sin(t * 0.9) * 1.2 + this.smoothMouse.x * 0.8;
        lookX = 0;
        lookY = 2.75 + this.smoothMouse.y * 0.3;
        lookZ = SALON_CENTER_Z - 3.8;
      }

      this.curCamPos.lerp(new THREE.Vector3(camX, camY, camZ), Math.min(1, dt * 4.2));
      this.curCamLook.lerp(new THREE.Vector3(lookX, lookY, lookZ), Math.min(1, dt * 4.5));
      this.camera.position.copy(this.curCamPos);
      this.camera.lookAt(this.curCamLook);
    }

    // Animate shaders: flow-field dust particles, volumetric god rays, cinematic film grain
    if (this.flowParticleMat) this.flowParticleMat.uniforms.uTime.value = elapsed;
    for (const m of this.godRayMats) m.uniforms.uTime.value = elapsed;
    this.gradePass.uniforms.uTime.value = elapsed;

    // Gentle breeze shimmer on instanced olive foliage anchored cleanly at trunk position
    for (const f of this.foliageGroups) {
      f.position.x = Math.sin(elapsed * 0.45) * 0.03;
    }

    for (const part of this.moniliParts) {
      part.obj.rotation.y += dt * part.speedY;
      part.obj.rotation.x += dt * part.speedX;
      part.obj.rotation.z += dt * part.speedZ;
    }

    this.callbacks.onScrollUpdate(this.smoothScroll, this.smoothScroll >= 0.74);
    this.composer.render();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('click', this.onClick);
    this.composer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
