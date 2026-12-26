"use strict";
/* =====================================================================
   3D room, written directly on WebGL (no libraries).
   Units are cm: x right, y up (floor = 0), z toward the viewer.
   It reads the same state as the 2D stage and eases toward it.
   Body depth is an illustrative estimate, like the widths.
   ===================================================================== */
(() => {
const wrap = document.querySelector(".stage-wrap");
const canvas = $("stage3d"), labels = $("labels3d"), seg = $("viewSeg");
const gl = canvas.getContext("webgl",{antialias:true});
if(!gl){ seg.querySelector('[data-v="3"]').disabled = true; seg.title = "3D needs WebGL, which this browser has turned off"; return; }

/* ---------- Shader ---------- */
function compile(type,src){
  const s = gl.createShader(type); gl.shaderSource(s,src); gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
let prog, loc;
function initGL(){
  prog = gl.createProgram();
  gl.attachShader(prog,compile(gl.VERTEX_SHADER,`
    attribute vec3 p, n; uniform mat4 m; uniform vec3 o; uniform float sy; varying vec3 vn;
    void main(){ vn = n; gl_Position = m * vec4(p.x+o.x, p.y*sy+o.y, p.z+o.z, 1.0); }`));
  gl.attachShader(prog,compile(gl.FRAGMENT_SHADER,`
    precision mediump float; uniform vec4 c; uniform float lit; varying vec3 vn;
    void main(){
      vec3 k = c.rgb;
      if(lit > 0.5){
        vec3 n = normalize(vn);
        float key = max(dot(n, normalize(vec3(0.45,0.7,0.6))), 0.0);
        float sky = 0.5 + 0.5*n.y;
        k *= 0.50 + 0.16*sky + 0.48*key;
      }
      gl_FragColor = vec4(k, c.a);
    }`));
  gl.linkProgram(prog); gl.useProgram(prog);
  loc = { p:gl.getAttribLocation(prog,"p"), n:gl.getAttribLocation(prog,"n") };
  ["m","o","sy","c","lit"].forEach(u => loc[u] = gl.getUniformLocation(prog,u));
  gl.enableVertexAttribArray(loc.p); gl.enableVertexAttribArray(loc.n);
  gl.enable(gl.DEPTH_TEST);
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
}
initGL();

/* ---------- Mesh building: flat array of [x,y,z, nx,ny,nz] ---------- */
const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit = a => { const l = Math.hypot(...a)||1; return [a[0]/l,a[1]/l,a[2]/l]; };
const vert = (out,p,n) => out.push(p[0],p[1],p[2],n[0],n[1],n[2]);
function tri(out,a,b,c){ const n = unit(cross(sub(b,a),sub(c,a))); vert(out,a,n); vert(out,b,n); vert(out,c,n); }
const quad = (out,a,b,c,d) => { tri(out,a,b,c); tri(out,a,c,d); };

/* Stitch a grid of points into triangles with smooth normals */
function surface(out,grid,centres){
  const R = grid.length, S = grid[0].length;
  const normals = grid.map((ring,i) => ring.map((p,j) => {
    const u = sub(grid[Math.min(R-1,i+1)][j], grid[Math.max(0,i-1)][j]);
    const v = sub(ring[(j+1)%S], ring[(j+S-1)%S]);
    let n = cross(u,v);
    const away = sub(p,centres[i]);
    if(Math.hypot(...away)<.05 || Math.hypot(...n)<.001) n = [0, i<R/2 ? Math.sign(centres[0][1]-centres[R-1][1]) : Math.sign(centres[R-1][1]-centres[0][1]), 0];
    else if(dot(n,away)<0) n = [-n[0],-n[1],-n[2]];
    return unit(n);
  }));
  for(let i=0;i<R-1;i++) for(let j=0;j<S;j++){
    const k = (j+1)%S;
    for(const [a,b] of [[i,j],[i+1,j],[i+1,k],[i,j],[i+1,k],[i,k]]) vert(out,grid[a][b],normals[a][b]);
  }
}

/* Loft elliptical cross-sections: each ring is [x, y, z, halfWidth, halfDepth] */
function loft(out,rings,sides=24){
  const fine = [], n = rings.length;
  for(let i=0;i<n-1;i++){
    const a=rings[Math.max(0,i-1)], b=rings[i], c=rings[i+1], d=rings[Math.min(n-1,i+2)];
    for(let s=0;s<3;s++){
      const t=s/3, t2=t*t, t3=t2*t;
      fine.push(b.map((_,q) => .5*(2*b[q] + (c[q]-a[q])*t + (2*a[q]-5*b[q]+4*c[q]-d[q])*t2 + (3*b[q]-a[q]-3*c[q]+d[q])*t3)));
    }
  }
  fine.push(rings[n-1]);
  const cap = r => [r[0],r[1],r[2],0,0];
  const all = [cap(fine[0]), ...fine, cap(fine[fine.length-1])];
  const grid = all.map(r => Array.from({length:sides},(_,j) => {
    const a = j/sides*Math.PI*2;
    return [r[0]+Math.cos(a)*Math.max(0,r[3]), r[1], r[2]+Math.sin(a)*Math.max(0,r[4])];
  }));
  surface(out,grid,all.map(r => [r[0],r[1],r[2]]));
}
function ellipsoid(out,c,rx,ry,rz){
  const grid = [], centres = [];
  for(let i=0;i<=16;i++){
    const t = -Math.PI/2 + Math.PI*i/16, y = c[1]+Math.sin(t)*ry;
    centres.push([c[0],y,c[2]]);
    grid.push(Array.from({length:24},(_,j) => { const a=j/24*Math.PI*2;
      return [c[0]+Math.cos(t)*Math.cos(a)*rx, y, c[2]+Math.cos(t)*Math.sin(a)*rz]; }));
  }
  surface(out,grid,centres);
}

/* One person, built from the same measurements as the 2D silhouette */
function bodyMesh(dims){
  const v = shape(dims), H = v.H, out = [];
  const g = Math.sqrt(clamp(dims.w/(H/100)**2,12,55)/22), wa = dims.wa/100, hi = dims.hi/100;
  const depth = { sh:H*.052*g**.7, chest:H*.068*g**1.1, waist:H*.054*wa*g**1.7, hip:H*.066*hi*g**1.15 };

  ellipsoid(out,[0,H-v.hh/2,0], v.headR, v.hh/2, v.headR*1.14);
  loft(out,[[0,v.chin+v.hh*.3,0,v.neck*.9,v.neck*.9],[0,v.chin,0,v.neck,v.neck],[0,v.shY,0,v.neck*1.15,v.neck*1.1]]);
  loft(out,[
    [0,v.shY+H*.018,0, v.neck*1.1, v.neck],
    [0,v.shY,0,        v.neck+(v.sh-v.neck)*.55, depth.sh*.8],
    [0,v.shY-H*.028,0, v.sh*.92, depth.sh],
    [0,v.shY-H*.095,0, v.chest, depth.chest],
    [0,v.waistY,0,     v.waist, depth.waist],
    [0,v.hipY,0,       v.hip, depth.hip],
    [0,v.crotch+H*.012,0, v.hip*.82, depth.hip*.8],
    [0,v.crotch-H*.012,0, v.hip*.35, depth.hip*.4]
  ]);
  for(const d of [-1,1]){
    const outer = Math.max(v.hip*.93, v.kneeX+v.knee/2), inner = H*.006;
    const tx = (outer+inner)/2, tr = (outer-inner)/2, kr = v.knee/2, ar = v.ankle/2;
    loft(out,[
      [d*tx, v.crotch+H*.025,0, tr*.9, depth.hip*.72],
      [d*tx, v.crotch-H*.05,0,  tr, Math.min(tr*1.1,depth.hip*.8)],
      [d*v.kneeX, v.kneeY,0,    kr, kr*1.05],
      [d*(v.kneeX+v.ankleX)/2, v.kneeY*.70,-H*.006, kr*.98, kr*1.12],
      [d*v.ankleX, v.ankleY,0,  ar, ar*1.1],
      [d*v.ankleX, H*.022,0,    ar*.95, ar]
    ]);
    ellipsoid(out,[d*v.ankleX, H*.020, H*.034], Math.max(ar*1.25,H*.022), H*.020, H*.072);   // foot
    const ex=v.elbowX, ey=v.elbowY, wx=v.wristX, wy=v.wristY, u=v.upper/2, e=v.elbow/2, w=v.wrist/2;
    loft(out,[
      [d*(v.sh-v.upper*.6), v.shY-H*.012,0, u*.55, u*.6],
      [d*v.armTopX,         v.shY-H*.045,0, u*1.08, u*1.15],
      [d*(v.armTopX+ex)/2,  (v.shY+ey)/2,0, u*.88, u*.95],
      [d*ex, ey,0, e, e],
      [d*(ex+wx)/2, ey-(ey-wy)*.3,0, e*1.02, e*1.05],
      [d*wx, wy,0, w, w],
      [d*(wx+w*.3), wy-H*.042,0, w*1.15, w*1.7],
      [d*(wx+w*.4), wy-H*.088,0, w*.5, w*.9]
    ],16);
  }
  return { data:out, v };
}

/* ---------- Reference objects (same footprints as the 2D art) ---------- */
function box(o,x0,x1,y0,y1,z0,z1){
  const p = (x,y,z) => [x?x1:x0, y?y1:y0, z?z1:z0];
  quad(o,p(0,0,1),p(1,0,1),p(1,1,1),p(0,1,1)); quad(o,p(1,0,0),p(0,0,0),p(0,1,0),p(1,1,0));
  quad(o,p(1,0,1),p(1,0,0),p(1,1,0),p(1,1,1)); quad(o,p(0,0,0),p(0,0,1),p(0,1,1),p(0,1,0));
  quad(o,p(0,1,1),p(1,1,1),p(1,1,0),p(0,1,0)); quad(o,p(0,0,0),p(1,0,0),p(1,0,1),p(0,0,1));
}
function tube(o,a,b,r){
  const d = unit(sub(b,a)), s = unit(cross(d, Math.abs(d[1])>.9 ? [1,0,0] : [0,1,0])), t = cross(d,s);
  const ring = c => Array.from({length:10},(_,j) => { const q=j/10*Math.PI*2;
    return [0,1,2].map(i => c[i]+(s[i]*Math.cos(q)+t[i]*Math.sin(q))*r); });
  surface(o,[ring(a),ring(b)],[a,b]);
}
function torus(o,cx,cy,R,r){
  const N=40, at = i => { const a=i/N*Math.PI*2; return [cx+Math.cos(a)*R, cy+Math.sin(a)*R, 0]; };
  for(let i=0;i<N;i++) tube(o,at(i),at(i+1),r);
}
/* Extrude a side profile; fanned from an inner point */
function prism(o,pts,mid,z0,z1){
  pts.forEach((a,i) => {
    const b = pts[(i+1)%pts.length];
    tri(o,[...mid,z1],[...a,z1],[...b,z1]); tri(o,[...mid,z0],[...b,z0],[...a,z0]);
    quad(o,[...a,z0],[...b,z0],[...b,z1],[...a,z1]);
  });
}
/* Returns [ {data, color} ] centred on x = 0 */
function refParts(kind){
  const base = [], dark = [];
  if(kind==="door"){ box(base,-53,-45,0,208,-7,7); box(base,45,53,0,208,-7,7); box(base,-45,45,200,208,-7,7); }
  else if(kind==="bike"){
    torus(base,-54,34,31.5,2.4); torus(base,54,34,31.5,2.4);
    const P = (x,y,z=0) => [x,y,z];
    for(const [a,b] of [[P(-54,34),P(-10,30)],[P(-10,30),P(-22,83)],[P(-22,83),P(-54,34)],[P(-22,83),P(34,82)],
                        [P(34,82),P(-10,30)],[P(31,93),P(54,34)],[P(-10,30),P(-25,95)],[P(31,93),P(34,103)]]) tube(base,a,b,1.9);
    tube(base,P(36,102,-22),P(36,102,22),1.6); box(dark,-37,-13,94,98,-6,6);
    tube(dark,P(-10,30,-9),P(-10,30,9),7);
  }else if(kind==="car"){
    prism(base,[[-210,35],[-207,78],[-198,95],[-178,135],[-160,146],[30,146],[62,132],[100,100],[180,88],[205,76],[210,55],[210,32],[195,22],[-200,22]],[0,70],-82,82);
    for(const z of [-83,82]){
      prism(dark,[[-183,100],[-165,132],[-66,132],[-66,100]],[-120,116],z,z+1);
      prism(dark,[[-54,100],[-54,132],[28,132],[50,122],[80,100]],[0,116],z,z+1);
    }
    for(const x of [-135,135]) for(const z of [-74,74]){ tube(dark,[x,32,z-12],[x,32,z+12],32); ellipsoid(dark,[x,32,z],32,32,0); ellipsoid(base,[x,32,z+Math.sign(z)*12.5],15,15,1.5);
      for(const e of [z-12,z+12]) for(let i=0;i<24;i++){ const q=i/24*Math.PI*2, r=(i+1)/24*Math.PI*2;
        tri(dark,[x,32,e],[x+Math.cos(q)*32,32+Math.sin(q)*32,e],[x+Math.cos(r)*32,32+Math.sin(r)*32,e]); } }
  }
  return [{data:base,color:[.45,.47,.50]},{data:dark,color:[.20,.21,.23]}].filter(m => m.data.length);
}

/* ---------- Drawing helpers ---------- */
function makeBuffer(){ return { id:gl.createBuffer(), count:0 }; }
function fill(buf,data,usage=gl.STATIC_DRAW){
  gl.bindBuffer(gl.ARRAY_BUFFER,buf.id); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),usage); buf.count = data.length/6;
}
function draw(buf,color,{mode=gl.TRIANGLES,lit=true,alpha=1,at=[0,0,0],sy=1}={}){
  if(!buf.count) return;
  gl.bindBuffer(gl.ARRAY_BUFFER,buf.id);
  gl.vertexAttribPointer(loc.p,3,gl.FLOAT,false,24,0); gl.vertexAttribPointer(loc.n,3,gl.FLOAT,false,24,12);
  gl.uniform4f(loc.c,...color,alpha); gl.uniform1f(loc.lit,lit?1:0); gl.uniform3f(loc.o,...at); gl.uniform1f(loc.sy,sy);
  gl.drawArrays(mode,0,buf.count);
}
const rgb = hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255);
const BG = rgb("#191a1c"), LINE = rgb("#2b2d30"), MAJOR = rgb("#43464a"), FLOOR = rgb("#202224"), TAPE = rgb("#dfb43a"), INK = rgb("#ecece8");

