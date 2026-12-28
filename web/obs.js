const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d')
let seq=-1, expiry
function clear(){if(canvas.width!==1)canvas.width=1}
async function watch(){
  while(true){
    try{
      const r=await fetch('/frame?'+seq,{headers:{'X-Studio':'obs'}})
      if(!r.ok)throw Error()
      seq=r.headers.get('X-Sequence')
      const blob=await r.blob()
      if(!blob.size){clear();continue}
      const image=await createImageBitmap(blob)
      if(canvas.width!==image.width||canvas.height!==image.height){
        canvas.width=image.width;canvas.height=image.height
      }
      ctx.drawImage(image,0,0); image.close()
      clearTimeout(expiry); expiry=setTimeout(clear,1800)
    }catch{clear();await new Promise(resolve=>setTimeout(resolve,1000))}
  }
}
if(location.pathname==='/obs')watch()
else{
  let busy=false, epoch=0
  window.onmessage=async event=>{
    if(event.origin!==location.origin||!opener||event.source!==opener)return
    const blob=event.data?.frame
    if(!blob){epoch++;clear();return}
    if(busy||!(blob instanceof Blob))return
    busy=true
    const id=epoch
    try{
      const image=await createImageBitmap(blob)
      if(id===epoch){
        if(canvas.width!==image.width||canvas.height!==image.height){
          canvas.width=image.width;canvas.height=image.height
        }
        ctx.drawImage(image,0,0)
        clearTimeout(expiry);expiry=setTimeout(clear,1800)
      }
      image.close()
    }finally{busy=false}
  }
}
