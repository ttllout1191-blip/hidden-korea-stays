/*
 * viewer3d.js — HKS #019 이제 부산 · 3D cutaway diorama viewer (시안)
 * ------------------------------------------------------------------
 * · Three.js r160 ESM + OrbitControls · 0원 · 로컬 벤더 우선(오프라인) → 실패 시 jsDelivr CDN 폴백
 * · 이 파일은 진입 버튼을 "눌렀을 때만" <script>로 지연 주입된다 (초기 로딩 0KB · 클래식 스크립트).
 *   내부에서 three.module.min.js + OrbitControls 를 로컬 vendor 에서 동적 import → 실패 시 CDN 폴백.
 * · stays.json #019 사실만 표현: 침대 1 · 슬라이딩 유리문/테라스 · 야외 히노끼탕(수증기·잔물결) · 바다 방향.
 *   치수·면적·평수 표기 없음. "배치 예시 · 공식 평면도 아님" 문구는 UI(preview.html)에서 4개 언어로 표시.
 */

(function () {
  'use strict';

// Resolve the vendored Three.js relative to THIS script file (not the page URL), so the
// dynamic imports keep working both at the site root and under the GitHub Pages
// sub-path (https://<user>.github.io/hidden-korea-stays/assets/room3d/viewer3d.js).
// (A classic script's relative import() resolves against the document URL, which would
// wrongly look for /hidden-korea-stays/vendor/… on Pages.)
const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
const SCRIPT_BASE = SCRIPT_SRC
  ? new URL('./', SCRIPT_SRC).href
  : new URL('assets/room3d/', window.location.href).href;
const LOCAL = {
  three: SCRIPT_BASE + 'vendor/three.module.min.js',
  orbit: SCRIPT_BASE + 'vendor/OrbitControls.js',
};
const CDN = {
  three: 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js',
  orbit: 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/OrbitControls.js',
};

let THREE = null;
let OrbitControls = null;
let libSource = null;

async function loadLibs() {
  if (THREE && OrbitControls) return;
  try {
    THREE = await import(LOCAL.three);
    ({ OrbitControls } = await import(LOCAL.orbit));
    libSource = 'local';
  } catch (err) {
    console.warn('[viewer3d] local vendor unavailable, falling back to CDN:', err && err.message);
    THREE = await import(CDN.three);
    const res = await fetch(CDN.orbit);
    if (!res.ok) throw new Error('OrbitControls fetch failed: ' + res.status);
    const src = (await res.text()).replace(/from\s+['"]three['"]/g, `from '${CDN.three}'`);
    const blobUrl = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    try {
      ({ OrbitControls } = await import(blobUrl));
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
    libSource = 'cdn';
  }
}

function getLibSource() {
  return libSource;
}

/* ------------------------------------------------------------------ */
/* utils                                                               */
/* ------------------------------------------------------------------ */
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundedBoxGeo(w, h, d, r = 0.05, seg = 3) {
  r = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  const W = w - 2 * r;
  const H = h - 2 * r;
  const s = new THREE.Shape();
  const cr = Math.min(0.012, r * 0.25);
  s.moveTo(-W / 2 + cr, -H / 2);
  s.lineTo(W / 2 - cr, -H / 2);
  s.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + cr);
  s.lineTo(W / 2, H / 2 - cr);
  s.quadraticCurveTo(W / 2, H / 2, W / 2 - cr, H / 2);
  s.lineTo(-W / 2 + cr, H / 2);
  s.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - cr);
  s.lineTo(-W / 2, -H / 2 + cr);
  s.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + cr, -H / 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: d - 2 * r,
    bevelEnabled: true,
    bevelSegments: seg,
    steps: 1,
    bevelSize: r,
    bevelThickness: r,
    curveSegments: 5,
  });
  geo.translate(0, 0, -(d - 2 * r) / 2);
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------------ */
/* camera presets (#019 · 3개)                                          */
/* ------------------------------------------------------------------ */
const PRESETS = {
  overview: { pos: [8.8, 4.72, 10.5], target: [0.0, 0.66, 1.1], fov: 38 },
  room: { pos: [1.98, 1.86, 1.24], target: [-0.82, 0.55, -0.86], fov: 54 },
  tub: { pos: [3.95, 1.98, 1.75], target: [1.05, 0.44, 2.28], fov: 35 },
};

/* ------------------------------------------------------------------ */
/* mountViewer3D                                                       */
/* ------------------------------------------------------------------ */
async function mountViewer3D(stageEl, opts = {}) {
  await loadLibs();

  const canvasHost = stageEl.querySelector('.v3d-canvas-host') || stageEl;
  const getLang = typeof opts.getLang === 'function' ? opts.getLang : () => 'ko';

  /* ---------- WebGL renderer ---------- */
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) {
    throw new Error('WEBGL_UNAVAILABLE');
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.className = 'v3d-canvas';
  renderer.domElement.setAttribute('aria-label', '3D 배치 예시 · 공식 평면도 아님');
  canvasHost.appendChild(renderer.domElement);

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(PRESETS.overview.fov, 1, 0.08, 700);

  const disposables = { geo: new Set(), mat: new Set(), tex: new Set(), rt: new Set() };
  const track = (o) => {
    if (!o) return o;
    if (o.isBufferGeometry) disposables.geo.add(o);
    else if (o.isMaterial) {
      disposables.mat.add(o);
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (v && v.isTexture) disposables.tex.add(v);
      }
    } else if (o.isTexture) disposables.tex.add(o);
    else if (o.isWebGLRenderTarget) disposables.rt.add(o);
    return o;
  };

  /* ---------- procedural canvas textures ---------- */
  function canvasTex(w, h, paint, { repeat = [1, 1], srgb = true } = {}) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    paint(g, w, h);
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = maxAniso;
    return track(t);
  }

  // 1) 회벽 플라스터 (따뜻한 미색 + 미세 얼룩·흙손 자국)
  const plasterTex = canvasTex(512, 512, (g, w, h) => {
    const rnd = mulberry32(7);
    g.fillStyle = '#e9e0d1';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 320; i++) {
      const x = rnd() * w, y = rnd() * h, r = 8 + rnd() * 46;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const tone = rnd() < 0.5 ? '255,251,242' : '190,176,157';
      gr.addColorStop(0, `rgba(${tone},${0.035 + rnd() * 0.06})`);
      gr.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 190; i++) {
      const x = rnd() * w, y = rnd() * h, len = 30 + rnd() * 130;
      g.strokeStyle = `rgba(${rnd() < 0.5 ? '255,252,245' : '163,150,132'},${0.035 + rnd() * 0.05})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + len / 2, y + (rnd() - 0.5) * 16, x + len, y + (rnd() - 0.5) * 8);
      g.stroke();
    }
    for (let i = 0; i < 1500; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '112,102,88' : '255,252,246'},${0.03 + rnd() * 0.05})`;
      g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
  });

  // 2) 따뜻한 우드 마루 플랭크 (결 방향 = 캔버스 세로 → 방 깊이(z) 방향)
  const FLOOR_PLANKS = 22;
  const floorTex = canvasTex(1024, 1024, (g, w, h) => {
    const rnd = mulberry32(19);
    const pw = w / FLOOR_PLANKS;
    for (let i = 0; i < FLOOR_PLANKS; i++) {
      const v = 0.9 + rnd() * 0.16;
      const R = Math.round(170 * v), G = Math.round(126 * v), B = Math.round(88 * v);
      const lg = g.createLinearGradient(i * pw, 0, (i + 1) * pw, 0);
      lg.addColorStop(0, `rgb(${R - 10},${G - 8},${B - 5})`);
      lg.addColorStop(0.5, `rgb(${R},${G},${B})`);
      lg.addColorStop(1, `rgb(${R - 6},${G - 5},${B - 3})`);
      g.fillStyle = lg;
      g.fillRect(i * pw, 0, pw + 1, h);
      // wood grain along plank length
      for (let k = 0; k < 26; k++) {
        const gx = i * pw + 3 + rnd() * (pw - 6);
        g.strokeStyle = `rgba(${62 + Math.floor(rnd() * 26)},${40 + Math.floor(rnd() * 16)},${20 + Math.floor(rnd() * 12)},${0.06 + rnd() * 0.1})`;
        g.lineWidth = 0.7 + rnd() * 1.5;
        g.beginPath();
        let y = -8, x = gx;
        g.moveTo(x, y);
        while (y < h) {
          const ny = y + 26 + rnd() * 46;
          const nx = gx + Math.sin(ny * 0.012 + k) * 3 + (rnd() - 0.5) * 3;
          g.quadraticCurveTo(x + (rnd() - 0.5) * 4, (y + ny) / 2, nx, ny);
          x = nx; y = ny;
        }
        g.stroke();
      }
      // butt joint per plank
      const jy = (0.12 + rnd() * 0.76) * h;
      g.fillStyle = 'rgba(42,25,12,0.55)';
      g.fillRect(i * pw, jy, pw, 2.2);
      // seam (dark gap) + subtle bevel light
      g.fillStyle = 'rgba(36,21,10,0.78)';
      g.fillRect(i * pw, 0, 2.4, h);
      g.fillStyle = 'rgba(255,226,182,0.07)';
      g.fillRect(i * pw + 2.4, 0, 4, h);
      g.fillStyle = 'rgba(30,17,8,0.25)';
      g.fillRect(i * pw + pw - 1.8, 0, 1.8, h);
    }
  });

  // 3) 테라스 우드 데크 (풍화된 회갈색 판자, 결 방향 = 캔버스 가로 → x 방향)
  const DECK_BOARDS = 8;
  const deckTex = canvasTex(1024, 512, (g, w, h) => {
    const rnd = mulberry32(31);
    const bh = h / DECK_BOARDS;
    for (let i = 0; i < DECK_BOARDS; i++) {
      const v = 0.86 + rnd() * 0.2;
      const R = Math.round(126 * v), G = Math.round(108 * v), B = Math.round(91 * v);
      g.fillStyle = `rgb(${R},${G},${B})`;
      g.fillRect(0, i * bh, w, bh + 1);
      for (let k = 0; k < 30; k++) {
        const gy = i * bh + 4 + rnd() * (bh - 8);
        g.strokeStyle = `rgba(${52 + Math.floor(rnd() * 30)},${42 + Math.floor(rnd() * 20)},${32 + Math.floor(rnd() * 16)},${0.08 + rnd() * 0.12})`;
        g.lineWidth = 0.8 + rnd() * 1.6;
        g.beginPath();
        let x = -10, y = gy;
        g.moveTo(x, y);
        while (x < w) {
          const nx = x + 40 + rnd() * 70;
          const ny = gy + Math.sin(nx * 0.017 + k * 1.3) * 3 + (rnd() - 0.5) * 2;
          g.quadraticCurveTo(x + 20, y + (rnd() - 0.5) * 4, nx, ny);
          x = nx; y = ny;
        }
        g.stroke();
      }
      // board butt joint
      const jx = (0.15 + rnd() * 0.7) * w;
      g.fillStyle = 'rgba(28,22,16,0.5)';
      g.fillRect(jx, i * bh, 2.4, bh);
      // gap between boards
      g.fillStyle = 'rgba(22,17,12,0.8)';
      g.fillRect(0, i * bh, w, 3.2);
      g.fillStyle = 'rgba(235,220,200,0.08)';
      g.fillRect(0, i * bh + 3.2, w, 3);
    }
  });

  // 4) 히노끼 (연한 황갈색 + 세로 결)
  const hinokiTex = canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(53);
    g.fillStyle = '#dcb882';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = rnd() * w;
      g.strokeStyle = `rgba(${150 + Math.floor(rnd() * 40)},${104 + Math.floor(rnd() * 30)},${52 + Math.floor(rnd() * 22)},${0.12 + rnd() * 0.22})`;
      g.lineWidth = 0.6 + rnd() * 1.8;
      g.beginPath();
      let y = -6, cx = x;
      g.moveTo(cx, y);
      while (y < h) {
        const ny = y + 14 + rnd() * 26;
        const nx = x + Math.sin(ny * 0.03 + i) * 2.2;
        g.quadraticCurveTo(cx, (y + ny) / 2, nx, ny);
        cx = nx; y = ny;
      }
      g.stroke();
    }
    for (let i = 0; i < 16; i++) {
      const x = rnd() * w, y = rnd() * h;
      g.fillStyle = 'rgba(120,82,38,0.22)';
      g.beginPath(); g.ellipse(x, y, 2.2, 5.5, 0, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = 'rgba(255,240,210,0.08)';
    g.fillRect(0, 0, w, h);
  });

  // 5) 린넨 패브릭 (직조 노이즈)
  const linenTex = canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(71);
    g.fillStyle = '#f3ede2';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const y = rnd() * h;
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,252' : '176,164,146'},${0.05 + rnd() * 0.07})`;
      g.fillRect(0, y, w, 1 + rnd() * 1.4);
    }
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w;
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,250' : '168,156,138'},${0.04 + rnd() * 0.06})`;
      g.fillRect(x, 0, 1 + rnd() * 1.2, h);
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(120,108,92,${0.03 + rnd() * 0.05})`;
      g.fillRect(rnd() * w, rnd() * h, 1.4, 1.4);
    }
  }, { repeat: [1, 1] });

  // 6-b) 벽체 단면(컷면) 질감 — 밝은 석회 단면
  const sectionTex = canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(113);
    g.fillStyle = '#d3c6b1';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,250,240' : '120,108,92'},${0.03 + rnd() * 0.06})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
    }
  });

  // 6) 모형 베이스 콘크리트 (단면 질감)
  const concreteTex = canvasTex(512, 256, (g, w, h) => {
    const rnd = mulberry32(97);
    g.fillStyle = '#544b42';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,245,230' : '20,16,12'},${0.02 + rnd() * 0.05})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2);
    }
    for (let i = 0; i < 5; i++) {
      g.fillStyle = 'rgba(20,16,12,0.14)';
      g.fillRect(0, (i + 0.5) * (h / 5), w, 1.5);
    }
  });

  // 7) 유리문 반사용 환경맵 (저녁 하늘 + 따뜻한 실내 밴드)
  {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    const lg = g.createLinearGradient(0, 0, 0, 256);
    lg.addColorStop(0.0, '#1c2f48');
    lg.addColorStop(0.36, '#3f5c79');
    lg.addColorStop(0.49, '#c9926e');
    lg.addColorStop(0.52, '#6b5847');
    lg.addColorStop(0.62, '#2c241d');
    lg.addColorStop(1.0, '#15110d');
    g.fillStyle = lg;
    g.fillRect(0, 0, 512, 256);
    // warm interior glow patch
    const rg = g.createRadialGradient(150, 150, 4, 150, 150, 110);
    rg.addColorStop(0, 'rgba(255,205,140,0.95)');
    rg.addColorStop(1, 'rgba(255,205,140,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 512, 256);
    const eq = new THREE.CanvasTexture(c);
    eq.mapping = THREE.EquirectangularReflectionMapping;
    eq.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromEquirectangular(eq);
    track(rt);
    scene.environment = rt.texture;
    eq.dispose();
    pmrem.dispose();
  }

  /* ---------- materials ---------- */
  const wallMat = track(new THREE.MeshStandardMaterial({ map: plasterTex, color: 0xffffff, roughness: 0.96, metalness: 0, envMapIntensity: 0.22 }));
  const cutMat = track(new THREE.MeshStandardMaterial({ map: sectionTex, color: 0xffffff, roughness: 0.95, metalness: 0, envMapIntensity: 0.15 }));
  const slabSideMat = track(new THREE.MeshStandardMaterial({ map: concreteTex, color: 0x9a8d7a, roughness: 0.95, metalness: 0, envMapIntensity: 0.12 }));
  const floorMat = track(new THREE.MeshStandardMaterial({ map: floorTex, color: 0xffffff, roughness: 0.46, metalness: 0, envMapIntensity: 0.5 }));
  const deckMat = track(new THREE.MeshStandardMaterial({ map: deckTex, color: 0xffffff, roughness: 0.84, metalness: 0, envMapIntensity: 0.25 }));
  const bronzeMat = track(new THREE.MeshStandardMaterial({ color: 0x2c2219, roughness: 0.36, metalness: 0.88, envMapIntensity: 1.25 }));
  const glassMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xa9c8d6, transparent: true, opacity: 0.2, roughness: 0.03, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.7, side: THREE.DoubleSide, depthWrite: false,
  }));
  const linenMat = track(new THREE.MeshStandardMaterial({ map: linenTex.clone(), color: 0xffffff, roughness: 0.95, metalness: 0, envMapIntensity: 0.12 }));
  linenMat.map.repeat.set(5, 5); track(linenMat.map);
  const duvetMat = track(new THREE.MeshStandardMaterial({ map: linenTex.clone(), color: 0xd7c5ad, roughness: 0.96, metalness: 0, envMapIntensity: 0.1 }));
  duvetMat.map.repeat.set(6, 6); track(duvetMat.map);
  const pillowMat = track(new THREE.MeshStandardMaterial({ map: linenTex.clone(), color: 0xfbf7ee, roughness: 0.96, metalness: 0, envMapIntensity: 0.1 }));
  pillowMat.map.repeat.set(4, 4); track(pillowMat.map);
  const bedWoodMat = track(new THREE.MeshStandardMaterial({ map: hinokiTex.clone(), color: 0x8a5f3a, roughness: 0.62, metalness: 0, envMapIntensity: 0.35 }));
  bedWoodMat.map.repeat.set(2, 2); track(bedWoodMat.map);
  const hinokiOuterMat = track(new THREE.MeshStandardMaterial({ map: hinokiTex.clone(), color: 0xffffff, roughness: 0.52, metalness: 0, envMapIntensity: 0.4 }));
  hinokiOuterMat.map.repeat.set(1.5, 1.2); track(hinokiOuterMat.map);
  const hinokiInnerMat = track(new THREE.MeshStandardMaterial({ map: hinokiTex.clone(), color: 0xe3cda6, roughness: 0.62, metalness: 0, envMapIntensity: 0.3, side: THREE.DoubleSide }));
  hinokiInnerMat.map.repeat.set(2.5, 1.2); track(hinokiInnerMat.map);
  const hinokiRimMat = track(new THREE.MeshStandardMaterial({ map: hinokiTex.clone(), color: 0xf6e2bd, roughness: 0.46, metalness: 0, envMapIntensity: 0.45 }));
  hinokiRimMat.map.repeat.set(6, 1); track(hinokiRimMat.map);

  /* ---------- sky dome ---------- */
  {
    const skyMat = track(new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {},
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col;
          vec3 seaDeep = vec3(0.030, 0.055, 0.085);
          vec3 horizon = vec3(0.42, 0.44, 0.47);
          vec3 mid = vec3(0.125, 0.215, 0.325);
          vec3 zenith = vec3(0.035, 0.070, 0.125);
          if (h < 0.0) {
            col = mix(vec3(0.085, 0.145, 0.215), seaDeep, smoothstep(0.0, -0.35, h));
          } else {
            col = mix(horizon, mid, smoothstep(0.0, 0.20, h));
            col = mix(col, zenith, smoothstep(0.16, 0.72, h));
            float g = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), vec3(0.0, 0.0, 1.0)), 0.0), 3.0);
            float band = exp(-pow(h / 0.13, 2.0));
            col += vec3(0.52, 0.29, 0.14) * g * band * 0.55;
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    const sky = new THREE.Mesh(track(new THREE.SphereGeometry(260, 48, 24)), skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    scene.add(sky);
  }

  /* ---------- sea (어두운 겨울 동해 + 수평선 그라데이션) ---------- */
  const seaUniforms = { uTime: { value: 0 } };
  const SEA_Y = -0.56;
  const SEA_Z0 = 3.22;
  {
    const seaMat = track(new THREE.ShaderMaterial({
      uniforms: seaUniforms,
      vertexShader: `varying vec3 vWorld; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `
        varying vec3 vWorld;
        uniform float uTime;
        void main(){
          float dz = clamp((vWorld.z - ${SEA_Z0.toFixed(2)}) / 180.0, 0.0, 1.0);
          vec3 nearC = vec3(0.030, 0.080, 0.120);
          vec3 farC  = vec3(0.110, 0.195, 0.265);
          vec3 col = mix(nearC, farC, pow(dz, 0.5));
          col = mix(col, vec3(0.36, 0.40, 0.45), smoothstep(0.72, 1.0, dz));
          // 넓은 너울의 밝기 변화 (겨울 동해)
          float swell = 0.5 + 0.5 * sin(vWorld.z * 0.55 + sin(vWorld.x * 0.12 + uTime * 0.05) * 2.0 + uTime * 0.12);
          col *= 0.86 + 0.22 * swell;
          // 잔잔한 수평 물결 하이라이트
          float w1 = sin(vWorld.z * 1.9 + uTime * 0.35 + sin(vWorld.x * 0.55 + uTime * 0.11) * 1.8);
          float w2 = sin(vWorld.z * 3.4 - uTime * 0.22 + sin(vWorld.x * 0.9 - uTime * 0.17) * 2.2);
          float gl = smoothstep(0.86, 1.0, w1 * 0.6 + w2 * 0.4 + 0.28);
          float mask = smoothstep(0.008, 0.07, dz) * (1.0 - smoothstep(0.60, 0.9, dz));
          col += vec3(0.42, 0.52, 0.62) * gl * mask * 0.42;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthWrite: true,
    }));
    const sea = new THREE.Mesh(track(new THREE.PlaneGeometry(300, 200, 1, 1)), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, SEA_Y, SEA_Z0 + 100);
    sea.receiveShadow = false;
    scene.add(sea);
  }

  /* ---------- diorama base + floors ---------- */
  const ROOM = { x0: -2.2, x1: 2.2, z0: -1.75, z1: 1.35 };
  const WALL_T = 0.22;
  const WALL_H = 2.55;
  const CUT_H = 0.26;

  // model base slab (y: -0.5 .. 0)
  {
    const base = new THREE.Mesh(
      track(new THREE.BoxGeometry(4.86, 0.5, 5.12)),
      [slabSideMat, slabSideMat, slabSideMat, slabSideMat, slabSideMat, slabSideMat]
    );
    base.position.set(0, -0.25, 0.59);
    base.castShadow = true;
    base.receiveShadow = true;
    scene.add(base);
  }
  // room wood floor (covers interior + under walls) : z -1.97 .. 1.46
  {
    const g = track(new THREE.PlaneGeometry(4.86, 3.43));
    const m = new THREE.Mesh(g, floorMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.002, -0.255);
    m.receiveShadow = true;
    scene.add(m);
  }
  // threshold strip + deck : z 1.46 .. 3.16
  {
    const th = new THREE.Mesh(track(new THREE.BoxGeometry(4.86, 0.03, 0.12)), bronzeMat);
    th.position.set(0, 0.012, 1.52);
    th.receiveShadow = true;
    scene.add(th);
    const g = track(new THREE.PlaneGeometry(4.86, 1.6));
    const m = new THREE.Mesh(g, deckMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.003, 2.36);
    m.receiveShadow = true;
    scene.add(m);
  }

  /* ---------- walls (cutaway) ---------- */
  function addWall(w, h, d, x, y, z) {
    // BoxGeometry groups: +x, -x, +y, -y, +z, -z
    const mats = [wallMat, wallMat, cutMat, wallMat, wallMat, wallMat];
    const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mats);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  // back wall (-Z) : full width, full height
  addWall(4.86, WALL_H, WALL_T, 0, WALL_H / 2, -1.86);
  // left wall (-X)
  addWall(WALL_T, WALL_H, 3.1, -2.315, WALL_H / 2, -0.2);
  // front piers + lintel for sliding glass door (opening x -1.95 .. 1.95)
  addWall(0.47, WALL_H, WALL_T, -2.185, WALL_H / 2, 1.46); // left pier (x -2.42..-1.95)
  addWall(4.15, 0.2, WALL_T, 0.125, 2.45, 1.46); // lintel x -1.95..2.2 (cut at x=2.2)
  // cutaway right wall stub (+X) : low cut, shows wall thickness (cut cap on top)
  addWall(WALL_T, CUT_H, 3.32, 2.31, CUT_H / 2, -0.09); // x 2.2..2.42, z -1.75..1.57
  addWall(0.25, CUT_H, WALL_T, 2.075, CUT_H / 2, 1.46); // front-right corner stub x 1.95..2.2
  // skirting on left/back walls (subtle shadow line)
  {
    const sk = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, 0.09, 3.1)), bedWoodMat);
    sk.position.set(-2.19, 0.045, -0.2);
    scene.add(sk);
    const sk2 = new THREE.Mesh(track(new THREE.BoxGeometry(4.38, 0.09, 0.03)), bedWoodMat);
    sk2.position.set(0, 0.045, -1.745);
    scene.add(sk2);
  }

  /* ---------- sliding glass doors (dark bronze slim frame + glass) ---------- */
  {
    const doorGroup = new THREE.Group();
    const H = 2.35;
    const frameD = 0.04;
    const railW = 0.05;
    function addPanel(x0, x1, z) {
      const w = x1 - x0;
      const cx = (x0 + x1) / 2;
      const parts = [
        [w, railW, frameD, cx, H - railW / 2, z], // top rail
        [w, railW, frameD, cx, railW / 2, z], // bottom rail
        [railW, H, frameD, x0 + railW / 2, H / 2, z], // left stile
        [railW, H, frameD, x1 - railW / 2, H / 2, z], // right stile
      ];
      for (const [bw, bh, bd, bx, by, bz] of parts) {
        const b = new THREE.Mesh(track(new THREE.BoxGeometry(bw, bh, bd)), bronzeMat);
        b.position.set(bx, by, bz);
        b.castShadow = true;
        doorGroup.add(b);
      }
      // glass pane
      const glass = new THREE.Mesh(track(new THREE.PlaneGeometry(w - railW * 2, H - railW * 2)), glassMat);
      glass.position.set(cx, H / 2, z);
      glass.renderOrder = 5;
      doorGroup.add(glass);
      // slim vertical handle bar
      const hb = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.42, 0.03)), bronzeMat);
      hb.position.set(x0 + railW + 0.07, 1.12, z + frameD / 2 + 0.02);
      doorGroup.add(hb);
    }
    // panel A (fixed, left track) x -1.95 .. 0.02 ; panel B (slid open 0.42 → right track) x -0.40 .. 1.95
    addPanel(-1.95, 0.02, 1.405);
    addPanel(-0.40, 1.95, 1.475);
    // bottom track rail
    const trackBar = new THREE.Mesh(track(new THREE.BoxGeometry(3.9, 0.025, 0.13)), bronzeMat);
    trackBar.position.set(0, 0.0125, 1.44);
    doorGroup.add(trackBar);
    scene.add(doorGroup);
  }

  /* ---------- bed (침대 1 · 린넨 볼륨감) ---------- */
  {
    const bed = new THREE.Group();
    const BX = -0.55, BZ = -0.7;
    // low wooden platform frame
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(1.82, 0.24, 2.06)), bedWoodMat);
    frame.position.set(0, 0.12, 0);
    frame.castShadow = true; frame.receiveShadow = true;
    bed.add(frame);
    // recessed toe-kick (shadow gap)
    const kick = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 0.06, 1.96)), slabSideMat);
    kick.position.set(0, 0.03, 0);
    bed.add(kick);
    // headboard against back wall
    const head = new THREE.Mesh(track(new THREE.BoxGeometry(1.82, 0.92, 0.085)), bedWoodMat);
    head.position.set(0, 0.46, -1.0);
    head.castShadow = true; head.receiveShadow = true;
    bed.add(head);
    // mattress (linen)
    const mattress = new THREE.Mesh(roundedBoxGeo(1.72, 0.26, 1.98, 0.07, 3), linenMat);
    mattress.position.set(0, 0.37, 0.0);
    mattress.castShadow = true; mattress.receiveShadow = true;
    bed.add(mattress);
    // duvet (soft rounded volume) over lower ~2/3
    const duvet = new THREE.Mesh(roundedBoxGeo(1.8, 0.17, 1.34, 0.08, 4), duvetMat);
    duvet.position.set(0, 0.535, 0.24);
    duvet.castShadow = true; duvet.receiveShadow = true;
    bed.add(duvet);
    // folded band near pillows
    const fold = new THREE.Mesh(roundedBoxGeo(1.81, 0.09, 0.3, 0.04, 3), linenMat);
    fold.position.set(0, 0.61, -0.52);
    fold.castShadow = true; fold.receiveShadow = true;
    bed.add(fold);
    // two pillows (rounded linen cushions)
    for (const sx of [-0.43, 0.43]) {
      const p = new THREE.Mesh(roundedBoxGeo(0.74, 0.17, 0.46, 0.075, 4), pillowMat);
      p.position.set(sx, 0.575, -0.76);
      p.rotation.y = sx * 0.06;
      p.rotation.x = -0.08;
      p.castShadow = true; p.receiveShadow = true;
      bed.add(p);
      // puffed center highlight volume
      const puff = new THREE.Mesh(track(new THREE.SphereGeometry(0.24, 20, 14)), pillowMat);
      puff.scale.set(1.35, 0.36, 0.82);
      puff.position.set(sx, 0.64, -0.76);
      puff.castShadow = true;
      bed.add(puff);
    }
    bed.position.set(BX, 0, BZ);
    scene.add(bed);
  }

  /* ---------- hinoki tub (야외 우드 데크 위) ---------- */
  const TUB = { x: 1.12, z: 2.28, R: 0.575, H: 0.78, N: 30 };
  const waterTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    return track(t);
  })();
  let waterCtx = waterTex.image.getContext('2d');
  const WATER_R = 0.545;
  let waterMesh = null;
  let steamPoints = null, steamGeo = null, steamMat = null;
  const STEAM_N = 92;
  const steamBase = {
    ang: new Float32Array(STEAM_N), rad: new Float32Array(STEAM_N),
    phase: new Float32Array(STEAM_N), speed: new Float32Array(STEAM_N), size: new Float32Array(STEAM_N),
  };

  {
    const tub = new THREE.Group();
    tub.position.set(TUB.x, 0, TUB.z);
    const staveW = (2 * Math.PI * TUB.R) / TUB.N - 0.012;
    const rnd = mulberry32(131);
    for (let i = 0; i < TUB.N; i++) {
      const a = (i / TUB.N) * Math.PI * 2;
      const m = hinokiOuterMat.clone();
      const v = 0.88 + rnd() * 0.14;
      m.color.setRGB(v, v * 0.985, v * 0.955);
      track(m);
      const st = new THREE.Mesh(track(new THREE.BoxGeometry(staveW, TUB.H, 0.058)), m);
      st.position.set(Math.sin(a) * TUB.R, TUB.H / 2, Math.cos(a) * TUB.R);
      st.rotation.y = a;
      st.castShadow = true;
      st.receiveShadow = true;
      tub.add(st);
    }
    // inner wall (open cylinder, inside faces)
    const inner = new THREE.Mesh(track(new THREE.CylinderGeometry(0.55, 0.55, TUB.H - 0.06, 44, 1, true)), hinokiInnerMat);
    inner.position.y = 0.06 + (TUB.H - 0.06) / 2;
    tub.add(inner);
    // inner bottom
    const bottom = new THREE.Mesh(track(new THREE.CircleGeometry(0.552, 40)), track(new THREE.MeshStandardMaterial({ map: hinokiTex, color: 0xcaa877, roughness: 0.7 })));
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = 0.07;
    tub.add(bottom);
    // thick rounded rim (hinoki)
    const rim = new THREE.Mesh(track(new THREE.TorusGeometry(0.578, 0.055, 14, 64)), hinokiRimMat);
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = TUB.H;
    rim.castShadow = true; rim.receiveShadow = true;
    tub.add(rim);
    // bronze hoops
    for (const hy of [0.2, 0.56]) {
      const hoop = new THREE.Mesh(track(new THREE.TorusGeometry(0.606, 0.016, 8, 64)), bronzeMat);
      hoop.rotation.x = -Math.PI / 2;
      hoop.position.y = hy;
      hoop.castShadow = true;
      tub.add(hoop);
    }
    // water surface
    const waterMat = track(new THREE.MeshPhysicalMaterial({
      map: waterTex, color: 0xffffff, roughness: 0.07, metalness: 0.05,
      clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.25,
      transparent: true, opacity: 0.95,
    }));
    waterMesh = new THREE.Mesh(track(new THREE.CircleGeometry(WATER_R, 64)), waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.y = 0.64;
    tub.add(waterMesh);

    // steam sprite texture
    const sc = document.createElement('canvas');
    sc.width = 128; sc.height = 128;
    const sg = sc.getContext('2d');
    const rg = sg.createRadialGradient(64, 64, 2, 64, 64, 62);
    rg.addColorStop(0, 'rgba(255,255,255,0.85)');
    rg.addColorStop(0.35, 'rgba(250,252,255,0.42)');
    rg.addColorStop(0.7, 'rgba(240,246,252,0.14)');
    rg.addColorStop(1, 'rgba(240,246,252,0)');
    sg.fillStyle = rg;
    sg.fillRect(0, 0, 128, 128);
    const steamTex = new THREE.CanvasTexture(sc);
    track(steamTex);

    // steam particles (rising wisps)
    const pos = new Float32Array(STEAM_N * 3);
    const alpha = new Float32Array(STEAM_N);
    const size = new Float32Array(STEAM_N);
    for (let i = 0; i < STEAM_N; i++) {
      const r2 = mulberry32(500 + i * 17);
      steamBase.ang[i] = r2() * Math.PI * 2;
      steamBase.rad[i] = 0.06 + r2() * 0.48;
      steamBase.phase[i] = r2();
      steamBase.speed[i] = 0.075 + r2() * 0.075;
      steamBase.size[i] = 0.16 + r2() * 0.28;
      pos[i * 3] = Math.cos(steamBase.ang[i]) * steamBase.rad[i];
      pos[i * 3 + 1] = 0.7 + steamBase.phase[i] * 1.2;
      pos[i * 3 + 2] = Math.sin(steamBase.ang[i]) * steamBase.rad[i];
      alpha[i] = 0.2;
      size[i] = steamBase.size[i];
    }
    steamGeo = track(new THREE.BufferGeometry());
    steamGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    steamGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    steamGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    steamMat = track(new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 900 }, uMap: { value: steamTex } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        uniform float uScale;
        attribute float aAlpha;
        attribute float aSize;
        varying float vAlpha;
        void main(){
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / max(0.15, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uMap;
        varying float vAlpha;
        void main(){
          vec4 t = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(0.94, 0.96, 0.98, t.a * vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    steamPoints = new THREE.Points(steamGeo, steamMat);
    steamPoints.frustumCulled = false;
    steamPoints.renderOrder = 10;
    tub.add(steamPoints);
    scene.add(tub);
  }

  /* ---------- lights ---------- */
  const hemi = new THREE.HemisphereLight(0x9db7d6, 0x4b3826, 0.8);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffe0c2, 2.05);
  key.position.set(5.2, 9.0, 7.2);
  key.target.position.set(0, 0.4, 0.6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -6.2;
  key.shadow.camera.right = 6.2;
  key.shadow.camera.top = 6.2;
  key.shadow.camera.bottom = -6.2;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 30;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.025;
  scene.add(key);
  scene.add(key.target);

  // cool rim from sea side
  const rim = new THREE.DirectionalLight(0x86a7d6, 0.55);
  rim.position.set(-4.5, 5.0, 9.0);
  scene.add(rim);

  // warm interior lamp (실내 간접조명 · 상상의 등기구 형상 없이 빛만)
  const roomLight = new THREE.PointLight(0xffc690, 18, 10, 2);
  roomLight.position.set(-0.25, 2.3, -0.35);
  scene.add(roomLight);

  const roomFill = new THREE.PointLight(0xffd9b0, 4.5, 7, 2);
  roomFill.position.set(0.9, 1.7, 0.5);
  scene.add(roomFill);

  // warm tub glow (수면 반사)
  const tubLight = new THREE.PointLight(0xffcf9d, 5.5, 5.5, 2);
  tubLight.position.set(TUB.x, 1.75, TUB.z - 0.1);
  scene.add(tubLight);

  /* ---------- OrbitControls ---------- */
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 1.5;
  controls.maxDistance = 20;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = 1.53;
  controls.rotateSpeed = 0.75;
  controls.zoomSpeed = 0.85;
  controls.target.set(...PRESETS.overview.target);
  camera.position.set(...PRESETS.overview.pos);
  camera.fov = PRESETS.overview.fov;
  camera.updateProjectionMatrix();
  controls.update();

  /* ---------- resize ---------- */
  let viewW = 1, viewH = 1;
  function resize() {
    const r = stageEl.getBoundingClientRect();
    viewW = Math.max(1, Math.round(r.width));
    viewH = Math.max(1, Math.round(r.height));
    renderer.setSize(viewW, viewH, false);
    camera.aspect = viewW / viewH;
    camera.updateProjectionMatrix();
    updatePointScale();
  }
  function updatePointScale() {
    if (!steamMat) return;
    const pr = renderer.getPixelRatio();
    const hpx = viewH * pr;
    steamMat.uniforms.uScale.value = hpx / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }
  const ro = new ResizeObserver(() => {
    resize();
    updatePointScale();
  });
  ro.observe(stageEl);
  resize();

  /* ---------- preset tween ---------- */
  let tween = null;
  let activePreset = 'overview';
  function presetTo(name, { instant = false } = {}) {
    const p = PRESETS[name];
    if (!p) return false;
    activePreset = name;
    if (instant) {
      tween = null;
      camera.position.set(p.pos[0], p.pos[1], p.pos[2]);
      controls.target.set(p.target[0], p.target[1], p.target[2]);
      camera.fov = p.fov;
      camera.updateProjectionMatrix();
      updatePointScale();
      controls.update();
    } else {
      tween = {
        t0: performance.now(),
        dur: 950,
        fromPos: camera.position.clone(),
        toPos: new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]),
        fromTgt: controls.target.clone(),
        toTgt: new THREE.Vector3(p.target[0], p.target[1], p.target[2]),
        fromFov: camera.fov,
        toFov: p.fov,
      };
    }
    if (typeof opts.onPreset === 'function') opts.onPreset(name);
    return true;
  }
  controls.addEventListener('start', () => { tween = null; });
  // 사용자가 직접 돌리기 시작하면 활성 프리셋 표시 해제
  controls.addEventListener('change', () => {
    if (!tween && typeof opts.onUserMove === 'function' && activePreset) {
      // only notify once until next preset call
    }
  });

  /* ---------- water + steam animation ---------- */
  function paintWater(t) {
    const g = waterCtx, w = 256, h = 256;
    const grd = g.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w / 2);
    grd.addColorStop(0, '#34565a');
    grd.addColorStop(0.62, '#22444a');
    grd.addColorStop(1, '#173238');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    // expanding ripple rings (잔물결)
    const tt = Math.max(0, t);
    for (let k = 0; k < 5; k++) {
      const p = (((tt * 0.1 + k / 5) % 1) + 1) % 1;
      const r = Math.max(0.5, p * w * 0.5);
      g.strokeStyle = `rgba(205,235,235,${(1 - p) * 0.36})`;
      g.lineWidth = 1.4 + (1 - p) * 1.6;
      g.beginPath();
      g.arc(w / 2 + Math.sin(k * 2.1 + t * 0.4) * 7, h / 2 + Math.cos(k * 1.7 + t * 0.3) * 7, r, 0, Math.PI * 2);
      g.stroke();
    }
    // small glints
    for (let i = 0; i < 30; i++) {
      const a = i * 2.399963;
      const rr = Math.sqrt((i + 0.5) / 30) * w * 0.44;
      const x = w / 2 + Math.cos(a) * rr;
      const y = h / 2 + Math.sin(a) * rr;
      const tw = 0.5 + 0.5 * Math.sin(t * 1.25 + i * 1.7);
      g.fillStyle = `rgba(220,242,242,${0.05 + 0.14 * tw})`;
      g.fillRect(x - 4 * tw - 1, y, 8 * tw + 2, 1.3);
    }
    waterTex.needsUpdate = true;
  }
  paintWater(0);

  function updateSteam(t) {
    if (!steamGeo) return;
    t = Math.max(0, t);
    const pos = steamGeo.attributes.position.array;
    const al = steamGeo.attributes.aAlpha.array;
    for (let i = 0; i < STEAM_N; i++) {
      const ph = (((t * steamBase.speed[i] + steamBase.phase[i]) % 1) + 1) % 1;
      const spread = steamBase.rad[i] * (0.3 + 0.7 * ph);
      const ang = steamBase.ang[i] + Math.sin(t * 0.22 + i) * 0.25;
      pos[i * 3] = Math.cos(ang) * spread + Math.sin(t * 0.5 + i * 1.7) * 0.035;
      pos[i * 3 + 1] = 0.72 + ph * 1.3;
      pos[i * 3 + 2] = Math.sin(ang) * spread + Math.cos(t * 0.37 + i * 1.3) * 0.035;
      al[i] = Math.pow(Math.sin(Math.PI * ph), 1.15) * 0.4;
      steamGeo.attributes.aSize.array[i] = steamBase.size[i] * (0.75 + 0.75 * ph);
    }
    steamGeo.attributes.position.needsUpdate = true;
    steamGeo.attributes.aAlpha.needsUpdate = true;
    steamGeo.attributes.aSize.needsUpdate = true;
  }

  /* ---------- render loop ---------- */
  let raf = 0;
  let disposed = false;
  let contextLost = false;
  let frame = 0;
  const clockStart = performance.now();

  function onContextLost(e) {
    e.preventDefault();
    contextLost = true;
    if (typeof opts.onContextLost === 'function') opts.onContextLost();
  }
  renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

  function tick(now) {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    const t = Math.max(0, (now - clockStart) / 1000);
    seaUniforms.uTime.value = t;
    if (frame % 2 === 0) paintWater(t);
    updateSteam(t);
    if (waterMesh) {
      waterMesh.position.y = 0.64 + Math.sin(t * 0.9) * 0.0025;
    }
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.dur);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
      controls.target.lerpVectors(tween.fromTgt, tween.toTgt, e);
      camera.fov = tween.fromFov + (tween.toFov - tween.fromFov) * e;
      camera.updateProjectionMatrix();
      updatePointScale();
      if (k >= 1) tween = null;
    }
    controls.update();
    renderer.render(scene, camera);
    frame++;
  }
  raf = requestAnimationFrame(tick);

  /* ---------- controller ---------- */
  const controller = {
    libSource,
    presets: Object.keys(PRESETS),
    presetTo,
    get activePreset() { return activePreset; },
    get cameraState() {
      return {
        pos: camera.position.toArray().map((n) => +n.toFixed(3)),
        target: controls.target.toArray().map((n) => +n.toFixed(3)),
        fov: +camera.fov.toFixed(1),
        preset: activePreset,
      };
    },
    get isTweening() { return !!tween; },
    setExposure(v) { renderer.toneMappingExposure = v; },
    debugSetCamera(pos, target, fov, instant = true) {
      tween = null;
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.target.set(target[0], target[1], target[2]);
      if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
      updatePointScale();
      controls.update();
    },
    renderNow() { renderer.render(scene, camera); return true; },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      for (const g of disposables.geo) { try { g.dispose(); } catch (_) {} }
      for (const m of disposables.mat) { try { m.dispose(); } catch (_) {} }
      for (const t of disposables.tex) { try { t.dispose(); } catch (_) {} }
      for (const rt of disposables.rt) { try { rt.dispose(); } catch (_) {} }
      try { renderer.dispose(); } catch (_) {}
      try { renderer.forceContextLoss(); } catch (_) {}
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    },
    get disposed() { return disposed; },
    get contextLost() { return contextLost; },
  };
  return controller;
}

  // 클래식 스크립트로 노출 (file:// 더블클릭·로컬 서버 모두에서 lazy 로드 가능)
  window.HKSViewer3D = { mountViewer3D, getLibSource };
})();