/* ---------- Camera ---------- */
const HOME = { yaw:-.55, pitch:.17, zoom:1 };
const cam = { yaw:0, pitch:0, zoom:1 }, goal = { ...HOME };
let matrix = null;
function viewProjection(W,H,target,dist){
  const cp=Math.cos(cam.pitch), eye=[target[0]+Math.sin(cam.yaw)*cp*dist, target[1]+Math.sin(cam.pitch)*dist, target[2]+Math.cos(cam.yaw)*cp*dist];
  const z = unit(sub(eye,target)), x = unit(cross([0,1,0],z)), y = cross(z,x);
  const f = 1/Math.tan(FOV/2), near=10, far=20000, a=W/H;
  const view = [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,eye),-dot(y,eye),-dot(z,eye),1];
  const proj = [f/a,0,0,0, 0,f,0,0, 0,0,(far+near)/(near-far),-1, 0,0,2*far*near/(near-far),0];
  const m = new Float32Array(16);
  for(let c=0;c<4;c++) for(let r=0;r<4;r++) for(let k=0;k<4;k++) m[c*4+r] += proj[k*4+r]*view[c*4+k];
  return m;
}
const FOV = 30*Math.PI/180;
/* Distance and look-at point that keep every given point on screen */
function fitView(points,aspect,midY){
  const cp = Math.cos(HOME.pitch);
  const z = [Math.sin(HOME.yaw)*cp, Math.sin(HOME.pitch), Math.cos(HOME.yaw)*cp];
  const x = unit(cross([0,1,0],z)), y = cross(z,x), t = Math.tan(FOV/2)*.92;
  const target = [0,midY,0];
  let dist = 0;
  for(let pass=0;pass<4;pass++){
    const rel = points.map(p => sub(p,target));
    dist = Math.max(...rel.map(r => dot(r,z) + Math.max(Math.abs(dot(r,x))/(t*aspect), Math.abs(dot(r,y))/t)));
    const sx = rel.map(r => dot(r,x)/(dist-dot(r,z)));
    const off = (Math.min(...sx)+Math.max(...sx))/2*dist;      // re-centre sideways
    target[0] += x[0]*off; target[2] += x[2]*off;
  }
  return { dist, target };
}
function project(p,W,H){
  const m = matrix, w = m[3]*p[0]+m[7]*p[1]+m[11]*p[2]+m[15];
  if(w<=0) return null;
  return [ (1+(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12])/w)*W/2, (1-(m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13])/w)*H/2 ];
}

