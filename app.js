"use strict";
/* =====================================================================
   State is stored in cm / kg / years. Units only affect display.
   ===================================================================== */
const CM_IN = 2.54, KG_LB = 0.45359237;
const LIM = { age:[4,100], h:[100,230], w:[30,220], p:[80,125] };
const KEY = "human-scale-v1";
const COLORS = [["#4672c4","Blue"],["#c65a54","Brick"],["#3d8b72","Green"],["#8a66b8","Plum"],["#b5762f","Ochre"],["#5f6b78","Slate"]];
const BODIES = {
  slim:{s:94,wa:90,hi:94}, average:{s:100,wa:100,hi:100},
  athletic:{s:110,wa:92,hi:97}, broad:{s:113,wa:109,hi:105}
};
/* Typical footprint of each reference object, in cm */
const REFS = { door:{w:106,h:208,label:"Door, 200 cm"}, bike:{w:176,h:106,label:"Bicycle"}, car:{w:420,h:146,label:"Compact car"} };

const $ = id => document.getElementById(id);
const round1 = v => Math.round(v*10)/10;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let nextId = 1;
const person = (name,color,age,h,w,body) => ({ id:nextId++, name, color, age, h, w, body, ...BODIES[body] });
const defaults = () => ({ units:"m", ruler:true, ref:"door", people:[
  person("Alex",COLORS[0][0],34,170,70,"average"),
  person("Sam",COLORS[1][0],27,193,88,"athletic"),
  person("Kit",COLORS[2][0],10,138,32,"average")
]});

/* ---------- Validation and persistence ---------- */
function sanitize(d){
  if(!d || !Array.isArray(d.people)) return null;
  const num = (v,[a,b],f) => typeof v==="number" && Number.isFinite(v) ? clamp(v,a,b) : f;
  const people = d.people.slice(0,3).map((p,i) => {
    p = p || {};
    return {
      id: nextId++,
      name: typeof p.name==="string" ? p.name.slice(0,24) : "Person "+(i+1),
      color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : COLORS[i][0],
      age: Math.round(num(p.age, LIM.age, p.child===true ? 10 : 30)),   // older links had a child flag
      h: num(p.h,LIM.h,170), w: num(p.w,LIM.w,70),
      s: num(p.s,LIM.p,100), wa: num(p.wa,LIM.p,100), hi: num(p.hi,LIM.p,100),
      body: Object.hasOwn(BODIES,p.body) ? p.body : "custom"
    };
  });
  if(!people.length) return null;
  return { units:d.units==="i"?"i":"m", ruler:d.ruler!==false, ref:Object.hasOwn(REFS,d.ref)?d.ref:"none", people };
}
const serialize = () => JSON.stringify(state, (k,v) => k==="id" ? undefined : v);
function fromHash(){
  if(!location.hash.startsWith("#d=")) return null;
  try{ return sanitize(JSON.parse(decodeURIComponent(location.hash.slice(3)))); }catch{ return null; }
}
function fromStorage(){ try{ return sanitize(JSON.parse(localStorage.getItem(KEY))); }catch{ return null; } }

let state = fromHash() || fromStorage() || defaults();
let selected = 0;

let saveTimer = 0;
function save(){ clearTimeout(saveTimer); saveTimer = setTimeout(persist,250); }
function persist(){
  clearTimeout(saveTimer);
  const json = serialize();
  try{ localStorage.setItem(KEY,json); }catch{}
  try{ history.replaceState(null,"","#d="+encodeURIComponent(json)); }catch{}
  $("stage").setAttribute("aria-label","Height comparison: "+
    state.people.map(p => `${p.name||"Unnamed"}, age ${p.age}, ${fmtH(p.h)}, ${fmtW(p.w)}`).join("; "));
}

/* ---------- Formatting ---------- */
function ftIn(cm){ const n = round1(cm/CM_IN), f = Math.floor(n/12); return [f, round1(n-f*12)]; }
function fmtH(cm){
  if(state.units==="m") return `${Math.round(cm)} cm`;
  const [f,i] = ftIn(cm); return `${f}′ ${Math.round(i)===12?11.9:i}″`;
}
const fmtW = kg => state.units==="m" ? `${Math.round(kg)} kg` : `${Math.round(kg/KG_LB)} lb`;

