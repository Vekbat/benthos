import { Vector3 } from 'three';
import { TAU } from '../../sim/storage';
import { Loft } from '../mesh';

export type Detail = 0 | 1 | 2;
type Profile = [number, number, number, number, number]; // x, y, z, breadth, depth
export type Node = [number, number, number, number]; // center and radius
export const bilateral = [-1,1] as const;

export class Anatomy extends Loft {
  // A cross-section perpendicular to the body axis, or an upright bell/tube.
  profile(part: number, n: number, rows: Profile[], vertical = false, variation = 0) {
    const start = this.count;
    for (let j=0; j<rows.length; j++) {
      const [x,y,z,r,h] = rows[j], t = j/(rows.length-1);
      for (let i=0; i<n; i++) {
        const a = TAU*i/n;
        const da = Math.cos(a)*r, db = Math.sin(a)*h;
        if (vertical) this.vertex(x+da,y+db,z,part,t,variation,Math.sin(a));
        else this.vertex(x,y+da,z+db,part,t,variation,Math.sin(a));
      }
      if (j>0) this.join(start+(j-1)*n,n);
    }
  }

  // Parallel transport keeps a filament's section continuous through a bend.
  limb(part: number, sides: number, nodes: Node[], index = 0, flat = 1) {
    const start = this.count;
    const tangent = new Vector3(), u = new Vector3(0,0,1), v = new Vector3();
    for (let j=0; j<nodes.length; j++) {
      const [x,y,z,r] = nodes[j];
      const a = nodes[Math.max(0,j-1)], b = nodes[Math.min(nodes.length-1,j+1)];
      tangent.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
      if (Math.abs(u.dot(tangent)) > 0.995) u.set(1,0,0);
      v.crossVectors(tangent,u).normalize();
      u.crossVectors(v,tangent).normalize();
      for (let i=0; i<sides; i++) {
        const angle = TAU*i/sides;
        const m = r*Math.cos(angle)*flat, n = r*Math.sin(angle);
        this.vertex(x+u.x*m+v.x*n,y+u.y*m+v.y*n,z+u.z*m+v.z*n,
          part,j/(nodes.length-1),index,Math.cos(angle));
      }
      if (j>0) this.join(start+(j-1)*sides,sides);
    }
  }

  // Two-sided membrane with longitudinal and transverse coordinates.
  ribbon(part: number, edges: [number,number,number,number,number,number][], index = 0) {
    let p = this.count;
    for (let j=0; j<edges.length; j++,p+=2) {
      const [a,b,c,d,e,f] = edges[j], t = j/(edges.length-1);
      this.vertex(a,b,c,part,t,index,0);
      this.vertex(d,e,f,part,t,index,1);
      if (j > 0) this.indices.push(p-2,p-1,p,p,p-1,p+1);
    }
  }
}
