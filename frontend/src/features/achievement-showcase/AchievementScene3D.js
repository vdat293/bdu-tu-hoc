/**
 * Engine trình chiếu 9:16 bằng Three.js (nạp động `import('three')`)
 * theo phong cách Bright Ivory-Pearl Luxury & Official BDU Banner Morph:
 *  - Act 1 (0.00-2.78s): Logo BDU 3D ban đầu (`logo-hao-quang-transparent.png`) xuất hiện
 *    giữa khung hình -> trượt mượt sang trái đồng thời mở liền mạch từng chữ của Banner
 *    chính thống (`logo-bdu-eng.png`) gắn chặt ngay sát mép phải logo từ chữ đầu đến hết
 *    chữ -> quét 1 vệt sáng hợp nhất qua cả logo + chữ -> tan nhẹ sang Act 2.
 *  - Act 2 (2.68-4.72s): Dải chữ ký tay 3D vẽ từng nét bằng mực bút máy / ánh kim đậm
 *    trên nền trắng ngà kèm tia sáng bám đầu ngòi & vệt sáng xác thực.
 *  - Act 3 (4.68-5.85s): Chữ ký lướt trên quỹ đạo mượt về đúng từng pixel của ô chân thẻ
 *    đồng thời thẻ 9:16 pre-bake vén màn ánh kim từ trên xuống ngay phía sau (0 lag, 0 chồng đôi).
 *  - Act 4 (5.80s+):     Thẻ tổng quan 9:16 nền trắng ngà ổn định 60fps + ánh ngọc trai
 *    holographic tương tác nghiêng 3D theo con trỏ.
 */

import { getTierTheme } from './achievementData.js';
import {
  CARD_HEIGHT,
  CARD_SIGNATURE_BOX,
  CARD_WIDTH,
  createOfficialBannerWordmarkCanvas,
  OFFICIAL_BANNER_CROP,
  preloadShowcaseAssets,
  renderAchievementCardCanvas,
  renderFallback2DFrame
} from './cardCanvasRenderer.js';
import { getPenStyleMeta, prepareSignatureForPlayback, sampleSignatureProgress } from './signatureMath.js';
import { evaluateTimeline, OVERVIEW_SETTLED_SEC } from './timeline.js';

const STAGE_ASPECT = 9 / 16;
const CAMERA_FOV = 36;
const CAMERA_Z = 7.6;
// Phủ trọn 100% khung nhìn 9:16 tại z=0 -> khớp tuyệt đối PNG xuất ra, không hở khe viền kép
const CARD_WORLD_H = 2 * CAMERA_Z * Math.tan((CAMERA_FOV * Math.PI) / 360);
const CARD_WORLD_W = CARD_WORLD_H * STAGE_ASPECT;
const MAX_DPR = 2;
const IDLE_WAVE_FRAME_MS = 1000 / 30;

// Khớp từng pixel giữa chữ ký 3D đang lướt và ô "CHỮ KÝ SINH VIÊN" trên mặt thẻ 9:16
const SIG_BOX_W = 2.15;
const SIG_BOX_H = SIG_BOX_W * (CARD_SIGNATURE_BOX.height / CARD_SIGNATURE_BOX.width);
const SIG_DOCK_X = (((CARD_SIGNATURE_BOX.x + CARD_SIGNATURE_BOX.width / 2) / CARD_WIDTH) - 0.5) * CARD_WORLD_W;
const SIG_DOCK_Y = (0.5 - ((CARD_SIGNATURE_BOX.y + CARD_SIGNATURE_BOX.height / 2) / CARD_HEIGHT)) * CARD_WORLD_H;
const SIG_DOCK_SCALE = ((CARD_SIGNATURE_BOX.width / CARD_WIDTH) * CARD_WORLD_W) / SIG_BOX_W;

// Căn tỷ lệ chuẩn 1:1 giữa Logo BDU 3D ban đầu (`logo-hao-quang-transparent.png`)
// và phần chữ chính thống cắt từ `logo-bdu-eng.png` — chữ luôn gắn liền sát mép phải logo:
const BANNER_WORLD_TOTAL_W = 2.42;
const BANNER_UNIT_PER_PX = BANNER_WORLD_TOTAL_W / OFFICIAL_BANNER_CROP.fullWidthPx;
const MEDALLION_BASE_RADIUS = 0.62;
const MORPHED_LOGO_SCALE = (OFFICIAL_BANNER_CROP.crestSizePx * BANNER_UNIT_PER_PX) / (MEDALLION_BASE_RADIUS * 2);
const MORPHED_LOGO_X = OFFICIAL_BANNER_CROP.crestOffsetFromCenterPx * BANNER_UNIT_PER_PX;
const WORDMARK_WORLD_W = OFFICIAL_BANNER_CROP.sw * BANNER_UNIT_PER_PX;
const WORDMARK_WORLD_H = OFFICIAL_BANNER_CROP.sh * BANNER_UNIT_PER_PX;
const WORDMARK_TARGET_X = OFFICIAL_BANNER_CROP.wordmarkOffsetFromCenterPx * BANNER_UNIT_PER_PX;
const CREST_TO_WORDMARK_GAP = (WORDMARK_TARGET_X - WORDMARK_WORLD_W * 0.5)
  - (MORPHED_LOGO_X + MEDALLION_BASE_RADIUS * MORPHED_LOGO_SCALE);

function shouldReduceMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function linearColorVec3(THREE, hexColor) {
  const c = new THREE.Color(hexColor);
  return new THREE.Vector3(c.r, c.g, c.b);
}