/* =====================================================================
   Stage. One animation loop eases what is drawn toward the state.
   ===================================================================== */
const NS = "http://www.w3.org/2000/svg";
function el(tag, attrs={}, parent){
  const n = document.createElementNS(NS,tag);
  for(const k in attrs) n.setAttribute(k,attrs[k]);
  if(parent) parent.appendChild(n);
  return n;
}
const set = (n,a) => { for(const k in a) n.setAttribute(k,a[k]); };
const DIMS = ["h","w","s","wa","hi","age"];
const figures = new Map();               // person id → drawn figure (includes leaving ones)
let view = null;                         // eased scale and reference position
let frame = 0, last = 0, introDone = false, guide = null;

function makeFigure(p, delay){
  const root = el("g",{class:"person"},$("gPeople"));
  const f = { root, cur:null, grow:0, delay, leaving:false };
  f.body = el("g",{class:"figure"},root);
  f.parts = Object.fromEntries(PARTS.map(n => [n, el("path",{},f.body)]));
  f.head = el("ellipse",{},f.body);
  f.mark = el("g",{class:"hmark"},root);
  f.line = el("path",{class:"mark-line"},f.mark);
  f.tag = el("text",{class:"tag","text-anchor":"middle"},f.mark);
  f.name = el("text",{class:"name","text-anchor":"middle"},root);
  f.info = el("text",{"text-anchor":"middle"},root);
  root.addEventListener("click",() => { const i = state.people.findIndex(q => q.id===p.id); if(i>=0) select(i); });
  return f;
}

/* Where everything should end up for the current state and stage size */
function layout(W,Ht){
  const left = state.ruler ? 48 : 12, right = 12, ground = Ht-64;
  const shapes = state.people.map(shape), ref = REFS[state.ref];
  const maxCm = Math.max(200, ref?ref.h:0, ...shapes.map(v => v.H)) + 10;
  const avail = W-left-right, minSlot = Math.min(88,avail*.2);
  const widths = k => shapes.map(v => Math.max(minSlot,(v.half*2+16)*k));
  const need = k => widths(k).reduce((a,b)=>a+b, ref ? (ref.w+16)*k : 0);
  let k = (ground-40)/maxCm;
  if(need(k)>avail){
    let lo=0, hi=k;
    for(let n=0;n<24;n++){ const m=(lo+hi)/2; need(m)>avail ? hi=m : lo=m; }
    k = lo;
  }
  const slots = widths(k), spare = Math.max(0,avail-need(k))/(shapes.length+(ref?1:0)+1);
  let x = left+spare, refX = view ? view.refX : 0;
  if(ref){ refX = x+(ref.w+16)*k/2; x += (ref.w+16)*k+spare; }
  return { left, ground, k, refX, people: slots.map(slot => { const cx = x+slot/2; x += slot+spare; return {cx,slot}; }) };
}

