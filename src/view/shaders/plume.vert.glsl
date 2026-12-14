uniform vec4 uSource;
uniform vec3 uHalfBox;
varying vec3 vP;
void main() {
  vP = uSource.xyz + (position*2.+vec3(0.,0.,1.))*uHalfBox;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP,1.);
}
