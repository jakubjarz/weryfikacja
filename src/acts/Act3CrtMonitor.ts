import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { AudioEngine } from '../core/AudioEngine';
import { configureCanvas2D, getClampedDpr, releaseCanvas } from '../core/CanvasPool';
import type { HapticManager } from '../core/HapticManager';
import type { ActTransitionPayload, SceneAct } from '../core/types';
import crtFragmentShader from '../shaders/crtFragment.glsl?raw';
import crtVertexShader from '../shaders/crtVertex.glsl?raw';

export const CRT_WORLD_HEIGHT = 2.0;
export const CRT_CAMERA_FOV_DEG = 45;

/**
 * Exact camera starting Z position so a plane of height H at z=0 fills NDC (-1..+1, -1..+1)
 * pixel-for-pixel at any viewport aspect ratio.
 * For H = 2.0, FOV = 45 deg -> zStart = 1 / tan(22.5 deg) ≈ 2.41421356.
 */
export function computeExactHandoffCameraZ(
  worldHeight: number = CRT_WORLD_HEIGHT,
  fovDeg: number = CRT_CAMERA_FOV_DEG,
): number {
  const halfFovRad = (fovDeg * Math.PI) / 360;
  return worldHeight / (2 * Math.tan(halfFovRad));
}

export interface WebGlMemoryReport {
  textures: number;
  geometries: number;
}

declare global {
  interface Window {
    __AGY_LAST_WEBGL_MEMORY__?: WebGlMemoryReport;
  }
}

export interface Act3Deps {
  assets: AssetManager;
  audio: AudioEngine;
  haptics: HapticManager;
  onComplete: () => void;
}

function createStickerPlaneGeometry(
  width: number,
  height: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(width, height);
  const uvAttr = geom.getAttribute('uv');
  if (uvAttr instanceof THREE.BufferAttribute) {
    // PlaneGeometry vertex order: (0: top-left, 1: top-right, 2: bottom-left, 3: bottom-right)
    uvAttr.setXY(0, u0, v1);
    uvAttr.setXY(1, u1, v1);
    uvAttr.setXY(2, u0, v0);
    uvAttr.setXY(3, u1, v0);
    uvAttr.needsUpdate = true;
  }
  return geom;
}

export class Act3CrtMonitor implements SceneAct {
  public readonly id = 3 as const;
  private readonly deps: Act3Deps;

  private containerEl: HTMLElement | null = null;
  private hintEl: HTMLElement | null = null;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private monitorGroup: THREE.Group | null = null;
  private powerButtonMesh: THREE.Mesh | null = null;
  private powerHitTarget: THREE.Mesh | null = null;
  private powerLedMaterial: THREE.MeshStandardMaterial | null = null;

  private screenMaterial: THREE.ShaderMaterial | null = null;
  private screenCanvasTexture: THREE.CanvasTexture | null = null;
  private ownedTextures: THREE.Texture[] = [];
  private sourceAct2Canvas: HTMLCanvasElement | null = null;
  private fallbackCanvas: HTMLCanvasElement | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  private zStart = computeExactHandoffCameraZ();
  private zEnd = 5.45;
  private elapsedS = 0;
  private shuttingDown = false;
  private shutdownProgress = 0;
  private completed = false;

  private resizeDebounceId: number | null = null;
  private cleanupFns: Array<() => void> = [];

  public constructor(deps: Act3Deps) {
    this.deps = deps;
  }

