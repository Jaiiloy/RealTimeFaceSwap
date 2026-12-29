import {foreground} from './foreground.js'
import {renderer} from './mesh.js'
import {generate} from './neural.js'
const $=id=>document.getElementById(id)
const video=document.querySelector('video'), out=document.querySelector('canvas')
const ctx=out.getContext('2d',{alpha:false}), frame=document.createElement('canvas')
const input=frame.getContext('2d',{alpha:false})
let selected,enabled=false,session,recorder,viewer=false,publishing=false,upload,online=false
const faces=[]
const phone=matchMedia('(max-width: 760px)')
const views=document.querySelector('.views'),settings=document.querySelector('.settings')
const hosted=document.documentElement.hasAttribute('data-hosted')
if(hosted)$('modeLabel').remove()
else $('mode').onchange=()=>{if(session)endFade(session)}
let facing='user'
if(phone.matches){
  $('size').value='480';$('fps').value='24'
  if(hosted)$('format').value='portrait'
}
function format(){
  const portrait=$('format').value==='portrait'
  views.dataset.format=$('format').value
  views.style.setProperty('--aspect',portrait?'4/5':'16/9')
  $('virtual').hidden=hosted||portrait
}
$('format').onchange=format
format()
function preview(mode){
  views.dataset.view=mode
  for(const el of document.querySelectorAll('button[data-preview]'))el.setAttribute('aria-pressed',el.dataset.preview===mode)
  $('original').inert=phone.matches&&mode==='output'
  $('result').inert=phone.matches&&mode==='input'
}
preview('output')
phone.onchange=()=>preview(views.dataset.view)
for(const el of document.querySelectorAll('button[data-preview]'))el.onclick=()=>preview(el.dataset.preview)
const panels=document.querySelectorAll('button[data-panel]')
for(const el of panels)el.onclick=()=>{
  settings.dataset.panel=el.dataset.panel
  for(const item of panels)item.setAttribute('aria-pressed',item===el)
}
function fill(el){
  const min=Number(el.min||0),max=Number(el.max||100)
  el.style.setProperty('--fill',100*(Number(el.value)-min)/(max-min)+'%')
}
for(const range of document.querySelectorAll('input[type=range]')){
  fill(range);range.addEventListener('input',()=>fill(range))
}
const sliders=[...document.querySelectorAll('#colors input')]
const defaults=Object.fromEntries(sliders.map(el=>[el.id,Number(el.defaultValue)/100]))
function displayTone(settings){
  $('toneMode').textContent=settings.match?'Automatic · follows camera lighting':'Manual'
  for(const el of sliders){
    el.value=Math.round(settings[el.id]*100)
    fill(el)
    el.previousElementSibling.value=el.min==='-100'?(el.value>0?'+':'')+el.value:el.value+'%'
  }
}
const initialTone={...defaults}
for(const el of sliders)el.oninput=()=>{
  const settings=selected?.tone??initialTone
  settings[el.id]=el.value/100
  displayTone(settings)
}
$('resetTone').onclick=()=>displayTone(Object.assign(selected?.tone??initialTone,defaults))
displayTone(initialTone)
let outputWindow
if(hosted){
  $('virtual').hidden=true
  document.querySelector('.local').textContent='On-device AI'
  for(const id of ['gpu','ram'])$(id).parentElement.hidden=true
  const link=document.querySelector('a[href="/obs"]')
  link.href='/obs.html'
  link.textContent='Output window ↗'
  link.onclick=event=>{
    event.preventDefault()
    outputWindow=window.open('/obs.html','facetOutput','popup,width=960,height=540')
    if(!outputWindow)message('Allow pop-ups to open the output window.')
  }
  const row=$('url').parentElement
  $('outputs').querySelector('h2').textContent='OBS Window Capture'
  row.remove()
  $('viewer').textContent='On desktop, open the output window and select Studio Output in OBS Window Capture.'
}
function message(s=''){
  $('error').hidden=!s;$('error').textContent=s
  if(s&&phone.matches&&$('error').getBoundingClientRect().top<0)$('error').scrollIntoView({block:'start'})
}
function swap(on){
  if(!on&&session)endFade(session)
  enabled=on
  $('toggle').textContent=on?'Disable swap':'Enable swap'
  $('toggle').classList.toggle('active',on)
  $('toggle').setAttribute('aria-pressed',String(on))
  $('toggle').disabled=!selected
}
$('toggle').onclick=()=>swap(!enabled)
for(const id of ['sharp','blend'])$(id).oninput=()=>$(id).previousElementSibling.value=$(id).value+'%'
$('fade').oninput=()=>{
  const seconds=Number($('fade').value)
  $('fade').previousElementSibling.value=seconds?seconds.toFixed(1)+' s':'Instant'
}
function showShape(value){
  $('shape').value=value
  fill($('shape'))
  $('shape').previousElementSibling.value=value+'%'
}
$('shape').oninput=()=>{
  const value=Number($('shape').value)
  if(selected)selected.shape=value/100
  showShape(value)
}
if(!hosted)$('url').value=location.origin+'/obs'
if(!hosted)$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('url').value);$('copy').textContent='Copied'
    setTimeout(()=>$('copy').textContent='Copy URL',1500)}
  catch{$('url').select();message('Press Ctrl+C to copy the selected URL.')}
}
$('full').onclick=async()=>{
  try{await out.requestFullscreen()}catch{message('Fullscreen unavailable in this browser.')}
}
$('full').disabled=true

