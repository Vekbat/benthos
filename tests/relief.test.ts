import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world';
import { DOMAIN } from '../src/sim/storage';
import { Bed } from '../src/view/bed';

test('the pelagic surface bridges the rift with bounded slope and clearance', () => {
  const bed = new Bed(createWorld(42,0));
  let deepest = 0;
  for (let j=0; j<=DOMAIN*2; j++) {
    for (let i=0; i<=DOMAIN*2; i++) {
      const x = i/2, y = j/2, z = bed.glideAt(x,y);
      assert.ok(Math.abs(z-bed.glideAt(x+0.5,y))<=0.156);
      assert.ok(Math.abs(z-bed.glideAt(x,y+0.5))<=0.156);
      const gap = z-bed.at(x,y);
      assert.ok(gap>-0.5);
      deepest = Math.max(deepest,gap);
    }
  }
  assert.ok(deepest>3);
});