function tick(now){
  frame = 0;
  const svg = $("stage"), W = svg.clientWidth, Ht = svg.clientHeight;
  if(!W || !Ht) return;
  svg.setAttribute("viewBox",`0 0 ${W} ${Ht}`);
  const dt = last ? Math.min(48,now-last) : 16; last = now;
  const snap = calm.matches;
  const ease = snap ? 1 : 1-Math.exp(-dt/85);
  let moving = false;
  const to = (from,target) => {
    const d = target-from;
    if(Math.abs(d) < .02 || snap) return target;
    moving = true; return from+d*ease;
  };

  const t = layout(W,Ht);
  if(!view) view = { k:t.k, refX:t.refX };
  view.k = to(view.k,t.k);
  view.refX = to(view.refX,t.refX);
  const k = view.k, ground = t.ground;

  drawGrid(W,ground,k,t.left);
  drawRef(view.refX,ground,k);

  /* Targets for present people */
  state.people.forEach((p,i) => {
    let f = figures.get(p.id);
    if(!f){ f = makeFigure(p, introDone ? 0 : 450+140*i); figures.set(p.id,f); }
    const goal = t.people[i];
    if(!f.cur) f.cur = { ...Object.fromEntries(DIMS.map(d => [d,p[d]])), cx:goal.cx, slot:goal.slot };
    DIMS.forEach(d => f.cur[d] = to(f.cur[d],p[d]));
    f.cur.cx = to(f.cur.cx,goal.cx); f.cur.slot = to(f.cur.slot,goal.slot);
    f.p = p; f.on = i===selected; f.leaving = false;
  });

  figures.forEach((f,id) => {
    if(!state.people.some(p => p.id===id)) f.leaving = true;
    if(f.delay>0 && !snap){ f.delay -= dt; moving = true; }
    else f.grow = to(f.grow*100, f.leaving?0:100)/100;       // grows up from the floor
    if(f.leaving && f.grow<=.001){ f.root.remove(); figures.delete(id); return; }
    drawFigure(f,ground,k);
  });

  /* Guide line: glides from the tape to the selected person's head */
  const sel = figures.get(state.people[selected].id);
  const goalY = ground - sel.cur.h*k, goalX = sel.cur.cx - sel.cur.slot/2 + 4;
  if(!guide) guide = { x:40, y:ground };
  guide.x = to(guide.x,goalX); guide.y = to(guide.y,goalY);
  set($("guide"),{x1:40, x2:Math.max(40,guide.x), y1:guide.y, y2:guide.y, stroke:sel.p.color});
  $("gGuide").style.display = state.ruler ? "" : "none";

  if(moving) schedule(); else { last = 0; introDone = true; }
}
function schedule(){ if(!frame) frame = requestAnimationFrame(tick); }
function changed(){ schedule(); save(); }

function drawFigure(f,ground,k){
  const c = f.cur, p = f.p, v = shape(c), g = f.grow;
  const d = paths(v,c.cx,ground,k);
  PARTS.forEach(n => f.parts[n].setAttribute("d",d[n]));
  set(f.head,{cx:c.cx, cy:ground-(v.H-v.hh/2)*k, rx:v.headR*k, ry:v.hh/2*k});
  f.body.setAttribute("fill",p.color);
  f.body.setAttribute("transform",`translate(0 ${ground*(1-g)}) scale(1 ${g})`);
  const top = ground-v.H*k*g, half = c.slot/2-4;
  set(f.line,{d:`M${c.cx-half},${top+4}V${top}H${c.cx+half}V${top+4}`, stroke:p.color});
  f.tag.textContent = fmtH(c.h);
  set(f.tag,{x:c.cx, y:top-7});
  f.mark.classList.toggle("landed", !f.leaving && g>.92);
  const chars = Math.max(3,Math.floor(c.slot/8));
  f.name.textContent = p.name.length>chars ? p.name.slice(0,chars-1)+"…" : p.name;
  f.info.textContent = c.slot<96 ? fmtW(c.w) : `${Math.round(c.age)} yrs, ${fmtW(c.w)}`;
  set(f.name,{x:c.cx, y:ground+24});
  set(f.info,{x:c.cx, y:ground+44});
  f.root.classList.toggle("on",f.on);
  f.root.style.opacity = Math.min(1,g*2);
}

/* Wall gridlines plus the yellow measuring tape */
function drawGrid(W,ground,k,left){
  const g = $("gGrid"); g.textContent = "";
  const metric = state.units==="m", unit = metric?1:CM_IN, major = metric?50:12;
  if(state.ruler){
    let minor = metric?10:3; if(minor*unit*k<12) minor = metric?25:6;
    el("rect",{class:"tape",x:0,y:0,width:40,height:ground},g);
    for(let u=0; u*unit*k<=ground-24; u+=minor){
      const y = Math.round(ground-u*unit*k)+.5, big = u%major===0;
      el("line",{x1:left,x2:W,y1:y,y2:y,class:big?"major":"grid"},g);
      el("line",{x1:big?30:34,x2:40,y1:y,y2:y,class:"tick"},g);
      const every = metric ? (20*k>=18?20:50) : (6*unit*k>=18?6:12);
      if(u && y>36 && u%every===0) el("text",{x:27,y:y+4,class:"tape-num","text-anchor":"end"},g).textContent =
        metric ? u : (u%12 ? `${Math.floor(u/12)}′6″` : `${u/12}′`);
    }
    el("text",{x:24,y:20,class:"tape-num","text-anchor":"middle"},g).textContent = metric?"cm":"ft";
  }
  const y = Math.round(ground)+.5;
  el("line",{x1:0,x2:W,y1:y,y2:y,class:"floor"},g);
}

