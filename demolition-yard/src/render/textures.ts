/** Tiling PBR surfaces, painted by shaders on the graphics card when the game loads. */
import * as THREE from 'three';

export const Layer = { Concrete: 0, ConcreteIn: 1, Brick: 2, BrickIn: 3, Timber: 4, TimberIn: 5, Steel: 6, Dirt: 7, Slab: 8 } as const;
const LAYERS = 9;
/** Size of one tile in metres, per layer. */
export const TILE = [2.4, 0.7, 0.9, 0.45, 1.3, 0.5, 1.6, 2.6, 4.0];
/** How deep the relief is, per layer, in metres. */
const DEPTH = [0.006, 0.03, 0.011, 0.018, 0.007, 0.012, 0.0022, 0.03, 0.012];

const LIB = /* glsl */ `
precision highp float;
precision highp int;
in vec2 vUv;
uint hu(uvec2 p){ p = 1103515245u*((p>>1u)^(p.yx)); uint h=1103515245u*((p.x)^(p.y>>3u)); return h^(h>>16u); }
float h1(ivec2 p){ return float(hu(uvec2(p+ivec2(4096)))&0xffffffu)/16777215.; }
vec2 h2(ivec2 p){ uint n=hu(uvec2(p+ivec2(4096))); return vec2(float(n&0xffffu),float((n*48271u>>8u)&0xffffu))/65535.; }
ivec2 wrap(ivec2 p, ivec2 per){ return ivec2(mod(vec2(p),vec2(per))); }
float vn(vec2 p, ivec2 per, int s){ ivec2 i=ivec2(floor(p)); vec2 f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  ivec2 o=ivec2(s*37,s*91);
  return mix(mix(h1(wrap(i,per)+o),h1(wrap(i+ivec2(1,0),per)+o),f.x),mix(h1(wrap(i+ivec2(0,1),per)+o),h1(wrap(i+ivec2(1),per)+o),f.x),f.y); }
float fbm(vec2 uv, ivec2 per, int oct, int s){ float a=.5,r=0.,n=0.; for(int k=0;k<oct;k++){ r+=a*vn(uv*vec2(per),per,s+k); n+=a; a*=.5; per*=2; } return r/n; }
// Voronoi: distance to nearest, second nearest, and id of the nearest cell.
vec4 vor(vec2 uv, ivec2 per, int s){ vec2 p=uv*vec2(per); ivec2 i=ivec2(floor(p)); vec2 f=fract(p); float d1=9.,d2=9.; ivec2 id=ivec2(0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 g=ivec2(x,y); ivec2 c=wrap(i+g,per)+ivec2(s*53,s*17); vec2 q=vec2(g)+.1+.8*h2(c)-f; float d=dot(q,q); if(d<d1){d2=d1;d1=d;id=c;}else if(d<d2)d2=d; }
  return vec4(sqrt(d1),sqrt(d2),h1(id),h1(id+ivec2(7,3))); }
float sat(float x){return clamp(x,0.,1.);}
struct S { vec3 a; float r; float h; };

S concrete(vec2 u){ S s;
  float big=fbm(u,ivec2(3),5,1), mid=fbm(u,ivec2(14),4,2), fine=fbm(u,ivec2(180),3,3), cloud=fbm(u+vec2(mid*.05),ivec2(6),5,9);
  s.a=mix(vec3(.40,.385,.36),vec3(.56,.545,.515),sat(big*.75+cloud*.6-.2));
  s.a*=.90+.2*fine; s.a=mix(s.a,s.a*vec3(1.05,.99,.9),sat(mid*1.6-.7));
  s.h=.72+.1*(mid-.5)+.10*(fine-.5);
  // Air bubbles left against the formwork.
  for(int k=0;k<2;k++){ vec4 v=vor(u,ivec2(k==0?46:92),4+k); float rad=(k==0?.20:.24)*v.z*v.z; float m=smoothstep(rad,rad*.55,v.x)*step(k==0?.80:.72,v.w)*step(.35,fbm(u,ivec2(5),2,30+k)); s.h-=m*.55; s.a*=1.-.45*m; }
  // Joints between formwork panels, two per tile, with tie holes.
  vec2 g=abs(fract(u*2.+.5)-.5); float j=smoothstep(.0035,.0012,min(g.x*.5,g.y*.5)); s.h-=j*.22; s.a*=1.-.16*j;
  float hal=smoothstep(.03,.0,min(g.x,g.y)); s.a*=1.-.05*hal;
  vec2 t=fract(u*2.+vec2(.25,.25))-.5; t.x=abs(t.x)-.0; float hole=smoothstep(.017,.013,length(t)); s.h-=hole*.5; s.a*=1.-.35*hole;
  // Hairline cracks.
  vec2 w=u+.035*(vec2(fbm(u,ivec2(7),4,11),fbm(u,ivec2(7),4,12))-.5); vec4 c=vor(w,ivec2(3),6); float cr=smoothstep(.012,.0,c.y-c.x)*smoothstep(.5,.62,fbm(u,ivec2(4),2,14)); s.h-=cr*.35; s.a*=1.-.4*cr;
  s.r=.88+.1*(fine-.5)-.12*sat(cloud*1.5-.9); return s; }

S aggregate(vec2 u){ S s; vec2 w=u+.012*(vec2(fbm(u,ivec2(20),3,1),fbm(u,ivec2(20),3,2))-.5);
  float n=fbm(u,ivec2(7),6,3), f=fbm(u,ivec2(120),3,4); s.a=mix(vec3(.38,.365,.34),vec3(.545,.525,.495),n)*(.85+.3*f); s.h=.32+.42*n+.12*f;
  for(int k=0;k<2;k++){ vec4 v=vor(w,ivec2(k==0?17:34),5+k); float d=v.y-v.x; float on=step(k==0?.52:.45,v.z); float m=smoothstep(.06,.22,d)*on;
    vec3 c=v.w<.3?vec3(.33,.32,.32):v.w<.55?vec3(.50,.43,.35):v.w<.8?vec3(.58,.55,.51):vec3(.36,.27,.22); c*=.8+.4*fbm(u,ivec2(90),2,8);
    s.a=mix(s.a,c,m*.85); s.h=mix(s.h,.45+.4*v.z*smoothstep(.0,.55,d),m); }
  s.r=.95; return s; }

S brick(vec2 u){ S s; vec2 g=u*vec2(4.,12.); float row=floor(g.y); g.x+=.5*mod(row,2.); ivec2 id=ivec2(mod(floor(g.x),4.),row); vec2 f=fract(g); vec2 r=h2(id+ivec2(11)), r2=h2(id+ivec2(47,5));
  vec2 m=vec2(.225,.075); vec2 warp=(vec2(fbm(u,ivec2(26),4,1),fbm(u,ivec2(26),4,2))-.5)*.010;
  vec2 q=(f-.5)*m+warp*.8; vec2 b=abs(q)-(m*.5-vec2(.0052)); float edge=length(max(b+.004,0.))+min(max(b.x,b.y)+.004,0.)-.004;
  float in_=smoothstep(.0012,-.0022,edge+(fbm(u,ivec2(70),3,3)-.5)*.0045);
  float fine=fbm(u,ivec2(200),3,4), mid=fbm(u+r.x*.37,ivec2(22),4,5);
  vec3 c=mix(vec3(.36,.155,.105),vec3(.50,.235,.155),r.x); c=mix(c,vec3(.55,.31,.21),step(.82,r.y)*.7); c=mix(c,vec3(.235,.125,.105),step(.86,r2.x)*.85); c=mix(c,vec3(.42,.20,.155),.25);
  c*=.74+.5*mid; c*=.86+.28*fine; 
  float dark=smoothstep(.55,.8,fbm(u*1.+r*.3,ivec2(9),4,6)); c=mix(c,c*vec3(.55,.52,.52),dark*.55);
  vec4 pv=vor(u,ivec2(90),7); float pit=smoothstep(.32,.1,pv.x)*step(.86,pv.z); 
  vec3 mo=mix(vec3(.50,.47,.42),vec3(.62,.59,.54),fbm(u,ivec2(30),4,8))*(.8+.35*fine);
  s.a=mix(mo,c*(1.-.4*pit),in_);
  float wash=smoothstep(.5,.8,fbm(u,ivec2(5),5,9)); s.a=mix(s.a,vec3(.60,.565,.53),wash*.22*(.5+fine));
  s.h=mix(.38+.18*(fbm(u,ivec2(60),3,10)-.5),.80+.12*(r2.y-.5)+.12*(mid-.5)+.08*(fine-.5)-.3*pit,in_); s.r=mix(.95,.86,in_); return s; }

S brickIn(vec2 u){ S s; float n=fbm(u,ivec2(6),6,1), f=fbm(u,ivec2(90),3,2), k=fbm(u,ivec2(16),5,4);
  s.a=mix(vec3(.36,.145,.092),vec3(.52,.25,.16),n)*(.75+.5*f); vec4 v=vor(u,ivec2(26),3); s.a=mix(s.a,vec3(.68,.52,.42),step(.86,v.z)*smoothstep(.4,.2,v.x)*.8);
  float m=smoothstep(.60,.68,k)*.75; s.a=mix(s.a,vec3(.46,.43,.385)*(.8+.4*f),m); s.h=.25+.5*n+.22*f+.12*m; s.r=.96; return s; }

S timber(vec2 u){ S s; float warp=fbm(u,ivec2(2,5),4,1);
  vec4 kn=vor(u,ivec2(2,4),8); float kd=kn.x*step(.55,kn.z)+9.*step(kn.z,.55); 
  float v=u.y+.045*(warp-.5)+.018*exp(-kd*kd*14.)*sign(.5-kn.w);
  float ring=fbm(vec2(u.x,v),ivec2(1,46),3,2), fib=fbm(vec2(u.x,v),ivec2(5,300),3,3), fib2=fbm(vec2(u.x,v),ivec2(11,150),2,4);
  s.a=mix(vec3(.215,.150,.100),vec3(.43,.325,.225),sat(ring*1.35-.15)); s.a*=.72+.5*fib; s.a=mix(s.a,vec3(.40,.375,.34)*(.7+.5*fib2),.30+.35*smoothstep(.4,.7,fbm(u,ivec2(3,6),4,5)));
  float kk=smoothstep(.085,.03,kd); s.a=mix(s.a,vec3(.15,.095,.06),kk*.8); 
  float ck=smoothstep(.66,.80,fbm(vec2(u.x,v),ivec2(2,170),3,6)); s.a*=1.-.5*ck; s.h=.6+.25*(fib-.5)+.24*(ring-.5)-.45*ck-.1*kk; s.r=.86; return s; }

S timberIn(vec2 u){ S s; float a=fbm(u,ivec2(4,60),4,1), b=fbm(u,ivec2(9,170),3,2), c=fbm(u,ivec2(3,14),3,3);
  s.a=mix(vec3(.50,.36,.215),vec3(.76,.605,.41),a)*(.75+.45*b); s.h=.25*a+.3*b+.45*c; s.r=.9; return s; }

S steel(vec2 u){ S s; float n=fbm(u,ivec2(5),6,1), f=fbm(u,ivec2(130),3,2), m=fbm(u,ivec2(24),4,3), str=fbm(u,ivec2(3,40),4,5);
  s.a=vec3(.42)*(.86+.3*n+.12*f); s.r=.52+.16*m; s.h=.72+.03*f;
  float ru=smoothstep(.635,.69,n*.55+m*.40+str*.14); vec3 rc=mix(vec3(.12,.055,.032),vec3(.30,.135,.065),fbm(u,ivec2(50),4,4))*(.7+.6*f);
  float rim=smoothstep(.615,.64,n*.55+m*.40+str*.14)*(1.-ru); s.a=mix(s.a,vec3(.22,.165,.12),rim*.6); s.a=mix(s.a,rc,ru); s.r=mix(s.r,.94,ru); s.h=mix(s.h,.42+.45*fbm(u,ivec2(80),3,6),ru); return s; }

S dirt(vec2 u){ S s; float big=fbm(u,ivec2(3),6,1), f=fbm(u,ivec2(160),3,2), m=fbm(u,ivec2(18),5,3);
  s.a=mix(vec3(.215,.180,.143),vec3(.365,.318,.262),sat(big*.6+m*.6-.1))*(.76+.48*f); s.h=.22+.25*m+.14*f; s.r=.95;
  for(int k=0;k<3;k++){ int p=k==0?120:k==1?62:30; vec2 w=u+(k==0?.001:.004)*(vec2(fbm(u,ivec2(60),2,20),fbm(u,ivec2(60),2,21))-.5); vec4 v=vor(w,ivec2(p),5+k); float th=k==0?.50:k==1?.66:.83; float dens=smoothstep(.36,.62,fbm(u,ivec2(4),4,40+k)); float on=step(th+.3*(1.-dens),v.z);
    float d=(v.y-v.x); float st=smoothstep(.10,.30,d)*on; vec3 c=v.w<.35?vec3(.37,.355,.335):v.w<.6?vec3(.46,.425,.375):v.w<.85?vec3(.29,.27,.255):vec3(.53,.505,.47); c*=.8+.4*fbm(u,ivec2(200),2,9);
    s.a=mix(s.a,c,st); s.a*=1.-.35*on*smoothstep(.16,.04,d)*(1.-st); s.h=mix(s.h,.42+float(k)*.13+.32*smoothstep(.05,.7,d),st); }
  return s; }

S slab(vec2 u){ S s; float big=fbm(u,ivec2(3),6,1), m=fbm(u,ivec2(20),5,2), f=fbm(u,ivec2(260),3,3), st=fbm(u,ivec2(5),5,7);
  s.a=mix(vec3(.31,.298,.275),vec3(.475,.46,.43),sat(big*.9+m*.4-.2))*(.86+.28*f); s.h=.72+.1*(m-.5)+.1*(f-.5); s.r=.86;
  vec4 a=vor(u,ivec2(150),4); float ag=smoothstep(.34,.2,a.x)*step(.62,a.z)*smoothstep(.45,.6,m); s.a=mix(s.a,mix(vec3(.30,.29,.28),vec3(.52,.47,.41),a.w),ag*.6);
  vec2 w=u+.03*(vec2(fbm(u,ivec2(9),5,11),fbm(u,ivec2(9),5,12))-.5); vec4 c=vor(w,ivec2(3),6); float e=c.y-c.x; float cr=smoothstep(.010,.002,e)*smoothstep(.56,.68,fbm(u,ivec2(4),3,14)); s.h-=cr*.5; s.a*=1.-.5*cr; s.a=mix(s.a,s.a*vec3(.86,.82,.76),smoothstep(.06,.0,e)*.2);
  float oil=smoothstep(.62,.76,st); s.a*=1.-.38*oil; s.r-=.22*oil; return s; }

uniform int uLayer;
S surf(vec2 u){ switch(uLayer){ case 0:return concrete(u); case 1:return aggregate(u); case 2:return brick(u); case 3:return brickIn(u); case 4:return timber(u); case 5:return timberIn(u); case 6:return steel(u); case 7:return dirt(u); default:return slab(u);} }
`;
const VS = /* glsl */ `out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;

export interface Surfaces { albedo: THREE.Texture; normal: THREE.Texture }

export function bakeSurfaces(r: THREE.WebGLRenderer, size: number): Surfaces {
  const opt = { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, generateMipmaps: true } as const;
  const make = () => { const t = new THREE.WebGLArrayRenderTarget(size, size, LAYERS, opt); t.texture.anisotropy = Math.min(8, r.capabilities.getMaxAnisotropy()); return t; };
  const A = make(), N = make();
  const tmp = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false });
  const scene = new THREE.Scene(), cam = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const mat = (fs: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const uLayer = { value: 0 };
  const albedo = mat(LIB + `out vec4 o; void main(){ S s=surf(vUv); o=vec4(sqrt(clamp(s.a,0.,1.)),clamp(s.r,0.,1.)); }`, { uLayer });
  const height = mat(LIB + `out vec4 o; void main(){ S s=surf(vUv); o=vec4(s.h,0.,0.,1.); }`, { uLayer });
  const slope = { value: 1 };
  const normal = mat(/* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tH; uniform float uSlope; uniform float uPx;
    float H(vec2 d){ return texture(tH,vUv+d*uPx).r; }
    void main(){ float h=H(vec2(0)); float x=(H(vec2(1,0))-H(vec2(-1,0)))*.5, y=(H(vec2(0,1))-H(vec2(0,-1)))*.5;
      vec3 n=normalize(vec3(-x*uSlope,-y*uSlope,1.));
      // Cavity: how far this point sits below its surroundings.
      float a=0.; for(int i=0;i<12;i++){ float t=float(i)*2.4, q=2.+float(i)*1.3; a+=max(0.,H(vec2(cos(t),sin(t))*q)-h); } a/=12.;
      o=vec4(n.xy*.5+.5,clamp(1.-a*3.2,0.,1.),clamp(h,0.,1.)); }`, { tH: { value: tmp.texture }, uSlope: slope, uPx: { value: 1 / size } });
  const prev = r.getRenderTarget();
  for (let l = 0; l < LAYERS; l++) {
    uLayer.value = l;
    slope.value = (DEPTH[l]! / TILE[l]!) * size * 1.6;
    quad.material = albedo; r.setRenderTarget(A, l); r.render(scene, cam);
    quad.material = height; r.setRenderTarget(tmp); r.render(scene, cam);
    quad.material = normal; r.setRenderTarget(N, l); r.render(scene, cam);
  }
  r.setRenderTarget(prev);
  tmp.dispose(); albedo.dispose(); height.dispose(); normal.dispose(); quad.geometry.dispose();
  return { albedo: A.texture, normal: N.texture };
}
