// Ambient occlusion from the depth buffer, then tone mapping. Used by the High and Ultra presets.
import * as THREE from 'three';

const VS = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const AO = `
precision highp float; varying vec2 v; uniform sampler2D tD; uniform mat4 P, Pi; uniform vec2 px; uniform float rad;
vec3 at(vec2 u){ vec4 p = Pi * vec4(vec3(u, texture2D(tD, u).x) * 2. - 1., 1.); return p.xyz / p.w; }
float h(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main(){
  float d = texture2D(tD, v).x; if (d >= .9999) { gl_FragColor = vec4(1.); return; }
  vec3 p = at(v);
  vec3 r = at(v + vec2(px.x, 0.)) - p, l = p - at(v - vec2(px.x, 0.)), u = at(v + vec2(0., px.y)) - p, b = p - at(v - vec2(0., px.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float R = min(rad, -p.z * .09), a = h(gl_FragCoord.xy) * 6.2832, o = 0.; vec2 s = R * vec2(P[0][0], P[1][1]) / -p.z * .5;
  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) + .5) / float(SAMPLES), an = a + float(i) * 2.39996; vec3 q = at(v + vec2(cos(an), sin(an)) * sqrt(t) * s) - p;
    float L = length(q) + 1e-4; o += max(0., dot(n, q) / L - .06) * smoothstep(1., .2, L / (R * 1.6));
  }
  gl_FragColor = vec4(vec3(1. - clamp(o / float(SAMPLES) * 2.4, 0., .92)), 1.);
}`;
const MIX = `
varying vec2 v; uniform sampler2D tC, tA, tD; uniform vec2 px;
void main(){
  vec4 c = texture2D(tC, v); float d = texture2D(tD, v).x, s = 0., w = 0.;
  for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) { vec2 u = v + vec2(x, y) * px; float k = 1. / (1. + 9000. * abs(texture2D(tD, u).x - d)); s += texture2D(tA, u).x * k; w += k; }
  float ao = s / w, lum = dot(c.rgb, vec3(.3, .6, .1));
  gl_FragColor = vec4(c.rgb * mix(ao, 1., smoothstep(.9, 2.5, lum)), 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Post {
  private main: THREE.WebGLRenderTarget; private ao: THREE.WebGLRenderTarget;
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private sc = new THREE.Scene();
  private mAo: THREE.ShaderMaterial; private mMix: THREE.ShaderMaterial;
  constructor(private r: THREE.WebGLRenderer, samples: number, msaa: number) {
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: msaa, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.ao = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.mAo = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: AO, defines: { SAMPLES: samples }, uniforms: { tD: { value: this.main.depthTexture }, P: { value: new THREE.Matrix4() }, Pi: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, rad: { value: 5 } }, depthTest: false, depthWrite: false, toneMapped: false });
    this.mMix = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: MIX, uniforms: { tC: { value: this.main.texture }, tA: { value: this.ao.texture }, tD: { value: this.main.depthTexture }, px: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    this.quad.frustumCulled = false; this.sc.add(this.quad);
  }
  size(w: number, h: number) { this.main.setSize(w, h); const a = Math.ceil(w / 2), b = Math.ceil(h / 2); this.ao.setSize(a, b); this.mAo.uniforms.px.value.set(1 / w, 1 / h); this.mMix.uniforms.px.value.set(1 / a, 1 / b); }
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    const { r } = this; r.setRenderTarget(this.main); r.render(scene, cam);
    this.mAo.uniforms.P.value.copy(cam.projectionMatrix); this.mAo.uniforms.Pi.value.copy(cam.projectionMatrixInverse);
    this.quad.material = this.mAo; r.setRenderTarget(this.ao); r.render(this.sc, this.cam);
    this.quad.material = this.mMix; r.setRenderTarget(null); r.render(this.sc, this.cam);
  }
  dispose() { this.main.depthTexture?.dispose(); this.main.dispose(); this.ao.dispose(); this.mAo.dispose(); this.mMix.dispose(); this.quad.geometry.dispose(); }
}
