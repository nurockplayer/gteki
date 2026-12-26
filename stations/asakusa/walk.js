// SPDX-FileCopyrightText: GTEki contributors
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import { interior } from './interior.js'
import { searchKey } from '../../packages/search/src/search.ts'
import destinations from './destinations.json'

const root = document.getElementById('asakusa')
const $ = id => root.querySelector('#'+id)
const text = {
  title:['東武浅草','東武淺草','Tobu Asakusa'],
  truth:['モデル内・通行未確認','模型預覽・通行未確認','Model · access unverified'],
  about:['操作・出典','操作與來源','Controls & sources'],
  find:['目的地','目的地','Places'],
  close:['閉じる','關閉','Close'],
  look:['ドラッグで周囲を見る','拖曳環視','Drag to look around'],
  map:['俯瞰・断面','俯視剖面','Cutaway'],
  center:['視点を戻す','視角回正','Reset view'],
  reverse:['進行方向を反転','反向行走','Reverse direction'],
  seek:['観測線上の位置','觀察線位置','Position on survey'],
  jump:['視点を選択','選擇視點','Jump to a viewpoint'],
  play:['歩く','出發','Walk'], pause:['停止','暫停','Pause'],
  again:['戻る','返回','Return'],
  A:['西側視点','西側視點','West view'],
  B:['階段上','階頂','Top'],
  C:['踊り場','平台','Landing'],
  D:['階段下','階底','Foot'],
  E:['南側視点','南側視點','South view'],
  high:['上段','上段','Upper flight'], low:['下段','下段','Lower flight'],
  hall:['1F コンコース','1F 大廳','1F Hall'],
  passage:['B1 通路','B1 通道','B1 Passage'],
  legend:['計測範囲はこの色まで。扉や通路を示しません。','此色表示量測範圍止於此，不代表門或通路。','Survey ends at this colour. It does not indicate a door or passage.'],
  limit:['表示区間の端です。ここで折り返せます。','已到預覽端點，可在此折返。','End of preview. You can turn back here.'],
  range:['計測点 A からの距離。A・E は端を見渡す手前の視点です。','距離從量測點 A 起算。A、E 鍵停在能看見界限的視點。','Distances start at survey point A. The A and E controls stop short of the measured ends for a clear view.'],
  prompt:['松屋、7番出口、コーヒー…','松屋、7號出口、咖啡…','Matsuya, Exit 7, coffee…'],
  handoff:['名称の照合用です。位置や経路は未確認です。','僅供核對名稱，位置與路線未確認。','Names for reference. Locations and connections are unverified.'],
  metro:[
    '東武モデルの範囲外の参考情報です。位置・接続は未確認です。現地の銀座線の案内表示をご確認ください。',
    '東武模型範圍外的對照資訊。位置與接續未確認，請核對現場銀座線標誌。',
    'Outside the Tobu model. Position and connection unverified. Check Ginza Line signs on site.',
  ],
  shop:['位置未確認。松屋浅草 B1 のフロア案内をご確認ください。','位置未確認。請查看松屋浅草 B1 現場樓層指南。','Position unverified. Check the floor guide at Matsuya Asakusa B1.'],
  local:['位置未確認。現地の駅案内をご確認ください。','位置未確認。請查閱現場車站指引。','Position unverified. Consult station signs on site.'],
  source:['出典','來源','Source'],
  empty:['該当なし','沒有符合項目','No matches'],
  unplaced:['モデル上の位置は未確認。経路案内はありません。','模型中未定位，不提供路線引導。','Not located in the model. No directions provided.'],
  north:['北改札口から5番線へは直接行けません。','北改札口無法直達 5 號月台。','No direct access to platform 5 from the North Gate.'],
  entrance:['1F 正面口付近','1F 正面口附近','Near 正面口 (front entrance), 1F'],
  nearby:['周辺の目印','附近標示','Nearby signs'],
  frontSign:['東武 正面改札口（2F）','東武 正面改札口（2F）· 正面檢票口','東武 正面改札口（2F） · Tobu Front Gate'],
  metroSign:['東京メトロ銀座線 浅草駅 7番出口','東京メトロ銀座線 浅草駅 7番出口 · 7 號出口','東京メトロ銀座線 浅草駅 7番出口 · Tokyo Metro Ginza Line, Asakusa Station, Exit 7'],
  gateFloor:['改札の階','改札樓層','Gate floor'],
  help:['画面をドラッグして見回し、照準で正面に戻ります。A〜E またはスライダーで移動。⇄ で向きを変え、重なった面のボタンで俯瞰表示。','拖曳環視，按準星回正。用 A 至 E 或滑桿移動。⇄ 可反向，圖層鍵切換俯視剖面。','Drag to look. Use the crosshair to reset. Pick A–E or scrub the slider. Swap direction with ⇄ and toggle the cutaway with Layers.'],
  scope:['東武浅草駅の西扉内側から地下通路の南端手前まで。実際の通行、工事状況、改札・店舗への接続、バリアフリー経路は未確認です。','從東武淺草站西門內側到地下通道南端前。現場通行、施工、改札與店鋪接續及無障礙路線皆未確認。','From inside the west door of Tobu Asakusa to just before the south end of the underground passage. Access, works, connections, and step-free travel are unverified.'],
  art:['照明・手すり・仕上げ・扉の閉じた表現は演出です。実在を示しません。','照明、扶手、飾面和門扇關閉樣式為原創詮釋，未經現場確認。','GTEki adapted MLIT geometry for this unofficial model. Lighting, handrails, finishes and closed door treatments are illustrative.'],
  facts:['東武鉄道・Tokyo Tourist Information などの公開事実のみ。各出典は目的地一覧に掲載。','僅採用東武鐵道、Tokyo Tourist Information 等公開事實。來源見目的地列表。','Public facts from Tobu Railway, Tokyo Tourist Information and others. Sources appear in Places.'],
  error:['3D を表示できません。計測図を横にスクロールしてご覧ください。','無法顯示 3D。可左右捲動檢視量測圖。','3D unavailable. Scroll across the survey drawing below.'],
}
// Keep the Japanese names from destinations.json first in every language.
const categories = [
  ['東京メトロ銀座線 改札','東京 Metro 銀座線驗票閘口','Tokyo Metro Ginza Line ticket gate'],
  ['東京メトロ銀座線 出口','東京 Metro 銀座線出口','Tokyo Metro Ginza Line Exit 7'],
  [null,'百貨公司','Department store'],
  [null,'食品','Groceries'],
  [null,'咖啡','Coffee'],
  [null,'便當','Bento'],
  ['東武','東武正面檢票口','Tobu Main Gate'],
  ['東武','東武北檢票口','Tobu North Gate'],
  [null,'東武觀光服務中心淺草','TOBU Tourist Information Center Asakusa'],
]
const aliases = [
  'まつやすみだこうえんほうめんかいさつ すみだ公園 松屋 淺草 驗票口 matsuya sumida park ticket gate metro すみだこうえん まつやかいさつ 剪票口 檢票口 改札口 驗票閘口',
  '7番出口 7ばんでぐち ななばんでぐち exit7 7exit 出口7 七號出口',
  'まつやあさくさ 松屋淺草 matsuya asakusa department store 百貨',
  'きたのえーす kitano ace groceries food 食品 超市',
  'きゃぴたるこーひー coffee capital coffee 咖啡',
  'きようけん 弁当 べんとう 便當 bento kiyoken',
  'しょうめんかいさつぐち 東武正面改札口 2F 正面檢票口 正面驗票閘口 Tobu Main Gate Front Gate',
  'きたかいさつぐち 東武北改札口 1F 北檢票口 北驗票閘口 Tobu North Gate 5番線 platform 5 5號月台 5号月台',
  '正面口 1F しょうめんぐち 東武觀光服務中心淺草 東武旅遊服務中心淺草 TOBU Tourist Information Center Asakusa help',
]
let language=0
const t = k => text[k][language]
const keys='ABCDE'.split('')
function results() {
  const q=searchKey($('query').value)
  const list=$('results')
  list.replaceChildren()
  destinations.facts.forEach(([name,kind,floor,url],i)=>{
    const shop=floor==='松屋浅草 B1'
    const extra=shop ? '松屋淺草 B1 Matsuya Asakusa B1' : i<2 ? '銀座線 Ginza Line' : ''
    // Keep nearby sign names out of the centre's search terms.
    const terms=[name,kind,floor,aliases[i],extra].join(' ')
    if (!searchKey(terms).includes(q) && !(floor && searchKey(name+floor).includes(q))) return
    const card=document.createElement('article')
    const title=document.createElement('strong'), note=document.createElement('p')
    const category=categories[i][language] ?? kind
    const tobu=i>=6
    title.textContent=(tobu ? [name,floor,category] : [name,category,floor]).filter(Boolean).join(' · ')
    note.textContent=t(tobu?'unplaced':i<2?'metro':shop?'shop':'local')
    card.append(title)
    if (i===7 || i===8) {
      const emphasis=document.createElement('p')
      const bold=document.createElement('b')
      bold.textContent=t(i===7?'north':'entrance')
      emphasis.append(bold)
      card.append(emphasis)
    }
    card.append(note)
    function source(href,label) {
      const link=document.createElement('a')
      link.href=href
      link.textContent=label
      card.append(link)
    }
    source(url,t('source')+' · '+(i===8?'東武 PDF':new URL(url).hostname))
    if (i===8) {
      if (language) {
        card.append(' · ')
        source('https://www.tobu.co.jp/sightseeing/asakusa_skytree/tourism/38.html?area=2&version='+
          (language===1?'tcn':'en'),language===1?'東武繁中':'Tobu EN')
      }
      card.append(' · ')
      source('https://www.tobu.co.jp/tcn/service/tourist/?version=tcn','東武 · 正面口')
      const signs=document.createElement('p')
      card.append(document.createElement('br'))
      source('https://tokyotouristinfo.com/'+['','tc/','en/'][language]+'detail/M0153',
        'Tokyo Tourist Information · '+t('nearby'))
      signs.append(t('frontSign'),document.createElement('br'),t('metroSign'))
      card.append(signs)
      source(destinations.facts[6][3],t('gateFloor')+' · 東武')
    }
    list.append(card)
  })
  if (!list.childElementCount) list.textContent=t('empty')
}
function localize() {
  document.documentElement.lang=$('lang').value
  language=$('lang').selectedIndex
  document.title=t('title')+' ｜ GTEki'
  for (const el of root.querySelectorAll('[data-label]')) {
    el.title=t(el.dataset.label)
    el.setAttribute('aria-label',el.title)
  }
  for (const el of root.querySelectorAll('[data-text]')) el.textContent=t(el.dataset.text)
  $('query').placeholder=t('prompt')
  for (const [i,el] of [...$('places').children].entries()) {
    el.querySelector('span').textContent=t(keys[i])
    el.title=keys[i]+' · '+t(keys[i])
    el.setAttribute('aria-label',el.title)
  }
  $('credits').querySelector('p:last-of-type').textContent+=
    ' OD-34/35 · facts only · no licence granted · '+destinations.checkedByLead+' · recheck-at-C'
  results()
  refresh()
}
let refresh=()=>{}, pause=()=>{}
$('lang').onchange=localize
$('query').oninput=results
for (const id of ['about','find']) $(id).onclick=()=>{
  pause()
  $('heading').textContent=t(id)
  $('searchBox').hidden=id!=='find'
  $('credits').hidden=id==='find'
  $('panel').showModal()
  $('panel').scrollTop=0
  if (id==='find') $('query').focus()
}
root.addEventListener('click',e=>{
  const link=e.target.closest('a')
  if (link) { link.target='_blank'; link.rel='noopener noreferrer' }
})
$('close').onclick=()=>$('panel').close()
$('panel').onclick=e=>{ if (e.target===$('panel') && !e.target.matches(':hover')) $('panel').close() }
localize()