/* Reference art is built once per choice, then only repositioned */
let refShown = "", refNodes = null;
function drawRef(cx,ground,k){
  const layer = $("gRef");
  if(refShown!==state.ref){
    refShown = state.ref; layer.textContent = ""; refNodes = null;
    if(state.ref!=="none"){
      const wrap = el("g",{class:"ref-art"},layer), o = el("g",{},wrap);
      /* pathLength=1 lets CSS draw every outline on with a dash offset */
      const path = (d,cls="",w=1.5) => el("path",{d,class:cls,pathLength:1,"data-w":w},o);
      const ring = (x,y,r,cls="",w=2) => el("circle",{cx:x,cy:y,r,class:cls,pathLength:1,"data-w":w},o);
      if(state.ref==="door"){
        path("M-53,0V208H53V0H45V200H-45V0Z","ref-fill"); ring(34,100,3,"ref-fill",1.5);
      }else if(state.ref==="bike"){
        ring(-54,34,32.5); ring(54,34,32.5); ring(-10,30,9);
        path("M-54,34L-10,30L-22,83L-54,34M-22,83L34,82L-10,30M31,93L54,34","",2);
        path("M-10,30L-25,95M-35,96H-14M31,93L34,103H46Q50,96 43,93","",2);
      }else{
        path("M-210,35Q-210,82 -198,95L-178,135Q-170,146 -140,146H30Q55,144 100,100L180,88Q208,82 210,55V32Q208,22 195,22H-200Q-210,24 -210,35Z","ref-fill");
        path("M-183,98L-165,132H-66V98ZM-54,98V132H28Q48,130 80,98Z");
        ring(-135,32,32,"ref-fill",4); ring(135,32,32,"ref-fill",4); ring(-135,32,16); ring(135,32,16);
      }
      refNodes = { o, label:el("text",{"text-anchor":"middle"},wrap) };
      refNodes.label.textContent = REFS[state.ref].label;
    }
  }
  if(refNodes){
    refNodes.o.setAttribute("transform",`translate(${cx},${ground}) scale(${k},${-k})`);
    /* stroke widths are in screen px, so divide out the scale */
    for(const n of refNodes.o.children) n.style.strokeWidth = n.dataset.w/k;
    set(refNodes.label,{x:cx,y:ground+24});
  }
}

/* =====================================================================
   Controls
   ===================================================================== */
function h(tag, props={}, ...kids){
  const n = document.createElement(tag);
  for(const k in props){
    if(k==="class") n.className = props[k];
    else if(k.startsWith("on")) n.addEventListener(k.slice(2),props[k]);
    else n.setAttribute(k,props[k]);
  }
  n.append(...kids);
  return n;
}

/* Count a number up or down to its new value */
function tween(node,value){
  const from = parseFloat(node.textContent);
  cancelAnimationFrame(node.raf);
  if(!Number.isFinite(from) || calm.matches){ node.textContent = value.toFixed(1); return; }
  const start = performance.now();
  const step = now => {
    const t = clamp((now-start)/220,0,1);
    node.textContent = (from+(value-from)*(1-(1-t)**3)).toFixed(1);
    if(t<1) node.raf = requestAnimationFrame(step);
  };
  node.raf = requestAnimationFrame(step);
}

