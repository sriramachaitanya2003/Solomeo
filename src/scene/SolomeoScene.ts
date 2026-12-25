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
  createCloisterStoneTextures,
  createContactShadowDecal,
  createFallbackArtworkTexture,
  createFallbackRotundaMural,
  createTravertineFloorOverlayTexture,
} from './textures';

export interface SceneCallbacks {
  onProgress: (loaded: number, total: number) => void;
  onHoverLook: (look: LookItem | null, clientX: number, clientY: number) => void;
  onSelectLook: (look: LookItem) => void;
  onScrollUpdate: (smoothProgress: number, isSalon: boolean) => void;
}

const HALL_HALF_W = 6.9;
const HALL_H = 8.4;
const PIER_X = 4.65;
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
  private targetYaw = 0;
  private smoothYaw = 0;
  private targetPitch = 0;
  private smoothPitch = 0;
  private pointerDownPos: { x: number; y: number } | null = null;
  private isDraggingView = false;
  private isMobile = false;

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
    // Soft warm golden cloister twilight ambience (faithful to the vaulted Renaissance limestone photograph!)
    this.scene.background = new THREE.Color('#191410');
    this.scene.fog = new THREE.FogExp2('#1c1611', 0.0175);

    const initW = container.clientWidth;
    const initH = Math.max(1, container.clientHeight);
    const initAspect = initW / initH;
    this.isMobile = Math.min(initW, initH) <= 820 || 'ontouchstart' in window;

    this.camera = new THREE.PerspectiveCamera(this.getResponsiveFov(initAspect), initAspect, 0.1, 160);
    this.camera.position.set(0, 2.26, 2.6);
    this.camera.lookAt(0, 2.35, -18);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isMobile,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isMobile ? 1.5 : 2));
    this.renderer.setSize(initW, initH);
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
    // Warm sunlit Italian stone hemisphere bounce (carved piers & groin vaults glow softly!)
    this.scene.add(new THREE.HemisphereLight('#c4a984', '#2a2016', 0.68));

    // Soft warm architectural key light
    const dir = new THREE.DirectionalLight('#ffdfb0', 0.92);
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

    // Gentle warm amber doorway glow (toned down cleanly so no white specular hotspot blows out the waxed floor!)
    const portalGlow = new THREE.PointLight('#ffd294', 16, 36, 1.55);
    portalGlow.position.set(0, 5.1, SALON_ARCH_Z + 1.8);
    this.scene.add(portalGlow);

    // Bright skylight key inside Circular Salon (kept untouched)
    const salonKey = new THREE.PointLight('#ffe4b4', 44, 34, 1.4);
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

  /** Monumental Renaissance Vaulted Umbrian Limestone Cloister Architecture */
  private buildDarkArchitecture(): void {
    const stoneTex = createCloisterStoneTextures(2.2, 2.4);
    const vaultTex = createCloisterStoneTextures(4.0, 2.0);

    const pierMat = new THREE.MeshStandardMaterial({
      map: stoneTex.map,
      normalMap: stoneTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: stoneTex.roughnessMap,
      aoMap: stoneTex.aoMap,
      aoMapIntensity: 0.9,
      color: '#cbbba3',
      roughness: 0.84,
      metalness: 0.04,
    });

    const wallMat = new THREE.MeshStandardMaterial({
      map: vaultTex.map,
      normalMap: vaultTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: vaultTex.roughnessMap,
      aoMap: vaultTex.aoMap,
      aoMapIntensity: 0.92,
      color: '#9c8b75',
      roughness: 0.88,
      metalness: 0.03,
      side: THREE.DoubleSide,
    });

    const trimStoneMat = new THREE.MeshStandardMaterial({
      color: '#bda98e',
      roughness: 0.72,
      metalness: 0.04,
    });

    const bronzeMat = new THREE.MeshStandardMaterial({
      color: '#2d2219',
      roughness: 0.36,
      metalness: 0.72,
    });

    const upEmissive = new THREE.MeshBasicMaterial({ color: '#ffe6bc' });
    const corridorLen = Math.abs(SALON_ARCH_Z) + 10;
    const centerZ = SALON_ARCH_Z / 2 + 1.5;

    // 1. Outer recessed cloister aisle walls (providing cathedral depth behind the stone piers!)
    const wallGeo = new THREE.PlaneGeometry(corridorLen, HALL_H + 1.0);
    wallGeo.setAttribute('uv1', wallGeo.attributes.uv);
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      wall.position.set(side * HALL_HALF_W, (HALL_H + 1.0) / 2, centerZ);
      wall.receiveShadow = true;
      this.scene.add(wall);
    }

    // 2. Overhead Continuous Curved Stone Barrel Vault running the length of the cloister nave
    const vaultR = PIER_X;
    const springY = 4.65;
    const vaultGeo = new THREE.CylinderGeometry(vaultR + 0.15, vaultR + 0.15, corridorLen, 36, 1, true, 0, Math.PI);
    vaultGeo.setAttribute('uv1', vaultGeo.attributes.uv);
    const mainVault = new THREE.Mesh(vaultGeo, wallMat);
    mainVault.rotation.z = Math.PI / 2;
    mainVault.rotation.y = Math.PI / 2;
    mainVault.position.set(0, springY, centerZ);
    this.scene.add(mainVault);

    // Subtle dark upper outer aisle ceilings above side arcades
    for (const side of [-1, 1]) {
      const aisleCeil = new THREE.Mesh(
        new THREE.PlaneGeometry(HALL_HALF_W - PIER_X + 0.4, corridorLen),
        wallMat
      );
      aisleCeil.rotation.x = Math.PI / 2;
      aisleCeil.position.set(side * ((HALL_HALF_W + PIER_X) / 2), springY + 0.55, centerZ);
      this.scene.add(aisleCeil);
    }

    // 3. Rhythmic Carved Ashlar Square Limestone Piers + Transverse Ribbed Vault Arches + Side Arcade Arches!
    const pierZPositions = [0.0, -9.6, -19.2, -28.8, -38.4, -47.6];
    const plinthGeo = new THREE.BoxGeometry(1.18, 0.36, 1.18);
    const shaftGeo = new THREE.BoxGeometry(0.92, springY - 0.64, 0.92);
    const capGeo = new THREE.BoxGeometry(1.26, 0.32, 1.26);
    const ribArchGeo = new THREE.TorusGeometry(vaultR, 0.28, 12, 42, Math.PI);
    const sideArchGeo = new THREE.TorusGeometry(4.8, 0.24, 10, 32, Math.PI);
    const floorLightGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.02, 16);

    pierZPositions.forEach((pz, pi) => {
      for (const side of [-1, 1]) {
        const px = side * PIER_X;

        // Stepped plinth base
        const plinth = new THREE.Mesh(plinthGeo, trimStoneMat);
        plinth.position.set(px, 0.18, pz);
        plinth.receiveShadow = true;
        this.scene.add(plinth);

        // Chunky carved ashlar square pier shaft
        const shaft = new THREE.Mesh(shaftGeo, pierMat);
        shaft.position.set(px, 0.36 + (springY - 0.64) / 2, pz);
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        this.scene.add(shaft);

        // Beveled stone impost capital
        const cap = new THREE.Mesh(capGeo, trimStoneMat);
        cap.position.set(px, springY - 0.14, pz);
        this.scene.add(cap);

        // Soft warm amber uplight disc grazing base of every limestone pier (exact screenshot signature!)
        const fUp = new THREE.Mesh(floorLightGeo, upEmissive);
        fUp.position.set(px - side * 0.72, 0.02, pz);
        this.scene.add(fUp);

        // Soft warm amber capital uplight washing golden chiaroscuro straight up into the stone vaults!
        const cUp = new THREE.Mesh(floorLightGeo, upEmissive);
        cUp.position.set(px - side * 0.2, springY + 0.05, pz);
        this.scene.add(cUp);

        if (pi % 2 === 0 || pi === pierZPositions.length - 1) {
          const pierLight = new THREE.PointLight('#ffd394', 12, 13.5, 1.55);
          pierLight.position.set(px - side * 0.55, springY + 0.6, pz);
          this.scene.add(pierLight);
        }

        // Longitudinal arcade arch spanning between consecutive piers along side aisles
        if (pi < pierZPositions.length - 1) {
          const nextZ = pierZPositions[pi + 1];
          const midZ = (pz + nextZ) / 2;
          const sideArch = new THREE.Mesh(sideArchGeo, pierMat);
          sideArch.position.set(px, springY, midZ);
          sideArch.rotation.y = Math.PI / 2;
          this.scene.add(sideArch);

          // Recessed warm vertical bronze-framed wall sconce on outer aisle wall
          const sconce = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.76, 0.18), bronzeMat);
          sconce.position.set(side * (HALL_HALF_W - 0.06), 2.35, midZ);
          this.scene.add(sconce);

          const sGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.62), upEmissive);
          sGlow.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          sGlow.position.set(side * (HALL_HALF_W - 0.11), 2.35, midZ);
          this.scene.add(sGlow);
        }
      }

      // Monumental transverse stone vault rib arch spanning across the cloister nave!
      const rib = new THREE.Mesh(ribArchGeo, pierMat);
      rib.position.set(0, springY, pz);
      this.scene.add(rib);

      // Diagonal groin-vault cross ribs overhead between consecutive bays for authentic Renaissance vaulting!
      if (pi < pierZPositions.length - 1) {
        const nextZ = pierZPositions[pi + 1];
        const midZ = (pz + nextZ) / 2;
        const diagSpan = Math.hypot(vaultR * 2, pz - nextZ) / 2;
        const crossGeo = new THREE.TorusGeometry(diagSpan, 0.15, 10, 32, Math.PI);
        const yaw = Math.atan2(pz - nextZ, vaultR * 2);

        const crossA = new THREE.Mesh(crossGeo, trimStoneMat);
        crossA.position.set(0, springY, midZ);
        crossA.rotation.y = yaw;
        crossA.scale.set(1, vaultR / diagSpan, 1);
        this.scene.add(crossA);

        const crossB = new THREE.Mesh(crossGeo, trimStoneMat);
        crossB.position.set(0, springY, midZ);
        crossB.rotation.y = -yaw;
        crossB.scale.set(1, vaultR / diagSpan, 1);
        this.scene.add(crossB);
      }
    });

    // 4. End limestone partition wall framing the grand Roman archway into the Circular Salon
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(4.4, HALL_H + 1.4, 0.95), pierMat);
      wing.position.set(side * 5.2, (HALL_H + 1.4) / 2, SALON_ARCH_Z);
      this.scene.add(wing);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(HALL_HALF_W * 2 + 1, 2.8, 1.0), pierMat);
    header.position.set(0, 7.6, SALON_ARCH_Z);
    this.scene.add(header);

    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(HALL_HALF_W * 2 + 1, HALL_H + 1.5), wallMat);
    backWall.position.set(0, (HALL_H + 1.5) / 2, 6.0);
    this.scene.add(backWall);

    // Subtle travertine threshold step beneath archway portal
    const step = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.08, 1.4),
      trimStoneMat
    );
    step.position.set(0, 0.04, SALON_ARCH_Z + 0.1);
    this.scene.add(step);
  }

  /** FULL-WIDTH Waxed Travertine Planar Reflection Floor spanning the entire vaulted cloister! */
  private buildPlanarReflectorRunway(): void {
    const len = Math.abs(SALON_ARCH_Z) + 10;
    const width = HALL_HALF_W * 2;
    const centerZ = SALON_ARCH_Z / 2 + 1.5;

    const reflRes = this.isMobile ? 512 : 1024;
    const reflector = new Reflector(new THREE.PlaneGeometry(width, len), {
      clipBias: 0.004,
      textureWidth: reflRes,
      textureHeight: reflRes,
      color: 0x52483c,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(0, 0.0, centerZ);
    this.scene.add(reflector);

    // Warm semi-transparent honed limestone overlay (higher roughness eliminates harsh white floor glare while keeping rich reflections!)
    const overlayTex = createTravertineFloorOverlayTexture();
    const overlay = new THREE.Mesh(
      new THREE.PlaneGeometry(width, len),
      new THREE.MeshStandardMaterial({
        map: overlayTex,
        transparent: true,
        opacity: 0.92,
        roughness: 0.46,
        metalness: 0.08,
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
    const salonRes = this.isMobile ? 256 : 512;
    const salonMirror = new Reflector(new THREE.CircleGeometry(SALON_R - 0.1, 64), {
      clipBias: 0.004,
      textureWidth: salonRes,
      textureHeight: salonRes,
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
      sheen: 0.8,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color('#fff4e0'),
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
    const total = 9 + bayLooks.length;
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
        benchGltf,
        moniliGltf,
        rackGltf,
        garmentGltf,
        tableGltf,
        stackGltf,
        bustGltf,
        spoolGltf,
      ] = await Promise.all([
        loadGltf('/models/solomeo_arch.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/cloister_bench.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/monili_sculpture.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/boutique_rack.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/hanging_garment.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/display_table.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/folded_stack.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/tailor_plinth.glb').then((g) => { bump(); return g; }),
        loadGltf('/models/yarn_spool.glb').then((g) => { bump(); return g; }),
      ]);

      // Monumental travertine archway framing the untouched Circular Salon & fractal olive trees
      const arch = archGltf.clone(true);
      arch.position.set(0, 0, SALON_ARCH_Z);
      arch.scale.set(1.26, 1.0, 1.15);
      this.scene.add(arch);

      // Hero bench in rich dark smoked-espresso walnut so it stands out boldly against the glowing archway!
      const heroBench = benchGltf.clone(true);
      const darkSeatMat = new THREE.MeshStandardMaterial({ color: '#3b291d', roughness: 0.44, metalness: 0.08 });
      const darkLegMat = new THREE.MeshStandardMaterial({ color: '#241811', roughness: 0.56, metalness: 0.1 });
      heroBench.traverse((n) => {
        if (n instanceof THREE.Mesh) {
          const nm = (n.name || '').toLowerCase();
          n.material = nm.includes('seat') ? darkSeatMat : darkLegMat;
          n.castShadow = true;
          n.receiveShadow = true;
        }
      });
      heroBench.position.set(0, 0.01, -34.2);
      heroBench.scale.setScalar(1.26);
      this.scene.add(heroBench);
      this.addContactShadow(0, -34.2, 4.6, 1.5, 0.018);

      // Boutique 3D styling vignettes tucked cleanly into the left & right spaces beside the bench in front of the rear wall!
      const leftCoatTints = ['#dfd5c5', '#b99672', '#4c3e33', '#f0ebe1'];
      const rightCoatTints = ['#312d29', '#75614d', '#cfc4b2', '#9d7c5c'];
      [-1, 1].forEach((side) => {
        // 1. Brushed-brass garment rack holding 4 sculpted 3D cashmere coats
        const rx = side * 3.85;
        const rz = -44.2;
        const rackGroup = new THREE.Group();
        rackGroup.position.set(rx, 0.01, rz);
        rackGroup.rotation.y = side * -0.34;
        const rack = rackGltf.clone(true);
        rack.scale.setScalar(1.06);
        rack.traverse((n) => {
          if (n instanceof THREE.Mesh) n.castShadow = true;
        });
        rackGroup.add(rack);
        const tints = side === -1 ? leftCoatTints : rightCoatTints;
        [-0.62, -0.21, 0.21, 0.62].forEach((gx, gi) => {
          const coat = this.createTintedGarment(garmentGltf, tints[gi % tints.length]);
          coat.position.set(gx, 1.82, 0);
          coat.rotation.y = (gi % 2 === 0 ? 0.14 : -0.1) * side;
          coat.scale.setScalar(1.06);
          rackGroup.add(coat);
        });
        this.scene.add(rackGroup);
        this.addContactShadow(rx, rz, 2.5, 1.3, 0.016);

        // 2. Sculptural couture tailor's bust flanking the archway plinth
        const bx = side * 2.55;
        const bz = -45.5;
        const bust = bustGltf.clone(true);
        bust.position.set(bx, 0.01, bz);
        bust.rotation.y = side * -0.38;
        bust.scale.setScalar(1.08);
        bust.traverse((n) => {
          if (n instanceof THREE.Mesh) n.castShadow = true;
        });
        this.scene.add(bust);
        this.addContactShadow(bx, bz, 1.15, 1.15, 0.016);

        // 3. Walnut & travertine display table dressed with folded cashmere sweater stacks & turned yarn bobbin
        const tx = side * 5.35;
        const tz = -42.4;
        const tableGroup = new THREE.Group();
        tableGroup.position.set(tx, 0.01, tz);
        tableGroup.rotation.y = side * -Math.PI * 0.42;
        const table = tableGltf.clone(true);
        table.scale.setScalar(0.92);
        table.traverse((n) => {
          if (n instanceof THREE.Mesh) n.castShadow = true;
        });
        tableGroup.add(table);

        const stack1 = stackGltf.clone(true);
        stack1.position.set(-0.42, 0.79, 0.04);
        stack1.scale.setScalar(1.05);
        tableGroup.add(stack1);

        const stack2 = stackGltf.clone(true);
        stack2.position.set(0.18, 0.79, -0.05);
        stack2.rotation.y = 0.24;
        stack2.scale.setScalar(0.9);
        tableGroup.add(stack2);

        const spool = spoolGltf.clone(true);
        spool.position.set(0.68, 0.79, 0.02);
        spool.scale.setScalar(0.58);
        tableGroup.add(spool);
        this.scene.add(tableGroup);
        this.addContactShadow(tx, tz, 1.5, 2.5, 0.016);

        // Gentle warm dedicated accent pool spotlighting each flanking clothing vignette
        const vignetteLight = new THREE.PointLight('#ffdca2', 14, 10.5, 1.55);
        vignetteLight.position.set(side * 3.8, 3.6, -42.8);
        this.scene.add(vignetteLight);
      });

      // Monumental floating thin brushed-brass & bronze portrait monoliths nestled gracefully between the stone piers!
      const bayZSlots = [-4.8, -14.4, -24.0, -33.6];
      const bronzeFrameMat = new THREE.MeshStandardMaterial({
        color: '#2d2118',
        roughness: 0.34,
        metalness: 0.72,
      });
      const brassFilletMat = new THREE.MeshStandardMaterial({
        color: '#d4b06b',
        roughness: 0.22,
        metalness: 0.92,
      });

      const artW = 2.65;
      const artH = 3.72;
      const artGeo = new THREE.PlaneGeometry(artW, artH);
      const outerGeo = new THREE.BoxGeometry(artW + 0.16, artH + 0.16, 0.14);
      const innerGeo = new THREE.BoxGeometry(artW + 0.06, artH + 0.06, 0.155);

      bayLooks.forEach((look, idx) => {
        const side = look.side === 'left' ? -1 : 1;
        const pairIdx = Math.floor(idx / 2);
        const bz = bayZSlots[pairIdx % bayZSlots.length];
        const px = side * (PIER_X - 0.12);
        const py = 2.24;

        // Subtle architectural inward angle matching the sweeping cloister perspective in the reference image
        const yaw = side === -1 ? Math.PI / 2 - 0.14 : -Math.PI / 2 + 0.14;

        const panelGroup = new THREE.Group();
        panelGroup.position.set(px, py, bz);
        panelGroup.rotation.y = yaw;

        const outer = new THREE.Mesh(outerGeo, bronzeFrameMat);
        outer.castShadow = true;
        panelGroup.add(outer);

        const inner = new THREE.Mesh(innerGeo, brassFilletMat);
        panelGroup.add(inner);

        const fallback = createFallbackArtworkTexture(look.title, look.year, look.palette, idx);
        const artMat = new THREE.MeshStandardMaterial({
          map: fallback,
          emissive: '#1e1812',
          emissiveMap: fallback,
          emissiveIntensity: 0.24,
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
            artMat.emissiveIntensity = 0.22;
            artMat.needsUpdate = true;
            bump();
          },
          undefined,
          () => bump()
        );

        const artMesh = new THREE.Mesh(artGeo, artMat);
        artMesh.position.set(0, 0, 0.082);
        artMesh.userData.look = look;
        panelGroup.add(artMesh);
        this.clickableMeshes.push(artMesh);

        // Clean reverse face so looking backward also shows crisp framed portraiture
        const artBack = artMesh.clone();
        artBack.position.set(0, 0, -0.082);
        artBack.rotation.y = Math.PI;
        artBack.userData.look = look;
        panelGroup.add(artBack);
        this.clickableMeshes.push(artBack);

        // Warm soft ground bounce glow & AO contact shadow beneath floating monolith
        this.addContactShadow(px, bz, 1.35, 3.1, 0.016);
        this.scene.add(panelGroup);

        // Compute exact perpendicular camera anchor facing this panel's front face (card opening kept 100% intact!)
        const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        const center = new THREE.Vector3(px, py, bz);
        this.frameAnchors.set(look.id, {
          pos: center.clone().addScaledVector(normal, 6.2),
          look: center.clone(),
        });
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

  /** Dynamically widen vertical FOV on portrait/narrow screens so BOTH left & right gallery walls stay visible! */
  private getResponsiveFov(aspect: number): number {
    if (aspect >= 1.35) return 46;
    if (aspect >= 0.85) return THREE.MathUtils.lerp(60, 46, (aspect - 0.85) / 0.5);
    return THREE.MathUtils.clamp(THREE.MathUtils.lerp(78, 60, (aspect - 0.42) / 0.43), 60, 80);
  }

  public triggerSmoothArrival(): void {
    this.targetScroll = 0;
    this.smoothScroll = 0;
    this.targetYaw = 0;
    this.smoothYaw = 0;
    this.targetPitch = 0;
    this.smoothPitch = 0;
    this.arrivalOffset = 3.2;
    this.interactive = true;
  }

  public setScrollTarget(val: number): void {
    this.targetScroll = Math.max(0, Math.min(1, val));
  }

  /** Smooth free look-around pan/tilt for mobile horizontal swipes & desktop drag */
  public addLookDelta(deltaYaw: number, deltaPitch = 0): void {
    const maxYaw = this.smoothScroll >= 0.74 ? 1.85 : 0.96;
    this.targetYaw = THREE.MathUtils.clamp(this.targetYaw + deltaYaw, -maxYaw, maxYaw);
    this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + deltaPitch, -0.22, 0.28);
  }

  public resetLook(): void {
    this.targetYaw = 0;
    this.targetPitch = 0;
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
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = this.getResponsiveFov(aspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.interactive || this.focusedLook) return;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.isDraggingView = e.pointerType === 'mouse';
  };

  private onPointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointer.set(x, y);
    this.mouseNdc.set(x, y);

    if (!this.interactive || this.focusedLook) return;

    // Desktop click-drag free horizontal pan so desktop users can also look left/right effortlessly
    if (this.isDraggingView && this.pointerDownPos && e.pointerType === 'mouse') {
      const dx = e.clientX - this.pointerDownPos.x;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.addLookDelta(-dx * 0.0042, 0);
    }

    if (e.pointerType !== 'mouse') return;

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

  private onPointerUp = (e: PointerEvent): void => {
    const wasDown = this.pointerDownPos;
    this.isDraggingView = false;
    this.pointerDownPos = null;
    if (!this.interactive || this.focusedLook || !wasDown) return;

    // Reliable tap/click detection separated cleanly from swipe/drag gestures
    const dist = Math.hypot(e.clientX - wasDown.x, e.clientY - wasDown.y);
    if (dist > 14) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointer.set(x, y);

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.clickableMeshes, false);
    if (hits.length > 0) {
      const look = hits[0].object.userData.look as LookItem;
      this.callbacks.onSelectLook(look);
    }
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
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
    this.smoothYaw += (this.targetYaw - this.smoothYaw) * Math.min(1, dt * 4.8);
    this.smoothPitch += (this.targetPitch - this.smoothPitch) * Math.min(1, dt * 4.8);

    const anchor = this.focusedLook ? this.frameAnchors.get(this.focusedLook.id) : null;
    if (anchor) {
      // Smoothly dolly straight up in front of the actual 3D wall frame; pull slightly back & lift target on portrait mobile!
      const sideSign = this.focusedLook?.side === 'left' ? -1 : 1;
      const isPortrait = this.camera.aspect < 0.95;
      const goalPos = anchor.pos.clone();
      const goalLook = anchor.look.clone();

      if (isPortrait) {
        // Step back so full walnut frame & brass lamp fit cleanly in upper 55% above the mobile sheet!
        goalPos.x = sideSign * -0.35;
        goalPos.y = anchor.pos.y - 0.15;
        goalLook.y = anchor.look.y - 0.85;
      } else {
        const isHoveringPortrait = Math.abs(this.mouseNdc.x) < 0.34 && Math.abs(this.mouseNdc.y) < 0.52;
        const pushIn = isHoveringPortrait ? 0.55 : 0.0;
        goalPos.x += sideSign * pushIn;
        goalPos.z += this.smoothMouse.x * 0.18;
        goalPos.y += this.smoothMouse.y * 0.14;
      }

      this.curCamPos.lerp(goalPos, Math.min(1, dt * 3.2));
      this.curCamLook.lerp(goalLook, Math.min(1, dt * 3.8));
      this.camera.position.copy(this.curCamPos);
      this.camera.lookAt(this.curCamLook);
    } else {
      const p = this.smoothScroll;
      let camX = 0;
      let camY = 2.25;
      let camZ = 2.4;
      let lookDist = 14.5;
      let baseLookY = 2.38;

      if (p <= 0.72) {
        const t = p / 0.72;
        camZ = THREE.MathUtils.lerp(2.2, -44.0, t) + this.arrivalOffset;
        camY = 2.26 + Math.sin(t * Math.PI * 3.2) * 0.04;
        camX = this.isMobile ? 0 : this.smoothMouse.x * 0.55;
        lookDist = 14.5;
        baseLookY = 2.38;
      } else if (p <= 0.90) {
        const t = (p - 0.72) / 0.18;
        const e = t * t * (3 - 2 * t);
        camZ = THREE.MathUtils.lerp(-44.0, -52.5, e);
        camY = THREE.MathUtils.lerp(2.26, 2.66, e);
        camX = Math.sin(e * Math.PI) * 0.55 + (this.isMobile ? 0 : this.smoothMouse.x * 0.8);
        lookDist = 11.5;
        baseLookY = THREE.MathUtils.lerp(2.38, 2.75, e);
      } else {
        const t = (p - 0.90) / 0.10;
        camZ = THREE.MathUtils.lerp(-52.5, -53.4, t);
        camY = 2.66 + Math.sin(elapsed * 0.35) * 0.05;
        camX = Math.sin(t * 0.9) * 1.1 + (this.isMobile ? 0 : this.smoothMouse.x * 0.8);
        lookDist = 11.0;
        baseLookY = 2.75;
      }

      // Apply smooth free look-around yaw/pitch (swipe horizontally on mobile or drag on desktop to see left/right walls!)
      const totalYaw = this.smoothYaw + (this.isMobile ? 0 : -this.smoothMouse.x * 0.11);
      const totalPitch = this.smoothPitch + (this.isMobile ? 0 : this.smoothMouse.y * 0.045);
      const lookX = camX - Math.sin(totalYaw) * lookDist;
      const lookZ = camZ - Math.cos(totalYaw) * lookDist;
      const lookY = baseLookY + Math.sin(totalPitch) * lookDist * 0.6;

      this.curCamPos.lerp(new THREE.Vector3(camX, camY, camZ), Math.min(1, dt * 4.2));
      this.curCamLook.lerp(new THREE.Vector3(lookX, lookY, lookZ), Math.min(1, dt * 4.8));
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
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.composer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
