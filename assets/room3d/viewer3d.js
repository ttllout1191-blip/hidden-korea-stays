/*
 * viewer3d.js — HKS #019 이제 부산 · "extruded top-down floor plan" 뷰어 (v2)
 * ------------------------------------------------------------------
 * · 스타일: 네이버 부동산 평면도처럼 밝은 화이트/웜 아이보리 스튜디오 배경 + 낮게 돌출된 차콜 벽(0.55) +
 *   거의 수직인 탑다운 카메라(polar 기본 0.62 rad) + 미니 라벨 오버레이(침실 · 유리문 · 테라스 · 히노끼탕 · 바다 방향).
 * · Three.js r160 ESM + OrbitControls · 0원 · 로컬 벤더 우선(오프라인) → 실패 시 jsDelivr CDN 폴백
 * · 이 파일은 진입 버튼을 "눌렀을 때만" <script>로 지연 주입된다 (초기 로딩 0KB · 클래식 스크립트).
 *   내부에서 three.module.min.js + OrbitControls 를 로컬 vendor 에서 동적 import → 실패 시 CDN 폴백.
 * · 조작: 좌우 회전(azimuth) 자유 · 수직(polar 0.15~0.95) 제한 · 확대/축소 고정 · 패닝 없음.
 * · stays.json #019 사실 + 공식 객실 안내/공개 후기에서 확인한 구성(현관·클로젯, 세면대·욕실·샤워부스, 다다미+침대,
 *   소파/티테이블, 스탠바이미(TV), 야외 히노끼탕, 테라스)을 바탕으로 한 "공식 객실 사진을 참고해 구성한 배치 예시".
 *   침대 1 · 슬라이딩 유리문/테라스 · 야외 히노끼탕(수증기·잔물결) · 바다 방향 + 욕실/현관/티테이블/TV/테라스 소품.
 *   치수·면적·평수 표기 없음. "공식 객실 사진을 참고해 구성한 배치 예시예요 (공식 평면도 아님)" 문구는 UI에서 4개 언어로 표시.
 * · 씬 데이터는 ROOM3D_SCENES 레지스트리(variants) → 호텔 등급/펜션 층별 탭으로 그대로 확장 가능.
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
/* room3d scene registry — "extruded top-down floor plan" (2.5D)      */
/* ------------------------------------------------------------------ */
/* 네이버 부동산 평면도처럼: 얇게 튀어나온 낮은 돌출 벽(차콜) + 밝은 스튜디오 배경 + 거의 수직인 탑다운 카메라.
 *
 * 확장 포인트 (호텔 디럭스/럭셔리/스위트/로열 · 펜션 1F/2F/3F 등):
 *   ROOM3D_SCENES[sceneId].variants[variantId] 에 room/deck/door/tub/sea/presets/labels 를 정의하고
 *   mountViewer3D(stage, { sceneId, variantId }) 로 선택한다. variant 가 여럿이면 상단 탭이 그대로 이 데이터에 매핑된다.
 */
const ROOM3D_SCENES = {
  '019': {
    id: '019',
    kind: 'stay', // stay | hotel | pension
    defaultVariant: 'default',
    variants: {
      default: {
        room: { x0: -2.2, x1: 2.2, z0: -1.75, z1: 1.35, wallT: 0.22, wallH: 0.55 },
        deck: { z0: 1.56, z1: 3.56 },
        door: { x0: -1.95, x1: 1.95, zA: 1.405, zB: 1.475, h: 0.48, rail: 0.05 },
        tub: { x: 0.0, z: 2.80, R: 0.575, H: 0.64, N: 30 },
        sea: { z0: 3.70, z1: 4.92, halfW: 4.1 },
        // polar = 수직에서 기울인 각도(rad) · azimuth = +Z(테라스/바다쪽)에서 +X 쪽으로 돈 각
        presets: {
          overview: { pos: [3.58, 11.52, 8.47], target: [-0.05, -0.08, 1.02], fov: 38, polar: 0.62, azimuth: 0.454 },
          room: { pos: [2.10, 9.46, 5.28], target: [-0.01, 0.48, 0.06], fov: 44, polar: 0.56, azimuth: 0.384 },
          tub: { pos: [0.81, 5.77, 6.81], target: [-0.20, -0.81, 2.02], fov: 35, polar: 0.64, azimuth: 0.209 },
        },
        labels: [
          { id: 'bed', anchor: [-0.75, 0.35, -0.55], offset: [2, -12], kind: 'room', text: { ko: '침실', en: 'Bedroom', ja: '寝室', zh: '卧室' } },
          { id: 'door', anchor: [0.0, 0.06, 1.28], offset: [0, -4], kind: 'door', text: { ko: '유리문', en: 'Glass door', ja: 'ガラスドア', zh: '玻璃门' } },
          { id: 'terrace', anchor: [-1.62, 0.06, 2.32], kind: 'deck', text: { ko: '테라스 · 히노끼탕', en: 'Terrace · Hinoki tub', ja: 'テラス・ヒノキ風呂', zh: '露台 · 桧木浴池' } },
          { id: 'sea', anchor: [0.0, 0.04, 4.32], kind: 'sea', text: { ko: '바다 방향', en: 'Sea side', ja: '海の方向', zh: '海的方向' } },
          { id: 'entry', anchor: [1.82, 0.05, 0.05], offset: [1, -9], kind: 'entry', text: { ko: '현관', en: 'Entrance', ja: '玄関', zh: '玄关' } },
          { id: 'bath', anchor: [1.55, 0.20, -1.10], offset: [-1, -6], kind: 'bath', text: { ko: '욕실', en: 'Bath', ja: '浴室', zh: '浴室' } },
          { id: 'tea', anchor: [1.12, 0.22, 0.85], offset: [0, -18], kind: 'tea', text: { ko: '티 테이블', en: 'Tea table', ja: 'ティーテーブル', zh: '茶桌' } },
          { id: 'tv', anchor: [2.05, 0.55, 0.85], offset: [2, 20], kind: 'tv', text: { ko: 'TV', en: 'TV', ja: 'テレビ', zh: '电视' } },
        ],
      },
    },
  },
};

