attribute vec4 origin;
attribute vec4 destination;
uniform vec2 uResolution;
varying vec3 vInk;
varying vec2 vTrace;

void main() {
  vec4 a = projectionMatrix*modelViewMatrix*vec4(origin.xyz,1.);
  vec4 b = projectionMatrix*modelViewMatrix*vec4(destination.xyz,1.);
  if (min(a.w,b.w)<=0.01) {
    gl_Position=vec4(2.,2.,2.,1.);
    vTrace=vec2(0.);
    vInk=vec3(0.);
    return;
  }
  float body = destination.w;
  float t = position.x;
  vec2 line = (b.xy/b.w-a.xy/a.w)*uResolution;
  vec2 axis = line/max(length(line),0.00001);
  float life = clamp(origin.w+0.025*t,0.,1.);
  float stroke = body==3. ? 2.55 : body==2. ? 1.85 : 1.42;
  float radius = stroke*max(0.72,uResolution.y/980.)*(0.65+0.56*life);
  vec4 p = mix(a,b,t);
  vec2 n = vec2(-axis.y,axis.x)*position.y*radius;
  p.xy += 2.*(n+axis*0.31*(t-0.5))/uResolution*p.w;
  gl_Position=p;
  vTrace=vec2(position.y,life);
  vInk = body==3. ? vec3(1.,0.451,0.302) : body==2. ? vec3(0.553,0.793,1.) :
    body==4. ? vec3(0.924,0.739,0.945) : vec3(0.377,0.726,0.658);
}