/* ---------- Scene ---------- */
const meshes = new Map();                 // person id → { buf, cur, key, v }
let refKind = "", refMeshes = [], room = null, roomKey = "", disc = null;
function makeDisc(){
  const d = [];
  for(let i=0;i<40;i++){ const a=i/40*Math.PI*2, b=(i+1)/40*Math.PI*2;
    for(const p of [[0,0,0],[Math.cos(a),0,Math.sin(a)],[Math.cos(b),0,Math.sin(b)]]) vert(d,p,[0,1,0]); }
  disc = makeBuffer(); fill(disc,d);
}
/* Back wall with height lines, a yellow tape strip and a floor grid */
function buildRoom(x0,x1,top,zb){
  const metric = state.units==="m", key = [x0,x1,top,zb,metric,state.ruler].join();
  if(key===roomKey) return;
  roomKey = key;
  if(!room) room = { floor:makeBuffer(), wall:makeBuffer(), minor:makeBuffer(), major:makeBuffer(), tape:makeBuffer(), ticks:makeBuffer(), nums:[] };
  const zf = 150;
  const d = {floor:[],wall:[],minor:[],major:[],tape:[],ticks:[]};
  const line = (o,a,b) => { vert(o,a,[0,1,0]); vert(o,b,[0,1,0]); };
  quad(d.floor,[x0,-.6,zf],[x1,-.6,zf],[x1,-.6,zb],[x0,-.6,zb]);
  quad(d.wall,[x0,-.6,zb-1],[x1,-.6,zb-1],[x1,top,zb-1],[x0,top,zb-1]);
  for(let x=Math.ceil(x0/50)*50; x<=x1; x+=50) line(d.minor,[x,0,zb],[x,0,zf]);
  for(let z=zb; z<=zf; z+=50) line(d.minor,[x0,0,z],[x1,0,z]);
  line(d.major,[x0,0,zb],[x1,0,zb]);
  room.nums = [];
  if(state.ruler){
    const unitCm = metric?1:CM_IN, step = metric?10:6, major = metric?50:12, every = metric?50:12;
    quad(d.tape,[x0,0,zb+.4],[x0+22,0,zb+.4],[x0+22,top,zb+.4],[x0,top,zb+.4]);
    for(let u=step; u*unitCm<=top; u+=step){
      const y = u*unitCm, big = u%major===0;
      line(big?d.major:d.minor,[x0+22,y,zb],[x1,y,zb]);
      line(d.ticks,[x0+(big?8:15),y,zb+1],[x0+22,y,zb+1]);
      if(u%every===0) room.nums.push({ pos:[x0,y,zb], text: metric ? String(u) : `${u/12}′` });
    }
  }
  for(const k in d) fill(room[k],d[k]);
}