function tracker(){
  const worker=new Worker('/track.js')
  let rejectPending
  return {
    run(data){
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>fail('Face tracking timed out.'),15000)
        function fail(s){clearTimeout(timer);reject(Error(s))}
        rejectPending=fail
        worker.onerror=e=>fail(e.message||'Worker failed')
        worker.onmessage=({data})=>{
          clearTimeout(timer)
          if(data.error)fail(data.error)
          else resolve(data)
        }
        worker.postMessage(data,data.image?[data.image]:[])
      })
    },
    close(){worker.terminate();rejectPending?.('Cancelled')}
  }
}
function endFade(s){
  s.neural=null
  s.fade?.mesh?.close()
  s.fade=null
  s.current=null
}
function drawSwap(s,live){
  const now=performance.now(),duration=Number($('fade').value)*1000
  const blend=$('blend').value/100,sharp=$('sharp').value/100
  if(!duration&&s.fade)endFade(s)
  // Finish the current mix before following a new selection. This bounds
  // rendering to two faces even when thumbnails are tapped rapidly.
  if(!s.fade&&s.current!==selected){
    if(duration&&s.hasPreview){
      const layer=document.createElement('canvas')
      layer.width=out.width;layer.height=out.height
      s.fade={from:s.current,mesh:s.mesh,ctx:layer.getContext('2d',{alpha:false}),start:now,duration}
      s.mesh=null
    }
    s.current=selected
  }
  s.mesh??=renderer()
  const f=s.fade
  if(!f){
    s.mesh.draw(ctx,s.current,live,blend,sharp,frame)
    return
  }
  // Both layers use the same fresh camera frame and landmark result.
  const t=Math.min(1,(now-f.start)/f.duration)
  if(f.from&&t<1)f.mesh.draw(ctx,f.from,live,blend,sharp,frame)
  f.ctx.drawImage(frame,0,0)
  s.mesh.draw(f.ctx,s.current,live,blend,sharp,frame)
  ctx.globalAlpha=t*t*(3-2*t)
  ctx.drawImage(f.ctx.canvas,0,0)
  ctx.globalAlpha=1
  if(t===1){f.mesh?.close();s.fade=null}
}
function select(face){
  selected=face
  $('count').textContent=faces.length+' / 8'
  preview('output')
  showShape(Math.round(face.shape*100))
  displayTone(face.tone)
  for(const f of faces)f.button.setAttribute('aria-pressed',f===face)
  swap(true)
  if(phone.matches&&session)views.scrollIntoView({block:'nearest'})
}
$('clear').onclick=()=>{
  upload?.close();upload=null
  for(const face of faces)face.image.close()
  faces.length=0;selected=null;swap(false)
  $('count').textContent='0 / 8';$('uploadText').textContent='Add photo'
  showShape(100)
  displayTone(Object.assign(initialTone,defaults))
  session?.mesh?.close();if(session)session.mesh=null
  $('gallery').replaceChildren();$('clear').disabled=true;$('consent').checked=false
  $('drop').disabled=false;message()
}
async function add(files){
  if(upload)return
  message()
  if(!$('consent').checked)return message('Confirm permission before adding a face.')
  if(faces.length>=8)return message('Library full. Delete all to start a new collection.')
  const file=files[0]
  if(files.length!==1||!file||!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>10485760)
    return message('Choose one JPG, PNG or WebP file up to 10 MB.')
  const job=upload=tracker()
  $('uploadText').textContent='Finding face…'
  $('drop').disabled=true;$('clear').disabled=false
  let image
  try{
    const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer())
    const header=String.fromCharCode(...bytes)
    if(!({ 'image/jpeg':header.startsWith('\xff\xd8\xff'),'image/png':header.startsWith('\x89PNG\r\n\x1a\n'),
      'image/webp':header.startsWith('RIFF')&&header.endsWith('WEBP') })[file.type])throw Error('Invalid image header.')
    const probe=new Image(),url=URL.createObjectURL(file)
    try{
      await new Promise((ok,fail)=>{
        probe.onload=ok;probe.onerror=()=>fail(Error('Unreadable image.'));probe.src=url
      })
      if(probe.naturalWidth*probe.naturalHeight>32000000)throw Error('Image exceeds 32 megapixels.')
      const scale=Math.min(1,1280/Math.max(probe.naturalWidth,probe.naturalHeight))
      image=await createImageBitmap(probe,{resizeWidth:Math.max(1,Math.round(probe.naturalWidth*scale)),resizeHeight:Math.max(1,Math.round(probe.naturalHeight*scale))})
    }finally{URL.revokeObjectURL(url)}
    if(upload!==job)return
    await job.run({device:'CPU',photo:true})
    const {faces:results,cutout}=await job.run({photo:true,image:await createImageBitmap(image)})
    if(!cutout)throw Error('Choose a clear, front-facing photo with exactly one visible face.')
    if(upload!==job||!$('consent').checked){cutout.close();return}
    const button=document.createElement('button'), thumb=document.createElement('canvas')
    thumb.width=100;thumb.height=100
    const points=results[0],cx=points[1].x*image.width,cy=points[1].y*image.height
    const side=Math.max(32,(points[152].y-points[10].y)*image.height*1.35)
    thumb.getContext('2d').drawImage(image,cx-side/2,cy-side/2,side,side,0,0,100,100)
    const img=new Image();img.alt=file.name;img.src=thumb.toDataURL()
    button.append(img);button.title=file.name
    const face={button,image:cutout,points,tone:{...initialTone},shape:selected?.shape??Number($('shape').value)/100}
    faces.push(face);button.onclick=()=>select(face);$('gallery').append(button);select(face)
  }catch(e){if(upload===job)message('Photo rejected. '+e.message)}
  finally{
    image?.close();job.close()
    if(upload===job){upload=null;$('drop').disabled=false;$('clear').disabled=!faces.length;$('uploadText').textContent='Add photo'}
  }
}
$('drop').onclick=()=>$('consent').checked?$('file').click():message('Confirm permission before adding a face.')
$('file').onchange=e=>{add([...e.target.files]);e.target.value=''}
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>{e.preventDefault();add(e.dataTransfer.files)}
document.addEventListener('paste',event=>{
  const files=Array.from(event.clipboardData?.files??[])
  if(!files.some(file=>file.type.startsWith('image/')))return
  event.preventDefault()
  add(files)
})

