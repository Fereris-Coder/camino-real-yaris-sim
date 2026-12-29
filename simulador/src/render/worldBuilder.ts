import * as THREE from 'three';
import { MapData, RaceCheckpoint, RoadSegment } from '../types';
import { TerrainSystem } from '../physics/terrain';

export type TerrainLayerMode = 'opentopo' | 'satellite' | 'hypsometric';

export interface WorldHandles {
  scene: THREE.Scene;
  worldGroup: THREE.Group;
  sunLight: THREE.DirectionalLight;
  checkpointGroup: THREE.Group;
  setCheckpoints: (cps: RaceCheckpoint[], activeIndex: number) => void;
  setTerrainLayer: (mode: TerrainLayerMode) => void;
  setVerticalScale: (scale: number) => void;
  setIsolatedRoute: (points: [number, number][] | null, isolateCorridor: boolean) => void;
  setStudyMarker: (x: number, z: number, visible: boolean) => void;
}

/**
 * High-efficiency 3D Andean Mountain & Topographic Simulator World
 * - True 172x156 real DEM relief (2,497m .. 2,776m) with 3D diorama cutaway sides
 * - 1:1 Draped OpenStreetMap Topo 3D (OpenTopoMap) + Real Satellite Imagery + Hypsometric Contours
 * - Vertical relief exaggeration (1.0x driving .. 2.5x mountain study)
 * - Isolated Route 3D Study Ribbon (slope-colored + vertical profile curtain + corridor masking)
 */