/* ---------- Labels (HTML, so the text stays sharp) ---------- */
const pool = new Map();
function label(id,cls,text,pos,W,H,shift){
  let n = pool.get(id);
  if(!n){ n = document.createElement("div"); labels.append(n); pool.set(id,n); }
  const p = project(pos,W,H);
  n.hidden = !p; if(!p) return;
  if(n.dataset.t!==text+cls){ n.dataset.t = text+cls; n.className = cls; n.innerHTML = ""; for(const part of text.split("\n")){ const s=document.createElement("span"); s.textContent=part; n.append(s); } }
  n.style.transform = `translate(${p[0]}px,${p[1]}px) ${shift}`;
  n.used = true;
}

/* ---------- Frame loop: runs only while 3D is showing, draws only on change ---------- */
let active = false, raf = 0, last = 0, drawn = "", hits = [];
function frame(now){
  raf = active ? requestAnimationFrame(frame) : 0;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if(!W || !H || gl.isContextLost()) return;
  const dt = last ? Math.min(48,now-last) : 16; last = now;
  const ease = calm.matches ? 1 : 1-Math.exp(-dt/110);
  const to = (a,b) => Math.abs(b-a)<.002 ? b : a+(b-a)*ease;

  for(const k of ["yaw","pitch","zoom"]) cam[k] = to(cam[k],goal[k]);

  /* Lay people out left to right in tab order */
  const ref = REFS[state.ref];
  const shapes = state.people.map(shape);
  const slots = shapes.map(v => Math.max(64, v.half*2+22));
  const total = slots.reduce((a,b)=>a+b, ref ? ref.w+30 : 0);
  let x = -total/2;
  const refX = ref ? x+(ref.w+30)/2 : 0;
  if(ref) x += ref.w+30;

  const alive = new Set();
  state.people.forEach((p,i) => {
    alive.add(p.id);
    const tx = x+slots[i]/2; x += slots[i];
    let m = meshes.get(p.id);
    if(!m){ m = { buf:makeBuffer(), cur:{...Object.fromEntries(DIMS.map(d=>[d,p[d]])), x:tx}, grow:calm.matches?1:0, key:"" }; meshes.set(p.id,m); }
    DIMS.forEach(d => m.cur[d] = to(m.cur[d],p[d]));
    m.cur.x = to(m.cur.x,tx); m.grow = to(m.grow,1); m.p = p; m.on = i===selected;
    const key = DIMS.map(d => m.cur[d].toFixed(2)).join();
    if(key!==m.key){ const built = bodyMesh(m.cur); fill(m.buf,built.data,gl.DYNAMIC_DRAW); m.v = built.v; m.key = key; }
  });
  meshes.forEach((m,id) => { if(!alive.has(id)){ gl.deleteBuffer(m.buf.id); meshes.delete(id); } });

  if(refKind!==state.ref){
    refMeshes.forEach(m => gl.deleteBuffer(m.buf.id));
    refKind = state.ref;
    refMeshes = refParts(refKind).map(r => { const buf = makeBuffer(); fill(buf,r.data); return { buf, color:r.color }; });
  }

  const tallest = Math.max(200, ref?ref.h:0, ...state.people.map(p => p.h));
  const top = Math.ceil((tallest+25)/10)*10, back = state.ref==="car" ? -105 : -55;
  const x0 = -total/2-60, x1 = total/2+60;
  buildRoom(x0, x1, top, back);

  /* Frame the tape, people and reference from the home angle, then apply the viewer's zoom */
  const view = fitView([
    [x0-34,0,back],[x0-34,top,back],
    ...[-total/2,total/2].flatMap(px => [[px,-6,state.ref==="car"?85:30],[px,tallest+34,0]])
  ], W/H, (tallest+20)/2);
  cam.fit = cam.fit ? to(cam.fit,view.dist) : view.dist;
  cam.cx = cam.cx===undefined ? view.target[0] : to(cam.cx,view.target[0]);
  cam.cz = cam.cz===undefined ? view.target[2] : to(cam.cz,view.target[2]);
  cam.mid = cam.mid ? to(cam.mid,view.target[1]) : view.target[1];

  const dpr = Math.min(2,devicePixelRatio||1);
  const sig = [W,H,dpr,cam.yaw,cam.pitch,cam.zoom,cam.fit,cam.mid,cam.cx,cam.cz,refX,roomKey,refKind,
    ...[...meshes.values()].map(m => [m.key,m.cur.x,m.grow,m.on,m.p.color,m.p.name,m.p.h].join())].join("|");
  if(sig===drawn) return;
  drawn = sig;

  if(canvas.width!==Math.round(W*dpr) || canvas.height!==Math.round(H*dpr)){ canvas.width = Math.round(W*dpr); canvas.height = Math.round(H*dpr); }
  gl.viewport(0,0,canvas.width,canvas.height);
  gl.clearColor(...BG,1); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  matrix = viewProjection(W,H,[cam.cx,cam.mid,cam.cz],cam.fit/cam.zoom);
  gl.uniformMatrix4fv(loc.m,false,matrix);

  /* Wall and floor are backdrops: draw them without depth so lines never flicker */
  gl.disable(gl.DEPTH_TEST);
  draw(room.wall,BG,{lit:false}); draw(room.floor,FLOOR,{lit:false});
  draw(room.minor,LINE,{mode:gl.LINES,lit:false}); draw(room.major,MAJOR,{mode:gl.LINES,lit:false});
  draw(room.tape,TAPE,{lit:false}); draw(room.ticks,rgb("#241c04"),{mode:gl.LINES,lit:false});

  /* Soft contact shadows (a disc scaled per person) */
  gl.enable(gl.BLEND);
  meshes.forEach(m => shadow(m.cur.x, m.v.half*.95*m.grow));
  gl.disable(gl.BLEND);
  gl.enable(gl.DEPTH_TEST);

  refMeshes.forEach(r => draw(r.buf,r.color,{at:[refX,0,0]}));
  meshes.forEach(m => {
    const c = rgb(m.p.color);
    draw(m.buf, m.on ? c : c.map((v,i) => v*.72+BG[i]*.28), {at:[m.cur.x,0,0], sy:m.grow});
  });

  /* Height marker for the selected person, running back to the wall */
  const sel = meshes.get(state.people[selected].id);
  if(sel && state.ruler){
    const y = sel.cur.h*sel.grow, d=[];
    for(const p of [[x0+22,y,back+.5],[sel.cur.x,y,back+.5],[sel.cur.x,y,back+.5],[sel.cur.x,y,0]]) vert(d,p,[0,1,0]);
    fill(marker,d,gl.DYNAMIC_DRAW);
    draw(marker,rgb(sel.p.color),{mode:gl.LINES,lit:false});
  }

  pool.forEach(n => n.used = false);
  hits = [];
  meshes.forEach((m,id) => {
    const head = [m.cur.x, m.cur.h*m.grow, 0];
    label("p"+id, "tag"+(m.on?" on":""), `${m.p.name||"Unnamed"}\n${fmtH(m.cur.h)}`, head, W,H, "translate(-50%,calc(-100% - 8px))");
    const a = project(head,W,H), b = project([m.cur.x,0,0],W,H), side = project([m.cur.x+m.v.half,m.cur.h/2,0],W,H), mid = project([m.cur.x,m.cur.h/2,0],W,H);
    if(a&&b&&side&&mid) hits.push({ id, x:mid[0], half:Math.max(12,Math.abs(side[0]-mid[0])), top:Math.min(a[1],b[1]), bottom:Math.max(a[1],b[1]) });
  });
  if(ref) label("ref","num",ref.label,[refX,0,state.ref==="car"?90:30], W,H,"translate(-50%,8px)");
  room.nums.forEach((r,i) => label("n"+i,"num",r.text,r.pos,W,H,"translate(calc(-100% - 6px),-50%)"));
  pool.forEach((n,id) => { if(!n.used){ n.remove(); pool.delete(id); } });
}
function shadow(x,r){
  const d = [];
  for(let i=0;i<32;i++){ const a=i/32*Math.PI*2, b=(i+1)/32*Math.PI*2;
    for(const p of [[x,0,0],[x+Math.cos(a)*r,0,Math.sin(a)*r*.6],[x+Math.cos(b)*r,0,Math.sin(b)*r*.6]]) vert(d,p,[0,1,0]); }
  fill(disc,d,gl.DYNAMIC_DRAW);
  draw(disc,[0,0,0],{lit:false,alpha:.35});
}
let marker = makeBuffer(); disc = makeBuffer();

