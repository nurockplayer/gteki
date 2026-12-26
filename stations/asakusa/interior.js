// SPDX-FileCopyrightText: GTEki contributors
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import fragmentShader from './stone.glsl'

const V = p => new T.Vector3(...p)
const axis = new T.Vector3(0,1,0)
const key = {floor:0, wall:1, ceiling:2, door:3, fitment:4,
  tread:5, steel:6, charcoal:7, brass:8, lamp:9, line:10, closure:11, trim:12, limit:13, doorSteel:14, nosing:15, corner:16}

// Bake contact from the measured sections in red and blue. Keep stacked
// levels independent, including where the concourse overlaps the B1 floor.
function contact(data,lamps,across) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')
  ctx.fillRect(0,0,1024,1024)
  ctx.globalCompositeOperation = 'lighter'
  // At the recessed hall wall the upper section overhangs the skirting.
  // Use actual base edges for the tight shadow, not the suspended ledge.
  const base=[]
  for (const {room,kind,indices,positions} of data.models) {
    if (room!==0 || !['wall','door','fitment'].includes(kind)) continue
    for (let i=0;i<indices.length;i++) {
      const a=3*indices[i], b=3*indices[i%3===2 ? i-2 : i+1]
      if (Math.abs(positions[a+1]-data.top[1])<.01 && Math.abs(positions[b+1]-data.top[1])<.01)
        base.push([positions.slice(a,a+3),positions.slice(b,b+3)])
    }
  }
  const shadow=[[24,.06],[14,.10],[8,.15],[4,.27],[2,.42]]
  function stroke(edges,color,layers) {
    ctx.beginPath()
    for (const [[x,,z],[u,,v]] of edges) {
      ctx.moveTo((x+12)*32,(z+18)*32)
      ctx.lineTo((u+12)*32,(v+18)*32)
    }
    ctx.strokeStyle=color
    ctx.lineCap = 'round'
    for (const [width,opacity] of layers) {
      ctx.lineWidth = width
      ctx.globalAlpha = opacity
      ctx.stroke()
    }
  }
  stroke(data.cuts[1],'blue',shadow)
  stroke(data.cuts[0],'red',[[48,.05],[32,.07]])
  stroke(base,'red',shadow)
  // High hall lights are beyond the local cutoff. Bake their elliptical
  // footprints in the unused green channel rather than adding a light pass.
  ctx.globalAlpha=1
  for (const p of lamps) {
    if (p.y<7) continue
    ctx.save()
    ctx.translate((p.x+12)*32,(p.z+18)*32)
    ctx.rotate(Math.atan2(across.z,across.x))
    ctx.scale(3.2*32,2.25*32)
    const gradient=ctx.createRadialGradient(0,0,0,0,0,1)
    for (const r of [0,.2,.4,.6,.8,1]) gradient.addColorStop(r,'rgba(0,255,0,'+(.5*(1-r*r)**2)+')')
    ctx.fillStyle=gradient
    ctx.fillRect(-1,-1,2,2)
    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.flipY = false
  return map
}