export function buildSalcedoWorld(terrain: TerrainSystem, data: MapData): WorldHandles {
  const scene = new THREE.Scene();

  // Golden-hour crisp Andean atmosphere
  scene.background = new THREE.Color(0x9bc8e8);
  scene.fog = new THREE.FogExp2(0xb6d4e8, 0.00024);

  // Sky dome gradient
  const skyGeo = new THREE.SphereGeometry(5200, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2e6ec9) },
      horizonColor: { value: new THREE.Color(0xcce2f0) },
      groundColor: { value: new THREE.Color(0x242c38) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = h > 0.0
          ? mix(horizonColor, topColor, pow(h, 0.55))
          : mix(horizonColor, groundColor, min(1.0, -h * 4.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // Warm Andean Sun Disc + Soft Clouds
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(110, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff7dc, fog: false })
  );
  sunDisc.position.set(2200, 1650, 1400);
  scene.add(sunDisc);

  const cloudGeo = new THREE.DodecahedronGeometry(110, 1);
  cloudGeo.scale(2.4, 0.55, 1.3);
  const cloudInst = new THREE.InstancedMesh(
    cloudGeo,
    new THREE.MeshBasicMaterial({ color: 0xf4f8fc, transparent: true, opacity: 0.65, fog: false }),
    26
  );
  const cDummy = new THREE.Object3D();
  for (let i = 0; i < 26; i++) {
    const ang = (i / 26) * Math.PI * 2 + (i % 3) * 0.25;
    const rad = 2200 + (i % 4) * 550;
    cDummy.position.set(Math.cos(ang) * rad, 850 + (i % 5) * 90, Math.sin(ang) * rad);
    cDummy.rotation.set(0, ang, 0);
    const sc = 0.9 + (i % 3) * 0.5;
    cDummy.scale.set(sc, sc * 0.8, sc);
    cDummy.updateMatrix();
    cloudInst.setMatrixAt(i, cDummy.matrix);
  }
  scene.add(cloudInst);

  // Lighting
  const hemi = new THREE.HemisphereLight(0xe5f2ff, 0x5c6946, 0.95);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.05);
  sunLight.position.set(160, 260, 120);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 750;
  const d = 90;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // World Group (scaled vertically in 3D Topographic Study Mode!)
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  // 1. High-Res Real 3D DEM Mountain Mesh with exact 1:1 Geographic UVs (0..1)
  const meta = data.meta;
  const segX = 180;
  const segZ = 200;
  const terrGeo = new THREE.PlaneGeometry(meta.widthMeters, meta.depthMeters, segX, segZ);
  terrGeo.rotateX(-Math.PI / 2);

  const posAttr = terrGeo.attributes.position as THREE.BufferAttribute;
  const uvAttr = terrGeo.attributes.uv as THREE.BufferAttribute;
  const baseHypsoColors = new Float32Array(posAttr.count * 3);
  const activeColors = new Float32Array(posAttr.count * 3);
  const vertexWorldXZ = new Float32Array(posAttr.count * 2);

  const centerX = (meta.xMin + meta.xMax) * 0.5;
  const centerZ = (meta.zMin + meta.zMax) * 0.5;
  const elevSpan = Math.max(1, meta.maxElevation - meta.minElevation);

  const col = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + centerX;
    const wz = posAttr.getZ(i) + centerZ;
    vertexWorldXZ[i * 2] = wx;
    vertexWorldXZ[i * 2 + 1] = wz;

    let h = terrain.getHeightAt(wx, wz);

    // Carve slightly right under roads so asphalt never clips
    const gs = terrain.sampleGround(wx, wz);
    if (gs.distToRoad < 16) {
      const blend = Math.max(0, 1 - gs.distToRoad / 16);
      h -= blend * blend * 0.65;
    }

    posAttr.setXYZ(i, wx, h, wz);

    // Exact geographic UV (0..1): u=0 at xMin (West), u=1 at xMax (East); v=1 at zMin (North), v=0 at zMax (South)
    const u = (wx - meta.xMin) / (meta.xMax - meta.xMin);
    const v = 1.0 - (wz - meta.zMin) / (meta.zMax - meta.zMin);
    uvAttr.setXY(i, u, v);

    // Hypsometric elevation tint + crisp 20m contour lines for topographic study
    const t = Math.max(0, Math.min(1, h / elevSpan));
    const absElev = meta.baseElevation + h;
    const nearContour20 = Math.abs((absElev % 20) - 10) > 9.35;
    const nearContour100 = Math.abs((absElev % 100) - 50) > 48.8;

    if (t < 0.25) col.setRGB(0.18 + t * 0.6, 0.42 + t * 0.6, 0.25);
    else if (t < 0.55) col.setRGB(0.35 + (t - 0.25) * 1.1, 0.58 + (t - 0.25) * 0.2, 0.28);
    else if (t < 0.82) col.setRGB(0.66 + (t - 0.55) * 0.4, 0.55 - (t - 0.55) * 0.3, 0.34);
    else col.setRGB(0.78, 0.72, 0.65);

    if (nearContour100) col.multiplyScalar(0.52);
    else if (nearContour20) col.multiplyScalar(0.76);

    baseHypsoColors[i * 3] = col.r;
    baseHypsoColors[i * 3 + 1] = col.g;
    baseHypsoColors[i * 3 + 2] = col.b;

    // Default white vertex color (multiplies cleanly with OpenTopoMap / Satellite textures)
    activeColors[i * 3] = 1.0;
    activeColors[i * 3 + 1] = 1.0;
    activeColors[i * 3 + 2] = 1.0;
  }

  const colorAttr = new THREE.BufferAttribute(activeColors, 3);
  terrGeo.setAttribute('color', colorAttr);
  terrGeo.computeVertexNormals();

  // Load real 2048x2048 OpenTopoMap & Satellite textures
  const texLoader = new THREE.TextureLoader();
  const topoTex = texLoader.load('/data/salcedo_opentopo.jpg');
  topoTex.colorSpace = THREE.SRGBColorSpace;
  topoTex.anisotropy = 8;

  const satTex = texLoader.load('/data/salcedo_satellite.jpg');
  satTex.colorSpace = THREE.SRGBColorSpace;
  satTex.anisotropy = 8;

  // Start with Real Satellite draped onto the 3D mountain (and instant switch to OpenTopoMap 3D!)
  let currentLayer: TerrainLayerMode = 'satellite';
  const terrMat = new THREE.MeshStandardMaterial({
    map: satTex,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.0,
  });
  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.receiveShadow = true;
  worldGroup.add(terrMesh);

  // 1b. 3D Topographic Diorama Cutaway Skirt around the 4 outer edges of the terrain block
  const skirtVerts: number[] = [];
  const baseDropY = -35;
  const addEdgeWall = (pts: [number, number][]) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const h0 = terrain.getHeightAt(x0, z0);
      const h1 = terrain.getHeightAt(x1, z1);
      skirtVerts.push(
        x0, h0, z0, x0, baseDropY, z0, x1, h1, z1,
        x0, baseDropY, z0, x1, baseDropY, z1, x1, h1, z1
      );
    }
  };
  const nEdge = 60;
  const northEdge: [number, number][] = [];
  const southEdge: [number, number][] = [];
  const westEdge: [number, number][] = [];
  const eastEdge: [number, number][] = [];
  for (let i = 0; i <= nEdge; i++) {
    const f = i / nEdge;
    northEdge.push([meta.xMin + f * meta.widthMeters, meta.zMin]);
    southEdge.push([meta.xMax - f * meta.widthMeters, meta.zMax]);
    westEdge.push([meta.xMin, meta.zMax - f * meta.depthMeters]);
    eastEdge.push([meta.xMax, meta.zMin + f * meta.depthMeters]);
  }
  addEdgeWall(northEdge);
  addEdgeWall(southEdge);
  addEdgeWall(westEdge);
  addEdgeWall(eastEdge);
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtVerts, 3));
  wallGeo.computeVertexNormals();
  const dioramaBase = new THREE.Mesh(
    wallGeo,
    new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.95, side: THREE.DoubleSide })
  );
  worldGroup.add(dioramaBase);

  // 2. Real OSM Roads with Sloped Shoulder Skirts
  const e35Pos: number[] = [];
  const e35Uv: number[] = [];
  const mainPos: number[] = [];
  const mainUv: number[] = [];
  const ruralPos: number[] = [];
  const ruralUv: number[] = [];
  const skirtPos: number[] = [];

  const addRoadRibbon = (road: RoadSegment, targetPos: number[], targetUvs: number[], lift: number) => {
    const halfW = road.width * 0.5;
    const shoulderW = halfW + 1.4;
    const densePts: [number, number][] = [];
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x0, z0] = road.points[i];
      const [x1, z1] = road.points[i + 1];
      const dist = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(dist / 6));
      for (let s = 0; s < steps; s++) {
        const f = s / steps;
        densePts.push([x0 + (x1 - x0) * f, z0 + (z1 - z0) * f]);
      }
    }
    densePts.push(road.points[road.points.length - 1]);

    let accumLen = 0;
    for (let i = 0; i < densePts.length - 1; i++) {
      const [x0, z0] = densePts[i];
      const [x1, z1] = densePts[i + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.2) continue;

      const ux = -dz / segLen;
      const uz = dx / segLen;
      const nx = ux * halfW;
      const nz = uz * halfW;

      const y0C = terrain.getHeightAt(x0, z0) + lift;
      const y1C = terrain.getHeightAt(x1, z1) + lift;

      const v0 = accumLen * 0.14;
      const v1 = (accumLen + segLen) * 0.14;
      accumLen += segLen;

      targetPos.push(
        x0 + nx, y0C, z0 + nz,
        x1 + nx, y1C, z1 + nz,
        x0 - nx, y0C, z0 - nz,

        x0 - nx, y0C, z0 - nz,
        x1 + nx, y1C, z1 + nz,
        x1 - nx, y1C, z1 - nz
      );
      targetUvs.push(0, v0, 0, v1, 1, v0, 1, v0, 0, v1, 1, v1);

      const sx = ux * shoulderW;
      const sz = uz * shoulderW;
      const y0SL = terrain.getHeightAt(x0 + sx, z0 + sz) - 0.85;
      const y1SL = terrain.getHeightAt(x1 + sx, z1 + sz) - 0.85;
      const y0SR = terrain.getHeightAt(x0 - sx, z0 - sz) - 0.85;
      const y1SR = terrain.getHeightAt(x1 - sx, z1 - sz) - 0.85;

      skirtPos.push(
        x0 + sx, y0SL, z0 + sz, x0 + nx, y0C, z0 + nz, x1 + sx, y1SL, z1 + sz,
        x0 + nx, y0C, z0 + nz, x1 + nx, y1C, z1 + nz, x1 + sx, y1SL, z1 + sz,
        x0 - nx, y0C, z0 - nz, x0 - sx, y0SR, z0 - sz, x1 - nx, y1C, z1 - nz,
        x0 - sx, y0SR, z0 - sz, x1 - sx, y1SR, z1 - sz, x1 - nx, y1C, z1 - nz
      );
    }
  };

  for (const road of data.roads) {
    if (road.type === 'trunk' || road.type === 'trunk_link' || road.ref.includes('E35')) {
      addRoadRibbon(road, e35Pos, e35Uv, 0.29);
    } else if (road.surface === 'asphalt' || road.type === 'primary' || road.type === 'secondary' || road.type === 'tertiary') {
      addRoadRibbon(road, mainPos, mainUv, 0.29);
    } else {
      addRoadRibbon(road, ruralPos, ruralUv, 0.23);
    }
  }

  const createRoadTex = (baseHex: string, centerHex: string, dashed: boolean) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    // Realistic asphalt aggregate micro-grit
    for (let i = 0; i < 6500; i++) {
      const bright = Math.random() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }

    // Polished dark tire-wear tracks in both lanes
    const drawTrack = (x: number, w: number) => {
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.22)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, w, 512);
    };
    drawTrack(75, 76);
    drawTrack(145, 76);
    drawTrack(290, 76);
    drawTrack(360, 76);

    // Subtle Ecuadorian road tar repair seam
    ctx.strokeStyle = 'rgba(12,14,18,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(40, 180);
    ctx.quadraticCurveTo(160, 195, 230, 170);
    ctx.stroke();

    // Crisp weathered white shoulder lines
    ctx.fillStyle = 'rgba(244,247,250,0.88)';
    ctx.fillRect(18, 0, 10, 512);
    ctx.fillRect(484, 0, 10, 512);

    // Center markings (double yellow E35 with reflective cat's-eye studs, or dashed white)
    ctx.fillStyle = centerHex;
    if (dashed) {
      ctx.fillRect(250, 48, 12, 224);
    } else {
      ctx.fillRect(238, 0, 10, 512);
      ctx.fillRect(264, 0, 10, 512);
      // Reflective yellow cat's-eye road studs
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(252, 120, 8, 12);
      ctx.fillRect(252, 376, 8, 12);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 16;
    return tex;
  };

  const roadsGroup = new THREE.Group();
  worldGroup.add(roadsGroup);

  const buildMesh = (positions: number[], uvs: number[] | null, mat: THREE.Material) => {
    if (positions.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (uvs) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    roadsGroup.add(mesh);
  };

  buildMesh(skirtPos, null, new THREE.MeshStandardMaterial({ color: 0x676252, roughness: 0.96, side: THREE.DoubleSide }));
  buildMesh(
    e35Pos,
    e35Uv,
    new THREE.MeshStandardMaterial({
      map: createRoadTex('#242830', '#f2c94c', false),
      roughness: 0.72,
      metalness: 0.08,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    })
  );
  buildMesh(
    mainPos,
    mainUv,
    new THREE.MeshStandardMaterial({
      map: createRoadTex('#2f343d', '#e8edf3', true),
      roughness: 0.78,
      metalness: 0.05,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
  );
  buildMesh(
    ruralPos,
    ruralUv,
    new THREE.MeshStandardMaterial({
      color: 0x7b6e59,
      roughness: 0.95,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );

  // 3. Laguna de Yambo
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x135b73,
    roughness: 0.12,
    metalness: 0.42,
    transparent: true,
    opacity: 0.92,
  });
  for (const w of data.waters) {
    if (w.points.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(w.points[0][0], -w.points[0][1]);
    let minH = Infinity;
    for (let i = 1; i < w.points.length; i++) {
      shape.lineTo(w.points[i][0], -w.points[i][1]);
      const h = terrain.getHeightAt(w.points[i][0], w.points[i][1]);
      if (h < minH) minH = h;
    }
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.y = Math.max(2, minH + 4.5);
    worldGroup.add(mesh);
  }

  // 4. Roadside Andean Trees, Houses, Greenhouses & Peaje Panzaleo
  const propsGroup = new THREE.Group();
  worldGroup.add(propsGroup);

  const treeCount = 1400;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.30, 4.5, 6);
  trunkGeo.translate(0, 2.25, 0);
  const crownGeo = new THREE.DodecahedronGeometry(2.5, 1);
  crownGeo.scale(1.0, 1.45, 1.0);
  crownGeo.translate(0, 6.4, 0);

  const trunkInst = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x56402c, roughness: 0.95 }), treeCount);
  const crownInst = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0x2f6032, roughness: 0.88 }), treeCount);

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  let placedTrees = 0;
  let seed = 4209;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (const road of data.roads) {
    if (placedTrees >= treeCount) break;
    const step = road.type === 'trunk' || road.surface === 'asphalt' ? 2 : 3;
    for (let i = 0; i < road.points.length - 1 && placedTrees < treeCount; i += step) {
      const [x0, z0] = road.points[i];
      const [x1, z1] = road.points[i + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 8) continue;
      const ux = -dz / len;
      const uz = dx / len;
      for (const side of [-1, 1]) {
        if (rand() > 0.45 || placedTrees >= treeCount) continue;
        const offset = road.width * 0.5 + 6.5 + rand() * 16;
        const px = (x0 + x1) * 0.5 + ux * offset * side;
        const pz = (z0 + z1) * 0.5 + uz * offset * side;
        const s = terrain.sampleGround(px, pz);
        if (s.surface !== 'offroad' || s.distToRoad < road.width * 0.5 + 3) continue;
        const sc = 0.75 + rand() * 0.85;
        dummy.position.set(px, s.height - 0.3, pz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * (0.9 + rand() * 0.4), sc);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(placedTrees, dummy.matrix);
        crownInst.setMatrixAt(placedTrees, dummy.matrix);
        cTmp.setHSL(0.28 + (rand() - 0.5) * 0.06, 0.42, 0.24 + rand() * 0.12);
        crownInst.setColorAt(placedTrees, cTmp);
        placedTrees++;
      }
    }
  }
  trunkInst.count = placedTrees;
  crownInst.count = placedTrees;
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  propsGroup.add(trunkInst, crownInst);

  // Peaje Panzaleo Toll Arch on E35
  const peajeLm = data.landmarks.find((l) => l.name.includes('Peaje'));
  if (peajeLm) {
    const pt = terrain.findNearestRoadPoint(peajeLm.x, peajeLm.z);
    const py = terrain.getHeightAt(pt.x, pt.z) + 0.3;
    const tollGroup = new THREE.Group();
    tollGroup.position.set(pt.x, py, pt.z);
    tollGroup.rotation.y = pt.heading;
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(18, 1.4, 6.5),
      new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.4, metalness: 0.2 })
    );
    canopy.position.y = 6.0;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(18.2, 0.4, 6.7), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
    stripe.position.y = 5.3;
    const pillarGeo = new THREE.BoxGeometry(0.9, 5.5, 2.2);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
    for (const px of [-7.5, 0, 7.5]) {
      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.set(px, 2.75, 0);
      tollGroup.add(p);
    }
    tollGroup.add(canopy, stripe);
    propsGroup.add(tollGroup);
  }

  // 5. Isolated Route 3D Study Group (glowing slope-colored 3D ribbon + elevation wall + hover beacon)
  const studyRouteGroup = new THREE.Group();
  worldGroup.add(studyRouteGroup);

  const beaconGroup = new THREE.Group();
  const beaconPole = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.2, 160, 12),
    new THREE.MeshBasicMaterial({ color: 0x00e5a0, transparent: true, opacity: 0.72 })
  );
  beaconPole.position.y = 80;
  const beaconOrb = new THREE.Mesh(
    new THREE.SphereGeometry(9, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xff2e63 })
  );
  beaconOrb.position.y = 14;
  beaconGroup.add(beaconPole, beaconOrb);
  beaconGroup.visible = false;
  worldGroup.add(beaconGroup);

  // Corridor mask helper: highlights terrain along the isolated route and dims everything else!
  let activeCorridorPoints: [number, number][] | null = null;
  let activeIsolateCorridor = false;

  const refreshTerrainVertexColors = () => {
    const useHypso = currentLayer === 'hypsometric';
    const pts = activeIsolateCorridor ? activeCorridorPoints : null;

    for (let i = 0; i < posAttr.count; i++) {
      let r = useHypso ? baseHypsoColors[i * 3] : 1.0;
      let g = useHypso ? baseHypsoColors[i * 3 + 1] : 1.0;
      let b = useHypso ? baseHypsoColors[i * 3 + 2] : 1.0;

      if (pts && pts.length >= 2) {
        const vx = vertexWorldXZ[i * 2];
        const vz = vertexWorldXZ[i * 2 + 1];
        let minD = Infinity;
        for (let k = 0; k < pts.length; k += 2) {
          const d = Math.hypot(vx - pts[k][0], vz - pts[k][1]);
          if (d < minD) minD = d;
        }
        // Smooth corridor spotlight: 100% bright within 240m of studied route, darkened to 26% outside!
        const fade = minD <= 240 ? 1.0 : Math.max(0.24, 1.0 - (minD - 240) / 380);
        r *= fade;
        g *= fade;
        b *= fade;
      }

      activeColors[i * 3] = r;
      activeColors[i * 3 + 1] = g;
      activeColors[i * 3 + 2] = b;
    }
    colorAttr.needsUpdate = true;
  };

  const setTerrainLayer = (mode: TerrainLayerMode) => {
    currentLayer = mode;
    if (mode === 'opentopo') {
      terrMat.map = topoTex;
    } else if (mode === 'satellite') {
      terrMat.map = satTex;
    } else {
      terrMat.map = null;
    }
    terrMat.needsUpdate = true;
    refreshTerrainVertexColors();
  };

  const setVerticalScale = (scale: number) => {
    worldGroup.scale.set(1, scale, 1);
  };

  const setIsolatedRoute = (points: [number, number][] | null, isolateCorridor: boolean) => {
    while (studyRouteGroup.children.length > 0) {
      studyRouteGroup.remove(studyRouteGroup.children[0]);
    }
    activeCorridorPoints = points;
    activeIsolateCorridor = isolateCorridor;
    roadsGroup.visible = !isolateCorridor;
    propsGroup.visible = !isolateCorridor;
    refreshTerrainVertexColors();

    if (!points || points.length < 2) return;

    // Densify route every 15m and color-code by real Andean slope %!
    const dense: [number, number, number][] = [];
    for (let i = 0; i < points.length - 1; i++) {
      const [x0, z0] = points[i];
      const [x1, z1] = points[i + 1];
      const dist = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(dist / 15));
      for (let s = 0; s < steps; s++) {
        const f = s / steps;
        const x = x0 + (x1 - x0) * f;
        const z = z0 + (z1 - z0) * f;
        dense.push([x, terrain.getHeightAt(x, z), z]);
      }
    }
    const last = points[points.length - 1];
    dense.push([last[0], terrain.getHeightAt(last[0], last[1]), last[1]]);

    const ribPos: number[] = [];
    const ribCol: number[] = [];
    const wallPos: number[] = [];
    const halfW = 9.5;
    const cSlope = new THREE.Color();

    for (let i = 0; i < dense.length - 1; i++) {
      const [x0, y0, z0] = dense[i];
      const [x1, y1, z1] = dense[i + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.2) continue;

      const slopePct = Math.abs((y1 - y0) / segLen) * 100;
      // Slope color: emerald (<3%), amber (3..7%), hot crimson (>7%)
      if (slopePct < 3.0) cSlope.setHex(0x00e5a0);
      else if (slopePct < 7.0) cSlope.setHex(0xffb800);
      else cSlope.setHex(0xff2e63);

      const nx = (-dz / segLen) * halfW;
      const nz = (dx / segLen) * halfW;
      const lift = 3.2;

      ribPos.push(
        x0 + nx, y0 + lift, z0 + nz, x1 + nx, y1 + lift, z1 + nz, x0 - nx, y0 + lift, z0 - nz,
        x0 - nx, y0 + lift, z0 - nz, x1 + nx, y1 + lift, z1 + nz, x1 - nx, y1 + lift, z1 - nz
      );
      for (let k = 0; k < 6; k++) ribCol.push(cSlope.r, cSlope.g, cSlope.b);

      // Translucent vertical elevation curtain down to terrain/base so height profile stands out in 3D!
      wallPos.push(
        x0, y0 + lift, z0, x0, 0, z0, x1, y1 + lift, z1,
        x0, 0, z0, x1, 0, z1, x1, y1 + lift, z1
      );
    }

    const ribGeo = new THREE.BufferGeometry();
    ribGeo.setAttribute('position', new THREE.Float32BufferAttribute(ribPos, 3));
    ribGeo.setAttribute('color', new THREE.Float32BufferAttribute(ribCol, 3));
    const ribMesh = new THREE.Mesh(
      ribGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
    );
    studyRouteGroup.add(ribMesh);

    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
    const wMesh = new THREE.Mesh(
      wGeo,
      new THREE.MeshBasicMaterial({ color: 0x00e5a0, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
    );
    studyRouteGroup.add(wMesh);

    // Start (Green) & Finish (Red) 3D Pins
    const addPin = (pt: [number, number, number], hex: number) => {
      const pin = new THREE.Mesh(new THREE.ConeGeometry(12, 36, 12), new THREE.MeshBasicMaterial({ color: hex }));
      pin.rotation.x = Math.PI;
      pin.position.set(pt[0], pt[1] + 28, pt[2]);
      studyRouteGroup.add(pin);
    };
    addPin(dense[0], 0x00e5a0);
    addPin(dense[dense.length - 1], 0xff2e63);
  };

  const setStudyMarker = (x: number, z: number, visible: boolean) => {
    beaconGroup.visible = visible;
    if (visible) {
      beaconGroup.position.set(x, terrain.getHeightAt(x, z), z);
    }
  };

  // 6. Race Checkpoint Gates Group
  const checkpointGroup = new THREE.Group();
  worldGroup.add(checkpointGroup);

  const setCheckpoints = (cps: RaceCheckpoint[], activeIndex: number) => {
    while (checkpointGroup.children.length > 0) {
      checkpointGroup.remove(checkpointGroup.children[0]);
    }
    if (cps.length === 0 || activeIndex >= cps.length) return;

    for (let idx = activeIndex; idx <= Math.min(cps.length - 1, activeIndex + 1); idx++) {
      const cp = cps[idx];
      const isCurrent = idx === activeIndex;
      const isFinish = idx === cps.length - 1;
      const y = terrain.getHeightAt(cp.x, cp.z);

      const gate = new THREE.Group();
      gate.position.set(cp.x, y, cp.z);

      const color = isFinish ? 0xff2e63 : isCurrent ? 0x00e5a0 : 0xffb800;
      const ringGeo = new THREE.CylinderGeometry(cp.radius * 0.65, cp.radius * 0.65, isCurrent ? 14 : 7, 24, 1, true);
      const ringMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: isCurrent ? 0.34 : 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = isCurrent ? 7 : 3.5;
      gate.add(ring);

      const flareGeo = new THREE.TorusGeometry(cp.radius * 0.65, 0.35, 8, 28);
      flareGeo.rotateX(Math.PI / 2);
      const flare = new THREE.Mesh(flareGeo, new THREE.MeshBasicMaterial({ color }));
      flare.position.y = 0.6;
      gate.add(flare);

      checkpointGroup.add(gate);
    }
  };

  return {
    scene,
    worldGroup,
    sunLight,
    checkpointGroup,
    setCheckpoints,
    setTerrainLayer,
    setVerticalScale,
    setIsolatedRoute,
    setStudyMarker,
  };
}