function walk(data,canvas,context) {
  const renderer=new T.WebGLRenderer({canvas,context,antialias:true})
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.18
  let shaderFailure=false
  renderer.debug.onShaderError=()=>{ shaderFailure=true }
  const scene=new T.Scene()
  scene.background=new T.Color()
  const cut=interior(data,scene)
  const camera=new T.PerspectiveCamera(70,1,.025,95)
  const map=new T.OrthographicCamera(-1,1,1,-1,.1,120)
  const route=data.line.map(p=>new T.Vector3(...p))
  const distances=[0]
  for (let i=1;i<route.length;i++) distances.push(distances[i-1]+route[i].distanceTo(route[i-1]))
  const total=distances.at(-1)
  const [,b,c1,c2,d,e]=data.stops.map(i=>distances[i])
  // Fixed chainages on the original survey. Leave both measured tails
  // on the cutaway, but keep the eye clear of the door and south pier.
  const first=5.1, last=39.3
  const marks=[first,b,(c1+c2)/2,d,last]
  const clamp=T.MathUtils.clamp
  function at(m) {
    const s=clamp(m,0,total)
    const i=Math.max(1,distances.findIndex(v=>v>=s))
    return route[i-1].clone().lerp(route[i],(s-distances[i-1])/(distances[i]-distances[i-1]))
  }

  // Bisect the two sightlines, not the metre width of an oblique face.
  const bearing=v=>Math.atan2(-v.x,-v.z)
  function sectionView({edge,height},m) {
    const eye=at(m)
    eye.y+=1.53
    const [l,r]=edge.map(p=>new T.Vector3(...p).sub(eye))
    const pitch=Math.atan2((height-eye.y+(l.y+r.y)/2)/2,l.clone().lerp(r,.5).setY(0).length())
    // Leave extra space below the sill for the arrival message.
    return {heading:bearing(l.setY(0).normalize().add(r.setY(0).normalize())),pitch:pitch-.055}
  }
  const west=sectionView(data.sections[0],first), south=sectionView(data.sections[1],last)
  const [left,right]=data.profiles.at(-1).at(-1).map(p=>new T.Vector3(...p))
  const stair=left.lerp(right,.5)
  const overlay=new T.Group()
  scene.add(overlay)
  const trace=new T.CurvePath()
  for (let i=1;i<route.length;i++) trace.add(new T.LineCurve3(route[i-1],route[i]))
  const track=new T.Mesh(new T.TubeGeometry(trace,400,.084,6,false),
    new T.MeshBasicMaterial({color:0x007977,depthTest:false,toneMapped:false}))
  track.renderOrder=1
  const cursor=new T.Mesh(new T.SphereGeometry(.45,20,12),
    new T.MeshBasicMaterial({color:0xff641f,depthTest:false,toneMapped:false}))
  cursor.renderOrder=3
  const halo=new T.Mesh(new T.SphereGeometry(.61,20,12),
    new T.MeshBasicMaterial({color:0xffffff,depthTest:false,toneMapped:false}))
  halo.renderOrder=2
  overlay.add(track,cursor,halo)
  const levels=$('levels')
  const labels=[['1F',at(b-5)],['B1',at(e-4)]].map(([title,p])=>{
    const el=document.createElement('b')
    el.textContent=title
    levels.append(el)
    return {el,p}
  })
  const center=new T.Box3().setFromPoints(route).getCenter(new T.Vector3())
  map.position.copy(center).add(new T.Vector3(-12,36,22))
  map.lookAt(center)
  map.updateMatrixWorld()
  let position=b, sign=1, playing=false, yaw=0, pitch=0
  let frame=0, previous=0, turn=0, angle=0
  const end=()=>position===first || position===last
  const outward=()=>sign>0 ? position===last : position===first
  function render() {
    const foot=at(position)
    // Sample on both sides of the short reversed landing join. Preserve the
    // exact foot trajectory and blend only the direction of view.
    const tangent=at(position+1.32).sub(at(position-1.32))
    const heading=bearing(tangent)
    const slope=Math.atan2(tangent.y,Math.hypot(tangent.x,tangent.z))
    const down=T.MathUtils.smoothstep(position,b-2,b)*T.MathUtils.smoothstep(d-position,0,2.45)
    const up=T.MathUtils.smoothstep(position,b,b+1.7)*T.MathUtils.smoothstep(d-position,-2,0)
    const facing=Math.cos(angle)
    const tilt=slope*facing*.68-.115-down*.48*(1+facing)/2+up*.075*(1-facing)/2
    camera.position.copy(foot).addScaledVector(camera.up,1.53)
    // Blend shortest angular offsets across the turn, keeping the original
    // stair framing. On return hold the first nosing for two seconds of travel.
    let azimuth=heading+angle, elevation=tilt
    function aim(target,base,weight) {
      const diff=target.heading-base
      azimuth+=weight*Math.atan2(Math.sin(diff),Math.cos(diff))
      elevation+=weight*(target.pitch-tilt)
    }
    const ease=T.MathUtils.smoothstep, back=(1-facing)/2
    aim(west,heading-Math.PI,back*(1-ease(position,first,first+3)))
    aim(south,heading,(1-back)*ease(position,last-3,last))
    const view=stair.clone().sub(camera.position)
    aim({heading:bearing(view),pitch:Math.atan2(view.y+.58,Math.hypot(view.x,view.z))},
      heading-Math.PI,back*ease(position,d+1,last-2.3))
    const hall=(1-back)*(1-ease(position,b-2.4,b))
    if (hall) {
      const ahead=position+5.6
      const target=at(Math.min(b+.45,ahead-.85)).lerp(at(Math.min(b+.45,ahead+.85)),.5)
      // Frame the open side of the next column, then release into the bend.
      target.lerp(at(b+1.55),ease(position,11.9,16)*(1-ease(position,18,21)))
      target.lerp(at(distances[4]),1-ease(position,9.8,13.8))
      const look=bearing(target.sub(foot))
      aim({heading:look,pitch:-.035},heading,hall)
      // The west view and the floor ahead straddle zero. Take the short
      // arc, with the existing turn easing, past the near face of the pier.
      if (position===first && turn) azimuth=T.MathUtils.lerp(look,west.heading,-angle/Math.PI)
    }
    // Shift framing down with a nearly level lens to keep piers upright.
    const shift=(.17-.035*ease(position,10.5,13))*hall
    if (shift) camera.setViewOffset(camera.aspect,1,0,shift,camera.aspect,1)
    else if (camera.view?.enabled) camera.clearViewOffset()
    camera.rotation.set(clamp(elevation+pitch,-1.48,1.4),azimuth+yaw,0,'YXZ')
    cursor.position.copy(foot)
    halo.position.copy(foot)
    overlay.visible=cut.value
    scene.background.setHex(cut.value?0xd0dcdb:0xb7b3a5)
    renderer.render(scene,cut.value?map:camera)
    if (shaderFailure) throw new Error('WebGL shader compilation failed')
  }
  let lastState=''
  function update() {
    const i=marks.findIndex((v,j)=>j===0 || j===4 ? position===v : Math.abs(v-position)<(j===2 ? .34 : .06))
    const place=i>=0 ? keys[i] : position<b?'hall':position<c1?'high':position<c2?'C':position<d?'low':'passage'
    $('seek').value=position
    const nearEnd=!end() && Math.min(position-first,last-position)<.05
    const metres=position.toFixed(nearEnd ? 3 : 1)
    const state=[language,i,place,metres,sign,playing,end(),cut.value].join('/')
    if (state===lastState) return
    lastState=state
    $('here').textContent=(i>=0 ? keys[i]+' · '+(i<2?'1F ':i>2?'B1 ':'') : '')+t(place)
    $('metres').textContent='A +'+metres+' m'
    $('seek').setAttribute('aria-valuetext',$('here').textContent+' '+$('metres').textContent)
    $('arrival').hidden=!end()
    if (end()) $('arrival').textContent=t('limit')
    $('reverse').querySelector('span').textContent=sign>0?'→ B1':'→ 1F'
    $('play').querySelector('span').textContent=t(playing?'pause':outward()?'again':'play')
    $('playIcon').setAttribute('d',playing?'M5 4h5v16H5zM14 4h5v16h-5z':'M6 3v18l15-9z')
    for (const [j,button] of [...$('places').children].entries()) button.setAttribute('aria-current',String(i===j))
    levels.hidden=!cut.value
    $('overview').setAttribute('aria-pressed',String(cut.value))
  }
  function tick(time) {
    frame=0
    const dt=previous ? Math.min((time-previous)/1000,.2) : 0
    previous=time
    if (turn) {
      turn=Math.max(0,turn-dt/(position===first ? 1.80 : position===last ? 1.05 : .52))
      const f=turn*turn*(3-2*turn)
      angle=-(sign>0?f:1-f)*Math.PI
    } else if (playing) {
      position=clamp(position+sign*dt*1.14,first,last)
      if (outward()) playing=false
      update()
    }
    render()
    if (playing||turn) schedule()
    else previous=0
  }
  function schedule() { if (!frame) frame=requestAnimationFrame(tick) }
  refresh=()=>{ update(); schedule() }
  pause=()=>{ playing=false; update() }
  function reset() { yaw=0; pitch=0; schedule() }
  function reverse() {
    sign*=-1
    turn=1-turn
    reset()
    update()
  }
  function jump(v) {
    pause()
    position=v
    turn=0
    angle=sign>0?0:-Math.PI
    reset()
    update()
  }
  $('play').onclick=()=>{
    if (outward()) reverse()
    playing=!playing
    refresh()
  }
  $('reverse').onclick=reverse
  $('overview').onclick=()=>{cut.value=!cut.value; refresh()}
  $('center').onclick=()=>{cut.value=false;reset();update()}
  $('seek').min=first
  $('seek').max=last
  $('seek').onpointerdown=pause
  $('seek').oninput=e=>{
    const value=clamp(+e.target.value,first,last)
    // Browser range serialisation can lose the final decimal at either end.
    jump(value-first<1e-9 ? first : last-value<1e-9 ? last : value)
  }
  keys.forEach((k,i)=>{
    const button=document.createElement('button')
    button.innerHTML='<b>'+k+'</b><span></span>'
    button.onclick=()=>{
      if (k==='A') sign=-1
      if (k==='E') sign=1
      jump(marks[i])
    }
    $('places').append(button)
  })
  let drag
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,yaw,pitch}
  }
  canvas.onpointermove=e=>{
    if (!drag || cut.value) return
    yaw=drag.yaw+(e.clientX-drag.x)*.005
    pitch=clamp(drag.pitch+(e.clientY-drag.y)*.005,-1.6,1.65)
    schedule()
  }
  canvas.onlostpointercapture=()=>{drag=null}
  canvas.onkeydown=e=>{
    if (e.key===' ') $('play').click()
    else if (e.key==='Home') jump(first)
    else if (e.key==='End') jump(last)
    else if (e.key.startsWith('Arrow')) {
      yaw+=.12*((e.key==='ArrowLeft')-(e.key==='ArrowRight'))
      pitch+=.1*((e.key==='ArrowUp')-(e.key==='ArrowDown'))
      schedule()
    } else return
    e.preventDefault()
  }
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) pause() })
  function resize() {
    const w=root.clientWidth,h=root.clientHeight
    const budget=w<700 ? 740000 : 1600000
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.6,Math.sqrt(budget/(w*h))))
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.fov=clamp(70+28*(1-camera.aspect),68,91)
    camera.updateProjectionMatrix()
    const projected=route.map(p=>p.clone().applyMatrix4(map.matrixWorldInverse))
    const bounds=new T.Box3().setFromPoints(projected).expandByScalar(2)
    const size=bounds.getSize(new T.Vector3()), mid=bounds.getCenter(new T.Vector3())
    const scale=Math.max(size.x/(w*.91),size.y/Math.max(h*.45,h-285))
    map.left=mid.x-w*scale/2
    map.right=mid.x+w*scale/2
    map.top=mid.y+(h/2-25)*scale
    map.bottom=map.top-h*scale
    map.updateProjectionMatrix()
    for (const {el,p} of labels) {
      const v=p.clone().project(map)
      el.style.left=(v.x+1)*w/2+14+'px'
      el.style.top=(1-v.y)*h/2-15+'px'
    }
    schedule()
  }
  window.addEventListener('resize',resize)
  resize()
  localize()
  try { render() } catch (error) {
    cancelAnimationFrame(frame)
    window.removeEventListener('resize',resize)
    throw error
  }
  $('fallback').hidden=true
  $('hud').hidden=false
}

const canvas=$('world')
function fallback() {
  pause()
  $('hud').hidden=true
  $('fallback').hidden=false
}
canvas.addEventListener('webglcontextlost',fallback)
try {
  const context=canvas.getContext('webgl2',{antialias:true,alpha:false})
  if (context) walk(JSON.parse($('model').textContent),canvas,context)
} catch (error) {
  fallback()
  console.warn('Asakusa 3D',error)
}