export function interior(data, scene) {
  const top = V(data.top)
  const [left,right] = data.profiles[0][0].map(V).sort((a,b)=>a.x-b.x)
  const across = right.sub(left).normalize()
  const forward = across.clone().cross(axis)
  const local = (x,s,y) => top.clone().addScaledVector(across,x).addScaledVector(forward,s).setY(y)
  const along = p => p.clone().sub(top).dot(forward)
  const box = new T.BoxGeometry()
  const cylinder = new T.CylinderGeometry(1,1,1,12)
  const pos = [], normals = [], types = [], lamps = []
  const ceiling = []
  const up = new T.Raycaster()
  const delta = new T.Vector3(), point = new T.Vector3()
  // Bake transforms into a single non-indexed draw. Material IDs and level
  // travel with the vertices so the overview needs no duplicate building.
  function batch(geometry, id, room, matrix) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    if (matrix) g.applyMatrix4(matrix)
    if (!g.attributes.normal) g.computeVertexNormals()
    const {position,normal} = g.attributes
    for (let i=0;i<position.count;i++) {
      pos.push(position.getX(i),position.getY(i),position.getZ(i))
      normals.push(normal.getX(i),normal.getY(i),normal.getZ(i))
      types.push(id,room)
    }
    g.dispose()
  }
  const surface = new T.MeshBasicMaterial({side:T.DoubleSide})
  for (const {kind,room,positions,indices} of data.models) {
    const g = new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    g.setIndex(indices)
    if (kind==='ceiling') ceiling.push(new T.Mesh(g,surface))
    batch(g,room===1 && kind==='fitment' ? key.tread : key[kind],room)
  }
  // The short dimension is vertical for horizontal strips. For vertical
  // members the optional reference aligns the cross section with the door.
  function bar(a,b,width,height,id,room=1,round=false,reference=across) {
    const len = delta.subVectors(b,a).length()
    if (len<.0001) return
    const rotation = new T.Quaternion()
    if (round) rotation.setFromUnitVectors(axis,delta.normalize())
    else rotation.setFromRotationMatrix(new T.Matrix4().lookAt(a,b,
      Math.abs(delta.y)>.999*len ? reference : axis))
    const scale = round ? new T.Vector3(width,len,width) : new T.Vector3(width,height,len)
    batch(round ? cylinder : box,id,room,new T.Matrix4().compose(point.lerpVectors(a,b,.5),rotation,scale))
  }
  const rod = (a,b,r,id=key.steel) => bar(a,b,r,r,id,1,true)
  function strip(x1,x2,s,y,w,h,id) {
    bar(local(x1,s,y),local(x2,s,y),w,h,id)
  }
  function light(a,b,room) {
    if (room===0) {
      bar(a,b,.34,.055,key.trim,room)
      for (const off of [-.081,.081]) {
        const shift=forward.clone().multiplyScalar(off).setY(-.034)
        bar(a.clone().lerp(b,.025).add(shift),b.clone().lerp(a,.025).add(shift),.088,.018,key.lamp,room)
      }
      lamps.push(a.clone().lerp(b,.5))
      return
    }
    bar(a,b,.19,.055,key.trim,room)
    const down = new T.Vector3(0,-.032,0)
    const p = a.clone().lerp(b,.035).add(down), q = b.clone().lerp(a,.035).add(down)
    bar(p,q,.119,.016,key.lamp,room)
    lamps.push(p.clone().lerp(q,.5))
  }

  for (const group of data.profiles) {
    group.forEach((pair,i) => {
      const [a,b] = pair.map(V).sort((a,b)=>a.x-b.x)
      const s = along(a), y = a.y
      const x = a.clone().sub(top).dot(across), u = b.clone().sub(top).dot(across)
      strip(x+.02,u-.02,s-.045,y+.003,.088,.006,key.charcoal)
      for (const off of [.022,.052,.076]) strip(x+.025,u-.025,s-off,y+.007,.004,.003,key.trim)
      strip(x+.02,u-.02,s+.003,y-.012,.008,.027,key.nosing)
      if (!i || i===group.length-1) strip(x+.11,u-.11,s-.106,y+.004,.031,.006,key.line)
      for (const edge of [x+.11,u-.23]) strip(edge,edge+.12,s-.044,y+.008,.081,.004,key.line)
    })
  }
  // Wall-mounted handrails follow the two flights and turn back into the
  // side walls. On the narrowing side the rail stays inside the shorter edge.
  const noses = data.profiles.flat().map(pair=>V(pair[0]))
  for (const sign of [-1,1]) {
    const railX = sign<0 ? -1.875 : 1.69
    const wall = s => sign<0 ? -2.01 : s>6.065 ? 1.82 : 2.01
    const nodes = [0,10,11,22].map(i=>[along(noses[i]),noses[i].y+.84])
    nodes.unshift([.01,nodes[0][1]])
    const ends = nodes.map(([s,h])=>local(railX,s,h))
    for (let i=1;i<nodes.length;i++) {
      const a = ends[i-1], b = ends[i]
      rod(a,b,.036)
      const count = Math.ceil(a.distanceTo(b)/1.28)
      for (let n=0;n<count;n++) {
        const at = a.clone().lerp(b,(n+.5)/count), s=along(at)
        const base = local(wall(s),s,at.y-.115)
        const elbow = local(railX,s,base.y)
        rod(base,elbow,.015)
        rod(elbow,at,.015)
        rod(base,base.clone().lerp(elbow,.12),.058,key.brass)
      }
    }
    for (const j of [0,nodes.length-1]) {
      const [s,h] = nodes[j]
      rod(ends[j],local(wall(s),s,h),.036)
    }
  }

  // Slim bronze reveals across the measured lintel. All accents are abstract.
  for (const h of [4.14,4.18,5.73]) strip(-2,2,4.696,h,.028,.019,key.brass)
  // Inset the cross-wall light into its backplate at the measured soffit.
  strip(-1.48,1.48,4.681,4.38,.063,.115,key.trim)
  for (const [s,h] of [[4.63,4.32],[5.36,3.728],[6.74,3.09]]) {
    light(local(-1.42,s,h),local(1.42,s,h),1)
  }
  // Recessed bronze-edged wave panel in the measured upper cross wall.
  strip(-1.41,1.41,4.53,4.32,.018,.044,key.lamp)
  for (const sign of [-1,1]) {
    const x = sign*1.982
    for (const s of [1.08,3.40]) {
      bar(local(x,s,4.65),local(x,s,5.55),.085,.085,key.brass)
      bar(local(x-sign*.039,s,4.71),local(x-sign*.039,s,5.49),.055,.055,key.lamp)
      lamps.push(local(x-sign*.12,s,5.01))
    }
  }

  // Fix each luminaire to its own ceiling. Reduce span at beam changes.
  function roof(p) {
    up.set(p,axis)
    return up.intersectObjects(ceiling,false)[0]?.point.y
  }
  function fixture(p,room,dir) {
    const height = roof(p)
    if (height===undefined || height-p.y<1.93 || (room===2 && height>3.6)) return
    let half = room===0 ? .96 : .86
    while (half>.25) {
      const a=p.clone().addScaledVector(dir,-half), b=p.clone().addScaledVector(dir,half)
      if ([a,b].every(q=>Math.abs(roof(q)-height)<.025 && Math.abs(roof(q.clone().lerp(p,.5))-height)<.025)) {
        light(a.setY(height-.029),b.setY(height-.029),room)
        return
      }
      half-=.15
    }
  }
  // Align short banks to the concourse structural axes, below their own soffits.
  for (const [x,s] of [[-8.4,10.8],[-6,8.4],[-6,6],[-8.4,3.6],[-8.4,1.2],
    [-8.4,-1.2],[-6,-3.6],[-3.6,-3.6],[-1.2,-1.2],[-10.8,-1.2]]) {
    fixture(local(x,s,top.y),0,across)
  }
  const passage = data.line.slice(data.stops[4]).map(V)
  let next = .92
  for (let i=1;i<passage.length;i++) {
    const a=passage[i-1], b=passage[i], length=a.distanceTo(b)
    if (next<=length) {
      const p=a.clone().lerp(b,next/length)
      if (p.z<5.7) fixture(p,2,p.z>3 ? across : forward)
      next+=2.48
    }
    next-=length
  }
  // Follow the lowest strips of the ribbed B1 ceiling near the south end.
  for (const [x,z] of [[-2.86,1.74],[-3.93,4.48],[-1.61,6.75],[-2.15,8.04],[-2.94,9.13]]) {
    fixture(V([x,.33,z]),2,across)
  }
  // Use the survey colour for all seven hall closures, keeping section margins neutral.
  function panel(a,b,height,id,room) {
    const quad = new T.BufferGeometry().setFromPoints([
      a, b, b.clone().setY(height), a.clone().setY(height),
    ])
    quad.setIndex([0,1,2,0,2,3])
    batch(quad,id,room)
  }
  for (const {edge,height} of data.limits) panel(...edge.map(V),height,key.limit,0)
  for (const [i,{corner,top,edge,height}] of data.sections.entries()) {
    const [a,b] = edge.map(V)
    panel(V(corner),a,top,key.closure,i*2)
    panel(a,b,height,key.limit,i*2)
    if (top>height) panel(a.setY(height),b.setY(height),top,key.closure,i*2)
  }

  for (const {room,kind,ring} of data.frames) {
    const pts = ring.map(V)
    const high = Math.max(...pts.map(p=>p.y)), low = Math.min(...pts.map(p=>p.y))
    if (high-low<1.7) continue
    pts.forEach((p,i)=>{
      const q=pts[(i+1)%pts.length], length=p.distanceTo(q)
      if (length<.18) return
      if (kind==='fitment') {
        // A curved B1 pier is split into narrow facets, not metal-edged panels.
        const wide=pts.some(v=>Math.hypot(v.x-p.x,v.z-p.z)>.45)
        if (wide && q.y>p.y+1.7) bar(p,q,.026,.026,key.corner,room)
        return
      }
      // One full header per opening, even on the triangulated B1 door.
      // Ignore shared diagonals and the narrow returns of the hall fittings.
      if (length<.75 || Math.abs(p.y-high)>.01 || Math.abs(q.y-high)>.01) return
      const span=q.clone().sub(p).setY(0).normalize()
      const front=axis.clone().cross(span)
      const at=(t,y,depth=0)=>p.clone().lerp(q,t).setY(y).addScaledVector(front,depth)
      const upright=(t,y0,y1,w,id,depth=0)=>
        bar(at(t,y0,depth),at(t,y1,depth),w,w,id,room,false,span)
      for (const t of [.032/length,1-.032/length]) upright(t,low,high,.064,key.doorSteel)
      for (const y of [low+.044,high-.038]) {
        bar(at(.064/length,y),at(1-.064/length,y),.068,.076,key.doorSteel,room)
      }
      upright(.5,low+.082,high-.076,.038,key.charcoal)
      for (const t of [.45,.55]) {
        upright(t,low+.83,low+1.27,.046,key.doorSteel,.078)
        for (const y of [low+.84,low+1.26]) {
          bar(at(t,y),at(t,y,.07),.07,.024,key.brass,room)
        }
      }
    })
  }

  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geometry.setAttribute('kind',new T.Float32BufferAttribute(types,2))
  const cut = {value:false}
  const material = new T.ShaderMaterial({
    uniforms:{origin:{value:top}, across:{value:across}, lightsAt:{value:lamps},
      mask:{value:contact(data,lamps,across)}, cut},
    defines:{COUNT:lamps.length},
    side:T.DoubleSide,
    vertexShader:`
      attribute vec2 kind;
      varying vec2 tag;
      varying vec3 p, n;
      void main(){
        p=position; n=normal; tag=kind;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader,
  })
  scene.add(new T.Mesh(geometry,material))
  return cut
}
