import * as THREE from 'three';

// Indexed lofts with a free four-channel material attribute per vertex.
export class Loft {
  positions: number[] = [];
  detail: number[] = [];
  indices: number[] = [];
  get count() { return this.positions.length / 3; }

  vertex(x: number, y: number, z: number, a = 0, b = 0, c = 0, d = 0) {
    this.positions.push(x, y, z);
    this.detail.push(a, b, c, d);
  }
  join(start: number, n: number, reverse = false) {
    for (let i = 0; i < n; i++) {
      const a = start+i, b = start+(i+1)%n;
      if (reverse) this.indices.push(a, a+n, b, a+n, b+n, b);
      else this.indices.push(a, b, a+n, a+n, b, b+n);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('detail', new THREE.Float32BufferAttribute(this.detail, 4));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}