function createGlowSpriteTexture(THREE, hexColor = '#D97706') {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    g.addColorStop(0.28, hexColor);
    g.addColorStop(0.65, 'rgba(217, 119, 6, 0.18)');
    g.addColorStop(1, 'rgba(217, 119, 6, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSignatureCaptionTexture(THREE, theme, labelText) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "800 32px 'Space Grotesk', 'Manrope', sans-serif";
    ctx.fillStyle = theme.accentRich;
    ctx.fillText(labelText, 512, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSignatureRibbonGeometry(THREE, prepared, boxWidth = 2.15, boxHeight = 0.9) {
  if (!prepared || !prepared.strokes.length) return null;

  const positions = [];
  const progresses = [];
  const uvs = [];
  const indices = [];

  const baseHalfWidth = (0.011 + (prepared.strokeWidth || 3.5) * 0.0026);
  let vertexOffset = 0;

  for (const stroke of prepared.strokes) {
    const pts = stroke.points;
    if (pts.length < 2) continue;
    const spanP = Math.max(1e-5, stroke.endP - stroke.startP);

    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];

      const cx = (p.x - 0.5) * boxWidth;
      const cy = (0.5 - p.y) * boxHeight;

      let tx = (next.x - prev.x) * boxWidth;
      let ty = -(next.y - prev.y) * boxHeight;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;

      const nx = -ty;
      const ny = tx;
      const hw = baseHalfWidth * (p.w || 0.85);
      const localP = stroke.cumLengths[i] / stroke.length;
      const globalP = stroke.startP + localP * spanP;

      positions.push(cx + nx * hw, cy + ny * hw, 0);
      positions.push(cx - nx * hw, cy - ny * hw, 0);
      progresses.push(globalP, globalP);
      uvs.push(localP, 0, localP, 1);

      if (i > 0) {
        const a = vertexOffset + (i - 1) * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    vertexOffset += pts.length * 2;
  }

  if (!indices.length) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aProgress', new THREE.Float32BufferAttribute(progresses, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

async function createFallback2DStage({ host, profile, signature, displayOptions, onStateChange, startSettled = false }) {
  const assets = await preloadShowcaseAssets(profile);
  const bannerCanvas = createOfficialBannerWordmarkCanvas(assets.bannerImg);
  const preparedSignature = prepareSignatureForPlayback(signature);

  // Pre-bake thẻ 1080×1920 1 lần duy nhất giống bản WebGL để chế độ fallback 2D cũng chạy 60fps
  const staticCardCanvas = document.createElement('canvas');
  staticCardCanvas.width = CARD_WIDTH;
  staticCardCanvas.height = CARD_HEIGHT;

  const canvas = document.createElement('canvas');
  canvas.className = 'achv-stage-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);

  let currentOptions = { ...displayOptions };
  const bakeFallbackCard = () => {
    renderAchievementCardCanvas(staticCardCanvas, profile, {
      signature,
      assets,
      statsCount: 1,
      displayOptions: currentOptions,
      includeBackdrop: true
    });
  };
  bakeFallbackCard();
  const calmMotion = shouldReduceMotion();
  let elapsed = startSettled ? OVERVIEW_SETTLED_SEC : 0;
  let paused = false;
  let disposed = false;
  let isVisible = typeof document !== 'undefined' ? !document.hidden : true;
  let lastNow = 0;
  let rafId = 0;
  let exportSize = null;
  let lastReportedAct = '';

  const resize = () => {
    if (exportSize) {
      if (canvas.width !== exportSize.width || canvas.height !== exportSize.height) {
        canvas.width = exportSize.width;
        canvas.height = exportSize.height;
      }
      return;
    }
    const rectW = Math.max(240, host.clientWidth || 360);
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const targetW = Math.round(rectW * dpr);
    const targetH = Math.round(targetW * (16 / 9));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  };

  const renderNow = () => {
    resize();
    renderFallback2DFrame(canvas, {
      profile,
      preparedSignature,
      signatureRaw: signature,
      assets,
      bannerCanvas,
      staticCardCanvas,
      displayOptions: currentOptions,
      elapsedSec: elapsed
    });
    const tl = evaluateTimeline(elapsed, { hasSignature: Boolean(preparedSignature) });
    if (tl.activeAct !== lastReportedAct) {
      lastReportedAct = tl.activeAct;
      onStateChange?.(tl);
    }
  };

  const stopLoop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastNow = 0;
  };

  const canAnimate = () => !disposed && isVisible && !paused && (!calmMotion || elapsed < OVERVIEW_SETTLED_SEC);

  const startLoop = () => {
    if (!canAnimate() || rafId) return;
    lastNow = 0;
    rafId = window.requestAnimationFrame(loop);
  };

  const syncLoop = () => {
    if (canAnimate()) startLoop();
    else stopLoop();
  };

  function loop(now) {
    if (!canAnimate()) {
      rafId = 0;
      return;
    }
    const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0.016;
    elapsed += dt;
    lastNow = now;
    renderNow();
    if (canAnimate()) {
      rafId = window.requestAnimationFrame(loop);
    } else {
      rafId = 0;
    }
  }

  const onVisibilityChange = () => {
    isVisible = !document.hidden;
    syncLoop();
  };

  const onResize = () => {
    resize();
    if (!rafId) renderNow();
  };

  const ro = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(onResize) : null;
  ro?.observe(host);
  document.addEventListener('visibilitychange', onVisibilityChange);
  renderNow();
  syncLoop();

  return {
    mode: 'canvas2d',
    getCanvas: () => canvas,
    getElapsed: () => elapsed,
    playFromStart: () => {
      elapsed = 0;
      paused = false;
      lastNow = 0;
      lastReportedAct = '';
      renderNow();
      syncLoop();
    },
    seek: (sec) => {
      elapsed = Math.max(0, Number(sec) || 0);
      lastNow = 0;
      renderNow();
      syncLoop();
    },
    setPaused: (value) => {
      paused = Boolean(value);
      lastNow = 0;
      syncLoop();
    },
    setExportResolution: (width, height) => {
      exportSize = { width, height };
      renderNow();
    },
    restoreResponsiveSize: () => {
      exportSize = null;
      resize();
      renderNow();
    },
    updateDisplayOptions: (nextOpts) => {
      currentOptions = { ...currentOptions, ...nextOpts };
      bakeFallbackCard();
      renderNow();
    },
    dispose: () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      ro?.disconnect();
      if (canvas.parentNode === host) host.removeChild(canvas);
    }
  };
}

export async function createAchievementStage({
  host,
  profile,
  signature = null,
  displayOptions = {},
  onStateChange,
  onModeResolved,
  startSettled = false
}) {
  const calmMotion = shouldReduceMotion();
  const initialSettled = startSettled || calmMotion;

  let THREE;
  try {
    THREE = await import('three');
  } catch {
    onModeResolved?.('canvas2d');
    return createFallback2DStage({
      host, profile, signature, displayOptions, onStateChange, startSettled: initialSettled
    });
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'default'
    });
  } catch {
    onModeResolved?.('canvas2d');
    return createFallback2DStage({
      host, profile, signature, displayOptions, onStateChange, startSettled: initialSettled
    });
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const canvas = renderer.domElement;
  canvas.className = 'achv-stage-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  onModeResolved?.('webgl');

  const assets = await preloadShowcaseAssets(profile);
  const theme = profile.theme || getTierTheme(profile.tier);
  const preparedSignature = prepareSignatureForPlayback(signature);
  const penMeta = getPenStyleMeta(signature?.penStyle || 'obsidian-ink');
  const accentVec = linearColorVec3(THREE, theme.accent2 || '#D97706');
  const secondaryVec = linearColorVec3(THREE, theme.accent || '#B45309');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, STAGE_ASPECT, 0.1, 40);
  camera.position.set(0, 0, CAMERA_Z);

  // Ánh sáng studio sáng thanh lịch cho huy hiệu kim loại 3D & cạnh thẻ
  scene.add(new THREE.AmbientLight(0xffffff, 1.35));
  const keyLight = new THREE.DirectionalLight(0xfff9eb, 1.45);
  keyLight.position.set(2.4, 3.2, 5.4);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(new THREE.Color(theme.accent2), 0.75);
  rimLight.position.set(-2.6, -1.5, 3.0);
  scene.add(rimLight);

  const disposables = [];
  const track = (item) => { disposables.push(item); return item; };

  // =========================================================================
  // 1. BACKDROP SHADER — Luminous Warm Pearl-Ivory Silk
  // =========================================================================
  const bgMat = track(new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uPulse: { value: 0 },
      uBgLight: { value: new THREE.Color(theme.bgLight) },
      uBgMid: { value: new THREE.Color(theme.bgMid) },
      uBgEdge: { value: new THREE.Color(theme.bgEdge) },
      uAccent: { value: accentVec }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPulse;
      uniform vec3 uBgLight;
      uniform vec3 uBgMid;
      uniform vec3 uBgEdge;
      uniform vec3 uAccent;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv - vec2(0.5, 0.56);
        float d = length(vec2(p.x * 0.9, p.y * 1.38));
        vec3 col = mix(uBgLight, uBgMid, smoothstep(0.0, 0.65, d));
        col = mix(col, uBgEdge, smoothstep(0.58, 1.05, d));

        // Gợn lụa ánh kim rất dịu trên nền trắng ngà
        float silk = sin(vUv.x * 4.5 + uTime * 0.45 + vUv.y * 2.2) * 0.5 + 0.5;
        float silk2 = cos(vUv.y * 3.8 - uTime * 0.35 - vUv.x * 2.4) * 0.5 + 0.5;
        float shimmer = pow(silk * silk2, 2.5) * (1.0 - smoothstep(0.15, 0.95, d));
        col = mix(col, uAccent * 0.35 + vec3(0.68), shimmer * 0.12);

        // Sóng sáng lan tỏa nhẹ khi logo vào / shockwave
        float ringGlow = exp(-abs(d - uPulse * 0.92) * 9.0) * (1.0 - uPulse) * 0.22;
        col = mix(col, vec3(1.0), ringGlow);

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `
  }));
  const bgPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(14, 24)), bgMat);
  bgPlane.position.set(0, 0, -9);
  scene.add(bgPlane);

  // =========================================================================
  // 2. FLOATING 3D GOLDEN DUST PARTICLES (Hiển thị rõ nét trên nền sáng)
  // =========================================================================
  const PARTICLE_COUNT = 260;
  const pPos = new Float32Array(PARTICLE_COUNT * 3);
  const pSeed = new Float32Array(PARTICLE_COUNT * 4);
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const rad = 0.28 + Math.random() * 2.3;
    pPos[i * 3] = Math.cos(angle) * rad * 0.85;
    pPos[i * 3 + 1] = (Math.random() - 0.5) * 5.6;
    pPos[i * 3 + 2] = -3.8 + Math.random() * 5.2;
    pSeed[i * 4] = angle;
    pSeed[i * 4 + 1] = rad;
    pSeed[i * 4 + 2] = 0.35 + Math.random() * 0.85;
    pSeed[i * 4 + 3] = 0.65 + Math.random() * 1.25;
  }
  const particleGeo = track(new THREE.BufferGeometry());
  particleGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  particleGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 4));

  const particleMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uVortex: { value: 0 },
      uBurst: { value: 0 },
      uDissolveLift: { value: 0 },
      uColorA: { value: accentVec },
      uColorB: { value: secondaryVec },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, MAX_DPR) }
    },
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uVortex;
      uniform float uBurst;
      uniform float uDissolveLift;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vMix;

      void main() {
        vec3 pos = position;
        float speed = aSeed.z;
        float angle = aSeed.x + uTime * 0.28 * speed;

        pos.x += cos(angle) * 0.14;
        pos.y += sin(uTime * 0.42 * speed + aSeed.x) * 0.15 + uDissolveLift * 0.6 * speed;
        pos.xy *= mix(1.0, 0.52, uVortex * 0.55);

        vec2 radialDir = normalize(pos.xy + vec2(0.0001));
        pos.xy += radialDir * uBurst * (1.1 + aSeed.y * 0.5);

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float twinkle = 0.45 + 0.55 * sin(uTime * 2.5 * speed + aSeed.x * 5.0);
        vAlpha = twinkle * (0.48 + uBurst * 0.4);
        vMix = fract(aSeed.x * 1.7);
        gl_PointSize = (18.0 * aSeed.w * uPixelRatio) / max(1.5, -mvPosition.z);
      }
    `,
    fragmentShader: `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying float vAlpha;
      varying float vMix;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float soft = pow(1.0 - d * 2.0, 1.8);
        vec3 col = mix(uColorA, uColorB, vMix);
        gl_FragColor = vec4(col, soft * vAlpha * 0.65);
        #include <colorspace_fragment>
      }
    `
  }));
  const particleField = new THREE.Points(particleGeo, particleMat);
  scene.add(particleField);

  // =========================================================================
  // 3. ACT 1 — LOGO 3D BAN ĐẦU MỞ LIỀN MẠCH TỪ MÉP LOGO QUA HẾT CHỮ BANNER
  // =========================================================================
  const introGroup = new THREE.Group();
  scene.add(introGroup);

  const logoTexture = assets.logoImg ? track(new THREE.Texture(assets.logoImg)) : null;
  if (logoTexture) {
    logoTexture.colorSpace = THREE.SRGBColorSpace;
    logoTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);
    logoTexture.needsUpdate = true;
  }

  const logoMedallionGroup = new THREE.Group();
  introGroup.add(logoMedallionGroup);

  const rimGeo = track(new THREE.CylinderGeometry(MEDALLION_BASE_RADIUS, MEDALLION_BASE_RADIUS, 0.072, 64, 1, true));
  rimGeo.rotateX(Math.PI / 2);
  const rimMat = track(new THREE.MeshStandardMaterial({
    color: new THREE.Color('#D97706'),
    metalness: 0.82,
    roughness: 0.25,
    transparent: true,
    opacity: 1
  }));
  const medallionRim = new THREE.Mesh(rimGeo, rimMat);
  logoMedallionGroup.add(medallionRim);

  // Shader Logo 3D dùng chung không gian tọa độ thế giới (vWorldPos) cho vệt sheen & dissolve
  // để Logo + Chữ hòa làm MỘT khối Banner thống nhất hoàn hảo sau khi mở ra
  const logoFaceMat = track(new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: logoTexture },
      uHasMap: { value: logoTexture ? 1 : 0 },
      uAccent: { value: accentVec },
      uSheenX: { value: -3.0 },
      uSheenActive: { value: 0 },
      uDissolve: { value: 0 },
      uOpacity: { value: 1 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec2 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xy;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform vec3 uAccent;
      uniform float uSheenX;
      uniform float uSheenActive;
      uniform float uDissolve;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec2 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      void main() {
        vec4 tex = uHasMap > 0.5 ? texture2D(uMap, vUv) : vec4(uAccent, 1.0);
        if (tex.a < 0.05) discard;

        // Đồng bộ 1:1 hướng tan hạt theo tọa độ thế giới với dòng chữ Banner
        vec2 normPos = vec2((vWorldPos.x + 1.3) / 2.6, clamp((vWorldPos.y + 0.5) / 1.0, 0.0, 1.0));
        float n = hash21(floor(normPos * vec2(68.0, 28.0))) * 0.55 + (1.0 - normPos.y) * 0.45;
        float thresh = uDissolve * 1.24 - 0.12;
        float alphaFade = uDissolve <= 0.001 ? 1.0 : smoothstep(thresh - 0.08, thresh + 0.08, n);
        float edgeGlow = (1.0 - smoothstep(0.0, 0.14, abs(n - thresh))) * step(0.005, uDissolve);

        // Vệt sáng hợp nhất quét liên tục từ Logo đi thẳng qua hết dòng chữ
        float sheenDist = (vWorldPos.x + vWorldPos.y * 0.25) - uSheenX;
        float sheen = exp(-sheenDist * sheenDist * 14.0) * 0.44 * uSheenActive;

        vec3 col = tex.rgb + vec3(1.0, 0.97, 0.88) * sheen + uAccent * edgeGlow * 0.75;
        float finalAlpha = tex.a * alphaFade * uOpacity * (1.0 - uDissolve * 0.35);
        if (finalAlpha < 0.01) discard;
        gl_FragColor = vec4(col, finalAlpha);
        #include <colorspace_fragment>
      }
    `
  }));

  const frontFace = new THREE.Mesh(track(new THREE.CircleGeometry(MEDALLION_BASE_RADIUS, 64)), logoFaceMat);
  frontFace.position.z = 0.038;
  logoMedallionGroup.add(frontFace);

  const backFace = new THREE.Mesh(track(new THREE.CircleGeometry(MEDALLION_BASE_RADIUS, 64)), logoFaceMat);
  backFace.position.z = -0.038;
  backFace.rotation.y = Math.PI;
  logoMedallionGroup.add(backFace);

  // Vòng ánh kim mảnh bao quanh huy hiệu lúc xuất hiện đơn (tan sạch khi kéo mở chữ)
  const haloOuterMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(theme.accent2),
    transparent: true,
    opacity: 0.4,
    side: THREE.DoubleSide,
    depthWrite: false
  }));
  const haloOuter = new THREE.Mesh(track(new THREE.RingGeometry(0.71, 0.734, 64)), haloOuterMat);
  haloOuter.position.z = -0.06;
  logoMedallionGroup.add(haloOuter);

  const haloInnerMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(theme.accent),
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false
  }));
  const haloInner = new THREE.Mesh(track(new THREE.RingGeometry(0.81, 0.828, 64)), haloInnerMat);
  haloInner.position.z = -0.09;
  logoMedallionGroup.add(haloInner);

  // Phần chữ CHÍNH THỐNG cắt từ `logo-bdu-eng.png` — gắn liền ngay sát mép phải của Logo 3D
  // và mở mượt liên tục từ chữ đầu tiên đến hết chữ ngay khi Logo trượt sang trái
  const officialWordmarkCanvas = createOfficialBannerWordmarkCanvas(assets.bannerImg);
  const bannerTexture = track(new THREE.CanvasTexture(officialWordmarkCanvas));
  bannerTexture.colorSpace = THREE.SRGBColorSpace;
  bannerTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);

  const bannerGeo = track(new THREE.PlaneGeometry(WORDMARK_WORLD_W, WORDMARK_WORLD_H, 20, 1));
  const bannerMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMap: { value: bannerTexture },
      uAccent: { value: accentVec },
      uReveal: { value: 0 },
      uSheenX: { value: -3.0 },
      uSheenActive: { value: 0 },
      uDissolve: { value: 0 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec2 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xy;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uAccent;
      uniform float uReveal;
      uniform float uSheenX;
      uniform float uSheenActive;
      uniform float uDissolve;
      varying vec2 vUv;
      varying vec2 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      void main() {
        float frontier = uReveal * 1.08 - 0.04;
        float revealMask = uReveal <= 0.001
          ? 0.0
          : (1.0 - smoothstep(frontier - 0.045, frontier + 0.045, vUv.x));
        if (revealMask < 0.008) discard;

        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.02) discard;

        // Vệt sáng ánh kim dẫn đầu mũi mở chữ đang chạy từ mép logo sang phải
        float sweepActive = step(0.01, uReveal) * (1.0 - smoothstep(0.92, 1.0, uReveal));
        float leadGlow = (1.0 - smoothstep(0.0, 0.09, abs(vUv.x - frontier))) * sweepActive;

        // Vệt sáng hợp nhất quét liên tục từ Logo đi thẳng qua hết dòng chữ
        float sheenDist = (vWorldPos.x + vWorldPos.y * 0.25) - uSheenX;
        float sheenBand = exp(-sheenDist * sheenDist * 14.0) * 0.36 * uSheenActive;

        // Đồng bộ 1:1 hướng tan hạt theo tọa độ thế giới với Logo 3D
        vec2 normPos = vec2((vWorldPos.x + 1.3) / 2.6, clamp((vWorldPos.y + 0.5) / 1.0, 0.0, 1.0));
        float n = hash21(floor(normPos * vec2(68.0, 28.0))) * 0.55 + (1.0 - normPos.y) * 0.45;
        float thresh = uDissolve * 1.24 - 0.12;
        float dissolveMask = uDissolve <= 0.001 ? 1.0 : smoothstep(thresh - 0.08, thresh + 0.08, n);
        float dEdge = (1.0 - smoothstep(0.0, 0.14, abs(n - thresh))) * step(0.005, uDissolve);

        vec3 col = tex.rgb
          + mix(vec3(1.0), uAccent, 0.45) * leadGlow * 0.45
          + vec3(1.0, 0.96, 0.85) * sheenBand
          + uAccent * dEdge * 0.65;
        float alpha = tex.a * revealMask * dissolveMask * (1.0 - uDissolve * 0.38);
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `
  }));
  const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
  introGroup.add(bannerMesh);

  // Tia sáng mảnh đồng hành ngay mũi mở chữ từ mép phải Logo chạy tới hết dòng chữ
  const sweepFlareTex = track(createGlowSpriteTexture(THREE, theme.accent2));
  const sweepFlareMat = track(new THREE.SpriteMaterial({
    map: sweepFlareTex,
    transparent: true,
    opacity: 0,
    depthWrite: false
  }));
  const sweepFlare = new THREE.Sprite(sweepFlareMat);
  sweepFlare.scale.set(0.28, 0.66, 1);
  introGroup.add(sweepFlare);

  // =========================================================================
  // 4. ACT 2 — 3D HANDWRITTEN SIGNATURE RIBBON + NIB SPARKS
  // =========================================================================
  const sigGroup = new THREE.Group();
  sigGroup.visible = false;
  scene.add(sigGroup);

  const sigGeo = buildSignatureRibbonGeometry(THREE, preparedSignature, SIG_BOX_W, SIG_BOX_H);
  let sigMat = null;
  if (sigGeo) {
    track(sigGeo);
    sigMat = track(new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uDraw: { value: 0 },
        uSweep: { value: 0 },
        uOpacity: { value: 1 },
        uColorStart: { value: new THREE.Color(penMeta.stops[0]) },
        uColorMid: { value: new THREE.Color(penMeta.stops[1]) },
        uColorEnd: { value: new THREE.Color(penMeta.stops[2]) },
        uGlowAccent: { value: accentVec }
      },
      vertexShader: `
        attribute float aProgress;
        varying float vProgress;
        varying vec2 vUv;
        void main() {
          vProgress = aProgress;
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uDraw;
        uniform float uSweep;
        uniform float uOpacity;
        uniform vec3 uColorStart;
        uniform vec3 uColorMid;
        uniform vec3 uColorEnd;
        uniform vec3 uGlowAccent;
        varying float vProgress;
        varying vec2 vUv;

        void main() {
          if (vProgress > uDraw) discard;
          float core = 1.0 - abs(vUv.y - 0.5) * 2.0;
          float edgeSoft = smoothstep(0.0, 0.25, core);

          vec3 baseCol = mix(uColorStart, uColorMid, smoothstep(0.0, 0.55, vProgress));
          baseCol = mix(baseCol, uColorEnd, smoothstep(0.55, 1.0, vProgress));

          float tipHot = exp(-pow((uDraw - vProgress) * 32.0, 2.0)) * step(uDraw, 0.995);
          float sweepGlow = exp(-pow((vProgress - uSweep) * 10.0, 2.0)) * step(0.01, uSweep) * step(uSweep, 0.99);

          vec3 col = mix(baseCol, uGlowAccent, clamp(tipHot * 0.75 + sweepGlow * 0.65, 0.0, 0.85));
          gl_FragColor = vec4(col, edgeSoft * uOpacity);
          #include <colorspace_fragment>
        }
      `
    }));
    const sigMesh = new THREE.Mesh(sigGeo, sigMat);
    sigMesh.position.z = 0.004;
    sigMesh.renderOrder = 20;
    sigGroup.add(sigMesh);
  }

  const sigCaptionTex = track(createSignatureCaptionTexture(THREE, theme, 'XÁC THỰC DẤU ẤN CÁ NHÂN'));
  const sigCaptionMat = track(new THREE.MeshBasicMaterial({
    map: sigCaptionTex,
    transparent: true,
    opacity: 0,
    depthWrite: false
  }));
  const sigCaptionMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(2.3, 0.28)), sigCaptionMat);
  sigCaptionMesh.position.set(0, 0.78, 0.05);
  sigGroup.add(sigCaptionMesh);

  const glowSpriteTex = track(createGlowSpriteTexture(THREE, theme.accent2));
  const nibFlareMat = track(new THREE.SpriteMaterial({
    map: glowSpriteTex,
    transparent: true,
    opacity: 0,
    depthWrite: false
  }));
  const nibFlare = new THREE.Sprite(nibFlareMat);
  nibFlare.scale.set(0.36, 0.36, 1);
  sigGroup.add(nibFlare);

  const SPARK_COUNT = 75;
  const sparkPos = new Float32Array(SPARK_COUNT * 3);
  const sparkLife = new Float32Array(SPARK_COUNT);
  const sparks = Array.from({ length: SPARK_COUNT }, () => ({
    x: 0, y: 0, z: 0.12, vx: 0, vy: 0, life: 0, maxLife: 0.5
  }));
  let sparkCursor = 0;

  const sparkGeo = track(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('aLife', new THREE.BufferAttribute(sparkLife, 1));

  const sparkMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uColor: { value: new THREE.Color(theme.accent2) },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, MAX_DPR) }
    },
    vertexShader: `
      attribute float aLife;
      uniform float uPixelRatio;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (22.0 * aLife * uPixelRatio) / max(1.0, -mv.z);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vLife;
      void main() {
        if (vLife <= 0.01) discard;
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float g = pow(1.0 - d * 2.0, 1.8);
        gl_FragColor = vec4(uColor, g * vLife * 0.85);
        #include <colorspace_fragment>
      }
    `
  }));
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sigGroup.add(sparkPoints);

  const emitNibSparks = (worldX, worldY, count = 3) => {
    for (let i = 0; i < count; i += 1) {
      const s = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % SPARK_COUNT;
      const a = Math.random() * Math.PI * 2;
      const spd = 0.25 + Math.random() * 0.65;
      s.x = worldX;
      s.y = worldY;
      s.z = 0.14 + (Math.random() - 0.5) * 0.06;
      s.vx = Math.cos(a) * spd;
      s.vy = Math.sin(a) * spd + 0.16;
      s.maxLife = 0.26 + Math.random() * 0.32;
      s.life = s.maxLife;
    }
  };

  // =========================================================================
  // 5. ACT 3 — GENTLE GOLDEN SEAL SHOCKWAVE
  // =========================================================================
  const shockMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uProgress: { value: 0 },
      uAccent: { value: accentVec }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform vec3 uAccent;
      varying vec2 vUv;
      void main() {
        if (uProgress <= 0.001 || uProgress >= 0.999) discard;
        float d = length(vUv - 0.5) * 2.0;
        float r = uProgress * 1.1;
        float ring = exp(-pow((d - r) * 16.0, 2.0));
        float innerRing = exp(-pow((d - r * 0.72) * 22.0, 2.0)) * 0.42;
        float alpha = (ring + innerRing) * (1.0 - uProgress) * 0.46;
        gl_FragColor = vec4(uAccent, alpha);
        #include <colorspace_fragment>
      }
    `
  }));
  const shockMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(5.2, 5.2)), shockMat);
  shockMesh.position.set(0, 0.06, 0.25);
  shockMesh.renderOrder = 15;
  scene.add(shockMesh);

  // =========================================================================
  // 6. ACT 4 — 3D PEARL-IVORY OVERVIEW CARD (PRE-BAKED 1 LẦN -> 60 FPS TUYỆT ĐỐI)
  // =========================================================================
  const cardGroup = new THREE.Group();
  cardGroup.visible = false;
  scene.add(cardGroup);

  // Vẽ sẵn canvas 1080×1920 ĐÚNG 1 LẦN trước khi phát (loại bỏ hoàn toàn lag texImage2D mỗi frame!)
  const cardCanvas = document.createElement('canvas');
  cardCanvas.width = CARD_WIDTH;
  cardCanvas.height = CARD_HEIGHT;
  let currentOptions = { ...displayOptions };

  const cardTexture = track(new THREE.CanvasTexture(cardCanvas));
  cardTexture.colorSpace = THREE.SRGBColorSpace;
  cardTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);

  const bakeStaticCard = () => {
    renderAchievementCardCanvas(cardCanvas, profile, {
      signature,
      assets,
      statsCount: 1,
      displayOptions: currentOptions,
      includeBackdrop: true
    });
    cardTexture.needsUpdate = true;
  };
  bakeStaticCard();

  // Shader vén màn ánh kim từ trên xuống (khớp đúng nhịp chữ ký lướt xuống chân thẻ)
  // + phản xạ ánh ngọc trai tương tác góc nghiêng trong cùng 1 pass GPU siêu mượt
  const cardFrontMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uMap: { value: cardTexture },
      uUnveil: { value: initialSettled ? 1 : 0 },
      uOpacity: { value: initialSettled ? 1 : 0 },
      uFinishSheen: { value: 0 },
      uTilt: { value: new THREE.Vector2(0, 0) },
      uAccent: { value: accentVec }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uUnveil;
      uniform float uOpacity;
      uniform float uFinishSheen;
      uniform vec2 uTilt;
      uniform vec3 uAccent;
      varying vec2 vUv;

      void main() {
        // Vén mượt từ trên (vUv.y = 1) xuống đáy (vUv.y = 0) để khu vực chân thẻ
        // vừa mở ra đúng tích tắc chữ ký 3D lướt chạm vị trí đóng dấu
        float topDown = 1.0 - vUv.y;
        float cut = uUnveil * 1.18 - 0.09;
        float mask = uUnveil >= 0.999 ? 1.0 : (1.0 - smoothstep(cut - 0.08, cut + 0.08, topDown));
        if (mask < 0.005 || uOpacity < 0.005) discard;

        vec4 tex = texture2D(uMap, vUv);

        // Đường ánh kim mảnh dẫn đầu rèm vén màn
        float edgeDist = abs(topDown - cut);
        float veilEdge = (1.0 - smoothstep(0.0, 0.055, edgeDist)) * step(0.01, uUnveil) * step(uUnveil, 0.99);

        // Vệt sáng xác nhận quét chéo sau khi chữ ký khóa vào chân thẻ
        float diagFinish = (vUv.x * 0.75 + (1.0 - vUv.y) * 0.65) - (uFinishSheen * 1.7 - 0.35);
        float finishGlow = exp(-diagFinish * diagFinish * 36.0) * 0.24 * step(0.01, uFinishSheen) * step(uFinishSheen, 0.99);

        // Ánh ngọc trai nhẹ phản hồi nghiêng chuột
        float diagTilt = (vUv.x * 0.85 + vUv.y * 0.55) - (0.68 + uTilt.x * 0.45 - uTilt.y * 0.25);
        float foil = exp(-diagTilt * diagTilt * 28.0) * 0.16;

        vec3 col = mix(tex.rgb, mix(vec3(1.0), uAccent, 0.35), clamp(veilEdge * 0.42 + finishGlow + foil, 0.0, 0.55));
        gl_FragColor = vec4(col, tex.a * mask * uOpacity);
        #include <colorspace_fragment>
      }
    `
  }));
  const cardFront = new THREE.Mesh(track(new THREE.PlaneGeometry(CARD_WORLD_W, CARD_WORLD_H)), cardFrontMat);
  cardFront.position.z = 0.002;
  cardFront.renderOrder = 10;
  cardGroup.add(cardFront);

  // =========================================================================
  // 7. VÒNG LẶP RENDER & TƯƠNG TÁC TILT
  // =========================================================================
  let elapsed = initialSettled ? OVERVIEW_SETTLED_SEC : 0;
  let paused = false;
  let lastNow = 0;
  let lastRenderAt = 0;
  let lastPointerMoveAt = 0;
  let rafId = 0;
  let exportSize = null;
  let disposed = false;
  let isVisible = typeof document !== 'undefined' ? !document.hidden : true;
  let lastReportedAct = '';
  const targetTilt = { x: 0, y: 0 };
  const smoothTilt = { x: 0, y: 0 };

  const resize = () => {
    if (disposed) return;
    if (exportSize) {
      renderer.setPixelRatio(1);
      renderer.setSize(exportSize.width, exportSize.height, false);
      camera.aspect = exportSize.width / exportSize.height;
      camera.updateProjectionMatrix();
      particleMat.uniforms.uPixelRatio.value = exportSize.width / 360;
      sparkMat.uniforms.uPixelRatio.value = exportSize.width / 360;
      return;
    }
    const width = Math.max(2, host.clientWidth || 360);
    const height = Math.max(2, host.clientHeight || Math.round(width * (16 / 9)));
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    particleMat.uniforms.uPixelRatio.value = dpr;
    sparkMat.uniforms.uPixelRatio.value = dpr;
  };

  const onPointerMove = (e) => {
    if (calmMotion || exportSize) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    lastPointerMoveAt = performance.now();
    targetTilt.x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    targetTilt.y = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
  };
  const onPointerLeave = () => {
    targetTilt.x = 0;
    targetTilt.y = 0;
  };

  const renderFrame = (dt) => {
    const tl = evaluateTimeline(elapsed, { hasSignature: Boolean(preparedSignature) });

    bgMat.uniforms.uTime.value = elapsed;
    bgMat.uniforms.uPulse.value = tl.activeAct === 'transition' ? tl.shockwave : (1 - tl.logoEnter) * 0.75;

    particleMat.uniforms.uTime.value = elapsed;
    particleMat.uniforms.uVortex.value = tl.introVisible ? (1 - tl.logoMorphToBanner) * (1 - tl.introDissolve) : 0;
    particleMat.uniforms.uBurst.value = tl.shockwave * (1 - tl.shockwave) * 3.0;
    particleMat.uniforms.uDissolveLift.value = tl.introVisible ? tl.introDissolve : 0;

    // Act 1: Logo BDU 3D ban đầu ở giữa -> trượt mượt sang trái và kéo mở liền mạch từng chữ
    // ngay sát mép phải của Logo (giữ toàn bộ cụm Logo + Chữ luôn cân tâm x=0 ở mọi khung hình!)
    introGroup.visible = tl.introVisible;
    if (tl.introVisible) {
      const m = tl.logoMorphToBanner;
      const d = tl.introDissolve;
      const enter = tl.logoEnter;
      const yPos = 0.05 + d * 0.12;
      const dissolveZ = -d * 0.28;

      // 1. Logo 3D ban đầu (`logo-hao-quang-transparent.png`)
      const logoScale = (0.30 + 0.70 * enter) * (1 - (1 - MORPHED_LOGO_SCALE) * m) * (1 + 0.04 * d);
      const logoX = MORPHED_LOGO_X * m;
      const logoRadiusNow = MEDALLION_BASE_RADIUS * logoScale;
      logoMedallionGroup.scale.setScalar(Math.max(0.01, logoScale));
      logoMedallionGroup.position.set(
        logoX,
        yPos,
        (1 - enter) * -2.6 + (1 - m) * 0.04 + dissolveZ
      );
      const introSpin = (1 - enter) * -Math.PI * 0.95;
      const idleSway = calmMotion ? 0 : Math.sin(elapsed * 1.9) * 0.07 * (1 - m);
      logoMedallionGroup.rotation.set(0.04 * (1 - m), introSpin + idleSway, 0);

      // Vệt sáng hợp nhất quét liên tục theo tọa độ thế giới từ trái Logo (-1.45) qua hết Chữ (+1.45)
      const sheenActive = tl.introSheen > 0.01 && tl.introSheen < 0.99 ? 1 : 0;
      const sheenX = -1.45 + tl.introSheen * 2.9;

      logoFaceMat.uniforms.uSheenX.value = sheenX;
      logoFaceMat.uniforms.uSheenActive.value = sheenActive;
      logoFaceMat.uniforms.uDissolve.value = d;
      logoFaceMat.uniforms.uOpacity.value = Math.min(1, enter * 1.45);
      rimMat.opacity = Math.max(0, (1 - m * 0.72) * (1 - d * 1.2) * Math.min(1, enter * 1.3));

      haloOuter.rotation.z = elapsed * 0.6;
      haloInner.rotation.z = -elapsed * 0.38;
      const haloAlpha = ((1 - m) ** 2) * (1 - d);
      haloOuterMat.opacity = 0.4 * haloAlpha;
      haloInnerMat.opacity = 0.26 * haloAlpha;

      // 2. Dòng chữ chính thống gắn liền trực tiếp ngay sát mép phải của Logo đang trượt:
      //    m = 0 -> ẩn sạch tại mép phải logo; m = 0..1 -> mở đều từng chữ giữ cân tâm x = 0!
      const wordmarkScale = (1 + 0.04 * d);
      const wordmarkLeftX = logoX + logoRadiusNow + CREST_TO_WORDMARK_GAP * m;
      const wordmarkCenterX = wordmarkLeftX + (WORDMARK_WORLD_W * wordmarkScale) * 0.5;

      bannerMesh.visible = tl.bannerUnmask > 0.004;
      bannerMesh.scale.setScalar(wordmarkScale);
      bannerMesh.position.set(wordmarkCenterX, yPos, dissolveZ);
      bannerMat.uniforms.uReveal.value = tl.bannerUnmask;
      bannerMat.uniforms.uSheenX.value = sheenX;
      bannerMat.uniforms.uSheenActive.value = sheenActive;
      bannerMat.uniforms.uDissolve.value = d;

      // Tia sáng mảnh đi ngay đầu mũi mở chữ từ mép logo qua tới ký tự cuối cùng
      const flareActive = tl.bannerUnmask > 0.01 && tl.bannerUnmask < 0.98 && d < 0.05;
      sweepFlare.visible = flareActive;
      if (flareActive) {
        const tipX = wordmarkLeftX + WORDMARK_WORLD_W * wordmarkScale * tl.bannerUnmask;
        sweepFlare.position.set(tipX, yPos, 0.04 + dissolveZ);
        const edgeFade = Math.min(1, tl.bannerUnmask * 5) * Math.min(1, (1 - tl.bannerUnmask) * 6);
        sweepFlareMat.opacity = 0.44 * edgeFade;
      } else {
        sweepFlareMat.opacity = 0;
      }
    }

    // Act 2 & 3: Chữ ký tay viết từng nét rồi lướt khít vào đúng ô chân thẻ (không nhảy, không chồng đôi)
    const aspectCover = Math.max(1, (camera.aspect || STAGE_ASPECT) / STAGE_ASPECT);
    sigGroup.visible = tl.signatureVisible && Boolean(sigMat);
    if (sigGroup.visible && sigMat) {
      const dock = tl.signatureDock;
      // Quỹ đạo cong nhẹ (arcZ) hướng thẳng vào tọa độ từng pixel (SIG_DOCK_X, SIG_DOCK_Y, SIG_DOCK_SCALE)
      const arcLiftZ = Math.sin(dock * Math.PI) * 0.24;
      sigGroup.position.set(
        SIG_DOCK_X * aspectCover * dock,
        0.06 * (1 - dock) + SIG_DOCK_Y * aspectCover * dock,
        0.14 * (1 - dock) + 0.004 * dock + arcLiftZ
      );
      sigGroup.scale.setScalar(1 - (1 - SIG_DOCK_SCALE * aspectCover) * dock);
      sigMat.uniforms.uDraw.value = tl.signatureDraw;
      sigMat.uniforms.uSweep.value = tl.signatureGlowSweep;
      sigMat.uniforms.uOpacity.value = tl.sigStageOpacity;
      sigCaptionMat.opacity = tl.sigStageOpacity * Math.max(0, 1 - dock * 2.8);

      const sampled = sampleSignatureProgress(preparedSignature, tl.signatureDraw);
      if (sampled.drawing && sampled.tip && dock < 0.05) {
        const tipX = (sampled.tip.x - 0.5) * SIG_BOX_W;
        const tipY = (0.5 - sampled.tip.y) * SIG_BOX_H;
        nibFlare.position.set(tipX, tipY, 0.18);
        nibFlareMat.opacity = 0.92;
        if (!paused) emitNibSparks(tipX, tipY, 3);
      } else {
        nibFlareMat.opacity = Math.max(0, nibFlareMat.opacity - dt * 6);
      }

      for (let i = 0; i < SPARK_COUNT; i += 1) {
        const s = sparks[i];
        if (s.life > 0) {
          s.life = Math.max(0, s.life - dt);
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.vy -= 0.9 * dt;
          sparkPos[i * 3] = s.x;
          sparkPos[i * 3 + 1] = s.y;
          sparkPos[i * 3 + 2] = s.z;
          sparkLife[i] = s.life / s.maxLife;
        } else {
          sparkLife[i] = 0;
        }
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkGeo.attributes.aLife.needsUpdate = true;
    }

    // Act 3: Sóng ánh kim dịu lan tỏa từ chữ ký (không chớp trắng, không giật FOV)
    shockMat.uniforms.uProgress.value = tl.shockwave;
    shockMesh.visible = tl.shockwave > 0.001 && tl.shockwave < 0.999;

    const targetFov = CAMERA_FOV + tl.cameraKick * 1.4;
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }

    // Act 4: Thẻ tổng quan 9:16 3D mở rèm ngay tại chỗ — 0 texImage2D upload -> 60 FPS tuyệt đối
    cardGroup.visible = tl.cardOpacity > 0.005;
    if (cardGroup.visible) {
      const enter = tl.cardEnter;

      smoothTilt.x = calmMotion || exportSize
        ? 0
        : THREE.MathUtils.damp(smoothTilt.x, tl.overviewInteractive ? targetTilt.x : 0, 5.5, dt);
      smoothTilt.y = calmMotion || exportSize
        ? 0
        : THREE.MathUtils.damp(smoothTilt.y, tl.overviewInteractive ? targetTilt.y : 0, 5.5, dt);

      const gentleWave = calmMotion || exportSize || !tl.overviewInteractive
        ? 0
        : Math.sin((elapsed - 5.95) * 1.05) * 0.012;

      // Phủ kín tuyệt đối khung 9:16 kể cả khi sai lệch làm tròn sub-pixel hay nghiêng nhẹ bằng chuột
      const tiltMag = Math.hypot(smoothTilt.x, smoothTilt.y) + Math.abs(gentleWave) * 2.2;
      const tiltCoverScale = 1 + tiltMag * 0.028;

      cardGroup.position.set(0, 0, (1 - enter) * -0.28);
      cardGroup.scale.setScalar((0.97 + 0.03 * enter) * aspectCover * tiltCoverScale);
      cardGroup.rotation.set(
        -smoothTilt.y * 0.032,
        smoothTilt.x * 0.042 + gentleWave * 0.5,
        0
      );

      cardFrontMat.uniforms.uUnveil.value = tl.cardUnveil;
      cardFrontMat.uniforms.uOpacity.value = tl.cardOpacity;
      cardFrontMat.uniforms.uFinishSheen.value = tl.cardFinishSheen;
      cardFrontMat.uniforms.uTilt.value.set(smoothTilt.x * 1.15 + gentleWave * 4, smoothTilt.y);
    }

    renderer.render(scene, camera);

    if (tl.activeAct !== lastReportedAct) {
      lastReportedAct = tl.activeAct;
      onStateChange?.(tl);
    }
  };

  const stopLoop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastNow = 0;
  };

  const canAnimate = () => !disposed && isVisible && !paused && (!calmMotion || elapsed < OVERVIEW_SETTLED_SEC);

  const startLoop = () => {
    if (!canAnimate() || rafId) return;
    lastNow = 0;
    lastRenderAt = 0;
    rafId = window.requestAnimationFrame(loop);
  };

  const syncLoop = () => {
    if (canAnimate()) startLoop();
    else stopLoop();
  };

  function loop(now) {
    if (!canAnimate()) {
      rafId = 0;
      return;
    }
    const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0.016;
    lastNow = now;
    elapsed += dt;

    const overviewSettledIdle = elapsed >= OVERVIEW_SETTLED_SEC
      && !exportSize
      && !calmMotion
      && now - lastPointerMoveAt > 1500
      && Math.hypot(smoothTilt.x, smoothTilt.y) < 0.002;

    if (!overviewSettledIdle || !lastRenderAt || now - lastRenderAt >= IDLE_WAVE_FRAME_MS - 1.5) {
      const renderDt = lastRenderAt ? Math.min((now - lastRenderAt) / 1000, 0.05) : dt;
      lastRenderAt = now;
      try {
        renderFrame(renderDt);
      } catch {
        // Bỏ qua lỗi frame đơn lẻ nếu GPU mất context
      }
    }

    if (canAnimate()) {
      rafId = window.requestAnimationFrame(loop);
    } else {
      rafId = 0;
    }
  }

  const onVisibilityChange = () => {
    isVisible = !document.hidden;
    syncLoop();
  };

  const onResize = () => {
    resize();
    if (!rafId) renderFrame(0.016);
  };

  const ro = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(onResize) : null;
  ro?.observe(host);
  canvas.addEventListener('pointermove', onPointerMove, { passive: true });
  canvas.addEventListener('pointerleave', onPointerLeave);
  document.addEventListener('visibilitychange', onVisibilityChange);

  resize();
  renderFrame(0.016);
  syncLoop();

  return {
    mode: 'webgl',
    getCanvas: () => canvas,
    getElapsed: () => elapsed,
    playFromStart: () => {
      elapsed = 0;
      paused = false;
      lastNow = 0;
      lastRenderAt = 0;
      lastReportedAct = '';
      targetTilt.x = 0;
      targetTilt.y = 0;
      renderFrame(0.016);
      syncLoop();
    },
    seek: (sec) => {
      elapsed = Math.max(0, Number(sec) || 0);
      lastNow = 0;
      lastRenderAt = 0;
      renderFrame(0.016);
      syncLoop();
    },
    setPaused: (value) => {
      paused = Boolean(value);
      lastNow = 0;
      syncLoop();
    },
    setExportResolution: (width, height) => {
      exportSize = { width, height };
      targetTilt.x = 0;
      targetTilt.y = 0;
      smoothTilt.x = 0;
      smoothTilt.y = 0;
      resize();
      renderFrame(0.016);
    },
    restoreResponsiveSize: () => {
      exportSize = null;
      resize();
      renderFrame(0.016);
    },
    updateDisplayOptions: (nextOpts) => {
      currentOptions = { ...currentOptions, ...nextOpts };
      bakeStaticCard();
      renderFrame(0.016);
    },
    dispose: () => {
      disposed = true;
      stopLoop();
      ro?.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      for (const item of disposables) {
        item?.dispose?.();
      }
      renderer.dispose();
      if (canvas.parentNode === host) host.removeChild(canvas);
    }
  };
}
