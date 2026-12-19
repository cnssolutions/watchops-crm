import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STATIONS, ACTIVITY, campusEvents, stationMembers } from '@/lib/muse-hq';

const v = (x,y,z) => new THREE.Vector3(x,y,z);
function wood() { return 0xc5a580; }
function buildWorld(scene) {
  const materials = new Map();
  const material = color => {
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({color, roughness: .86}));
    return materials.get(color);
  };
  function box(parent, x,y,z,w,h,d,color) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), material(color));
    mesh.position.set(x,y,z); mesh.castShadow=true; mesh.receiveShadow=true; parent.add(mesh); return mesh;
  }
  function cylinder(parent,x,y,z,r,h,color,top=r) {
    const mesh=new THREE.Mesh(new THREE.CylinderGeometry(top,r,h,10),material(color)); mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  const foliage=[];
  function tree(x,z,shade) {cylinder(scene,x,.65,z,.14,1.3,0x86664c); foliage.push(cylinder(scene,x,1.75,z,.85,1.7,shade,.16));}
  box(scene,0,-.3,2,37,.65,36,0x9cbf8e);
  box(scene,0,-.65,2,37.8,.24,36.8,0x617b67);
  box(scene,0,.035,2,3.2,.07,35,0xeee3d0);
  box(scene,0,.045,-3,35,.08,2.5,0xeee3d0);
  box(scene,0,.05,8,35,.08,2.5,0xeee3d0);
  cylinder(scene,0,.10,2,3.7,.18,0xe6d7ba);
  cylinder(scene,0,.21,2,2.2,.12,0x7f9f72);
  cylinder(scene,0,.3,2,.8,.18,0xe5ebdf);
  cylinder(scene,0,.65,2,.33,.62,0x347b70);
  const fountain = new THREE.Group(); fountain.position.set(0,.9,2); scene.add(fountain);
  for(let i=0;i<8;i++){const angle=i*Math.PI/4;const drop=new THREE.Mesh(new THREE.SphereGeometry(.09,8,6),new THREE.MeshStandardMaterial({color:0x7ce4ed,roughness:.3})); drop.position.set(Math.cos(angle)*.65,.1,Math.sin(angle)*.65);fountain.add(drop);}
  // A visible network of paths connects all six departments, with benches and plantings.
  for(const [x,z] of [[-4,3],[4,3],[-4,-4],[4,-4]]) {box(scene,x,.5,z,1.2,.15,.38,0xb58c66);box(scene,x-.42,.25,z,.12,.4,.3,0x50685a);box(scene,x+.42,.25,z,.12,.4,.3,0x50685a);}

  for (let i=0;i<12;i++) { const angle=i*Math.PI/6; tree(Math.cos(angle)*16.8, 2+Math.sin(angle)*16.2,i%2?0x548762:0x679b65); }
  for(const [x,z] of [[-5,-11],[5,-11],[-5,12],[5,12],[-6,2],[6,2],[-15,1],[15,1]]) tree(x,z,0x649568);
  // Low-poly cutaway offices, so each character and workstation remain visible.
  for(const s of STATIONS) {
    const g=new THREE.Group(); g.position.set(s.x,0,s.z);scene.add(g);
    const w=s.id==='management'?7.3:6.2,d=4.9;
    box(g,0,.15,0,w+.45,.3,d+.45,0xe7dfd0);
    box(g,0,.39,0,w,.22,d,0xc7b8a5);
    box(g,0,1.65,-d/2,w,2.7,.3,0xf5f0e6);
    box(g,-w/2,1.65,0,.3,2.7,d,0xf5f0e6);
    box(g,w/2,.85,-.8,.27,1.35,d-1.5,0xf5f0e6);
    box(g,0,3.1,-d/2,w+.6,.28,.75,s.color);
    box(g,-w/2,3.1,0,.75,.28,d+.4,s.color);
    box(g,w/2,3.1,-d/2,.7,.28,.75,s.color);
    box(g,0,2.0,-d/2+.17,w-1.05,1.15,.05,0x9dc6cb);
    for(let j=-1;j<=1;j++) box(g,j*1.55,2.0,-d/2+.21,.06,1.15,.07,0xf5f0e6);
    box(g,0,3.46,-d/2,w-1.4,.45,.45,s.color);
    // Desks, monitors, shelving, a small plant and front doorstep.
    for(const x of [-1.7,1.7]) {
      box(g,x,.95,.65,2.1,.13,.92,wood());
      for(const k of [-.85,.85]) box(g,x+k,.66,.65,.10,.48,.72,0x6d766d);
      box(g,x,1.32,.34,.92,.58,.09,0x223d43);
      box(g,x,1.32,.40,.77,.43,.04,0x99c9c4);
      box(g,x,1.02,.44,.24,.19,.25,0x456365);
      box(g,x,1.04,.85,.58,.04,.22,0xeee8d5);
    }
    box(g,-2.55,.82,-1.7,.65,.9,.7,s.color);
    cylinder(g,2.48,.67,1.7,.27,.4,0xb77b59);cylinder(g,2.48,1.05,1.7,.38,.52,0x528765,.09);
    box(g,0,.12,d/2+.45,2.6,.18,.7,0xe7dfd0);
    // Different silhouettes and tools make departments recognizable.
    if(s.id==='management'||s.id==='executive'){box(g,0,3.5,-1.8,2.4,.6,1.1,s.color);box(g,0,3.95,-1.8,1.9,.3,.85,0xece3cf);}
    if(s.id==='creative'){box(g,2.1,1.6,-1.2,1.4,.95,.13,0x273b49);box(g,2.1,1.6,-1.1,1.18,.72,.06,0x997ad0);cylinder(g,-2.4,1.15,.0,.12,1.5,0x313e49);box(g,-2.4,1.9,0,.65,.38,.4,0x313e49);}
    if(s.id==='watches'){cylinder(g,0,3.7,-2.15,.55,.3,0xd9b66e);box(g,0,3.7,-1.94,.07,.4,.07,0x273b49);}
    if(s.id==='pss'){box(g,2.1,1.65,-1.7,1.1,1.1,.1,0x347fbc);for(let i=0;i<3;i++)box(g,1.8+i*.3,1.45+i*.12,-1.61,.15,.45+i*.24,.05,0xcee9ee);}
    if(s.id==='publishing'){box(g,0,2.15,-1.95,1.3,.75,.08,0x298f8a);for(let i=0;i<3;i++)box(g,-.4+i*.4,2.15,-1.88,.24,.38,.04,0xe7eee6);}

  }
  function avatar(parent,person,i) {
    const group=new THREE.Group();parent.add(group);
    const skin=[0xd9ae80,0xb87d55,0xe5bf99,0x9e6c4b][i%4];
    const shirt=STATIONS.find(s=>s.id===person.station).color;
    const legs=[box(group,-.15,.25,0,.22,.5,.27,0x34424a),box(group,.15,.25,0,.22,.5,.27,0x34424a)];
    box(group,0,.68,0,.59,.53,.38,shirt);box(group,0,1.18,0,.52,.49,.47,skin);
    box(group,0,1.43,-.035,.55,.13,.53,0x423a34);box(group,0,1.24,-.22,.52,.25,.08,0x423a34);
    const arms=[box(group,-.38,.69,.025,.18,.46,.19,shirt),box(group,.38,.69,.025,.18,.46,.19,shirt)];
    for(const x of [-.12,.12]) box(group,x,1.20,.24,.046,.056,.02,0x303833);
    const light = new THREE.Mesh(new THREE.SphereGeometry(.13,12,8),new THREE.MeshBasicMaterial({color:ACTIVITY.unknown.color}));light.position.set(0,1.81,0);group.add(light);
    return {group,arms,legs,light,home:group.position.clone()};
  }
  return {avatar,fountain,foliage};
}

