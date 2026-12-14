varying vec3 vP;
varying vec4 vTag;
uniform vec2 uPickOrigin;
uniform sampler2D uDepth;
uniform vec2 uResolution;
void main() {
  // The pass uses the optical animation, articulation and contact vertices.
  // Reject silhouettes hidden behind the bed, towers or another opaque body.
  vec2 at = (gl_FragCoord.xy+uPickOrigin)/uResolution;
  if (min(at.x,at.y)<0. || max(at.x,at.y)>1.) discard;
  if (length(cameraPosition-vP*vec3(0.9,1.11,1.))<2.2) discard;
  if (gl_FragCoord.z>texture2D(uDepth,at).r+0.000017) discard;
  float slot = floor(abs(vTag.w)+0.5);
  gl_FragColor = vec4(mod(slot,256.),floor(slot/256.),0.,255.)/255.;
}
