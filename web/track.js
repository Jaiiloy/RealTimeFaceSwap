// Classic worker so MediaPipe's WASM loader can use importScripts.
let model, last=0
onmessage=async ({data:{device,photo,image}})=>{
  try{
    if(device){
      const {FaceLandmarker,FilesetResolver}=await import('/vendor/vision_bundle.mjs')
      const files=await FilesetResolver.forVisionTasks('/vendor')
      const options={baseOptions:{modelAssetPath:'/vendor/face.task',delegate:device},
        runningMode:photo?'IMAGE':'VIDEO',numFaces:photo?2:1}
      model=await FaceLandmarker.createFromOptions(files,options)
      postMessage({ready:true})
    }else{
      last=Math.max(last+1,performance.now())
      const faces=(photo?model.detect(image):model.detectForVideo(image,last)).faceLandmarks
      postMessage({faces})
    }
  }catch(e){postMessage({error:e.message||'Inference failed'})}
  finally{image?.close()}
}