  public mount(container: HTMLElement, payload?: ActTransitionPayload): void {
    this.containerEl = container;
    this.elapsedS = 0;
    this.shuttingDown = false;
    this.shutdownProgress = 0;
    this.completed = false;
    this.ownedTextures = [];

    const rect = container.getBoundingClientRect();
    const cssWidth = Math.max(320, Math.round(rect.width || window.innerWidth || 390));
    const cssHeight = Math.max(480, Math.round(rect.height || window.innerHeight || 844));
    const aspect = cssWidth / cssHeight;
    const dpr = getClampedDpr();

    // Ensure target pull-back distance always frames the entire CRT housing comfortably on narrow portrait viewports
    const worldScreenW = CRT_WORLD_HEIGHT * aspect;
    const outerHousingW = worldScreenW + 0.66;
    const halfFovRad = (CRT_CAMERA_FOV_DEG * Math.PI) / 360;
    const minZForWidth = outerHousingW / (2 * Math.tan(halfFovRad) * aspect * 0.84);
    this.zStart = computeExactHandoffCameraZ();
    this.zEnd = Math.max(5.35, minZForWidth);

    // Single WebGLRenderer for the entire session lifecycle
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(dpr);
    renderer.setSize(cssWidth, cssHeight, false);
    renderer.domElement.className = 'stage-canvas';
    renderer.domElement.id = 'act3-webgl-canvas';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070C17');
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(CRT_CAMERA_FOV_DEG, aspect, 0.1, 100);
    camera.position.set(0, 0, this.zStart);
    camera.lookAt(0, 0, 0);
    this.camera = camera;

    // Source 2D Canvas -> THREE.CanvasTexture (SRGBColorSpace, LinearFilter, no mipmaps)
    this.sourceAct2Canvas = payload?.act2Canvas ?? null;
    const texSource = this.sourceAct2Canvas ?? this.createFallbackScreenCanvas(cssWidth, cssHeight);

    const canvasTex = new THREE.CanvasTexture(texSource);
    canvasTex.colorSpace = THREE.SRGBColorSpace;
    canvasTex.minFilter = THREE.LinearFilter;
    canvasTex.magFilter = THREE.LinearFilter;
    canvasTex.generateMipmaps = false;
    canvasTex.needsUpdate = true;
    this.screenCanvasTexture = canvasTex;
    this.ownedTextures.push(canvasTex);

    this.buildMonitorScene(scene, worldScreenW, CRT_WORLD_HEIGHT, cssWidth * dpr, cssHeight * dpr);
    this.createHintOverlay(container);
    this.bindEvents(renderer.domElement);

    // Immediately render Frame 0 at uCrtMix = 0.0, z = zStart for seamless 1:1 visual handoff
    renderer.render(scene, camera);

    this.deps.audio.startSingleLoop('crt-hum-loop', 0.42);
  }

  public update(dtMs: number): void {
    if (this.completed || !this.camera || !this.screenMaterial || !this.monitorGroup) {
      return;
    }

    const dtS = Math.min(0.05, Math.max(0, dtMs / 1000));
    this.elapsedS += dtS;
    this.screenMaterial.uniforms.uTime.value = this.elapsedS;

    // 2.0-second smooth camera pull-back revealing the 1996 beige CRT monitor & admin123 note
    const pullT = Math.min(1, this.elapsedS / 2.05);
    const eased = 1 - Math.pow(1 - pullT, 3);

    this.camera.position.z = THREE.MathUtils.lerp(this.zStart, this.zEnd, eased);
    this.camera.position.y = THREE.MathUtils.lerp(0, -0.14, eased);
    this.camera.lookAt(0, -0.14 * eased, 0);

    // Ramp CRT shader effects smoothly from 0.0 (Frame 0 exact match) to 1.0
    this.screenMaterial.uniforms.uCrtMix.value = eased;

    // Subtle living idle sway once pulled back (zero sway at Frame 0!)
    const idleFactor = Math.max(0, (pullT - 0.15) / 0.85);
    this.monitorGroup.rotation.y = Math.sin(this.elapsedS * 0.75) * 0.055 * idleFactor;
    this.monitorGroup.rotation.x = -0.03 * idleFactor;

    if (this.hintEl) {
      this.hintEl.style.opacity = pullT >= 0.88 && !this.shuttingDown ? '1' : '0';
    }

    if (this.shuttingDown) {
      this.shutdownProgress = Math.min(1, this.shutdownProgress + dtS / 0.86);
      this.screenMaterial.uniforms.uShutdown.value = this.shutdownProgress;

      if (this.powerButtonMesh) {
        this.powerButtonMesh.position.z = THREE.MathUtils.lerp(0.16, 0.115, Math.min(1, this.shutdownProgress * 5));
      }

      if (this.shutdownProgress >= 1 && !this.completed) {
        this.completed = true;
        this.deps.onComplete();
      }
    }
  }