let tabLabel = null;
function buildEditor(animate){
  const p = state.people[selected];
  const metric = state.units==="m";
  const card = h("section",{class:"card"+(animate?"":" still"),"aria-label":"Selected person"});

  const name = h("input",{type:"text",maxlength:24,value:p.name,"aria-label":"Name",
    oninput:e => { p.name=e.target.value; tabLabel.textContent=p.name||"Unnamed"; changed(); }});
  const remove = h("button",{type:"button",class:"icon","aria-label":"Remove person",title:"Remove person",
    onclick:() => { state.people.splice(selected,1); selected = Math.max(0,selected-1); rebuild(); $("addBtn").focus(); }});
  remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
  remove.disabled = state.people.length===1;

  const chips = COLORS.map(([c,label]) => h("button",{type:"button",class:"swatch",style:`background:${c}`,"aria-label":label,
    onclick:() => { p.color=c; sync(); changed(); }}));
  const custom = h("input",{type:"color",value:p.color,"aria-label":"Custom color",
    oninput:e => { p.color=e.target.value; sync(); changed(); }});

  function slider(id,label,min,max,onInput){
    const input = h("input",{type:"range",id,min,max,step:1,oninput:e => onInput(+e.target.value)});
    const fill = v => { input.value = v; input.style.setProperty("--fill",((input.value-min)/(max-min)*100)+"%"); };
    return { input, fill, label:h("label",{for:id},label) };
  }
  function measure(label,key,u,unit,[min,max],text){
    const commit = v => { p[key] = clamp(v,...LIM[key]); sync(); changed(); };
    const s = slider("in-"+key,label,min,max,v => commit(v*u));
    const value = h("div",{class:"value"});
    let show;
    if(key==="h" && !metric){
      const ft = h("input",{type:"number",min:3,max:7,"aria-label":"Height, feet"});
      const inch = h("input",{type:"number",min:0,max:11.9,step:.1,"aria-label":"Height, inches"});
      const go = () => ft.value==="" ? sync() : commit((+ft.value*12 + +inch.value)*CM_IN);
      ft.addEventListener("change",go); inch.addEventListener("change",go);
      value.append(ft,h("span",{class:"unit"},"ft"),inch,h("span",{class:"unit"},"in"));
      show = () => { const [f,n]=ftIn(p.h); ft.value=f; inch.value=n; };
    }else{
      const num = h("input",{type:"number",step:"any","aria-label":`${label} in ${unit}`,
        onchange:e => e.target.value==="" ? sync() : commit(key==="age" ? Math.round(+e.target.value) : e.target.value*u)});
      value.append(num,h("span",{class:"unit"},unit));
      show = () => num.value = round1(p[key]/u);
    }
    return { node:h("div",{class:"field"},h("div",{class:"field-top"},s.label,value),s.input),
      sync(){ show(); s.fill(Math.round(p[key]/u)); s.input.setAttribute("aria-valuetext",text()); } };
  }
  const age = measure("Age","age",1,"years",LIM.age,() => `${p.age} years`);
  const height = metric ? measure("Height","h",1,"cm",LIM.h,() => fmtH(p.h)) : measure("Height","h",CM_IN,"in",[40,90],() => fmtH(p.h));
  const weight = metric ? measure("Weight","w",1,"kg",LIM.w,() => fmtW(p.w)) : measure("Weight","w",KG_LB,"lb",[67,485],() => fmtW(p.w));

  const bmiVal = h("strong"), bmiCat = h("span"), bmiNote = h("p",{class:"note"});

  const body = h("select",{id:"in-body",onchange:e => { p.body=e.target.value; Object.assign(p,BODIES[p.body]||{}); sync(); changed(); }},
    ...[...Object.keys(BODIES),"custom"].map(b => h("option",{value:b},b[0].toUpperCase()+b.slice(1))));
  const fine = [["Shoulders","s"],["Waist","wa"],["Hips","hi"]].map(([label,key]) => {
    const s = slider("in-"+key,label,...LIM.p,v => { p[key]=v; p.body="custom"; sync(); changed(); });
    const out = h("span",{class:"value"});
    return { node:h("div",{class:"field"},h("div",{class:"field-top"},s.label,out),s.input),
      sync(){ s.fill(p[key]); out.textContent = Math.round(p[key])+"%"; } };
  });

  function sync(){
    custom.value = p.color;
    chips.forEach((c,n) => c.setAttribute("aria-pressed",COLORS[n][0]===p.color));
    $("tabs").style.setProperty("--c",p.color);
    [age,height,weight,...fine].forEach(x => x.sync());
    body.value = p.body;
    const b = p.w/(p.h/100)**2, adult = p.age>=20;
    tween(bmiVal,b);
    bmiCat.textContent = !adult ? "BMI" :
      "BMI, " + (b<18.5?"underweight":b<25?"healthy":b<30?"overweight":"obesity") + " range";
    bmiNote.textContent =
      (!adult ? "Under 20, BMI is read against age and sex percentile charts, so no adult category is shown. "
        : p.age>=65 ? "Adult ranges can be less informative for people 65 and over. " : "") +
      "BMI doesn't reflect muscle or body composition." +
      (shape(p).clamped ? " Drawn width is capped at this extreme." : "");
  }

  card.append(
    h("div",{class:"head"},name,remove),
    h("div",{class:"colors",role:"group","aria-label":"Color"},...chips,h("label",{class:"custom"},"Custom",custom)),
    age.node, height.node, weight.node,
    h("div",{class:"bmi"},h("div",{class:"bmi-top"},bmiCat,bmiVal),bmiNote),
    h("div",{class:"build"},
      h("div",{class:"row"},h("label",{for:"in-body"},"Body type"),body),
      h("details",{},h("summary",{},"Fine-tune proportions"),...fine.map(f=>f.node)))
  );
  $("editor").replaceChildren(card);
  sync();
}

