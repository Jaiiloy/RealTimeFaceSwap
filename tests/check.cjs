const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const fs=require('fs')
const hosted=process.argv.includes('--static')
const url=hosted?'http://127.0.0.1:8793':'http://127.0.0.1:'+(process.env.FACET_TEST_PORT||8765)
async function check(browser){
 const page=await (await browser.newContext({viewport:{width:1440,height:940}})).newPage()
 page.setDefaultTimeout(12000)
 page.on('console',m=>{if(m.type()==='error'&&!/W1228|INFO:/.test(m.text()))console.log(m.text().slice(0,220))})
 page.on('pageerror',e=>console.log('pageerror',e.message))
 await page.addInitScript(src=>{
   window.pic=new Image();pic.src=src
   window.remote=[]
   navigator.mediaDevices.getUserMedia=async()=>{
     await pic.decode()
     const canvas=document.createElement('canvas'),c=canvas.getContext('2d')
     canvas.width=1280;canvas.height=720
     let stream=window.testStream=canvas.captureStream(30)
     function draw(){
       if(!stream.active)return
       c.fillStyle='#292934';c.fillRect(0,0,1280,720)
       c.save();c.translate(640+(window.still?0:Math.sin(performance.now()/600)*92),360)
       if(!window.still)c.rotate(Math.sin(performance.now()/400)*.12)
       c.drawImage(pic,-355,-355,710,710)
       if(window.sideLight){
         const light=c.createLinearGradient(-150,0,150,0)
         light.addColorStop(0,'rgba(5,15,40,.45)')
         light.addColorStop(1,'rgba(255,160,60,.15)')
         c.fillStyle=light;c.fillRect(-355,-355,710,710)
       }
       c.restore()
       requestAnimationFrame(draw)
     }
     draw();return stream
   }
 },'data:image/jpeg;base64,'+fs.readFileSync(__dirname+'/synthetic.jpg').toString('base64'))
 const network=[]
 page.context().on('request',request=>{
   const u=new URL(request.url())
   if(hosted&&['/frame','/status'].includes(u.pathname))network.push(u.pathname)
   if(u.origin!==url&&u.protocol!=='data:')network.push(u.origin)
 })
 await page.goto(url)
 console.log('Camera inputs reported by Chrome:',await page.evaluate(async()=>(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==='videoinput').length))
 const text=id=>page.locator('#'+id).innerText()
 const click=id=>page.click('#'+id)
 const upload=buffer=>page.setInputFiles('#file',{name:'photo.jpg',mimeType:'image/jpeg',buffer})
 const photo=fs.readFileSync(__dirname+'/synthetic.jpg')
 try{
 if(process.argv.includes('--expressions')||process.argv.includes('--shape')){
   const stats=await page.evaluate(async()=>{
     const {expressionMask,profileMesh,renderer}=await import('/mesh.js')
     const worker=new Worker('/track.js')
     const run=data=>new Promise((resolve,reject)=>{
       worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
       worker.onerror=e=>reject(Error(e.message))
       worker.postMessage(data)
     })
     await pic.decode()
     await run({device:'CPU',photo:true})
     const {faces:[p],cutout}=await run({photo:true,image:await createImageBitmap(pic)})
     worker.terminate()
     const c=document.createElement('canvas')
     c.width=c.height=512
     const g=c.getContext('2d')
     g.drawImage(cutout,0,0,512,512)
     const alpha=(x,y)=>g.getImageData(x*512,y*512,1,1).data[3]
     const cheeks=[50,280].map(i=>alpha(p[i].x,p[i].y))
     const hair=[.22,.24,.26,.84,.86,.88].map(x=>alpha(x,.4))
     const filter=profileMesh(),mesh=renderer()
     const face={points:p,image:cutout,tone:{match:0,brightness:0,warmth:0,tint:0,contrast:1,saturation:1,softness:.45}}
     const turns=[]
     const sheet=document.createElement('canvas')
     sheet.width=5*256;sheet.height=256
     for(const angle of [-60,-35,0,35,60]){
       const sin=Math.sin(angle*Math.PI/180),cos=Math.cos(angle*Math.PI/180)
       const live=p.map(({x,y,z})=>({x:.5+(x-.5)*cos-z*sin,y,z:(x-.5)*sin+z*cos}))
       const mask=expressionMask(live,512,512)
       const tris=filter(p,live,mask,1)
       function winding(points,i){
         const a=points[tris[i]],b=points[tris[i+1]],c=points[tris[i+2]]
         return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
       }
       for(let i=0;i<tris.length;i+=3){
         if(winding(p,i)*winding(live,i)<=0)throw Error('Folded triangle at '+angle)
       }
       g.fillStyle='#909090';g.fillRect(0,0,512,512)
       mesh.draw(g,face,live,1,0,c)
       sheet.getContext('2d').drawImage(c,256*turns.length,0,256,256)
       turns.push({angle,triangles:tris.length/3,coverage:mask.reduce((a,b)=>a+b,0)})
     }
     const changed=p.map(({x,y,z})=>({x:.5+(x-.5)*(y>.56?1.16:1),y:y>.7?y+(y-.7)*1.3:y,z}))
     const demo=document.createElement('canvas')
     demo.width=1024;demo.height=512
     const renderShape=strength=>{
       // Isolate the shape pass by using an invisible photo texture on top of the portrait.
       g.putImageData(base,0,0)
       dummy.shape=strength
       mesh.draw(g,dummy,p,1,0,c)
       demo.getContext('2d').drawImage(c,strength*512,0)
       return g.getImageData(0,0,512,512).data
     }
     const blank=new OffscreenCanvas(512,512)
     blank.getContext('2d').clearRect(0,0,512,512)
     const dummy={...face,image:blank.transferToImageBitmap(),points:changed}
     g.drawImage(pic,0,0,512,512)
     const base=g.getImageData(0,0,512,512),ref=base.data
     const off=renderShape(0),on=renderShape(1)
     // A protruding reference nose must shift opposite ways on left/right turns.
     // A horizontal grayscale ramp makes the displacement directly measurable.
     const profileShifts=[],chinShifts=[]
     for(const angle of [-70,-55,55,70]){
       const sin=Math.sin(angle*Math.PI/180),cos=Math.cos(angle*Math.PI/180)
       const live=p.map(({x,y,z})=>({x:.5+(x-.5)*cos-z*sin,y,z:(x-.5)*sin+z*cos}))
       const read=(extra,id=1)=>{
         const ramp=g.createLinearGradient(0,0,512,0)
         ramp.addColorStop(0,'black');ramp.addColorStop(1,'white')
         g.fillStyle=ramp;g.fillRect(0,0,512,512)
         const points=p.map((v,i)=>({...v,z:v.z-(i===id?extra:0)}))
         mesh.draw(g,{...dummy,points,proportions:null,depth:null},live,1,0,c)
         return g.getImageData(live[id].x*512,live[id].y*512,1,1).data[0]
       }
       profileShifts.push(read(0)-read(.03))
       chinShifts.push(read(0,152)-read(.05,152))
     }
     // Independently widen each source feature and verify the corresponding
     // live pixels move even when the source texture itself is transparent.
     const features=[]
     for(const [a,b] of [[133,362],[98,327],[61,291]]){
       const points=p.map(v=>({...v}))
       const direction=a===133?-1:1
       points[a].x-=.025*direction;points[b].x+=.025*direction
       g.putImageData(base,0,0)
       mesh.draw(g,{...dummy,points,proportions:null},p,1,0,c)
       const pixels=g.getImageData(0,0,512,512).data
       let moved=0
       for(let y=-18;y<18;y++)for(let x=-18;x<18;x++){
         const i=4*((Math.round(p[a].y*512)+y)*512+Math.round(p[a].x*512)+x)
         if(Math.abs(pixels[i]-ref[i])>4)moved++
       }
       features.push(moved)
     }
     // Force a dark source stripe along one cheek, with the live skin unchanged.
     const camera=document.createElement('canvas')
     camera.width=camera.height=512
     camera.getContext('2d').putImageData(base,0,0)
     const liveCtx=camera.getContext('2d')
     const bx=Math.round((p[33].x+p[263].x)*256),by=Math.round((p[33].y+p[263].y)*256)
     const {foreground}=await import('/foreground.js')
     const hairWorker=new Worker('/track.js')
     let finish
     const ready=new Promise(resolve=>finish=resolve)
     const layer=foreground({
       run:data=>new Promise((resolve,reject)=>{
         hairWorker.onmessage=({data})=>{
           if(data.error)reject(Error(data.error))
           else resolve(data)
           finish(data)
         }
         hairWorker.postMessage(data,[data.image])
       }),
       close:()=>hairWorker.terminate()
     })
     if(layer.draw(g,camera,p,true,true)?.glasses)throw Error('False glasses detection')
     const segmentation=await ready
     if(!segmentation.alpha?.some(a=>a>150))throw Error('Missing live hair mask')
     g.fillStyle='lime';g.fillRect(0,0,512,512)
     if(!layer.draw(g,camera,p,false,true)?.hair)throw Error('Live hair mask expired')
     const restored=g.getImageData(0,0,512,512).data
     if(!restored.some((v,i)=>i%4===0&&v>12))throw Error('Hair not restored')
     const span=Math.abs(p[263].x-p[33].x)*512
     liveCtx.strokeStyle='black';liveCtx.lineWidth=span*.018
     for(const side of [-1,1]){
       liveCtx.beginPath()
       liveCtx.ellipse(bx+side*span*.31,by,span*.26,span*.21,0,0,2*Math.PI)
       liveCtx.stroke()
     }
     const bridge=[false,true].map(enabled=>{
       liveCtx.fillStyle='black'
       liveCtx.fillRect(bx-12,by-3,24,6)
       g.drawImage(camera,0,0)
       mesh.draw(g,face,p,1,0,camera)
       layer.draw(g,camera,p,enabled,false)
       return g.getImageData(bx,by,1,1).data[0]
     })
     layer.close()
     liveCtx.putImageData(base,0,0)
     g.putImageData(base,0,0)
     const cx=Math.round(p[280].x*512),cy=Math.round(p[280].y*512)
     g.fillStyle='rgba(0,0,0,.9)';g.fillRect(cx-12,cy-32,24,64)
     const striped={...face,image:await createImageBitmap(c),shape:0,tone:{...face.tone}}
     const stripeError=match=>{
       striped.tone.match=match
       g.putImageData(base,0,0)
       mesh.draw(g,striped,p,1,0,camera)
       const result=g.getImageData(0,0,512,512).data
       let sum=0
       for(let y=cy-10;y<cy+10;y++)for(let x=cx-6;x<cx+6;x++){
         const i=(y*512+x)*4
         sum+=Math.abs(result[i]-ref[i])
       }
       return sum/240
     }
     const stripe=[stripeError(0),stripeError(1)]
     striped.image.close()
     // A normal cheek contour must remain visible with automatic matching on.
     g.putImageData(base,0,0)
     g.fillStyle='rgba(0,0,0,.4)';g.fillRect(cx-12,cy-32,24,64)
     const contourFace={...striped,image:await createImageBitmap(c),skin:null}
     const contourError=match=>{
       contourFace.tone.match=match
       g.putImageData(base,0,0)
       mesh.draw(g,contourFace,p,1,0,camera)
       const region=g.getImageData(cx-6,cy-10,12,20).data
       let sum=0
       for(let i=0;i<240;i++){
         const j=(cy-10+Math.floor(i/12))*512+cx-6+i%12
         sum+=ref[j*4]-region[4*i]
       }
       return sum/240
     }
     const contour=[contourError(0),contourError(1)]
     contourFace.image.close()
     // A fresh generated image must not reset exposure history. Simulate a
     // sudden white balance jump, then change portraits to force a reset.
     const flat=document.createElement('canvas')
     flat.width=flat.height=128
     const paint=flat.getContext('2d')
     paint.fillStyle='#888';paint.fillRect(0,0,128,128)
     const neuralSample=(portrait,value)=>{
       liveCtx.fillStyle=value
       liveCtx.fillRect(0,0,512,512)
       const generated={portrait,image:flat,points:p,shape:0,transform:[.25,0,0,.25,0,0],tone:{...face.tone,match:1}}
       g.drawImage(camera,0,0)
       mesh.draw(g,generated,p,1,0,camera)
       return g.getImageData(cx,cy,1,1).data[0]
     }
     const exposure=[neuralSample(face,'#888'),neuralSample(face,'#ccc'),neuralSample({},'#ccc')]
     mesh.close();dummy.image.close();cutout.close()
     let jaw=0,background=0,disabled=0,eye=0
     for(let y=0;y<512;y++)for(let x=0;x<512;x++){
       const i=4*(y*512+x)
       const d=Math.abs(off[i]-on[i])
       if(y>320&&d>8)jaw++
       if((x<20||x>492)&&d>1)background++
       if(x>222&&x<288&&y>231&&y<251&&d>1)eye++
       if(Math.abs(off[i]-ref[i])>1)disabled++
     }
     document.body.prepend(sheet,demo)
     demo.id='reshape'
     demo.style.cssText='position:static;width:1024px;height:512px'
     sheet.id='profiles'
     sheet.style.cssText='position:static;width:1280px;height:256px'
     // Use measured landmarks and independently close one eye and open the jaw.
     const mask=()=>Array.from(expressionMask(p,512,512))
     p[13].y=p[14].y;p[13].x=p[14].x
     const rest=mask()
     const neuralRest=Array.from(expressionMask(p,512,512,true))
     p[159]={...p[145]}
     const blink=mask()
     p[14].y+=.1
     const talk=mask()
     const moving=expressionMask(p,512,512,true)
     const natural=neuralRest[0]>rest[0]&&moving[0]<neuralRest[0]&&[159,145,13,14].every(i=>moving[i]===0)
     return {exposure,natural,bridge,stripe,contour,profileShifts,chinShifts,features,jaw,background,disabled,eye,turns,hair,cheeks,blink:blink.filter((v,i)=>v<rest[i]).length,
       mouth:talk.filter((v,i)=>v<blink[i]).length,
       live:[33,133,362,263,13,14].every(i=>talk[i]===0),
       nose:talk[1]}
   })
   console.log(stats)
   await page.locator('#profiles').screenshot({path:__dirname+'/profiles.png'})
   await page.locator('#reshape').screenshot({path:__dirname+'/reshape.png'})
   assert(stats.jaw>1500&&stats.background===0&&stats.disabled===0&&stats.eye===0)
   assert(stats.features.every(count=>count>50))
   assert(stats.stripe[0]>50&&stats.stripe[1]<stats.stripe[0]*.25)
   assert(stats.bridge[0]>50&&stats.bridge[1]<stats.bridge[0]*.2)
   assert(stats.natural)
   assert(stats.exposure[1]>stats.exposure[0]&&stats.exposure[1]<stats.exposure[2]-15)
   assert(stats.contour[0]>30&&stats.contour[1]>stats.contour[0]*.5)
   assert(stats.profileShifts.every((n,i)=>i<2?n< -2:n>2))
   assert(stats.chinShifts.every((n,i)=>i<2?n< -1:n>1))
   assert(stats.turns.every(t=>t.coverage>100))
   for(const i of [0,4])assert(stats.turns[i].triangles<stats.turns[2].triangles)
   assert(stats.hair.filter(a=>a<50).length>=5)
   assert(stats.cheeks.every(a=>a>220))
   assert(stats.live&&stats.blink>5&&stats.mouth>10&&stats.nose===1)
   return
 }
 const paste=image=>page.evaluate(async image=>{
   const data=new DataTransfer()
   if(image){
     await pic.decode()
     const canvas=document.createElement('canvas')
     canvas.width=canvas.height=512
     canvas.getContext('2d').drawImage(pic,0,0,512,512)
     const blob=await new Promise(resolve=>canvas.toBlob(resolve))
     data.items.add(new File([blob],'clipboard.png',{type:'image/png'}))
   }else data.setData('text/plain','ordinary text')
   return document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
 },image)
 assert.equal(await paste(false),true)
 assert.equal(await paste(true),false)
 await page.waitForSelector('#error:visible')
 assert.match(await text('error'),/permission/)
 assert.equal(await page.locator('#gallery button').count(),0)
 await page.check('#consent')
 await paste(true)
 await page.waitForSelector('#gallery button[aria-pressed=true]')
 assert.equal(await text('toggle'),'Disable swap')
 if(process.argv.includes('--neural')){
   await page.selectOption('#mode','neural')
   await page.check('#glasses')
   const output=await page.context().newPage()
   await output.goto(url+await page.getAttribute('a[href="/obs"]','href'))
   let encodes=0,swaps=0
   page.on('response',r=>{
     if(r.ok()&&r.url().endsWith('/neural/encode'))encodes++
     if(r.ok()&&r.url().endsWith('/neural/swap'))swaps++
   })
   await click('start')
   await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='NEURAL'||document.querySelector('#error').offsetHeight,null,{timeout:90000})
   assert.equal(await text('tracking'),'NEURAL',await text('error'))
   await page.waitForTimeout(2400)
   console.log({encodes,swaps,fps:await text('rate')})
   assert.equal(encodes,1)
   assert(swaps>1)
   await output.waitForFunction(()=>document.querySelector('canvas').width===1280)
   await output.close()
   assert.deepEqual(network,[])
   await page.locator('#result canvas').screenshot({path:__dirname+'/neural.png'})
   await page.selectOption('#mode','mesh')
   await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='TRACKING')
   await click('stop')
   return
 }
 if(process.argv.includes('--tone')){
   await page.evaluate(()=>window.still=true)
   const dark=await page.evaluate(()=>{
     const c=document.createElement('canvas');c.width=c.height=710
     const g=c.getContext('2d');g.filter='brightness(65%)';g.drawImage(pic,0,0,710,710)
     return c.toDataURL().split(',')[1]
   })
   await page.setInputFiles('#file',{name:'shadow.png',mimeType:'image/png',buffer:Buffer.from(dark,'base64')})
   await page.waitForSelector('#gallery button:nth-child(2)[aria-pressed=true]')
   const adjust=async(id,value)=>{
     await page.locator('#'+id).evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))},value)
     await page.waitForTimeout(500)
   }
   const measure=()=>page.evaluate(()=>{
     const c=document.createElement('canvas');c.width=1280;c.height=720
     const g=c.getContext('2d');g.drawImage(document.querySelector('video'),0,0)
     const area=[490,220,300,300]
     const ref=g.getImageData(...area).data
     const out=document.querySelector('canvas').getContext('2d').getImageData(...area).data
     let diff=0
     for(let i=0;i<out.length;i++)diff+=Math.abs(out[i]-ref[i])
     return diff/(300*300*3)
   })
   assert.equal(await page.inputValue('#match'),'100')
   await click('start')
   await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='TRACKING')
   const corrected=await measure()
   await page.evaluate(()=>window.sideLight=true)
   await page.waitForTimeout(1800)
   const relit=await measure()
   await adjust('match',0)
   const unlit=await measure()
   console.log('Uneven light RGB difference manual / auto',unlit,relit)
   assert(relit<unlit*.85)
   await page.evaluate(()=>window.sideLight=false)
   await page.waitForTimeout(600)
   const original=await measure()
   console.log('Mean absolute RGB difference before / after',original,corrected)
   assert(corrected<original*.75)
   await adjust('match',100)
   await adjust('warmth',100)
   assert(await measure()>corrected)
   await adjust('shape',20)
   await page.click('#gallery button:first-child')
   assert.equal(await page.inputValue('#shape'),'100')
   assert.equal(await page.inputValue('#warmth'),'0')
   await page.click('#gallery button:nth-child(2)')
   assert.equal(await page.inputValue('#shape'),'20')
   assert.equal(await page.inputValue('#warmth'),'100')
   await click('resetTone')
   assert.equal(await page.inputValue('#warmth'),'0')
   await page.waitForTimeout(500)
   await page.screenshot({path:__dirname+'/tone.png',fullPage:true})
   await click('stop')
   console.log('Color test passed')
   return
 }
 if(hosted){
   const opened=page.waitForEvent('popup')
   await page.click('a[href="/obs.html"]')
   const output=await opened
   await page.bringToFront()
   await click('start')
   await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='TRACKING')
   await output.waitForFunction(()=>document.querySelector('canvas').width===1280)
   await click('stop')
   await output.waitForFunction(()=>document.querySelector('canvas').width===1,null,{polling:200})
   assert.deepEqual(network,[])
   console.log('Static build, paste, tracking, local output and cleanup passed')
   return
 }
 await click('clear')
 if(process.argv.includes('--paste-only')){console.log('Paste tests passed');return}
 await upload(photo);await page.waitForSelector('#error:visible')
 await page.check('#consent');await upload(Buffer.from('corrupt'))
 await page.waitForFunction(()=>document.querySelector('#error').textContent.includes('rejected'))
 await upload(photo);await page.waitForSelector('#gallery button')
 const red=await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=pic.width;c.height=pic.height
   const g=c.getContext('2d');g.filter='hue-rotate(115deg)';g.drawImage(pic,0,0)
   return c.toDataURL('image/webp').split(',')[1]
 })
 const addSecond=async()=>{
   await page.setInputFiles('#file',{name:'hue.webp',mimeType:'image/webp',buffer:Buffer.from(red,'base64')})
   await page.waitForSelector('#gallery button:nth-child(2)')
 }
 if(process.argv.includes('--fade')){
   page.setDefaultTimeout(30000)
   await page.selectOption('#size',process.argv.includes('--480')?'480':'720')
   await page.evaluate(()=>{window.still=true})
   await click('start')
   await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='TRACKING')
   const sample=()=>page.evaluate(()=>{
     const canvas=document.querySelector('canvas')
     const pixels=canvas.getContext('2d').getImageData(canvas.width/2-120,canvas.height/2-100,240,200).data
     let total=0
     for(let i=0;i<pixels.length;i+=4)total+=pixels[i+1]-pixels[i]
     return total/48000
   })
   const first=await sample()
   await click('record')
   await addSecond()
   await page.locator('#match').evaluate(el=>{el.value=0;el.dispatchEvent(new Event('input'))})
   await page.waitForTimeout(950)
   const middle=await sample()
   await page.waitForTimeout(1900)
   const last=await sample()
   console.log('Fade samples',first,middle,last)
   assert(first+5<middle&&middle+5<last)
   assert.match(await text('record'),/End recording/)
   const download=page.waitForEvent('download')
   await click('record')
   assert(fs.statSync(await (await download).path()).size>1000)
   await page.click('#gallery button:first-child')
   await page.waitForTimeout(3100)
   assert(Math.abs(await sample()-first)<6)
   await click('stop')
   return
 }
 await addSecond()
 const obs=await page.context().newPage();await obs.goto(url+'/obs')
 await page.locator('#match').evaluate(el=>{el.value=0;el.dispatchEvent(new Event('input'))})
 await page.bringToFront()
 console.log(await page.evaluate(()=>{const g=document.createElement('canvas').getContext('webgl2');return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}))
 for(const mode of ['GPU','CPU']){
   await page.selectOption('#processor',mode)
   await click('start')
   await page.waitForFunction(()=>document.getElementById('tracking').textContent==='TRACKING')
   await obs.waitForFunction(()=>document.querySelector('canvas').width===1280)
   await page.waitForTimeout(2200)
   console.log(mode,await text('engine'),await text('rate'),await text('delay'),await text('gpu'),await text('ram'))
   const green=()=>page.evaluate(()=>{
     const a=document.querySelector('canvas').getContext('2d').getImageData(0,0,1280,720).data
     let count=0
     for(let i=0;i<a.length;i+=16)if(a[i+1]-a[i]>35)count++
     return count
   })
   const after=await green()
   await page.click('#gallery button:first-child');await page.waitForTimeout(3100)
   const before=await green()
   console.log('green samples',after,before)
   assert(after>before+100)
   await page.click('#gallery button:nth-child(2)')
   if(mode==='GPU'){
     await page.waitForTimeout(500)
     await page.screenshot({path:__dirname+'/dashboard.png'})
     await click('record');await page.waitForTimeout(2500)
     console.log('recording',await text('record'),await text('error'))
     for(const action of ['record','shot']){
       const download=page.waitForEvent('download');await click(action)
       const d=await download
       console.log(d.suggestedFilename(),fs.statSync(await d.path()).size)
     }
   }
   await click('toggle');await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='SWAP OFF')
   await click('toggle');await click('stop')
   assert(await page.evaluate(()=>!testStream.active))
   // Clearing resets the canvas to one pixel wide. Inspect an in-bounds pixel.
   await obs.waitForFunction(()=>{
     const canvas=document.querySelector('canvas')
     return canvas.width===1&&canvas.getContext('2d').getImageData(0,0,1,1).data[3]===0
   },null,{polling:200})
 }
 const png=await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=c.height=512
   c.getContext('2d').drawImage(pic,0,0,512,512)
   return c.toDataURL().split(',')[1]
 })
 await page.setInputFiles('#file',{name:'sample.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
 await page.waitForSelector('#gallery button:nth-child(3)')
 await page.evaluate(()=>{
   const orig=Worker.prototype.postMessage
   Worker.prototype.postMessage=function(data,...args){
     if(data.device==='GPU')return queueMicrotask(()=>this.onmessage({data:{error:'GPU unavailable'}}))
     return orig.call(this,data,...args)
   }
 })
 for(const h of [480,1080]){
   await page.selectOption('#size',String(h));await page.selectOption('#processor','AUTO')
   await click('start')
   await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='TRACKING')
   assert.match(await text('engine'),/GPU unavailable/)
   await obs.waitForFunction(h=>document.querySelector('canvas').height===h,h)
   console.log(h,'fallback and output OK')
   await page.evaluate(()=>testStream.getVideoTracks()[0].dispatchEvent(new Event('ended')))
   await page.waitForFunction(()=>document.querySelector('#error').textContent.includes('disconnected'))
   assert(await page.evaluate(()=>!testStream.active))
 }
 await click('clear');assert.equal(await page.locator('#gallery button').count(),0)
 assert.deepEqual(network,[])
 console.log('PASS')
 }catch(e){
 console.log('UI',await text('error'),await text('engine'),await text('tracking'))
 await page.screenshot({path:__dirname+'/error.png'});throw e
 }
}
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--enable-gpu','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
 try{await check(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
