"use strict";
/* =====================================================================
   Silhouette geometry. Units are cm with y measured UP from the floor.
   Head top is exactly p.h and soles are exactly 0.
   Age factors are illustrative proportions, not growth-chart data.
   ===================================================================== */
const clamp = (v,a,b) => Math.min(b, Math.max(a, v));

/* age → [head size factor, leg length / height, shoulder factor] */
const AGE_TABLE = [[4,1.07,.42,.90],[7,1.07,.445,.91],[10,1.06,.46,.92],[14,1.03,.475,.96],[18,1,.475,1]];
function ageFactors(age){
  const a = clamp(age,4,18);
  let i = 1; while(AGE_TABLE[i][0] < a) i++;
  const lo = AGE_TABLE[i-1], hi = AGE_TABLE[i], t = (a-lo[0])/(hi[0]-lo[0]);
  return [1,2,3].map(n => lo[n] + (hi[n]-lo[n])*t);
}

function shape(p){
  const H = p.h;
  const raw = p.w/(H/100)**2, b = clamp(raw,12,55);   // clamp keeps extremes drawable
  const g = Math.sqrt(b/22);                          // girth ∝ √(mass / height)
  const s = p.s/100, wa = p.wa/100, hi = p.hi/100;
  const [headF, legR, shF] = ageFactors(p.age);
  const hh = (13 + .055*H)*headF;
  const chin = H-hh, shY = chin - H*.032, crotch = H*legR;
  const torso = shY-crotch;
  const v = {
    H, hh, chin, shY, crotch, clamped: raw!==b,
    waistY: crotch+torso*.37, hipY: crotch+torso*.13,
    kneeY: crotch*.56, ankleY: H*.045,
    headR: hh*.36*g**.2,
    neck:  H*.029*g**.6*Math.sqrt(s),
    sh:    H*.108*s*shF*g**.45,
    chest: H*.089*(s*shF+wa)/2*g**.85,
    waist: H*.077*wa*g**1.3,
    hip:   H*.091*hi*g**.9,
    upper: H*.050*g**.9*Math.sqrt(s),
    elbow: H*.034*g**.7,
    wrist: H*.023*g**.4,
    knee:  H*.048*g**.65,
    ankle: H*.029*g**.35
  };
  v.kneeX  = Math.max(H*.046, v.knee/2 + H*.004);
  v.ankleX = Math.max(H*.050, v.ankle/2 + H*.012);
  v.armTopX = v.sh - v.upper*.25;
  v.elbowX  = Math.max(v.sh + H*.008, v.waist + v.elbow*.6, v.chest + v.elbow*.6);
  v.wristX  = Math.max(v.elbowX + H*.008, v.hip + v.wrist*.8 + H*.012);
  v.elbowY  = shY - H*.180;
  v.wristY  = v.elbowY - H*.145;
  v.half = Math.max(v.wristX + v.wrist, v.hip, v.elbowX + v.elbow/2,
                    v.armTopX + v.upper/2, v.ankleX + H*.05, v.headR);
  return v;
}

/* Smooth closed outline through [x, y, corner?] points (Catmull-Rom → Bézier).
   A corner point gets no tangent, which keeps soles flat on the floor. */
function smooth(pts, P){
  const n = pts.length, at = i => pts[(i+n)%n];
  const tan = i => at(i)[2] ? [0,0] : [(at(i+1)[0]-at(i-1)[0])/6, (at(i+1)[1]-at(i-1)[1])/6];
  let d = `M${P(pts[0][0],pts[0][1])}`;
  for(let i=0;i<n;i++){
    const a=at(i), b=at(i+1), s=tan(i), t=tan((i+1)%n);
    d += `C${P(a[0]+s[0],a[1]+s[1])} ${P(b[0]-t[0],b[1]-t[1])} ${P(b[0],b[1])}`;
  }
  return d+"Z";
}

/* Path data for the body (neck to soles) and each arm, centred on pixel x = cx */
function paths(v, cx, ground, k){
  const P = (x,y) => `${(cx+x*k).toFixed(2)},${(ground-y*k).toFixed(2)}`;
  const H = v.H, kw = v.knee/2, aw = v.ankle/2, kx = v.kneeX, ax = v.ankleX;
  const right = [
    [v.neck, v.chin+v.hh*.14, true],
    [v.neck*1.04, v.shY+H*.016],
    [v.neck+(v.sh-v.neck)*.5, v.shY+H*.001],
    [v.sh*.9, v.shY-H*.022],
    [v.chest, v.shY-H*.095],
    [v.waist, v.waistY],
    [v.hip, v.hipY],
    [Math.max(v.hip*.93,kx+kw), v.crotch-H*.035],
    [kx+kw, v.kneeY],
    [(kx+ax)/2+kw*1.12, v.kneeY*.70],
    [ax+aw, v.ankleY],
    [ax+H*.036, H*.014],
    [ax+H*.030, 0, true],
    [ax-aw, 0, true],
    [ax-aw, v.ankleY],
    [Math.max(H*.008,(kx+ax)/2-kw*.78), v.kneeY*.70],
    [kx-kw*.86, v.kneeY],
    [H*.010, v.crotch-H*.075]
  ];
  const left = right.map(([x,y,c]) => [-x,y,c]).reverse();
  const out = { body: smooth([...right, [0,v.crotch,true], ...left], P) };

  const ex=v.elbowX, ey=v.elbowY, wx=v.wristX, wy=v.wristY, ew=v.elbow/2, ww=v.wrist/2;
  const arm = [
    [v.sh-v.upper*.55, v.shY-H*.006],
    [v.sh+v.upper*.12, v.shY-H*.040],
    [(v.armTopX+ex)/2+v.upper*.46, (v.shY+ey)/2],
    [ex+ew, ey],
    [(ex+wx)/2+ew*.92, ey-(ey-wy)*.28],
    [wx+ww, wy],
    [wx+ww*1.5, wy-H*.035],
    [wx+ww*.8, wy-H*.088],
    [wx-ww*.3, wy-H*.094],
    [wx-ww*1.15, wy-H*.045],
    [wx-ww, wy],
    [(ex+wx)/2-ew*.8, ey-(ey-wy)*.30],
    [ex-ew, ey],
    [v.armTopX-v.upper*.42, v.shY-H*.095]
  ];
  out.armR = smooth(arm, P);
  out.armL = smooth(arm.map(([x,y]) => [-x,y]).reverse(), P);
  return out;
}
const PARTS = ["body","armL","armR"];