  public render(): void {
    if (!this.renderer || !this.scene || !this.camera) {
      return;
    }
    this.renderer.render(this.scene, this.camera);
  }

  public unmount(): void {
    this.deps.audio.stopSingleLoop();

    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];

    if (this.resizeDebounceId !== null) {
      window.clearTimeout(this.resizeDebounceId);
      this.resizeDebounceId = null;
    }

    this.hintEl?.remove();
    this.hintEl = null;

    // Exhaustive Three.js r187 scene graph & texture disposal
    if (this.scene) {
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const materials: THREE.Material[] = Array.isArray(obj.material)
            ? obj.material
            : obj.material
              ? [obj.material]
              : [];
          for (const mat of materials) {
            this.disposeMaterialTextures(mat);
            mat.dispose();
          }
        }
      });
    }

    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures = [];
    this.screenCanvasTexture = null;
    this.screenMaterial = null;
    this.powerLedMaterial = null;
    this.powerButtonMesh = null;
    this.powerHitTarget = null;
    this.monitorGroup = null;

    if (this.renderer) {
      this.renderer.dispose();
      const mem = this.renderer.info.memory;
      window.__AGY_LAST_WEBGL_MEMORY__ = {
        textures: mem.textures,
        geometries: mem.geometries,
      };
      const appEl = document.getElementById('app');
      if (appEl) {
        appEl.dataset.webglTexturesAfterUnmount = String(mem.textures);
        appEl.dataset.webglGeometriesAfterUnmount = String(mem.geometries);
      }
      this.renderer.domElement.remove();
      this.renderer = null;
    }

    this.scene = null;
    this.camera = null;

    // Release Act 2 canvas backing store now that CRT is powered off
    releaseCanvas(this.sourceAct2Canvas);
    this.sourceAct2Canvas = null;
    releaseCanvas(this.fallbackCanvas);
    this.fallbackCanvas = null;
    this.containerEl = null;
  }

  private buildMonitorScene(
    scene: THREE.Scene,
    screenW: number,
    screenH: number,
    resW: number,
    resH: number,
  ): void {
    const ambient = new THREE.AmbientLight(0xdbeafe, 0.95);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
    keyLight.position.set(2.4, 3.2, 4.6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-3.0, -1.2, 2.0);
    scene.add(rimLight);

    const group = new THREE.Group();
    scene.add(group);
    this.monitorGroup = group;

    // 1. CRT Screen Plane at exact z = 0 (width = screenW, height = 2.0)
    const screenGeom = new THREE.PlaneGeometry(screenW, screenH);
    const screenMat = new THREE.ShaderMaterial({
      vertexShader: crtVertexShader,
      fragmentShader: crtFragmentShader,
      uniforms: {
        uScreenTex: { value: this.screenCanvasTexture },
        uTime: { value: 0.0 },
        uCrtMix: { value: 0.0 },
        uShutdown: { value: 0.0 },
        uResolution: { value: new THREE.Vector2(resW, resH) },
      },
      toneMapped: false,
    });
    this.screenMaterial = screenMat;
    const screenMesh = new THREE.Mesh(screenGeom, screenMat);
    screenMesh.position.set(0, 0, 0);
    group.add(screenMesh);

    // 2. 1024x1024 PBR Beige ABS Plastic Material
    const albedoTex = this.createTextureFromImage('crt-albedo', THREE.SRGBColorSpace, true);
    const roughAoTex = this.createTextureFromImage('crt-rough-ao', THREE.NoColorSpace, true);
    const normalTex = this.createTextureFromImage('crt-normal', THREE.NoColorSpace, true);

    const plasticMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#E8E1CF'),
      map: albedoTex,
      roughnessMap: roughAoTex,
      aoMap: roughAoTex,
      normalMap: normalTex,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.85,
      metalness: 0.04,
    });

    const darkRecessMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#25272C'),
      roughness: 0.7,
      metalness: 0.1,
    });

    const sideBorder = 0.28;
    const topBorder = 0.30;
    const bottomChin = 0.56;
    const bezelDepth = 0.28;
    const totalW = screenW + sideBorder * 2;

    // Inner dark bezel lip behind z = 0..0.06
    const backPlate = new THREE.Mesh(
      new THREE.BoxGeometry(totalW - 0.06, screenH + topBorder + bottomChin - 0.06, 0.22),
      darkRecessMat,
    );
    backPlate.position.set(0, (topBorder - bottomChin) / 2, -0.13);
    group.add(backPlate);

    // Four molded beige front bezel bars framing [screenW x screenH] without occluding z=0 at zStart!
    // Notice front face sits at z = 0.12, strictly OUTSIDE [-screenW/2..+screenW/2, -screenH/2..+screenH/2]
    // Wait: at zStart = 2.414, any geometry protruding in front of z = 0 near the screen edge could project slightly inward!
    // So we bevel/place the front bezel faces cleanly behind z = 0.02 at the inner edge and outer frame at z = -0.01..0.11
    // offset slightly outward by +0.035 so at z = zStart the entire screen NDC [-1, +1] has ZERO occlusion!
    const innerPad = 0.032;
    const zBezelCenter = -0.03;

    const leftBar = new THREE.Mesh(
      new THREE.BoxGeometry(sideBorder, screenH + topBorder + bottomChin, bezelDepth),
      plasticMat,
    );
    leftBar.position.set(-screenW / 2 - innerPad - sideBorder / 2, (topBorder - bottomChin) / 2, zBezelCenter);
    group.add(leftBar);

    const rightBar = new THREE.Mesh(
      new THREE.BoxGeometry(sideBorder, screenH + topBorder + bottomChin, bezelDepth),
      plasticMat,
    );
    rightBar.position.set(screenW / 2 + innerPad + sideBorder / 2, (topBorder - bottomChin) / 2, zBezelCenter);
    group.add(rightBar);

    const topBar = new THREE.Mesh(
      new THREE.BoxGeometry(screenW + innerPad * 2 + 0.02, topBorder, bezelDepth),
      plasticMat,
    );
    topBar.position.set(0, screenH / 2 + innerPad + topBorder / 2, zBezelCenter);
    group.add(topBar);

    const chinCenterY = -screenH / 2 - innerPad - bottomChin / 2;
    const bottomBar = new THREE.Mesh(
      new THREE.BoxGeometry(screenW + innerPad * 2 + 0.02, bottomChin, bezelDepth),
      plasticMat,
    );
    bottomBar.position.set(0, chinCenterY, zBezelCenter);
    group.add(bottomBar);

    // Rear cathode-ray housing box & swivel stand
    const rearBox = new THREE.Mesh(
      new THREE.BoxGeometry(totalW * 0.82, (screenH + topBorder + bottomChin) * 0.78, 1.05),
      plasticMat,
    );
    rearBox.position.set(0, (topBorder - bottomChin) / 2, -0.66);
    group.add(rearBox);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.30, 0.32, 20), plasticMat);
    neck.position.set(0, chinCenterY - bottomChin / 2 - 0.14, -0.22);
    group.add(neck);

    const basePedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.66, 0.12, 28),
      plasticMat,
    );
    basePedestal.position.set(0, chinCenterY - bottomChin / 2 - 0.32, -0.14);
    group.add(basePedestal);

    // 3. Stickers Atlas (1024x1024 RGBA PNG): admin123 yellow note, BHP OK badge, silver duct tape
    const stickerTex = this.createTextureFromImage('crt-stickers', THREE.SRGBColorSpace, false);
    const stickerMat = new THREE.MeshStandardMaterial({
      map: stickerTex,
      transparent: true,
      alphaTest: 0.08,
      roughness: 0.78,
      metalness: 0.02,
      depthWrite: true,
    });

    const frontFaceZ = zBezelCenter + bezelDepth / 2 + 0.008;

    // Yellow sticky note "admin123" prominently placed on lower-left chin!
    // UV bounding box measured from crt-stickers.png: u=[0.070, 0.485], v=[0.498, 0.902]
    const stickyNoteMesh = new THREE.Mesh(
      createStickerPlaneGeometry(0.50, 0.48, 0.070, 0.485, 0.498, 0.902),
      stickerMat,
    );
    stickyNoteMesh.position.set(-screenW * 0.23, chinCenterY + 0.01, frontFaceZ + 0.006);
    stickyNoteMesh.rotation.z = -0.075;
    stickyNoteMesh.rotation.x = -0.04;
    group.add(stickyNoteMesh);

    // Vintage "BHP OK" badge on top bezel
    // UV box: u=[0.515, 0.932], v=[0.492, 0.685]
    const bhpMesh = new THREE.Mesh(
      createStickerPlaneGeometry(0.46, 0.21, 0.515, 0.932, 0.492, 0.685),
      stickerMat,
    );
    bhpMesh.position.set(-screenW * 0.16, screenH / 2 + innerPad + topBorder * 0.48, frontFaceZ);
    bhpMesh.rotation.z = 0.02;
    group.add(bhpMesh);

    // Torn silver duct tape strip holding upper-right corner seam
    // UV box: u=[0.070, 0.935], v=[0.105, 0.385]
    const tapeMesh = new THREE.Mesh(
      createStickerPlaneGeometry(0.48, 0.15, 0.070, 0.935, 0.105, 0.385),
      stickerMat,
    );
    tapeMesh.position.set(screenW * 0.36, screenH / 2 + innerPad + topBorder * 0.44, frontFaceZ + 0.003);
    tapeMesh.rotation.z = -0.26;
    group.add(tapeMesh);

    // 4. Interactive Physical Power Button & Green Power LED on lower-right chin
    const btnX = screenW * 0.30;
    const btnY = chinCenterY + 0.02;

    const bezelRecess = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.22, 0.04),
      darkRecessMat,
    );
    bezelRecess.position.set(btnX, btnY, frontFaceZ - 0.01);
    group.add(bezelRecess);

    const powerBtnMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#CFC6AE'),
      roughness: 0.55,
      metalness: 0.08,
      emissive: new THREE.Color('#7F1D1D'),
      emissiveIntensity: 0.22,
    });
    const powerBtn = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.15, 0.10), powerBtnMat);
    powerBtn.position.set(btnX, btnY, frontFaceZ + 0.045);
    powerBtn.name = 'crt-power-button';
    group.add(powerBtn);
    this.powerButtonMesh = powerBtn;

    // Generous invisible touch hit-target around power button for effortless mobile finger raycasting
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const hitTarget = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.44, 0.24), hitMat);
    hitTarget.position.set(btnX, btnY, frontFaceZ + 0.06);
    hitTarget.name = 'crt-power-hitbox';
    group.add(hitTarget);
    this.powerHitTarget = hitTarget;

    const ledMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#22C55E'),
      emissive: new THREE.Color('#4ADE80'),
      emissiveIntensity: 1.6,
      roughness: 0.3,
    });
    this.powerLedMaterial = ledMat;
    const ledMesh = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), ledMat);
    ledMesh.position.set(btnX - 0.18, btnY, frontFaceZ + 0.01);
    group.add(ledMesh);
  }

  private createTextureFromImage(
    key: string,
    colorSpace: THREE.ColorSpace,
    repeatWrap: boolean,
  ): THREE.Texture {
    const img = this.deps.assets.tryGetImage(key);
    const tex = img ? new THREE.Texture(img) : new THREE.Texture();
    tex.colorSpace = colorSpace;
    if (repeatWrap) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
    tex.needsUpdate = true;
    this.ownedTextures.push(tex);
    return tex;
  }

  private createHintOverlay(container: HTMLElement): void {
    const hint = document.createElement('div');
    hint.className = 'act3-hint';
    hint.id = 'act3-power-hint';
    hint.style.opacity = '0';
    hint.textContent = 'Zapamiętaj karteczkę i wyłącz monitor przyciskiem zasilania';
    container.appendChild(hint);
    this.hintEl = hint;
  }

  private bindEvents(domElement: HTMLCanvasElement): void {
    const onContextLost = (e: Event): void => {
      e.preventDefault();
    };
    const onContextRestored = (): void => {
      if (this.screenCanvasTexture) {
        this.screenCanvasTexture.needsUpdate = true;
      }
    };

    domElement.addEventListener('webglcontextlost', onContextLost);
    domElement.addEventListener('webglcontextrestored', onContextRestored);

    const onPointerDown = (e: PointerEvent): void => {
      if (this.shuttingDown || this.completed || !this.camera) {
        return;
      }
      const rect = domElement.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const targets: THREE.Object3D[] = [];
      if (this.powerHitTarget) {
        targets.push(this.powerHitTarget);
      }
      if (this.powerButtonMesh) {
        targets.push(this.powerButtonMesh);
      }
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        this.triggerPowerOff();
      }
    };

    domElement.addEventListener('pointerdown', onPointerDown);

    // Debounced (~150 ms) WebGL resize guard preventing iOS Safari onscreen WebGL resize leak
    const onWindowResize = (): void => {
      if (this.resizeDebounceId !== null) {
        window.clearTimeout(this.resizeDebounceId);
      }
      this.resizeDebounceId = window.setTimeout(() => {
        this.resizeDebounceId = null;
        if (!this.containerEl || !this.renderer || !this.camera || !this.screenMaterial) {
          return;
        }
        const r = this.containerEl.getBoundingClientRect();
        const nw = Math.max(320, Math.round(r.width));
        const nh = Math.max(480, Math.round(r.height));
        const dpr = getClampedDpr();
        const curSize = new THREE.Vector2();
        this.renderer.getSize(curSize);
        if (Math.round(curSize.x) !== nw || Math.round(curSize.y) !== nh) {
          this.renderer.setPixelRatio(dpr);
          this.renderer.setSize(nw, nh, false);
          this.camera.aspect = nw / nh;
          this.camera.updateProjectionMatrix();
          this.screenMaterial.uniforms.uResolution.value.set(nw * dpr, nh * dpr);
        }
      }, 150);
    };

    window.addEventListener('resize', onWindowResize, { passive: true });

    this.cleanupFns.push(() => {
      domElement.removeEventListener('webglcontextlost', onContextLost);
      domElement.removeEventListener('webglcontextrestored', onContextRestored);
      domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onWindowResize);
    });
  }

  public triggerPowerOff(): void {
    if (this.shuttingDown || this.completed) {
      return;
    }
    this.shuttingDown = true;
    this.deps.haptics.pulse([18, 30, 14]);
    this.deps.audio.stopSingleLoop();
    this.deps.audio.playSfx('crt-power-off', { volume: 0.85 });

    if (this.powerLedMaterial) {
      this.powerLedMaterial.color.set('#450A0A');
      this.powerLedMaterial.emissive.set('#000000');
      this.powerLedMaterial.emissiveIntensity = 0;
    }
    if (this.hintEl) {
      this.hintEl.style.opacity = '0';
    }
  }

  private createFallbackScreenCanvas(cssWidth: number, cssHeight: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    const { ctx } = configureCanvas2D(c, cssWidth, cssHeight);
    ctx.fillStyle = '#0F1D36';
    ctx.fillRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = '#FCA5A5';
    ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('AWARIA TERMINALA WERYFIKACJI (500)', cssWidth / 2, cssHeight * 0.45);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('BRAK SYGNAŁU — WYMAGANY RESTART ZASILANIA', cssWidth / 2, cssHeight * 0.50);
    this.fallbackCanvas = c;
    return c;
  }

  private disposeMaterialTextures(mat: THREE.Material): void {
    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.map?.dispose();
      mat.roughnessMap?.dispose();
      mat.aoMap?.dispose();
      mat.normalMap?.dispose();
      mat.emissiveMap?.dispose();
    } else if (mat instanceof THREE.ShaderMaterial) {
      for (const uniform of Object.values(mat.uniforms)) {
        if (uniform && uniform.value instanceof THREE.Texture) {
          uniform.value.dispose();
        }
      }
    }
  }
}
