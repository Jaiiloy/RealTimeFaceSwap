// Windows integration test. Sends only a generated color pattern to OBS Virtual Camera.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const url='http://127.0.0.1:'+(process.env.FACET_TEST_PORT||8765)
async function check(browser){
  const context=await browser.newContext()
  const studio=await context.newPage()
  studio.on('pageerror',e=>console.log(e.message))
  await studio.addInitScript(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=1280;canvas.height=720
    const ctx=canvas.getContext('2d')
    navigator.mediaDevices.getUserMedia=async()=>{
      const feed=canvas.captureStream(30)
      const timer=setInterval(()=>{
        if(!feed.active)return clearInterval(timer)
        ctx.fillStyle='#00d850';ctx.fillRect(0,0,1280,720)
      },33)
      return feed
    }
  })
  await studio.goto(url)
  await studio.selectOption('#processor','CPU')
  await studio.click('#start')
  await studio.click('#virtual',{timeout:20000})
  await studio.waitForFunction(()=>!document.getElementById('virtual').disabled)
  assert.equal(await studio.getAttribute('#virtual','aria-pressed'),'true',await studio.innerText('#error'))
  const reader=await context.newPage()
  await context.grantPermissions(['camera'],{origin:url})
  await reader.goto(url+'/obs')
  const result=await reader.evaluate(async()=>{
    const device=(await navigator.mediaDevices.enumerateDevices()).find(d=>d.kind==='videoinput'&&/OBS Virtual Camera/i.test(d.label))
    if(!device)throw Error('OBS Virtual Camera not listed')
    const feed=await navigator.mediaDevices.getUserMedia({video:{deviceId:{exact:device.deviceId}},audio:false})
    try{
      const v=document.createElement('video')
      v.srcObject=feed;v.muted=true;await v.play()
      const g=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
      let rgb
      for(let i=0;i<50;i++){
        await new Promise(resolve=>setTimeout(resolve,100))
        g.drawImage(v,0,0,10,10)
        rgb=Array.from(g.getImageData(5,5,1,1).data)
        if(rgb[1]>170&&rgb[0]<45&&rgb[2]<120)break
      }
      return {name:device.label,width:v.videoWidth,height:v.videoHeight,rgb}
    }finally{feed.getTracks().forEach(t=>t.stop())}
  })
  console.log(result)
  await studio.bringToFront()
  await studio.click('#virtual')
  await studio.waitForFunction(()=>!document.getElementById('virtual').disabled)
  assert.equal(await studio.getAttribute('#virtual','aria-pressed'),'false')
  await studio.click('#stop')
  assert(result.rgb[1]>170&&result.rgb[0]<45&&result.rgb[2]<120)
}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',args:['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  try{await check(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