function buildTabs(){
  $("tabs").replaceChildren(...state.people.map((p,i) => {
    const label = h("span",{},p.name||"Unnamed");
    const b = h("button",{type:"button",class:"tab",title:"Drag to reorder, or press Shift + arrow keys"},label);
    /* Look the index up each time: it changes when tabs are reordered */
    b.addEventListener("click",() => select(state.people.indexOf(p)));
    b.addEventListener("pointerdown",e => startDrag(e,b,p));
    b.addEventListener("keydown",e => {
      const step = e.shiftKey && {ArrowLeft:-1,ArrowRight:1}[e.key];
      if(!step) return;
      e.preventDefault();
      const from = state.people.indexOf(p), to = from+step;
      if(to<0 || to>=state.people.length) return;
      select(from);
      const tabs = $("tabs"), other = tabs.children[to];
      slideTab(other, () => tabs.insertBefore(other, step>0 ? b : b.nextSibling));
      reorder(from,to);
      b.focus();
    });
    b.setAttribute("aria-pressed",i===selected);
    if(i===selected) tabLabel = label;
    return b;
  }));
  $("addBtn").disabled = state.people.length>=3;
  moveInk();
}

/* ---------- Reordering: the silhouettes follow the order of the tabs ---------- */
function reorder(from,to){
  const current = state.people[selected];
  state.people.splice(to,0,...state.people.splice(from,1));
  selected = state.people.indexOf(current);
  moveInk();
  changed();          // the stage eases each figure to its new place
}
/* Move a neighbouring tab, then animate it from where it was */
function slideTab(node,move){
  const before = node.offsetLeft;
  move();
  if(!calm.matches) node.animate(
    [{transform:`translateX(${before-node.offsetLeft}px)`},{transform:"none"}],
    {duration:260,easing:"cubic-bezier(.2,.7,.2,1)"});
}
function startDrag(e,tab,p){
  if(e.button!==0 || state.people.length<2) return;
  const tabs = $("tabs");
  let startX = e.clientX, dragging = false;
  tab.setPointerCapture(e.pointerId);
  const offset = dx => {
    tab.style.transform = dx ? `translateX(${dx}px)` : "";
    tabs.style.setProperty("--dx",dx+"px");     // underline travels with the tab
  };
  const onMove = ev => {
    let dx = ev.clientX-startX;
    if(!dragging){
      if(Math.abs(dx)<6) return;                // small wobbles are still clicks
      dragging = true;
      select(state.people.indexOf(p));
      tab.classList.add("drag"); tabs.classList.add("dragging");
    }
    const from = state.people.indexOf(p), width = tab.offsetWidth;
    const step = dx>width/2 ? 1 : dx<-width/2 ? -1 : 0;
    const to = from+step;
    if(step && to>=0 && to<state.people.length){
      /* Move the neighbour, not the dragged tab, so the pointer stays captured */
      const other = tabs.children[to];
      slideTab(other, () => tabs.insertBefore(other, step>0 ? tab : tab.nextSibling));
      reorder(from,to);
      startX += step*width; dx -= step*width;
    }
    const i = state.people.indexOf(p);
    offset(Math.max(-i*width, Math.min((state.people.length-1-i)*width, dx)));
  };
  const onEnd = () => {
    tab.removeEventListener("pointermove",onMove);
    tab.removeEventListener("pointerup",onEnd);
    tab.removeEventListener("pointercancel",onEnd);
    tab.classList.remove("drag"); tabs.classList.remove("dragging");
    offset(0);                                  // settle into the slot
  };
  tab.addEventListener("pointermove",onMove);
  tab.addEventListener("pointerup",onEnd);
  tab.addEventListener("pointercancel",onEnd);
}
function moveInk(){
  $("tabs").style.setProperty("--n",state.people.length);
  $("tabs").style.setProperty("--i",selected);
  $("tabs").style.setProperty("--c",state.people[selected].color);
}
function select(i){
  if(i===selected) return;
  $("editor").style.setProperty("--from", i>selected ? "24px" : "-24px");
  selected = i;
  moveInk();
  [...$("tabs").children].forEach((b,n) => b.setAttribute("aria-pressed",n===i));
  tabLabel = $("tabs").children[i].querySelector("span");
  buildEditor(true);
  schedule();
}
function syncToolbar(){
  $("units").dataset.on = state.units;
  $("units").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed",b.dataset.v===state.units));
  $("rulerBtn").setAttribute("aria-pressed",state.ruler);
  $("refSel").value = state.ref;
}
function rebuild(animate=true){
  selected = Math.min(selected,state.people.length-1);
  syncToolbar(); buildTabs(); buildEditor(animate); changed();
}

