import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { VolumeField } from '../services/scientificApi';

interface VolumeRendererProps {
  field: VolumeField;
  opacity: number;
  threshold: number;
  displayMode: 'volume' | 'slice' | 'isosurface';
  verticalExaggeration: number;
}

const vertexShader = `
  varying vec3 vLocalPosition;
  void main() {
    vLocalPosition = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = `
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D uVolume;
  uniform vec3 uCameraLocal;
  uniform float uOpacity;
  uniform float uThreshold;
  uniform int uMode;
  varying vec3 vLocalPosition;

  vec2 intersectBox(vec3 origin, vec3 direction) {
    vec3 inverseDirection = 1.0 / direction;
    vec3 first = (-0.5 - origin) * inverseDirection;
    vec3 second = (0.5 - origin) * inverseDirection;
    vec3 minimum = min(first, second);
    vec3 maximum = max(first, second);
    return vec2(max(max(minimum.x, minimum.y), minimum.z), min(min(maximum.x, maximum.y), maximum.z));
  }

  vec3 palette(float value) {
    vec3 deep = vec3(0.025, 0.09, 0.38);
    vec3 cyan = vec3(0.02, 0.78, 0.85);
    vec3 lime = vec3(0.68, 0.92, 0.46);
    vec3 amber = vec3(1.0, 0.66, 0.22);
    if (value < 0.36) return mix(deep, cyan, value / 0.36);
    if (value < 0.68) return mix(cyan, lime, (value - 0.36) / 0.32);
    return mix(lime, amber, (value - 0.68) / 0.32);
  }

  void main() {
    vec3 rayDirection = normalize(vLocalPosition - uCameraLocal);
    vec2 bounds = intersectBox(uCameraLocal, rayDirection);
    if (bounds.x > bounds.y) discard;
    float cursor = max(bounds.x, 0.0);
    float rayEnd = bounds.y;
    vec4 accumulated = vec4(0.0);
    const int MAX_STEPS = 144;
    float stepSize = (rayEnd - cursor) / float(MAX_STEPS);
    for (int step = 0; step < MAX_STEPS; step++) {
      if (cursor > rayEnd || accumulated.a > 0.97) break;
      vec3 samplePosition = uCameraLocal + cursor * rayDirection + 0.5;
      vec3 texturePosition = vec3(samplePosition.xy, 1.0 - samplePosition.z);
      float raw = texture(uVolume, texturePosition).r;
      bool valid = raw > 0.002;
      float normalizedValue = max(0.0, (raw * 255.0 - 1.0) / 254.0);
      float alpha = 0.0;
      if (valid) {
        if (uMode == 0) alpha = (0.012 + 0.035 * normalizedValue) * uOpacity;
        else alpha = abs(normalizedValue - uThreshold) < 0.025 ? 0.72 * uOpacity : 0.0;
      }
      vec3 colour = palette(normalizedValue);
      accumulated.rgb += (1.0 - accumulated.a) * alpha * colour;
      accumulated.a += (1.0 - accumulated.a) * alpha;
      cursor += stepSize;
    }
    if (accumulated.a < 0.01) discard;
    gl_FragColor = accumulated;
  }
`;

const sliceVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const sliceFragmentShader = `
  precision highp float;
  uniform sampler2D uSlice;
  uniform float uOpacity;
  varying vec2 vUv;
  vec3 palette(float value) {
    vec3 deep = vec3(0.025, 0.09, 0.38);
    vec3 cyan = vec3(0.02, 0.78, 0.85);
    vec3 lime = vec3(0.68, 0.92, 0.46);
    vec3 amber = vec3(1.0, 0.66, 0.22);
    if (value < 0.36) return mix(deep, cyan, value / 0.36);
    if (value < 0.68) return mix(cyan, lime, (value - 0.36) / 0.32);
    return mix(lime, amber, (value - 0.68) / 0.32);
  }
  void main() {
    float raw = texture2D(uSlice, vUv).r;
    if (raw < 0.002) discard;
    float value = max(0.0, (raw * 255.0 - 1.0) / 254.0);
    gl_FragColor = vec4(palette(value), 0.94 * uOpacity);
  }
