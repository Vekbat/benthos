attribute vec4 place;
attribute vec4 state;
attribute vec4 genes;
uniform sampler2D uSurface;
varying vec2 vOval;
void main() {
  float size = genes.x;
  vec2 extent = vec2(1.23,0.645)*(0.199 + 1.815 * pow(size,1.49));
  #ifdef TUBE
    extent = vec2(0.45,0.45)*(0.64+size);
  #endif
  #ifdef CRAB
    extent = vec2(1.25,1.17)*(0.39+size*0.99);
  #endif
  #ifdef STALKER
    extent = vec2(6.4,1.95)*(0.49+size*0.99);
  #endif
  vOval = position.xy*2.;
  float a = place.w;
  vec2 xy = place.xy + mat2(cos(a),sin(a),-sin(a),cos(a))*(vOval*extent);
  vec2 dims = vec2(textureSize(uSurface,0));
  float z = texture2D(uSurface,(xy*(dims-1.)/120.+0.5)/dims).r;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xy,z+0.038,1.);
}
