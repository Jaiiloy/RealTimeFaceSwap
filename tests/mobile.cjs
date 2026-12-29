// Chrome touch emulation. No physical camera access or system clipboard needed.
const {chromium}=require('playwright-core')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const capture=process.argv.includes('--docs')
const target=__dirname+'/../docs/images/'
const scene=__dirname+(capture?'/source.jpg':'/synthetic.jpg')
const portrait=__dirname+'/synthetic.jpg'

async function test(browser,mobile){
  const context=await browser.newContext({
    viewport:mobile?{width:390,height:844}:{width:1440,height:980},
    isMobile:mobile,hasTouch:mobile
  })
  const page=await context.newPage(),errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  page.setDefaultTimeout(22000)
  await page.addInitScript(src=>{
    window.requests=[]
    navigator.mediaDevices.getUserMedia=async({video})=>{
      requests.push(video)
      const img=new Image();img.src=src;await img.decode()
      const canvas=document.createElement('canvas'),g=canvas.getContext('2d')
      const tall=innerWidth<761
      canvas.width=tall?720:1280;canvas.height=tall?900:720
      const stream=canvas.captureStream(24)
      const draw=()=>{
        if(!stream.active)return
        const {width:w,height:h}=canvas
        g.fillStyle='#101621';g.fillRect(0,0,w,h)
        g.drawImage(img,(w-h)/2,0,h,h)
        requestAnimationFrame(draw)
      }
      draw();return stream
    }
  },'data:image/jpeg;base64,'+fs.readFileSync(scene).toString('base64'))
  await page.goto('http://127.0.0.1:'+(mobile?8793:8765))
  const click=selector=>mobile?page.tap(selector):page.click(selector)
  const panel=name=>click('button[data-panel="'+name+'"]')
  try{
    await click('#consent')
    const picker=page.waitForEvent('filechooser')
    await click('#drop')
    await (await picker).setFiles(portrait)
    await page.waitForSelector('#gallery [aria-pressed=true]')
    await click('#start')
    await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='TRACKING')
    await page.waitForTimeout(1800)
    const dims=await page.evaluate(()=>{const c=document.querySelector('canvas');return [c.width,c.height]})
    assert.deepEqual(dims,mobile?[480,600]:[1280,720])
    if(capture){
      await page.evaluate(()=>scrollTo(0,0))
      await page.screenshot({path:target+(mobile?'phone':'studio')+'.jpg',quality:90,fullPage:true})
      if(!mobile)await page.locator('.views').screenshot({path:target+'comparison.jpg',quality:93})
    }
    const download=page.waitForEvent('download')
    await click('#shot')
    const file=await download
    assert(fs.statSync(await file.path()).size>5000)
    if(mobile){
      if(capture)await file.saveAs(target+'portrait.png')
      await click('[data-preview=input]');assert.equal(await page.getAttribute('.views','data-view'),'input')
      await click('[data-preview=output]')
      await click('#flip')
      await page.waitForFunction(()=>requests.length===2&&document.querySelector('#tracking').textContent==='TRACKING')
      assert.equal(await page.evaluate(()=>requests[1].facingMode.exact),'environment')
      await panel('adjust');await click('#toggle')
      await page.waitForFunction(()=>document.querySelector('#tracking').textContent==='SWAP OFF')
      await click('#toggle')
      await click('#stop')
      for(const [width,height] of [[320,640],[360,800],[390,844],[412,915],[740,360],[768,1024],[1024,768]]){
        await page.setViewportSize({width,height})
        for(const id of ['library','adjust','tone','camera']){
          if(width<=760)await panel(id)
          assert(await page.isVisible('#'+id))
          const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
          assert(overflow<=0,'Overflow at '+width+' '+id+' by '+overflow)
        }
      }
    }else await click('#stop')
    assert.deepEqual(errors,[])
    console.log('Passed',mobile?'mobile':'desktop',dims)
  }catch(e){
    console.error(await page.innerText('#error'))
    await page.screenshot({path:__dirname+'/layout-error.png',fullPage:true})
    throw e
  }finally{await context.close()}
}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  try{if(capture)await test(browser,false);await test(browser,true)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
