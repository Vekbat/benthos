varying vec3 vInk;
varying vec2 vTrace;
void main() {
  float feather = 1.-smoothstep(0.1,1.,abs(vTrace.x));
  // Partial absorption keeps a heavily traveled feeding ground from
  // blowing out to white. The youngest segment retains its guild color.
  float exposure = feather*pow(vTrace.y,1.57)*0.80;
  gl_FragColor=vec4(vInk*exposure,0.71*exposure);
}
