// Classic worker so MediaPipe's WASM loader can use importScripts.
let model, files, last=0

async function removeHair(image){
  const {ImageSegmenter}=await import('/vendor/vision_bundle.mjs')
  const segmenter=await ImageSegmenter.createFromOptions(files,{
    baseOptions:{modelAssetPath:'/vendor/hair.task',delegate:'CPU'},
    runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false
  })
  try{
    const result=segmenter.segment(image)
    try{
      const hair=result.confidenceMasks.at(-1)
      const {width,height}=hair
      const scores=hair.getAsFloat32Array()
      const mask=new OffscreenCanvas(width,height)
      const m=mask.getContext('2d')
      const pixels=m.createImageData(width,height)
      // Expand confident edges slightly, then feather uncertain strands.
      const step=Math.max(1,Math.round(Math.min(width,height)/512))
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const i=y*width+x
        const p=Math.max(scores[i],.85*Math.max(
          scores[x>=step?i-step:i],scores[x+step<width?i+step:i],
          scores[y>=step?i-step*width:i],scores[y+step<height?i+step*width:i]))
        const t=Math.min(1,Math.max(0,(p-.12)/.46))
        pixels.data[i*4+3]=Math.round(255*(1-t*t*(3-2*t)))
      }
      m.putImageData(pixels,0,0)
      const canvas=new OffscreenCanvas(image.width,image.height)
      const ctx=canvas.getContext('2d')
      ctx.drawImage(image,0,0)
      ctx.globalCompositeOperation='destination-in'
      ctx.drawImage(mask,0,0,image.width,image.height)
      return canvas.transferToImageBitmap()
    }finally{result.close()}
  }finally{segmenter.close()}
}
onmessage=async ({data:{device,photo,image,hair}})=>{
  try{
    if(hair){
      if(!model){
        const {FilesetResolver,ImageSegmenter}=await import('/vendor/vision_bundle.mjs')
        model=await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks('/vendor'),{
          baseOptions:{modelAssetPath:'/vendor/hair.task',delegate:'CPU'},
          runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false
        })
      }
      const result=model.segment(image)
      try{
        const mask=result.confidenceMasks.at(-1)
        const scores=mask.getAsFloat32Array()
        const alpha=new Uint8ClampedArray(scores.length)
        for(let i=0;i<scores.length;i++)alpha[i]=(scores[i]-.16)*470
        postMessage({alpha,width:mask.width,height:mask.height},[alpha.buffer])
      }finally{result.close()}
    }else if(device){
      const {FaceLandmarker,FilesetResolver}=await import('/vendor/vision_bundle.mjs')
      files=await FilesetResolver.forVisionTasks('/vendor')
      const options={baseOptions:{modelAssetPath:'/vendor/face.task',delegate:device},
        runningMode:photo?'IMAGE':'VIDEO',numFaces:photo?2:1}
      model=await FaceLandmarker.createFromOptions(files,options)
      postMessage({ready:true})
    }else{
      last=Math.max(last+1,performance.now())
      const faces=(photo?model.detect(image):model.detectForVideo(image,last)).faceLandmarks
      if(photo&&faces.length===1){
        model.close()
        const cutout=await removeHair(image)
        postMessage({faces,cutout},[cutout])
      }else postMessage({faces})
    }
  }catch(e){postMessage({error:e.message||'Inference failed'})}
  finally{image?.close()}
}