async function cameras(){
  try{
    const list=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.deviceId)
    const old=session?.stream?.getVideoTracks()[0]?.getSettings().deviceId||$('device').value||localStorage.getItem('facetCamera')
    $('device').replaceChildren(new Option('Default camera',''),...list.map((d,i)=>new Option(d.label||'Camera '+(i+1),d.deviceId)))
    if(list.some(d=>d.deviceId===old))$('device').value=old
  }catch{message('Camera list unavailable. Check browser permissions.')}
}
if(navigator.mediaDevices){
  cameras();navigator.mediaDevices.ondevicechange=cameras
}else message('Open Facet over HTTPS or localhost in Chrome to use the camera.')
$('device').onchange=()=>localStorage.setItem('facetCamera',$('device').value)
const sample=document.createElement('canvas')
sample.width=24;sample.height=14
const probe=sample.getContext('2d',{willReadFrequently:true})
function checkSignal(s,t){
  if(t-s.checked<500)return
  s.checked=t
  probe.drawImage(frame,0,0,24,14)
  const pixels=probe.getImageData(0,0,24,14).data
  let brightest=0
  for(let i=0;i<pixels.length;i+=4)brightest=Math.max(brightest,pixels[i],pixels[i+1],pixels[i+2])
  s.dark=brightest<36?(s.dark||0)+1:0
  $('signal').hidden=s.dark<5
  if(s.dark>=5){
    $('signal').textContent=s.name+' is sending very dark frames. '+(/droidcam/i.test(s.name)?
      'Check the phone preview and reconnect DroidCam Client.':'Check the camera privacy shutter or stop and select another camera.')
  }
}
function controls(busy,live=false){
  views.classList.toggle('running',busy)
  $('start').hidden=busy;$('stop').hidden=!busy
  $('flip').disabled=(busy&&!live)||recorder?.state==='recording'||!!virtualToken
  $('status').classList.toggle('live',live)
  $('virtual').disabled=!live||hosted||virtualBusy
  for(const id of ['start','device','processor','fps','size','format'])$(id).disabled=busy
  $('stop').disabled=!busy
  for(const id of ['shot','record','full'])$(id).disabled=!live
  $('status').textContent=live?'Live':busy?'Starting…':'Camera off'
}
let virtualToken='',virtualBusy=false
function virtualState(token){
  $('flip').disabled=!!token||recorder?.state==='recording'
  virtualToken=token
  $('virtual').textContent=token?'Stop virtual camera':'Start virtual camera'
  $('virtual').setAttribute('aria-pressed',String(Boolean(token)))
  $('virtualInfo').hidden=!token
}
function virtualRequest(action,token){
  return fetch('/virtual/'+action,{method:'POST',keepalive:action==='stop',
    headers:{'X-Studio':'publish','X-Camera':token,'X-Height':String(out.height),'X-Fps':String(session?.fps||0)}})
}
function releaseVirtual(){
  const token=virtualToken
  virtualState('')
  if(token)return virtualRequest('stop',token)
}
$('virtual').onclick=async()=>{
  const s=session
  if(!s||hosted||virtualBusy)return
  if(/obs virtual camera/i.test(s.name))return message('Choose DroidCam or a physical camera as the input to avoid a video loop.')
  message()
  virtualBusy=true;$('virtual').disabled=true
  try{
    if(virtualToken){
      await releaseVirtual()
    }else{
      const token=crypto.randomUUID()
      const response=await virtualRequest('start',token)
      if(!response.ok)throw Error(await response.text()||'Restart Facet with start.bat to enable virtual camera support.')
      if(session===s)virtualState(token)
      else await virtualRequest('stop',token)
    }
  }catch(e){message(e.message)}
  finally{virtualBusy=false;$('virtual').disabled=!session||out.hidden}
}
function publish(blob,token=''){
  if(hosted){
    if(outputWindow&&!outputWindow.closed)outputWindow.postMessage({frame:blob},location.origin)
    return Promise.resolve({ok:true})
  }
  const headers={'X-Studio':'publish'}
  if(token)headers['X-Camera']=token
  return fetch('/frame',{method:'POST',headers,body:blob,keepalive:!blob})
}
function stop(reason){
  const s=session
  if(s)endFade(s)
  clearTimeout(s?.muteTimer)
  releaseVirtual()?.catch(()=>{})
  session=null
  if(recorder?.state==='recording')recorder.stop()
  s?.foreground?.close();s?.worker?.close();s?.mesh?.close()
  s?.reader?.cancel().catch(()=>{})
  s?.stream?.getTracks().forEach(t=>t.stop())
  video.srcObject=null;out.hidden=video.hidden=true
  $('signal').hidden=true;probe.clearRect(0,0,24,14)
  out.width=frame.width=1
  controls(false)
  $('rate').textContent=$('delay').textContent='—'
  $('inputSize').textContent='CAMERA';$('tracking').textContent='STANDBY'
  $('tracking').classList.remove('live')
  $('engine').textContent='Applies on camera start'
  if(s)publish(null).catch(()=>{})
  if(reason)message(reason)
}
$('stop').onclick=()=>stop()
window.addEventListener('pagehide',()=>stop())
async function init(s,device){
  s.worker?.close();s.worker=tracker()
  await s.worker.run({device})
  s.device=device
  $('engine').textContent=device+' inference'+(device==='CPU'&&$('processor').value!=='CPU'?' · GPU unavailable':'')
}
$('flip').onclick=async()=>{
  if(virtualToken||recorder?.state==='recording')return
  const track=session?.stream?.getVideoTracks()[0]
  const current=track?.getSettings().facingMode||facing
  facing=current==='user'?'environment':'user'
  if(session)stop()
  $('device').value=''
  await startCamera(true)
}
$('start').onclick=()=>startCamera(false)
async function startCamera(flipping){
  if(session)return
  if(!navigator.mediaDevices?.getUserMedia)return message('Camera access needs HTTPS or localhost. Open the secure site in Chrome.')
  message();controls(true)
  const s=session={fps:+$('fps').value,prev:-Infinity,count:0,time:performance.now()}
  const size=+$('size').value,portrait=$('format').value==='portrait'
  const h=portrait?size*5/4:size,w=portrait?size:size===480?854:size*16/9
  out.width=frame.width=w;out.height=frame.height=h
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
      deviceId:$('device').value?{exact:$('device').value}:undefined,
      facingMode:flipping?{exact:facing}:!$('device').value&&phone.matches?{ideal:facing}:undefined,
      width:{ideal:Math.max(w,h)},height:{ideal:Math.min(w,h)},frameRate:{ideal:s.fps}}})
    if(s!==session){stream.getTracks().forEach(t=>t.stop());return}
    s.stream=stream
    const track=stream.getVideoTracks()[0]
    const info=track.getSettings()
    facing=info.facingMode||facing
    if(flipping&&info.deviceId)localStorage.setItem('facetCamera',info.deviceId)
    track.onended=()=>{if(s===session)stop('Camera disconnected. Reconnect and start again.')}
    // Android can briefly mute the camera when the system photo picker opens.
    track.onmute=()=>{
      if(s!==session)return
      clearTimeout(s.muteTimer)
      s.muteTimer=setTimeout(()=>{
        if(s===session&&track.muted)stop('Camera paused. Return to Facet and restart the camera.')
      },5000)
    }
    track.onunmute=()=>clearTimeout(s.muteTimer)
    video.srcObject=stream;await video.play()
    if(s!==session)return
    cameras()
    s.name=track.label&&track.label.length<80?track.label:'Camera'
    $('inputSize').textContent=s.name+' · '+video.videoWidth+' × '+video.videoHeight
    try{await init(s,$('processor').value==='CPU'?'CPU':'GPU')}
    catch(e){if(s!==session||$('processor').value==='CPU')throw e;await init(s,'CPU')}
    if(s!==session)return
    video.hidden=false
    s.time=performance.now()
    if(window.MediaStreamTrackProcessor){
      s.reader=new MediaStreamTrackProcessor({track,maxBufferSize:1}).readable.getReader()
      pump(s)
    }else video.requestVideoFrameCallback(t=>processFrame(s,t))
  }catch(e){if(s===session)stop(flipping&&e.name==='OverconstrainedError'?
    'Other camera unavailable. Choose a video input in Camera and start again.':
    'Could not start. '+e.message+' Check camera access and close other camera apps.')}
}
async function pump(s){
  try{
    while(session===s){
      const {done,value}=await s.reader.read()
      if(done)break
      try{await processFrame(s,performance.now(),value)}finally{value.close()}
    }
    if(session===s)stop('Camera stopped sending frames.')
  }catch(e){if(session===s)stop(e.message)}
}
async function processFrame(s,t,source=video){
  if(s!==session)return
  const next=()=>!s.reader&&video.requestVideoFrameCallback(time=>processFrame(s,time))
  const interval=1000/s.fps
  if(t<s.prev+interval-3){next();return}
  s.prev=Math.max(t-interval*.45,Math.min(t,s.prev+interval))
  const begin=performance.now(),w=out.width,h=out.height
  try{
    const iw=source.displayWidth||video.videoWidth,ih=source.displayHeight||video.videoHeight
    const scale=Math.max(w/iw,h/ih)
    const vw=iw*scale,vh=ih*scale
    input.drawImage(source,(w-vw)/2,(h-vh)/2,vw,vh)
    checkSignal(s,t)
    let live
    if(enabled&&selected){
      const image=await createImageBitmap(frame,{resizeWidth:w>h?640:384,resizeHeight:w>h?360:480})
      if(s!==session){image.close();return}
      try{live=(await s.worker.run({image})).faces[0]}
      catch(e){
        if(s!==session||s.device==='CPU')throw e
        await init(s,'CPU')
        if(s===session)next()
        return
      }
    }
    if(s!==session)return
    const active=live&&enabled&&selected
    const neural=active&&!hosted&&$('mode').value==='neural'
    if(neural){
      if(!s.neural)$('tracking').textContent='LOADING MODEL'
      const state=s.neural??={},face=selected
      const result=await generate(state,face,frame,live,Number($('fade').value)*1000)
      if(s!==session)return
      if(s.neural!==state||selected!==face||!enabled){next();return}
      ctx.drawImage(frame,0,0)
      s.mesh??=renderer()
      s.mesh.draw(ctx,result,live,$('blend').value/100,$('sharp').value/100,frame)
    }else{
      ctx.drawImage(frame,0,0)
      if(active)drawSwap(s,live)
    }
    if(active&&($('glasses').checked||$('hair').checked)){
      s.foreground??=foreground(tracker())
      s.foreground.draw(ctx,frame,live,$('glasses').checked,$('hair').checked)
    }else if(s.foreground){
      s.foreground.close();s.foreground=null
    }
    s.hasPreview=true
    $('tracking').textContent=neural?'NEURAL':active?'TRACKING':enabled?'NO FACE':'SWAP OFF'
    $('tracking').classList.toggle('live',!!active)
    if(out.hidden){out.hidden=false;controls(true,true)}
    if((hosted?outputWindow&&!outputWindow.closed:viewer||virtualToken)&&!publishing){
      publishing=true
      const token=virtualToken
      out.toBlob(async blob=>{
        try{
          if(!blob||s!==session||token!==virtualToken)return
          const response=await publish(blob,token)
          if(!response.ok)throw Error(await response.text())
        }catch(e){
          if(s===session&&token===virtualToken){
            releaseVirtual()?.catch(()=>{})
            message(e.message||'Video output unavailable. Check the local server.')
          }
        }
        finally{
          publishing=false
          if(!session)publish(null).catch(()=>{})
        }
      },'image/jpeg',.9)
    }
    const end=performance.now()
    s.count++;s.total=(s.total||0)+end-begin
    if(end-s.time>=1000){
      $('rate').textContent=(1000*s.count/(end-s.time)).toFixed(1)
      $('delay').textContent=Math.round(s.total/s.count)+' ms'
      s.count=s.total=0;s.time=end
    }
    next()
  }catch(e){if(s===session)stop('Processing stopped. '+e.message)}
}
function save(blob,ext){
  const link=document.createElement('a')
  link.download='Facet-'+Date.now()+'.'+ext;link.href=URL.createObjectURL(blob)
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
$('shot').onclick=()=>out.toBlob(blob=>save(blob,'png'))
$('record').onclick=()=>{
  if(recorder?.state==='recording'){recorder.stop();return}
  try{
    const stream=out.captureStream(session.fps),chunks=[]
    const r=recorder=new MediaRecorder(stream,{mimeType:'video/webm'})
    let bytes=0
    r.ondataavailable=e=>{
      if(e.data.size)chunks.push(e.data)
      bytes+=e.data.size
      if(bytes>=256*1024*1024&&r.state==='recording'){
        message('Clip reached 256 MB and was saved. Use OBS for long recordings.')
        r.stop()
      }
    }
    r.onerror=e=>message('Recording failed. '+e.error.message)
    r.onstop=()=>{
      stream.getTracks().forEach(t=>t.stop())
      if(chunks.length)save(new Blob(chunks,{type:'video/webm'}),'webm')
      if(recorder===r){recorder=null;$('record').textContent='Record';$('record').classList.remove('recording');$('flip').disabled=!!virtualToken}
    }
    r.start(1000);$('record').textContent='End recording';$('record').classList.add('recording');$('flip').disabled=true
  }catch(e){message('Cannot record. '+e.message)}
}
async function status(){
  try{
    const info=await (await fetch('/status',{signal:AbortSignal.timeout(3000)})).json()
    viewer=info.viewer
    $('viewer').textContent=viewer?'Output connected':'Waiting for OBS'
    for(const id of ['ram','gpu'])$(id).textContent=info[id]==null?'—':info[id]+'%'
    if(!online){online=true;if($('error').textContent.startsWith('Local server offline'))message()}
  }catch{
    online=false;viewer=false
    // ONNX session creation can temporarily block Python's HTTP thread.
    // The pending inference has its own deadline and reports load failures.
    if(!session?.neural||$('tracking').textContent!=='LOADING MODEL')
      stop('Local server offline. Run start.bat to reconnect.')
  }
  setTimeout(status,1000)
}
if(!hosted)status()