function resolveRoom3DScene(sceneId, variantId) {
  const s = ROOM3D_SCENES[sceneId] || ROOM3D_SCENES['019'];
  const vid = variantId && s.variants[variantId] ? variantId : s.defaultVariant;
  const v = s.variants[vid];
  return Object.assign({ id: s.id, kind: s.kind, variantId: vid, variantIds: Object.keys(s.variants) }, v);
}

/* ------------------------------------------------------------------ */
/* mountViewer3D                                                       */
/* ------------------------------------------------------------------ */
async function mountViewer3D(stageEl, opts = {}) {
  await loadLibs();

  const SCENE = resolveRoom3DScene(opts.sceneId || opts.stayId || '019', opts.variantId);
  const PRESETS = SCENE.presets;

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
  renderer.domElement.setAttribute('aria-label', '공식 객실 사진을 참고해 구성한 배치 예시예요 (공식 평면도 아님)');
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

  // 6-c) 린넨 러그 (웜 아이보리 직조 + 보더 + 다이아몬드 모티프)
  const rugTex = canvasTex(512, 512, (g, w, h) => {
    const rnd = mulberry32(241);
    g.fillStyle = '#e9ddc7';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,250,240' : '176,158,130'},${0.03 + rnd() * 0.07})`;
      g.fillRect(rnd() * w, rnd() * h, 10 + rnd() * 42, 1.3);
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,252,244' : '160,142,114'},${0.025 + rnd() * 0.05})`;
      g.fillRect(rnd() * w, rnd() * h, 1.3, 10 + rnd() * 30);
    }
    g.strokeStyle = 'rgba(150,124,92,0.5)'; g.lineWidth = 20; g.strokeRect(30, 30, w - 60, h - 60);
    g.strokeStyle = 'rgba(122,98,70,0.34)'; g.lineWidth = 4; g.strokeRect(58, 58, w - 116, h - 116);
    g.strokeStyle = 'rgba(140,112,80,0.2)'; g.lineWidth = 3;
    for (let k = 0; k < 3; k++) {
      const m = 122 + k * 68;
      g.beginPath(); g.moveTo(w / 2, m); g.lineTo(w - m, h / 2); g.lineTo(w / 2, h - m); g.lineTo(m, h / 2); g.closePath(); g.stroke();
    }
  });

  // 6-d) 욕실 석재 타일 (밝은 회베이지 4×4 그리드 + 줄눈)
  const bathTileTex = canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(277);
    const n = 4, s = w / n;
    g.fillStyle = '#cfc7b8';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 0.97 + rnd() * 0.05;
      g.fillStyle = `rgb(${Math.round(232 * v)},${Math.round(226 * v)},${Math.round(214 * v)})`;
      g.fillRect(i * s + 1.5, j * s + 1.5, s - 3, s - 3);
      for (let k = 0; k < 14; k++) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '255,253,246' : '150,140,124'},${0.03 + rnd() * 0.05})`;
        g.fillRect(i * s + rnd() * s, j * s + rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
      }
    }
  }, { repeat: [1.7, 1.9] });

  // 6-e) 현관 타일 (따뜻한 그레이 3×3 그리드)
  const entryTileTex = canvasTex(256, 256, (g, w, h) => {
    const rnd = mulberry32(283);
    const n = 3, s = w / n;
    g.fillStyle = '#b8ae9e';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 0.96 + rnd() * 0.06;
      g.fillStyle = `rgb(${Math.round(206 * v)},${Math.round(198 * v)},${Math.round(184 * v)})`;
      g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '255,250,240' : '120,110,96'},${0.03 + rnd() * 0.05})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  }, { repeat: [1.15, 1.3] });

  // 7) 유리문·물 반사용 환경맵 (밝은 스튜디오: 화이트 스카이 + 웜 아이보리 바닥)
  {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    const lg = g.createLinearGradient(0, 0, 0, 256);
    lg.addColorStop(0.0, '#dfe9f2');
    lg.addColorStop(0.38, '#f4f1ea');
    lg.addColorStop(0.52, '#fff8ec');
    lg.addColorStop(0.62, '#e8dcc8');
    lg.addColorStop(1.0, '#cbbba3');
    g.fillStyle = lg;
    g.fillRect(0, 0, 512, 256);
    // soft warm key glow
    const rg = g.createRadialGradient(150, 120, 4, 150, 120, 110);
    rg.addColorStop(0, 'rgba(255,244,225,0.9)');
    rg.addColorStop(1, 'rgba(255,244,225,0)');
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
  // 낮은 돌출 벽: 옆면은 깊은 차콜, 상단 컷면은 더 진한 차콜 (평면도 경계처럼 또렷하게)
  const wallMat = track(new THREE.MeshStandardMaterial({ map: plasterTex, color: 0x3c3a37, roughness: 0.94, metalness: 0, envMapIntensity: 0.14 }));
  const cutMat = track(new THREE.MeshStandardMaterial({ map: sectionTex, color: 0x1f1e1c, roughness: 0.9, metalness: 0, envMapIntensity: 0.12 }));
  // 모형 받침(얕은 슬림 플린스) — 밝은 웜스톤
  const slabSideMat = track(new THREE.MeshStandardMaterial({ map: sectionTex, color: 0xf2e9da, roughness: 0.94, metalness: 0, envMapIntensity: 0.12 }));
  const floorMat = track(new THREE.MeshStandardMaterial({ map: floorTex, color: 0xffffff, roughness: 0.46, metalness: 0, envMapIntensity: 0.5 }));
  const deckMat = track(new THREE.MeshStandardMaterial({ map: deckTex, color: 0xffffff, roughness: 0.84, metalness: 0, envMapIntensity: 0.25 }));
  const bronzeMat = track(new THREE.MeshStandardMaterial({ color: 0x2c2219, roughness: 0.36, metalness: 0.88, envMapIntensity: 1.25 }));
  const glassMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x9fc6d8, transparent: true, opacity: 0.34, roughness: 0.03, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.1, side: THREE.DoubleSide, depthWrite: false,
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
  // --- rich ryokan interior materials (아늑한 부티크 료칸 실내) ---
  const oakMat = track(new THREE.MeshStandardMaterial({ map: hinokiTex.clone(), color: 0xc99b64, roughness: 0.6, metalness: 0, envMapIntensity: 0.35 }));
  oakMat.map.repeat.set(2, 2); track(oakMat.map);
  const walnutMat = track(new THREE.MeshStandardMaterial({ map: hinokiTex.clone(), color: 0x6f4a2d, roughness: 0.58, metalness: 0, envMapIntensity: 0.35 }));
  walnutMat.map.repeat.set(2, 2); track(walnutMat.map);
  const whitePorcelainMat = track(new THREE.MeshStandardMaterial({ color: 0xfbf9f3, roughness: 0.24, metalness: 0.02, envMapIntensity: 0.75 }));
  const basinMat = track(new THREE.MeshStandardMaterial({ color: 0xf3f1ea, roughness: 0.3, metalness: 0.02, envMapIntensity: 0.6 }));
  const mirrorMat = track(new THREE.MeshStandardMaterial({ color: 0xd2e2ea, roughness: 0.06, metalness: 0.92, envMapIntensity: 1.45 }));
  const partitionMat = track(new THREE.MeshStandardMaterial({ map: plasterTex, color: 0xd9cdb9, roughness: 0.95, metalness: 0, envMapIntensity: 0.12 }));
  const partitionCutMat = track(new THREE.MeshStandardMaterial({ map: sectionTex, color: 0xbcae97, roughness: 0.9, metalness: 0, envMapIntensity: 0.1 }));
  const showerFloorMat = track(new THREE.MeshStandardMaterial({ color: 0xc8c0b1, roughness: 0.62, metalness: 0, envMapIntensity: 0.25 }));
  const screenMat = track(new THREE.MeshStandardMaterial({ color: 0x0c0f13, roughness: 0.16, metalness: 0.45, envMapIntensity: 0.9 }));
  const darkFrameMat = track(new THREE.MeshStandardMaterial({ color: 0x1c1c1f, roughness: 0.42, metalness: 0.55, envMapIntensity: 0.55 }));
  const cushionIndigoMat = track(new THREE.MeshStandardMaterial({ map: linenTex.clone(), color: 0x5d7286, roughness: 1, metalness: 0, envMapIntensity: 0.08 }));
  cushionIndigoMat.map.repeat.set(3, 3); track(cushionIndigoMat.map);
  const cushionTanMat = track(new THREE.MeshStandardMaterial({ map: linenTex.clone(), color: 0xb58c5e, roughness: 1, metalness: 0, envMapIntensity: 0.08 }));
  cushionTanMat.map.repeat.set(3, 3); track(cushionTanMat.map);
  const basketMat = track(new THREE.MeshStandardMaterial({ map: hinokiTex.clone(), color: 0xd9ae74, roughness: 0.7, metalness: 0, envMapIntensity: 0.25 }));
  basketMat.map.repeat.set(2, 1); track(basketMat.map);
  const ceramicDarkMat = track(new THREE.MeshStandardMaterial({ color: 0x474d45, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.5 }));
  const leafMat = track(new THREE.MeshStandardMaterial({ color: 0x557a52, roughness: 0.9, metalness: 0, envMapIntensity: 0.1 }));
  const leafMat2 = track(new THREE.MeshStandardMaterial({ color: 0x6a9163, roughness: 0.9, metalness: 0, envMapIntensity: 0.1 }));
  const potMat = track(new THREE.MeshStandardMaterial({ color: 0xb28a68, roughness: 0.86, metalness: 0, envMapIntensity: 0.15 }));
  const rugMat = track(new THREE.MeshStandardMaterial({ map: rugTex, color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: 0.08 }));
  const bathTileMat = track(new THREE.MeshStandardMaterial({ map: bathTileTex, color: 0xffffff, roughness: 0.55, metalness: 0, envMapIntensity: 0.3 }));
  const entryTileMat = track(new THREE.MeshStandardMaterial({ map: entryTileTex, color: 0xffffff, roughness: 0.66, metalness: 0, envMapIntensity: 0.25 }));
  const lampShadeMat = track(new THREE.MeshStandardMaterial({ color: 0xffe0b0, emissive: 0xff9a33, emissiveIntensity: 1.55, roughness: 0.85, metalness: 0 }));

  /* ---------- bright studio backdrop + soft sea band ---------- */
  // 배경은 renderer alpha(투명) 위에 CSS의 화이트/웜 아이보리 스튜디오 그라데이션이 비친다.
  // 테라스 앞 바깥쪽(+Z)에만 은은한 바다 띠를 깔아 방향감을 유지한다.
  {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    // 캔버스 위(v=1) = 데크에 붙은 안쪽, 캔버스 아래(v=0) = 바깥 먼 쪽
    const lg = g.createLinearGradient(0, 0, 0, 256);
    lg.addColorStop(0.0, 'rgba(150,196,222,0)');
    lg.addColorStop(0.10, 'rgba(150,196,222,0.66)');
    lg.addColorStop(0.45, 'rgba(166,206,228,0.58)');
    lg.addColorStop(0.80, 'rgba(196,224,239,0.32)');
    lg.addColorStop(1.0, 'rgba(214,234,244,0)');
    g.fillStyle = lg;
    g.fillRect(0, 0, 256, 256);
    // 잔물결 (얇은 흰 선)
    for (let i = 0; i < 3; i++) {
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.lineWidth = 2;
      g.beginPath();
      const yy = 78 + i * 34;
      for (let x = 26; x <= 230; x += 4) {
        const y = yy + Math.sin(x * 0.075 + i * 1.7) * 4;
        if (x === 26) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
    // 좌우 끝은 부드럽게 사라지게
    g.globalCompositeOperation = 'destination-in';
    const hg = g.createLinearGradient(0, 0, 256, 0);
    hg.addColorStop(0.0, 'rgba(0,0,0,0)');
    hg.addColorStop(0.2, 'rgba(0,0,0,1)');
    hg.addColorStop(0.8, 'rgba(0,0,0,1)');
    hg.addColorStop(1.0, 'rgba(0,0,0,0)');
    g.fillStyle = hg;
    g.fillRect(0, 0, 256, 256);
    const seaTex = track(new THREE.CanvasTexture(c));
    seaTex.colorSpace = THREE.SRGBColorSpace;
    const seaD = SCENE.sea.z1 - SCENE.sea.z0;
    const seaMesh = new THREE.Mesh(
      track(new THREE.PlaneGeometry(SCENE.sea.halfW * 2, seaD)),
      track(new THREE.MeshBasicMaterial({ map: seaTex, transparent: true, depthWrite: false, toneMapped: false }))
    );
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.set(0, -0.01, (SCENE.sea.z0 + SCENE.sea.z1) / 2);
    seaMesh.renderOrder = -1;
    scene.add(seaMesh);
  }

  /* ---------- diorama plinth + floors ---------- */
  const ROOM = SCENE.room;
  const WALL_T = ROOM.wallT;
  const WALL_H = ROOM.wallH;   // 낮은 돌출 벽 높이 (0.45~0.75 범위) — 평면도 스타일
  const CUT_H = WALL_H;
  const DECK = SCENE.deck;
  const DOOR = SCENE.door;
  const XO = ROOM.x1 + WALL_T;      // 외벽 바깥 반폭 (2.42)
  const Z_BACK = ROOM.z0 - WALL_T;  // -1.97
  const PLINTH_T = 0.16;
  const PLINTH_D = DECK.z1 - Z_BACK;

  // slender plinth (y: -0.16 .. 0) — bright warm stone, receives soft shadows
  {
    const base = new THREE.Mesh(track(new THREE.BoxGeometry(XO * 2, PLINTH_T, PLINTH_D)), slabSideMat);
    base.position.set(0, -PLINTH_T / 2, (Z_BACK + DECK.z1) / 2);
    base.castShadow = true;
    base.receiveShadow = true;
    scene.add(base);
  }
  // room wood floor (covers interior + under walls) : z Z_BACK .. 1.46
  {
    const g = track(new THREE.PlaneGeometry(XO * 2, 1.46 - Z_BACK));
    const m = new THREE.Mesh(g, floorMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.002, (Z_BACK + 1.46) / 2);
    m.receiveShadow = true;
    scene.add(m);
  }
  // threshold strip + deck : z 1.56 .. DECK.z1
  {
    const th = new THREE.Mesh(track(new THREE.BoxGeometry(XO * 2, 0.03, 0.12)), bronzeMat);
    th.position.set(0, 0.012, 1.52);
    th.receiveShadow = true;
    scene.add(th);
    const g = track(new THREE.PlaneGeometry(XO * 2, DECK.z1 - DECK.z0));
    const m = new THREE.Mesh(g, deckMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.003, (DECK.z0 + DECK.z1) / 2);
    m.receiveShadow = true;
    scene.add(m);
  }

  /* ---------- walls : low extruded outline (architectural-plan style) ---------- */
  function addWall(w, h, d, x, y, z) {
    // BoxGeometry groups: +x, -x, +y(top cut cap), -y, +z, -z
    const mats = [wallMat, wallMat, cutMat, wallMat, wallMat, wallMat];
    const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mats);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  // back wall (-Z) : full width
  addWall(XO * 2, CUT_H, WALL_T, 0, CUT_H / 2, ROOM.z0 - WALL_T / 2);
  // left wall (-X) : z ROOM.z0 .. ROOM.z1
  addWall(WALL_T, CUT_H, ROOM.z1 - ROOM.z0, -(ROOM.x1 + WALL_T / 2), CUT_H / 2, (ROOM.z0 + ROOM.z1) / 2);
  // right wall (+X) : same low height — the room reads as one closed plan outline
  addWall(WALL_T, CUT_H, ROOM.z1 - ROOM.z0, (ROOM.x1 + WALL_T / 2), CUT_H / 2, (ROOM.z0 + ROOM.z1) / 2);
  // front wall (z ROOM.z1 .. ROOM.z1+WALL_T): two low piers flanking the sliding-door opening
  const PIER_W = XO - DOOR.x1; // 2.42 - 1.95 = 0.47
  addWall(PIER_W, CUT_H, WALL_T, -(DOOR.x1 + PIER_W / 2), CUT_H / 2, ROOM.z1 + WALL_T / 2); // front-left pier x -2.42..-1.95
  addWall(PIER_W, CUT_H, WALL_T, (DOOR.x1 + PIER_W / 2), CUT_H / 2, ROOM.z1 + WALL_T / 2);  // front-right pier x 1.95..2.42

  /* ---------- sliding glass doors : low extruded plan-style panels ---------- */
  {
    const doorGroup = new THREE.Group();
    const H = DOOR.h;            // 0.48 — 벽과 같은 낮은 돌출 높이 (상단 헤더 빔 없음)
    const frameD = 0.04;
    const railW = DOOR.rail;     // 0.05
    const span = DOOR.x1 - DOOR.x0;       // 3.9
    const zMid = (DOOR.zA + DOOR.zB) / 2; // 1.44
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
      const hb = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.16, 0.03)), bronzeMat);
      hb.position.set(x0 + railW + 0.07, H * 0.5, z + frameD / 2 + 0.02);
      doorGroup.add(hb);
    }
    // panel A (fixed, left track) DOOR.x0 .. 0.02 ; panel B (slid open 0.42 → right track) -0.40 .. DOOR.x1
    addPanel(DOOR.x0, 0.02, DOOR.zA);
    addPanel(-0.40, DOOR.x1, DOOR.zB);
    // bottom track rail : spans the whole opening, ends flush with the two front piers
    const trackBar = new THREE.Mesh(track(new THREE.BoxGeometry(span, 0.025, 0.13)), bronzeMat);
    trackBar.position.set(0, 0.0125, zMid);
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

  /* ---------- rich ryokan interior (정적 소품은 재질별 병합 → 드로우콜 최소화) ---------- */
  const PROP_BUCKETS = new Map();
  const _pm = new THREE.Matrix4(), _pq = new THREE.Quaternion(), _pe = new THREE.Euler();
  const _pv = new THREE.Vector3(), _ps = new THREE.Vector3();
  function prop(mat, geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    _pe.set(rx, ry, rz);
    _pq.setFromEuler(_pe);
    _pv.set(x, y, z); _ps.set(sx, sy, sz);
    _pm.compose(_pv, _pq, _ps);
    g.applyMatrix4(_pm);
    let b = PROP_BUCKETS.get(mat);
    if (!b) { b = []; PROP_BUCKETS.set(mat, b); }
    b.push(g);
  }
  function mergePropGeos(geos) {
    let total = 0;
    for (const g of geos) total += g.attributes.position.count;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
    let o = 0;
    for (const g of geos) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      o += n;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return out;
  }

  const bucketInnerMat = track(new THREE.MeshStandardMaterial({ color: 0x3f2c18, roughness: 0.8, metalness: 0 }));
  const soilMat = track(new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1, metalness: 0 }));

  /* #1 : 린넨 러그 (침대 아래 포근한 카펫) */
  prop(rugMat, new THREE.BoxGeometry(2.04, 0.022, 2.20), -0.55, 0.013, -0.55);

  /* #2 : 양옆 협탁 + 따뜻한 미니 스탠드 램프 (은은한 앰버 글로우) */
  for (const [cx, cz, side] of [[-1.74, -1.42, -1], [0.64, -1.42, 1]]) {
    prop(oakMat, roundedBoxGeo(0.34, 0.035, 0.32, 0.012, 2), cx, 0.285, cz);
    prop(walnutMat, new THREE.BoxGeometry(0.30, 0.21, 0.28), cx, 0.165, cz);
    prop(slabSideMat, new THREE.BoxGeometry(0.303, 0.008, 0.283), cx, 0.19, cz);
    prop(bronzeMat, new THREE.SphereGeometry(0.013, 8, 6), cx + side * 0.05, 0.155, cz + 0.145);
    for (const lx of [-0.12, 0.12]) for (const lz of [-0.11, 0.11]) {
      prop(walnutMat, new THREE.CylinderGeometry(0.012, 0.01, 0.06, 6), cx + lx, 0.03, cz + lz);
    }
    const tipX = cx + side * 0.07, tipZ = cz - 0.07;
    prop(bronzeMat, new THREE.CylinderGeometry(0.045, 0.055, 0.025, 16), tipX, 0.315, tipZ);
    prop(bronzeMat, new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), tipX, 0.385, tipZ);
    prop(lampShadeMat, new THREE.CylinderGeometry(0.055, 0.075, 0.10, 18), tipX, 0.47, tipZ);
    if (side > 0) {
      prop(pillowMat, roundedBoxGeo(0.15, 0.022, 0.11, 0.006, 1), cx - 0.06, 0.313, cz + 0.05, 0, 0.22, 0);
    } else {
      prop(ceramicDarkMat, new THREE.CylinderGeometry(0.03, 0.026, 0.045, 12), cx - 0.06, 0.325, cz + 0.05);
    }
  }

  /* #3 : 욕실 (낮은 실내 칸막이 벽 · 세면대·거울 · 샤워부스 · 변기) */
  const BATH = { x0: 0.90, x1: 2.20, z0: -1.75, z1: -0.45 };
  const PART_H = 0.30;
  const PART_T = 0.07;
  function addPartition(w, h, d, x, z) {
    const mats = [partitionMat, partitionMat, partitionCutMat, partitionMat, partitionMat, partitionMat];
    const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mats);
    m.position.set(x, h / 2, z);
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m); return m;
  }
  addPartition(PART_T, PART_H, BATH.z1 - BATH.z0, BATH.x0 + PART_T / 2, (BATH.z0 + BATH.z1) / 2); // left partition
  addPartition(BATH.x1 - BATH.x0, PART_H, PART_T, (BATH.x0 + BATH.x1) / 2, BATH.z1 - PART_T / 2); // front partition facing the room
  {
    // bright stone-tile bathroom floor
    prop(bathTileMat, new THREE.PlaneGeometry(BATH.x1 - BATH.x0, BATH.z1 - BATH.z0), (BATH.x0 + BATH.x1) / 2, 0.006, (BATH.z0 + BATH.z1) / 2, -Math.PI / 2, 0, 0);
    // vanity counter + vessel basin + mirror (back wall)
    prop(walnutMat, new THREE.BoxGeometry(0.52, 0.24, 0.28), 1.28, 0.13, -1.60);
    prop(basinMat, new THREE.BoxGeometry(0.58, 0.035, 0.32), 1.28, 0.2725, -1.60);
    prop(whitePorcelainMat, new THREE.CylinderGeometry(0.115, 0.095, 0.04, 20), 1.28, 0.31, -1.585);
    prop(showerFloorMat, new THREE.CylinderGeometry(0.09, 0.08, 0.012, 18), 1.28, 0.333, -1.585);
    prop(bronzeMat, new THREE.CylinderGeometry(0.011, 0.011, 0.12, 8), 1.28, 0.35, -1.72);
    prop(bronzeMat, new THREE.CylinderGeometry(0.009, 0.009, 0.10, 8), 1.28, 0.405, -1.675, Math.PI / 2, 0, 0);
    prop(mirrorMat, new THREE.BoxGeometry(0.50, 0.30, 0.02), 1.28, 0.37, -1.735);
    prop(bronzeMat, new THREE.BoxGeometry(0.54, 0.34, 0.012), 1.28, 0.37, -1.742);
    prop(pillowMat, roundedBoxGeo(0.16, 0.035, 0.10, 0.012, 1), 1.47, 0.308, -1.60);
    // shower booth (back-right corner) with glass partitions
    prop(showerFloorMat, new THREE.PlaneGeometry(0.51, 0.56), 1.945, 0.008, -1.45, -Math.PI / 2, 0, 0);
    prop(glassMat, new THREE.BoxGeometry(0.02, 0.42, 0.58), 1.68, 0.21, -1.45);
    prop(glassMat, new THREE.BoxGeometry(0.52, 0.42, 0.02), 1.945, 0.21, -1.16);
    prop(bronzeMat, new THREE.BoxGeometry(0.03, 0.022, 0.58), 1.68, 0.425, -1.45);
    prop(bronzeMat, new THREE.BoxGeometry(0.52, 0.022, 0.03), 1.945, 0.425, -1.16);
    prop(bronzeMat, new THREE.CylinderGeometry(0.011, 0.011, 0.36, 8), 2.175, 0.26, -1.45);
    prop(bronzeMat, new THREE.CylinderGeometry(0.01, 0.01, 0.10, 8), 2.13, 0.44, -1.45, 0, 0, Math.PI / 2);
    prop(bronzeMat, new THREE.CylinderGeometry(0.05, 0.05, 0.014, 18), 2.085, 0.432, -1.45);
    prop(bronzeMat, new THREE.BoxGeometry(0.055, 0.008, 0.055), 1.95, 0.014, -1.45);
    // simple white 3D toilet (against the left partition, facing into the room)
    prop(whitePorcelainMat, roundedBoxGeo(0.10, 0.32, 0.30, 0.02, 2), 1.03, 0.16, -0.80);
    prop(whitePorcelainMat, new THREE.CylinderGeometry(0.125, 0.105, 0.15, 16), 1.235, 0.075, -0.80, 0, 0, 0, 1.12, 1, 1);
    prop(whitePorcelainMat, new THREE.CylinderGeometry(0.13, 0.13, 0.04, 16), 1.235, 0.17, -0.80, 0, 0, 0, 1.1, 1, 1.0);
    prop(bronzeMat, new THREE.CylinderGeometry(0.022, 0.022, 0.012, 10), 1.03, 0.326, -0.80);
  }

  /* #4 : 현관 (도어 표시선 · 타일 바닥 · 슬림 수납) */
  {
    prop(entryTileMat, new THREE.PlaneGeometry(0.78, 0.87), 1.81, 0.005, -0.015, -Math.PI / 2, 0, 0);
    // slim shoe / wardrobe cabinet against the bathroom partition
    prop(oakMat, roundedBoxGeo(0.52, 0.50, 0.18, 0.02, 2), 1.70, 0.25, -0.35);
    prop(walnutMat, new THREE.BoxGeometry(0.008, 0.44, 0.184), 1.70, 0.25, -0.35);
    for (const kx of [1.675, 1.725]) prop(bronzeMat, new THREE.SphereGeometry(0.013, 8, 6), kx, 0.27, -0.255);
    // entrance door on the right wall + threshold line on the floor
    prop(walnutMat, new THREE.BoxGeometry(0.035, 0.50, 0.60), 2.185, 0.25, 0.0);
    for (const dz of [-0.315, 0.315]) prop(bronzeMat, new THREE.BoxGeometry(0.045, 0.52, 0.025), 2.18, 0.26, dz);
    prop(bronzeMat, new THREE.BoxGeometry(0.045, 0.025, 0.655), 2.18, 0.515, 0.0);
    prop(bronzeMat, new THREE.BoxGeometry(0.035, 0.025, 0.11), 2.155, 0.26, 0.20);
    prop(bronzeMat, new THREE.BoxGeometry(0.05, 0.012, 0.62), 2.10, 0.010, 0.0);
    // a pair of linen slippers welcomed at the entry
    prop(pillowMat, roundedBoxGeo(0.095, 0.028, 0.21, 0.012, 2), 1.56, 0.02, 0.16, 0, 0.18, 0);
    prop(pillowMat, roundedBoxGeo(0.095, 0.028, 0.21, 0.012, 2), 1.69, 0.02, 0.19, 0, -0.12, 0);
  }

  /* #5 : 티 테이블 (낮은 원목 티테이블 + 방석 2 + 다기 트레이) */
  {
    const TX = 1.12, TZ = 0.84;
    prop(oakMat, roundedBoxGeo(0.62, 0.05, 0.42, 0.02, 2), TX, 0.235, TZ);
    for (const lx of [-0.26, 0.26]) for (const lz of [-0.16, 0.16]) {
      prop(walnutMat, new THREE.BoxGeometry(0.036, 0.21, 0.036), TX + lx, 0.105, TZ + lz);
    }
    // lacquer tray + teapot + two cups (웰컴 티 / 다도)
    prop(walnutMat, roundedBoxGeo(0.34, 0.02, 0.22, 0.008, 1), TX - 0.08, 0.27, TZ);
    prop(ceramicDarkMat, new THREE.SphereGeometry(0.055, 16, 12), TX - 0.16, 0.325, TZ, 0, 0, 0, 1, 0.82, 1);
    prop(ceramicDarkMat, new THREE.CylinderGeometry(0.03, 0.034, 0.016, 12), TX - 0.16, 0.375, TZ);
    prop(ceramicDarkMat, new THREE.SphereGeometry(0.012, 8, 6), TX - 0.16, 0.392, TZ);
    prop(ceramicDarkMat, new THREE.CylinderGeometry(0.011, 0.016, 0.06, 8), TX - 0.105, 0.345, TZ, 0, 0, Math.PI / 3);
    for (const [cx, cz] of [[TX + 0.01, TZ - 0.055], [TX + 0.05, TZ + 0.05]]) {
      prop(whitePorcelainMat, new THREE.CylinderGeometry(0.028, 0.023, 0.042, 12), cx, 0.301, cz);
    }
    // two zabuton cushions flanking the table
    for (const [cx, mat] of [[0.63, cushionIndigoMat], [1.63, cushionTanMat]]) {
      prop(mat, roundedBoxGeo(0.30, 0.075, 0.30, 0.035, 4), cx, 0.04, 0.84);
      prop(mat, new THREE.SphereGeometry(0.022, 8, 6), cx, 0.082, 0.84, 0, 0, 0, 1, 0.5, 1);
    }
  }

  /* #6 : TV (침대 쪽을 향한 슬림 콘솔 + 다크 스크린) */
  {
    prop(walnutMat, roundedBoxGeo(0.19, 0.26, 0.80, 0.02, 2), 2.085, 0.13, 0.82);
    prop(oakMat, roundedBoxGeo(0.21, 0.025, 0.84, 0.01, 1), 2.08, 0.2725, 0.82);
    for (const kz of [0.62, 1.02]) prop(bronzeMat, new THREE.SphereGeometry(0.013, 8, 6), 1.985, 0.15, kz);
    prop(darkFrameMat, roundedBoxGeo(0.15, 0.02, 0.30, 0.008, 1), 2.10, 0.295, 0.82);
    prop(darkFrameMat, new THREE.BoxGeometry(0.04, 0.10, 0.14), 2.13, 0.35, 0.82);
    prop(darkFrameMat, new THREE.BoxGeometry(0.035, 0.42, 0.66), 2.08, 0.49, 0.82);
    prop(screenMat, new THREE.PlaneGeometry(0.62, 0.36), 2.060, 0.49, 0.82, 0, -Math.PI / 2, 0);
    prop(darkFrameMat, new THREE.BoxGeometry(0.055, 0.03, 0.36), 2.05, 0.30, 0.82);
    // aroma-oil diffuser with reeds (체크인 아로마 테라피 포인트)
    prop(ceramicDarkMat, new THREE.CylinderGeometry(0.024, 0.03, 0.055, 12), 2.10, 0.313, 1.12);
    for (const rx of [-0.012, 0.012]) {
      prop(oakMat, new THREE.CylinderGeometry(0.003, 0.003, 0.13, 5), 2.10 + rx, 0.39, 1.12, 0, 0, rx * 9);
    }
  }

  /* #7 : 테라스 소품 (우드 스툴 · 수건 · 나무 바가지 · 화분) */
  {
    // small hinoki stool with folded towel (right of the tub)
    prop(hinokiOuterMat, new THREE.CylinderGeometry(0.16, 0.17, 0.24, 20), 1.05, 0.12, 2.28);
    prop(pillowMat, roundedBoxGeo(0.22, 0.05, 0.15, 0.016, 2), 1.05, 0.27, 2.28);
    prop(pillowMat, roundedBoxGeo(0.20, 0.035, 0.13, 0.014, 2), 1.05, 0.31, 2.28);
    // wooden bath bucket (바가지) on the deck
    prop(basketMat, new THREE.CylinderGeometry(0.105, 0.09, 0.13, 18), 0.86, 0.065, 3.02);
    prop(bucketInnerMat, new THREE.CircleGeometry(0.088, 16), 0.86, 0.128, 3.02, -Math.PI / 2, 0, 0);
    prop(basketMat, new THREE.TorusGeometry(0.10, 0.009, 6, 20, Math.PI), 0.86, 0.125, 3.02, 0, Math.PI / 2, 0);
    // second small stool on the left with a rolled towel
    prop(hinokiOuterMat, new THREE.CylinderGeometry(0.155, 0.165, 0.23, 20), -1.04, 0.115, 2.42);
    prop(pillowMat, new THREE.CylinderGeometry(0.055, 0.055, 0.22, 14), -1.04, 0.285, 2.42, 0, 0, Math.PI / 2);
    // boutique potted plant near the glass door
    prop(potMat, new THREE.CylinderGeometry(0.15, 0.11, 0.22, 18), -1.92, 0.11, 1.90);
    prop(soilMat, new THREE.CircleGeometry(0.135, 16), -1.92, 0.221, 1.90, -Math.PI / 2, 0, 0);
    prop(leafMat, new THREE.SphereGeometry(0.16, 14, 10), -1.92, 0.40, 1.90, 0, 0, 0, 1, 1.15, 1);
    prop(leafMat2, new THREE.SphereGeometry(0.12, 12, 9), -1.83, 0.52, 1.95);
    prop(leafMat2, new THREE.SphereGeometry(0.105, 12, 9), -2.00, 0.50, 1.84);
    prop(leafMat, new THREE.ConeGeometry(0.07, 0.22, 9), -1.92, 0.66, 1.90);
  }

  // 재질별로 한 메시로 병합해 씬에 추가 (그림자·수광 플래그 동일)
  for (const [mat, geos] of PROP_BUCKETS) {
    const merged = track(mergePropGeos(geos));
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (mat === glassMat) mesh.renderOrder = 5;
    scene.add(mesh);
    for (const g of geos) { try { g.dispose(); } catch (_) {} }
  }
  PROP_BUCKETS.clear();

  /* ---------- hinoki tub (야외 우드 데크 위 · 테라스 바깥쪽 중앙) ---------- */
  const TUB = SCENE.tub;
  const WATER_Y = TUB.H - 0.07;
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
    for (const hy of [0.16, TUB.H - 0.17]) {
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
    waterMesh.position.y = WATER_Y;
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
      steamBase.size[i] = 0.10 + r2() * 0.18;
      pos[i * 3] = Math.cos(steamBase.ang[i]) * steamBase.rad[i];
      pos[i * 3 + 1] = WATER_Y + 0.04 + steamBase.phase[i] * 0.5;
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

  /* ---------- lights (bright, even studio lighting for a clean plan look) ---------- */
  const hemi = new THREE.HemisphereLight(0xffffff, 0xe6dccb, 1.25);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff2df, 1.75);
  key.position.set(4.6, 9.0, 6.4);
  key.target.position.set(0, 0.1, 0.8);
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

  // soft cool fill from the sea side
  const rim = new THREE.DirectionalLight(0x9fc0e2, 0.35);
  rim.position.set(-4.5, 6.0, 8.0);
  scene.add(rim);

  // warm interior lamp (실내 간접조명 · 상상의 등기구 형상 없이 빛만)
  const roomLight = new THREE.PointLight(0xffc690, 5.0, 8, 2);
  roomLight.position.set(-0.2, 1.4, -0.3);
  scene.add(roomLight);

  const roomFill = new THREE.PointLight(0xffd9b0, 2.0, 6, 2);
  roomFill.position.set(0.9, 1.1, 0.6);
  scene.add(roomFill);

  // warm tub glow (수면 반사)
  const tubLight = new THREE.PointLight(0xffcf9d, 3.0, 4, 2);
  tubLight.position.set(TUB.x, TUB.H + 0.5, TUB.z - 0.1);
  scene.add(tubLight);

  /* ---------- OrbitControls ---------- */
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.enableZoom = false; // 대표님 확정: 확대/축소 고정(핀치·힐 막음) — 전체 평면도가 딱 맞는 거리 유지
  controls.minDistance = 1.5;
  controls.maxDistance = 20;
  // 좌우 회전(azimuth)은 자유, 수직 기울기는 0.15~0.95 rad 탑다운 범위로 제한 (벽 뒤/아래로 파고들지 않음)
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = 0.95;
  controls.rotateSpeed = 0.62;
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

  /* ---------- plan labels : HTML overlay pinned to 3D anchors ---------- */
  const labelsLayer = document.createElement('div');
  labelsLayer.className = 'v3d-labels';
  labelsLayer.setAttribute('aria-hidden', 'true');
  stageEl.appendChild(labelsLayer);
  const labelItems = (SCENE.labels || []).map((cfg) => {
    const el = document.createElement('span');
    el.className = 'v3d-label';
    el.dataset.label = cfg.id;
    el.dataset.kind = cfg.kind || 'room';
    labelsLayer.appendChild(el);
    return { cfg, el, v: new THREE.Vector3(cfg.anchor[0], cfg.anchor[1], cfg.anchor[2]), half: 40, halfH: 11, lx: -999, ly: -999, lop: null };
  });
  const labelScratch = new THREE.Vector3();
  let labelLang = null;
  function refreshLabels() {
    const raw = String(getLang() || 'ko');
    const lang = ['ko', 'en', 'ja', 'zh'].includes(raw) ? raw : 'ko';
    if (lang === labelLang) return;
    labelLang = lang;
    for (const it of labelItems) {
      const t = it.cfg.text || {};
      it.el.textContent = t[lang] || t.ko || it.cfg.id;
      it.half = Math.ceil((it.el.offsetWidth || 72) / 2) + 2;
      it.halfH = Math.ceil((it.el.offsetHeight || 18) / 2) + 1;
      it.lx = -999; it.ly = -999; it.lop = null;
    }
  }
  refreshLabels();
  function updateLabels() {
    // 겹침/가장자리 자동 숨김: 앞선(핵심) 라벨부터 자리를 잡고, 겹치면 뒤 라벨이 숨는다.
    const placed = [];
    for (const it of labelItems) {
      labelScratch.copy(it.v).project(camera);
      const off = it.cfg.offset || [0, 0];
      const x = (labelScratch.x * 0.5 + 0.5) * viewW + off[0];
      const y = (-labelScratch.y * 0.5 + 0.5) * viewH + off[1];
      // keep pills clear of the canvas edge, the top chip and the bottom preset bar
      let on = labelScratch.z < 1 && x - it.half > 4 && x + it.half < viewW - 4 && y - it.halfH > 50 && y + it.halfH < viewH - 44;
      if (on) {
        for (const p of placed) {
          if (x + it.half > p.x0 && x - it.half < p.x1 && y + it.halfH > p.y0 && y - it.halfH < p.y1) { on = false; break; }
        }
      }
      const op = on ? '1' : '0';
      if (it.lop !== op || Math.abs(it.lx - x) > 0.2 || Math.abs(it.ly - y) > 0.2) {
        it.el.style.transform = 'translate(-50%,-50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
        it.el.style.opacity = op;
        it.lx = x; it.ly = y; it.lop = op;
      }
      if (on) placed.push({ x0: x - it.half, x1: x + it.half, y0: y - it.halfH, y1: y + it.halfH });
    }
  }

  /* ---------- preset tween ---------- */
  let tween = null;
  let activePreset = 'overview';
  function presetTo(name, { instant = false } = {}) {
    const p = PRESETS[name];
    if (!p) return false;
    activePreset = name;
    // clear any leftover drag inertia so the preset lands on its exact pose
    const wasDamping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = wasDamping;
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
      pos[i * 3 + 1] = (WATER_Y + 0.04) + ph * 0.5;
      pos[i * 3 + 2] = Math.sin(ang) * spread + Math.cos(t * 0.37 + i * 1.3) * 0.035;
      al[i] = Math.pow(Math.sin(Math.PI * ph), 1.15) * 0.26;
      steamGeo.attributes.aSize.array[i] = steamBase.size[i] * (0.75 + 0.75 * ph);
    }
    steamGeo.attributes.position.needsUpdate = true;
    steamGeo.attributes.aAlpha.needsUpdate = true;
    steamGeo.attributes.aSize.needsUpdate = true;
  }

  // 정적 씬 최적화: 그림자를 매 프레임 다시 그리지 않고 1회만 굽는다 (조명·그림자 주체 모두 고정, 카메라 이동과 무관)
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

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
    if (frame % 2 === 0) paintWater(t);
    updateSteam(t);
    if (waterMesh) {
      waterMesh.position.y = WATER_Y + Math.sin(t * 0.9) * 0.0025;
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
    updateLabels();
    renderer.render(scene, camera);
    frame++;
  }
  raf = requestAnimationFrame(tick);

  /* ---------- controller ---------- */
  const controller = {
    libSource,
    sceneId: SCENE.id,
    variantId: SCENE.variantId,
    variants: SCENE.variantIds,
    labelIds: labelItems.map((it) => it.cfg.id),
    refreshLabels,
    presets: Object.keys(PRESETS),
    presetTo,
    get activePreset() { return activePreset; },
    get cameraState() {
      return {
        pos: camera.position.toArray().map((n) => +n.toFixed(3)),
        target: controls.target.toArray().map((n) => +n.toFixed(3)),
        fov: +camera.fov.toFixed(1),
        preset: activePreset,
        polar: +controls.getPolarAngle().toFixed(3),
        azimuth: +controls.getAzimuthalAngle().toFixed(3),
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
      if (labelsLayer.parentNode) labelsLayer.parentNode.removeChild(labelsLayer);
    },
    get disposed() { return disposed; },
    get contextLost() { return contextLost; },
  };
  return controller;
}

  // 클래식 스크립트로 노출 (file:// 더블클릭·로컬 서버 모두에서 lazy 로드 가능)
  window.HKSViewer3D = { mountViewer3D, getLibSource, scenes: ROOM3D_SCENES };
})();
