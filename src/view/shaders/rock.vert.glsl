attribute vec4 detail;
varying vec4 vDetail;
varying vec3 vP;
varying vec3 vN;
void main(){
  vDetail = detail;
  vP = (modelMatrix*vec4(position,1.)).xyz/vec3(0.9,1.11,1.);
  vN = normal/vec3(1.,1.,modelMatrix[2].z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
}
