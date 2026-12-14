uniform int uLens;
varying vec2 vSpot;
varying vec3 vLight;
varying float vRadius;
varying float vDepth;
void main() {
  float radius = dot(vSpot,vSpot);
  float d = (distanceToBed(gl_FragCoord.xy/uResolution)-vDepth)/vRadius;
  float vis = smoothstep(-1.05,0.06,d);
  float spot = (exp(-radius*4.7)*0.58 + exp(-radius*19.)*0.69 + exp(-radius*84.)*0.37);
  gl_FragColor = vec4(vLight*spot*vis*(uLens==1 ? 1. : 0.35),1.);
}
