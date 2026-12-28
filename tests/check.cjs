const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const fs=require('fs')
const hosted=process.argv.includes('--static')
const url=hosted?'http://127.0.0.1:8793':'http://127.0.0.1:8765'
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
       c.save();c.translate(640+Math.sin(performance.now()/600)*92,360)
       c.rotate(Math.sin(performance.now()/400)*.12)
       c.drawImage(pic,-355,-355,710,710);c.restore()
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
 await page.setInputFiles('#file',{name:'hue.webp',mimeType:'image/webp',buffer:Buffer.from(red,'base64')});await page.waitForSelector('#gallery button:nth-child(2)')
 const obs=await page.context().newPage();await obs.goto(url+'/obs')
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
   await page.click('#gallery button:first-child');await page.waitForTimeout(600)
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
   await obs.waitForFunction(()=>document.querySelector('canvas').getContext('2d').getImageData(15,15,1,1).data[3]===0,null,{polling:200})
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
