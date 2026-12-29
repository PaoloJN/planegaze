import * as THREE from 'three';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { buildModel, loadModel, MODEL_CLASSES, MODEL_FILES } from '@/lib/aircraft-models';
import type { AircraftClass } from '@/types';

/** One aircraft to draw, placed in metres relative to the layer's origin. */
export interface Air3dItem {
  cls: AircraftClass;
  east: number;
  north: number;
  /** Height above sea level, metres. */
  up: number;
  /** Degrees: track clockwise from north, nose-up pitch, right-wing-down bank. */
  heading: number;
  pitch: number;
  bank: number;
  scale: number;
  color: string;
}

const CAPACITY = 320;
const RAD = Math.PI / 180;

/**
 * Draws aircraft as real 3D models inside the map's own WebGL context, sharing its
 * depth buffer so mountains and buildings hide them properly. Everything is placed
 * relative to one origin (the camera's aircraft, or the map centre), which keeps the
 * numbers small enough for 32-bit floats.
 */
export class Air3dLayer implements CustomLayerInterface {
  id = 'air3d-models';
  type = 'custom' as const;
  renderingMode = '3d' as const;

  private map: MapLibreMap | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private meshes = new Map<AircraftClass, THREE.InstancedMesh>();
  private origin: [number, number] = [0, 0];
  private count = 0;
  private loading: AbortController | null = null;

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;

    // Bright, soft light from above and one side: the colour carries the altitude, so
    // shading only needs to show the shape.
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.4, 1, 0.3);
    this.scene.add(sun);

    const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
    for (const cls of MODEL_CLASSES) {
      const mesh = new THREE.InstancedMesh(buildModel(cls), material, CAPACITY);
      mesh.count = 0;
      mesh.frustumCulled = false; // instances are spread over hundreds of kilometres
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes.set(cls, mesh);
      this.scene.add(mesh);
    }

    // The simple shapes above are drawn at once; the real models replace them as they arrive.
    this.loading = new AbortController();
    for (const cls of MODEL_FILES) {
      loadModel(cls, this.loading.signal)
        .then((geometry) => {
          const mesh = this.meshes.get(cls);
          if (!mesh) return geometry.dispose();
          mesh.geometry.dispose();
          mesh.geometry = geometry;
          this.map?.triggerRepaint();
        })
        .catch((error) => {
          if ((error as Error).name !== 'AbortError') console.warn(error);
        });
    }
  }

  onRemove() {
    this.loading?.abort();
    for (const mesh of this.meshes.values()) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.meshes.clear();
    // The GL context belongs to the map, so the renderer itself is left alone.
    this.renderer = null;
    this.map = null;
  }

  /** Replace what is drawn. `origin` is [lon, lat] of the point the items are measured from. */
  set(origin: [number, number], items: Air3dItem[]) {
    this.origin = origin;
    this.count = items.length;
    const used = new Map<AircraftClass, number>();
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    dummy.rotation.order = 'YXZ';

    for (const item of items) {
      const mesh = this.meshes.get(item.cls);
      if (!mesh) continue;
      const index = used.get(item.cls) ?? 0;
      if (index >= CAPACITY) continue;
      used.set(item.cls, index + 1);

      // The map's model space: x east, y up, z south.
      dummy.position.set(item.east, item.up, -item.north);
      dummy.rotation.set(item.pitch * RAD, -item.heading * RAD, -item.bank * RAD);
      dummy.scale.setScalar(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.setColorAt(index, color.set(item.color));
    }

    for (const [cls, mesh] of this.meshes) {
      mesh.count = used.get(cls) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.map?.triggerRepaint();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    if (!this.map || !this.renderer || this.count === 0) return;
    const model = this.map.transform.getMatrixForModel(this.origin, 0);
    const projection = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as number[]);
    this.camera.projectionMatrix = projection.multiply(new THREE.Matrix4().fromArray(model as number[]));
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }
}
