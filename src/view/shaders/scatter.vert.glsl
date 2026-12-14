attribute vec4 source;
attribute vec4 radiance;
varying vec2 vSpot;
varying vec3 vLight;
varying float vRadius;
varying float vDepth;
void main() {
  vec4 p = modelViewMatrix*vec4(source.xyz,1.);
  vDepth = -p.z;
  vSpot = position.xy*2.;
  vRadius = source.w;
  vLight = radiance.rgb*radiance.a;
  p.xy += vSpot*source.w;
  gl_Position = projectionMatrix*p;
}
