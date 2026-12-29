// Normalize head roll and scale so a cached hair mask follows the current
// frame. Only mask confidence is reused, never pixels from an older frame.
const size=256
const clamp=x=>Math.max(0,Math.min(1,x))

// Find a continuous light or dark ridge below each eye. Sample away from
// lashes and eyebrows, allowing for curved bottoms and transparent rims.
export function hasFrames(gray){
  function rim(sign){
    let best=0
    for(let y=144;y<=169;y++){
      let count=0
      for(let x=21;x<=57;x+=2){
        const i=(y-Math.round((x-39)**2/58))*size+128+sign*x
        let strength=0
        for(let j=i-size;j<=i+size;j+=size){
          const above=gray[j]-gray[j-4*size],below=gray[j]-gray[j+4*size]
          if(above*below>0)strength=Math.max(strength,Math.min(Math.abs(above),Math.abs(below)))
        }
        if(strength>=8)count++
      }
      if(count>best)best=count
    }
    return best
  }
  const left=rim(-1),right=rim(1)
  if(Math.min(left,right)>=8&&left+right>=22)return true
  // Clear frames can disappear against one cheek. Require a bright,
  // narrow temple on that side plus a lower rim on the opposite side.
  function temple(sign){
    for(let y=92;y<122;y++)for(const slope of [-.4,-.2,0,.2,.4]){
      let count=0
      for(let x=68;x<99;x++){
        const i=(y+Math.round((x-68)*slope))*size+128+sign*x
        for(let j=i-size;j<=i+size;j+=size){
          if(gray[j]-Math.max(gray[j-4*size],gray[j+4*size])>12){count++;break}
        }
      }
      if(count>=13)return true
    }
    return false
  }
  return (left>=7&&temple(1))||(right>=7&&temple(-1))
}

export function foreground(worker){
  const crop=new OffscreenCanvas(size,size)
  const read=crop.getContext('2d',{willReadFrequently:true})
  const matte=new OffscreenCanvas(size,size)
  const mask=matte.getContext('2d')
  const pixels=mask.createImageData(size,size)
  const gray=new Uint8Array(size*size)
  const layer=new OffscreenCanvas(1,1),paint=layer.getContext('2d')
  let hair,busy=false,last=-Infinity,seen=-Infinity,closed=false,failed=false
  async function segment(now){
    busy=true
    try{
      const image=await createImageBitmap(crop)
      if(closed){image.close();return}
      const result=await worker.run({hair:true,image})
      if(!closed)hair={...result,time:now}
    }catch{failed=true}
    finally{busy=false;last=performance.now()}
  }
  return {
    close(){closed=true;worker.close();hair=null},
    draw(ctx,frame,p,auto,hairOn){
      const w=frame.width,h=frame.height,l=p[33],r=p[263]
      const dx=(r.x-l.x)*w,dy=(r.y-l.y)*h,span=Math.hypot(dx,dy)
      if(span<16)return
      const x=(l.x+r.x)*w/2,y=(l.y+r.y)*h/2
      const now=performance.now(),k=128/(span*span)
      read.resetTransform()
      read.clearRect(0,0,size,size)
      read.translate(128,128)
      read.transform(dx*k,-dy*k,dy*k,dx*k,0,0)
      read.drawImage(frame,-x,-y)
      // Leave CPU time for tracking and OBS even when segmentation is slow.
      if(hairOn&&!failed&&!busy&&now-last>260)segment(now)
      if(auto){
        const rgba=read.getImageData(0,0,size,size).data
        for(let i=0;i<gray.length;i++)gray[i]=(rgba[i*4]+2*rgba[i*4+1]+rgba[i*4+2])/4
        if(hasFrames(gray))seen=now
      }else seen=-Infinity
      const glasses=now-seen<280
      const useHair=hairOn&&hair&&now-hair.time<800
      if(!glasses&&!useHair)return
      const data=pixels.data
      data.fill(0)
      if(useHair){
        for(let row=0;row<208;row++){
          const start=Math.floor(row*hair.height/size)*hair.width
          for(let col=0;col<size;col++){
            const confidence=hair.alpha[start+Math.floor(col*hair.width/size)]
            data[4*(row*size+col)+3]=confidence*clamp((208-row)/24)
          }
        }
      }
      if(glasses){
        for(let row=89;row<174;row++)for(let col=5;col<251;col++){
          const i=row*size+col
          const distance=Math.hypot((Math.abs(col-128)-40)*.76,row-128)
          const edge=clamp((distance-10)/10)*clamp((row-89)/10)*clamp((174-row)/9)
          const avg=(gray[i-5]+gray[i+5]+gray[i-1280]+gray[i+1280])/4
          const line=clamp((Math.abs(gray[i]-avg)-2)/12)
          data[i*4+3]=Math.max(data[i*4+3],255*edge*clamp(line*1.5))
        }
      }
      mask.putImageData(pixels,0,0)
      // Apply the matte after head reshaping, directly to full-resolution
      // camera pixels, so the frames remain straight and bangs stay sharp.
      const radius=Math.ceil(span*1.42)
      const left=Math.max(0,Math.floor(x-radius)),top=Math.max(0,Math.floor(y-radius))
      const width=Math.min(w-left,2*radius),height=Math.min(h-top,2*radius)
      if(width<=0||height<=0)return
      if(layer.width<width||layer.height<height){
        layer.width=Math.min(w,Math.ceil(width/128)*128)
        layer.height=Math.min(h,Math.ceil(height/128)*128)
      }
      paint.resetTransform()
      paint.globalCompositeOperation='copy'
      paint.setTransform(dx/128,dy/128,-dy/128,dx/128,x-left,y-top)
      paint.drawImage(matte,-128,-128)
      paint.resetTransform()
      paint.globalCompositeOperation='source-in'
      paint.drawImage(frame,-left,-top)
      ctx.drawImage(layer,0,0,width,height,left,top,width,height)
      return {glasses,hair:!!useHair}
    }
  }
}
