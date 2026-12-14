varying vec2 vOval;
void main() {
  float alpha = 0.456;
  #ifdef STALKER
    alpha = 0.21;
  #endif
  gl_FragColor = vec4(0.018,0.024,0.033,alpha*(1.-smoothstep(0.05,1.,dot(vOval,vOval))));
}