`;

function normalizeSlice(source: Uint8Array): Uint8Array {
  let minimum = 255;
  let maximum = 0;
  let validCount = 0;
  for (const value of source) {
    if (value === 0) continue;
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
    validCount += 1;
  }
  if (!validCount) return new Uint8Array(source.length);
  const normalized = new Uint8Array(source.length);
  for (let index = 0; index < source.length; index += 1) {
    normalized[index] = source[index] === 0 ? 0 : Math.max(1, Math.round(1 + ((source[index] - minimum) / Math.max(1, maximum - minimum)) * 254));
  }
  return normalized;
}

export function VolumeRenderer({ field, opacity, threshold, displayMode, verticalExaggeration }: VolumeRendererProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{ material: THREE.ShaderMaterial; mesh: THREE.Mesh; group: THREE.Group; sliceMesh: THREE.Mesh; sliceTexture: THREE.DataTexture } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#06121e');
    const camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 0.01, 100);
    camera.position.set(2.15, 1.35, 1.65);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0, -0.08);
    controls.minDistance = 1.6;
    controls.maxDistance = 7;

    const [depthCount, latitudeCount, longitudeCount] = field.shape;
    const texture = new THREE.Data3DTexture(field.values, longitudeCount, latitudeCount, depthCount);
    texture.format = THREE.RedFormat;
    texture.type = THREE.UnsignedByteType;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;

    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      side: THREE.FrontSide,
      depthWrite: false,
      uniforms: {
        uVolume: { value: texture },
        uCameraLocal: { value: new THREE.Vector3() },
        uOpacity: { value: 0.72 },
        uThreshold: { value: 0.55 },
        uMode: { value: 0 },
      },
    });
    const group = new THREE.Group();
    scene.add(group);
    const geometry = new THREE.BoxGeometry(2.4, 1.55, 1);
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: '#78dce6', transparent: true, opacity: 0.45 }));
    group.add(edges);

    const cellsPerSlice = latitudeCount * longitudeCount;
    const initialSliceIndex = Math.min(depthCount - 1, Math.round(0.55 * (depthCount - 1)));
    const sliceData = normalizeSlice(field.values.slice(initialSliceIndex * cellsPerSlice, (initialSliceIndex + 1) * cellsPerSlice));
    const sliceTexture = new THREE.DataTexture(sliceData, longitudeCount, latitudeCount, THREE.RedFormat, THREE.UnsignedByteType);
    sliceTexture.minFilter = THREE.LinearFilter;
    sliceTexture.magFilter = THREE.LinearFilter;
    sliceTexture.unpackAlignment = 1;
    sliceTexture.needsUpdate = true;
    const sliceMaterial = new THREE.ShaderMaterial({
      vertexShader: sliceVertexShader,
      fragmentShader: sliceFragmentShader,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: true,
      uniforms: { uSlice: { value: sliceTexture }, uOpacity: { value: 0.72 } },
    });
    const sliceGeometry = new THREE.PlaneGeometry(2.4, 1.55);
    const sliceMesh = new THREE.Mesh(sliceGeometry, sliceMaterial);
    sliceMesh.position.z = 0.5 - initialSliceIndex / Math.max(1, depthCount - 1);
    sliceMesh.visible = false;
    group.add(sliceMesh);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 2.7, 24, 18),
      new THREE.MeshBasicMaterial({ color: '#071b2d', wireframe: true, transparent: true, opacity: 0.5 }),
    );
    floor.position.z = -0.56 * mesh.scale.z;
    group.add(floor);
    group.scale.z = 0.7;
    stateRef.current = { material, mesh, group, sliceMesh, sliceTexture };

    let animationFrame = 0;
    const render = () => {
      controls.update();
      material.uniforms.uCameraLocal.value.copy(mesh.worldToLocal(camera.position.clone()));
      renderer.render(scene, camera);
      animationFrame = requestAnimationFrame(render);
    };
    render();
    const resize = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    return () => {
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      controls.dispose();
      geometry.dispose();
      sliceGeometry.dispose();
      texture.dispose();
      sliceTexture.dispose();
      material.dispose();
      sliceMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      stateRef.current = null;
    };
  }, [field]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    state.material.uniforms.uOpacity.value = displayMode === 'slice' ? 0.006 : opacity;
    state.material.uniforms.uThreshold.value = threshold;
    state.material.uniforms.uMode.value = displayMode === 'volume' ? 0 : 2;
    state.mesh.visible = true;
    state.sliceMesh.visible = displayMode === 'slice';
    const [depthCount, latitudeCount, longitudeCount] = field.shape;
    const sliceIndex = Math.min(depthCount - 1, Math.round(threshold * (depthCount - 1)));
    const cellsPerSlice = latitudeCount * longitudeCount;
    state.sliceTexture.image.data.set(normalizeSlice(field.values.subarray(sliceIndex * cellsPerSlice, (sliceIndex + 1) * cellsPerSlice)));
    state.sliceTexture.needsUpdate = true;
    state.sliceMesh.position.z = 0.5 - sliceIndex / Math.max(1, depthCount - 1);
    (state.sliceMesh.material as THREE.ShaderMaterial).uniforms.uOpacity.value = opacity;
    state.group.scale.z = Math.max(0.22, Math.min(1.1, verticalExaggeration / 100));
  }, [field, opacity, threshold, displayMode, verticalExaggeration]);

  return <div ref={hostRef} className="absolute inset-0" aria-label="Interactive three-dimensional scientific ocean volume" />;
}