$("addBtn").onclick = () => {
  if(state.people.length>=3) return;
  const color = COLORS.find(([c]) => !state.people.some(p => p.color===c))[0];
  let n = 1; while(state.people.some(p => p.name==="Person "+n)) n++;
  state.people.push(person("Person "+n,color,30,170,70,"average"));
  selected = state.people.length-1;
  rebuild();
};
$("resetBtn").onclick = () => { state = defaults(); selected = 0; rebuild(); };
$("units").onclick = e => {
  const v = e.target.closest("button")?.dataset.v;
  if(v && v!==state.units){ state.units = v; syncToolbar(); buildEditor(false); changed(); }
};
$("rulerBtn").onclick = () => { state.ruler = !state.ruler; syncToolbar(); changed(); };
$("refSel").onchange = e => { state.ref = e.target.value; changed(); };

let toastTimer = 0;
function toast(msg){
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"),3200);
}
$("shareBtn").onclick = async () => {
  persist();
  const url = location.href.split("#")[0]+"#d="+encodeURIComponent(serialize()), box = $("shareUrl");
  const local = location.protocol==="file:" ? ". It only works on this device until the app is hosted" : "";
  try{ await navigator.clipboard.writeText(url); box.hidden = true; toast("Link copied"+local);
    const label = $("shareText"); label.textContent = "Copied"; $("shareBtn").classList.add("done");
    setTimeout(() => { label.textContent = "Copy link"; $("shareBtn").classList.remove("done"); },1600); }
  catch{ box.hidden = false; box.value = url; box.focus(); box.select(); toast("Copy the selected link"+local); }
};
$("shareUrl").onblur = e => e.target.hidden = true;

addEventListener("hashchange",() => { const s = fromHash(); if(s){ state = s; selected = 0; rebuild(); } });
addEventListener("pagehide",persist);
new ResizeObserver(schedule).observe($("stage"));
rebuild();