export default function MuseCampus({ snapshot, selectedStation, onSelectStation, resetKey, tour=false, tv=false }) {
  const root=useRef(null), labels=useRef({}), current=useRef(snapshot), sceneHandle=useRef(null), seen=useRef(null),tourRef=useRef(tour);
  const [fallback,setFallback]=useState(false);
  const rosterKey=snapshot.agents.map(a=>[a.id,a.station].join(':')).join('|');
  useEffect(()=>{current.current=snapshot; const events=campusEvents(seen.current,snapshot); seen.current=snapshot; if(events.length) sceneHandle.current?.pulse(events);},[snapshot]);
  useEffect(()=>{sceneHandle.current?.reset();},[resetKey]);
  useEffect(()=>{tourRef.current=tour;},[tour]);
  useEffect(()=>{
    const host=root.current;if(!host)return;
    let renderer;
    try { renderer=new THREE.WebGLRenderer({antialias:true,alpha:false}); } catch {setFallback(true);return;}
    setFallback(false);
    const scene=new THREE.Scene();scene.background=new THREE.Color(0xe9efe6);
    const camera=new THREE.OrthographicCamera(-22,22,16,-16,.1,160);
    const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.enablePan=true;controls.minZoom=.72;controls.maxZoom=2.5;controls.maxPolarAngle=Math.PI*.42;controls.minPolarAngle=.28;
    function reset(){camera.position.set(29,33,38);camera.zoom=1;controls.target.set(0,0,2);camera.updateProjectionMatrix();controls.update();}reset();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.7));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.domElement.style.cssText='display:block;width:100%;height:100%;touch-action:none';host.prepend(renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xfff8ec,0x79917d,2.3));const sun=new THREE.DirectionalLight(0xffead3,2.5);sun.position.set(-15,26,12);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-24,right:24,top:24,bottom:-24,near:.5,far:80});sun.shadow.bias=-.0002;scene.add(sun);
    const world=buildWorld(scene), avatars=new Map();
    for(const s of STATIONS){const members=current.current.agents.filter(a=>a.station===s.id);members.forEach((a,i)=>{const model=world.avatar(scene,a,i); const x=s.x+(i%2===0?-1.7:1.7),z=s.z+1.6+Math.floor(i/2)*.65;model.group.position.set(x,.5,z);model.group.rotation.y=Math.PI;model.home.copy(model.group.position);avatars.set(a.id,model);});}
    const pulses=[];
    function pulse(events){for(const event of events.slice(-12)){const actor=avatars.get(event.from), recipient=avatars.get(event.to),station=STATIONS.find(s=>s.id===event.toStation);const from=actor?actor.group.position.clone().add(v(0,1.9,0)):v(0,1.4,2),to=recipient?recipient.group.position.clone().add(v(0,1.9,0)):station?v(station.x,2.3,station.z):v(0,1.5,2);if(from.distanceTo(to)<.1)continue;const color=event.kind==='message'?0x32b88a:event.kind==='checkin'?0x65a7ee:event.kind==='assignment'?0xe5a63b:0xb68de1;const arc=new THREE.QuadraticBezierCurve3(from,from.clone().lerp(to,.5).add(v(0,5,0)),to);const path=new THREE.Line(new THREE.BufferGeometry().setFromPoints(arc.getPoints(32)),new THREE.LineBasicMaterial({color,transparent:true,opacity:.75}));const dot=new THREE.Mesh(new THREE.SphereGeometry(.27,12,8),new THREE.MeshBasicMaterial({color}));scene.add(path,dot);pulses.push({path,dot,arc,start:performance.now()});}}
    sceneHandle.current={pulse,reset};
    function resize(){const w=host.clientWidth||1,h=host.clientHeight||1;const aspect=w/h;const height=Math.max(23,27/aspect);camera.left=-height*aspect;camera.right=height*aspect;camera.top=height;camera.bottom=-height;camera.updateProjectionMatrix();renderer.setSize(w,h,false);}
    const observer=new ResizeObserver(resize);observer.observe(host);resize();
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame=0,last=0;const point=new THREE.Vector3();
    function tick(now){frame=requestAnimationFrame(tick);if(document.hidden||now-last<32)return;last=now;controls.autoRotate=tourRef.current&&!reduced;controls.autoRotateSpeed=.65;controls.update();
      if(!reduced){world.fountain.rotation.y=now*.0006;world.fountain.children.forEach((d,i)=>{d.position.y=.1+.16*Math.sin(now*.003+i);});world.foliage.forEach((tree,i)=>{tree.rotation.z=.035*Math.sin(now*.0014+i);});}
      const agents=current.current.agents;
      for(const a of agents){const model=avatars.get(a.id);if(!model)continue;model.light.material.color.set(ACTIVITY[a.reported].color);
        const active=a.reported==='working'||a.reported==='reviewing'; const task=current.current.records.find(t=>t.id===a.activity?.task_id);
        const publishing=active&&task?.category==='posting'&&a.crm_role==='manager';
        const target=publishing?v(8.3,.5,9.6):model.home;
        const walking=model.group.position.distanceTo(target)>.08;
        if(walking){const direction=target.clone().sub(model.group.position);model.group.rotation.y=Math.atan2(direction.x,direction.z);if(reduced)model.group.position.copy(target);else model.group.position.addScaledVector(direction.normalize(),Math.min(.15,model.group.position.distanceTo(target)));}else{model.group.rotation.y=Math.PI;}
        model.legs.forEach((leg,i)=>{leg.rotation.x=!reduced&&walking?Math.sin(now*.014+i*Math.PI)*.42:0;});
        model.arms.forEach((arm,i)=>{arm.rotation.x=reduced?0:walking?Math.sin(now*.014+i*Math.PI)*.45:active?-.7+Math.sin(now*.012+i)*.25:a.reported==='available'?Math.sin(now*.002+i)*.04:0;});
        model.light.scale.setScalar(!reduced&&active?1+.3*Math.sin(now*.005):1);model.group.scale.y=!reduced&&!walking?1+.012*Math.sin(now*.002+model.home.x):1;}
      for(let i=pulses.length-1;i>=0;i--){const p=pulses[i],t=(now-p.start)/3400;if(t>=1||reduced){scene.remove(p.path,p.dot);p.path.geometry.dispose();p.path.material.dispose();p.dot.geometry.dispose();p.dot.material.dispose();pulses.splice(i,1);}else p.dot.position.copy(p.arc.getPoint(t));}
      for(const s of STATIONS){const el=labels.current[s.id];if(!el)continue;point.set(s.x,3.9,s.z-2).project(camera);el.style.left=((point.x+1)*50)+'%';el.style.top=((1-point.y)*50)+'%';el.style.visibility=point.z>=-1&&point.z<=1?'visible':'hidden';}
      renderer.render(scene,camera);
    } frame=requestAnimationFrame(tick);
    return()=>{cancelAnimationFrame(frame);observer.disconnect();controls.dispose();sceneHandle.current=null;const geometries=new Set(),materials=new Set();scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());renderer.dispose();renderer.domElement.remove();};
  },[rosterKey]);
  return <div className={'relative min-w-0 overflow-hidden rounded-2xl bg-[#e9efe6] '+(tv?'h-[70vh]':'h-[420px] md:h-[600px]')} ref={root} aria-label='Interactive 3D Muse campus'>
    {fallback?<div className='grid h-full grid-cols-2 content-center gap-3 p-4 sm:grid-cols-3'><p className='col-span-full text-sm text-slate-600'>3D is unavailable on this device. Select a department instead.</p>{STATIONS.map(s=><button key={s.id} onClick={()=>onSelectStation(s.id)} className='rounded-xl border bg-white p-4 text-left text-sm font-semibold' style={{borderTop:`4px solid ${s.color}`}}>{s.name}<span className='block text-xs font-normal text-slate-500'>{stationMembers(snapshot,s.id).length} team members</span></button>)}</div>:
      STATIONS.map(s=>{const agents=stationMembers(snapshot,s.id);return <button key={s.id} ref={el=>{labels.current[s.id]=el;}} onClick={()=>onSelectStation(s.id)} aria-pressed={selectedStation===s.id} className={'absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border bg-white/95 px-2 py-1 text-center text-[10px] shadow-md sm:px-3 sm:text-xs '+(selectedStation===s.id?'ring-2 ring-emerald-700':'')} style={{borderColor:s.color,visibility:'hidden'}}><span className='block font-semibold' style={{color:s.color}}>{s.name}</span><span className='block max-w-[140px] truncate text-slate-700'>{agents.map(a=>a.name).join(', ')||'No team assigned'}</span></button>;})}
    {!fallback&&<div className='pointer-events-none absolute bottom-3 left-3 rounded-md bg-white/85 px-3 py-2 text-[11px] text-slate-600'>Drag to rotate · Scroll / pinch to zoom</div>}
  </div>;
}