/* ---------- Switching views ---------- */
function setView(three){
  if(three===active) return;
  active = three;
  seg.dataset.on = three?"3":"2";
  seg.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed",(b.dataset.v==="3")===three));
  wrap.classList.toggle("three",three);
  if(three){
    /* Start head-on, like the 2D chart, then swing round to reveal depth */
    Object.assign(cam,{yaw:0,pitch:0,zoom:1,fit:0,mid:0,cx:undefined,cz:undefined}); Object.assign(goal,HOME);
    if(calm.matches) Object.assign(cam,HOME);
    meshes.forEach(m => m.grow = 1);
    drawn = ""; last = 0;
    if(!raf) raf = requestAnimationFrame(frame);
  }else schedule();
}
seg.onclick = e => { const v = e.target.closest("button")?.dataset.v; if(v) setView(v==="3"); };
$("homeBtn").onclick = () => { goal.yaw = HOME.yaw; goal.pitch = HOME.pitch; goal.zoom = 1; };

/* ---------- Rotate, zoom, pick ---------- */
const turn = (dx,dy) => { goal.yaw = clamp(goal.yaw+dx,-1.5,1.5); goal.pitch = clamp(goal.pitch+dy,0,1.1); };
const zoom = f => goal.zoom = clamp(goal.zoom*f,.6,3);
const pointers = new Map();
let travel = 0;
canvas.addEventListener("pointerdown",e => {
  canvas.setPointerCapture(e.pointerId);
  if(!pointers.size) travel = 0;
  pointers.set(e.pointerId,[e.clientX,e.clientY]);
});
canvas.addEventListener("pointermove",e => {
  const prev = pointers.get(e.pointerId); if(!prev) return;
  const now = [e.clientX,e.clientY], dx = now[0]-prev[0], dy = now[1]-prev[1];
  travel += Math.abs(dx)+Math.abs(dy);
  if(pointers.size===2){
    const other = [...pointers].find(([id]) => id!==e.pointerId)[1];
    const a = Math.hypot(prev[0]-other[0],prev[1]-other[1]), b = Math.hypot(now[0]-other[0],now[1]-other[1]);
    if(a>0) zoom(b/a);
  }else turn(-dx*.006, dy*.005);
  pointers.set(e.pointerId,now);
});
const release = e => {
  if(!pointers.delete(e.pointerId) || e.type!=="pointerup" || travel>6) return;
  const r = canvas.getBoundingClientRect(), px = e.clientX-r.left, py = e.clientY-r.top;
  const hit = hits.filter(h => Math.abs(px-h.x)<=h.half && py>=h.top && py<=h.bottom).sort((a,b) => Math.abs(px-a.x)-Math.abs(px-b.x))[0];
  if(hit) select(state.people.findIndex(p => p.id===hit.id));
};
canvas.addEventListener("pointerup",release);
canvas.addEventListener("pointercancel",release);
canvas.addEventListener("wheel",e => { e.preventDefault(); zoom(Math.exp(-e.deltaY*.0012)); },{passive:false});
canvas.addEventListener("keydown",e => {
  const k = { ArrowLeft:()=>turn(.15,0), ArrowRight:()=>turn(-.15,0), ArrowUp:()=>turn(0,.1), ArrowDown:()=>turn(0,-.1),
              "+":()=>zoom(1.15), "=":()=>zoom(1.15), "-":()=>zoom(1/1.15) }[e.key];
  if(k){ e.preventDefault(); k(); }
});
canvas.addEventListener("webglcontextlost",e => { e.preventDefault(); setView(false); });
canvas.addEventListener("webglcontextrestored",() => {
  initGL(); meshes.clear(); refKind = ""; refMeshes = []; room = null; roomKey = ""; marker = makeBuffer(); disc = makeBuffer();
});
})();
