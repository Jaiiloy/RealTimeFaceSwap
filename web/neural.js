// Least-squares similarity fit to the ArcFace five-point template.
const template=[[38.2946,51.6963],[73.5318,51.5014],[56.0252,71.7366],[41.5493,92.3655],[70.7299,92.2041]]
const anchors=[[33,133],[362,263],[1],[61],[291]]
const vectors=new WeakMap()
function crop(image,points,size){
  const {width:w,height:h}=image
  const mean=(list,fn)=>list.reduce((sum,v)=>sum+fn(v),0)/list.length
  const src=anchors.map(group=>[mean(group,i=>points[i].x*w),mean(group,i=>points[i].y*h)])
  const center=list=>[0,1].map(i=>mean(list,p=>p[i]))
  const [x,y]=center(src),[u,v]=center(template)
  let dot=0,cross=0,norm=0
  src.forEach(([sx,sy],i)=>{
    const dx=sx-x,dy=sy-y,du=template[i][0]-u,dv=template[i][1]-v
    dot+=dx*du+dy*dv
    cross+=dx*dv-dy*du
    norm+=dx*dx+dy*dy
  })
  const a=dot/norm,b=cross/norm,e=u+(size-112)/2-a*x+b*y,f=v-b*x-a*y
  const canvas=new OffscreenCanvas(size,size)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.setTransform(a,b,-b,a,e,f)
  ctx.drawImage(image,0,0)
  const pixels=ctx.getImageData(0,0,size,size)
  const uv=points.map(p=>({x:(a*p.x*w-b*p.y*h+e)/size,y:(b*p.x*w+a*p.y*h+f)/size,z:p.z}))
  return {pixels,uv,transform:[a,b,-b,a,e,f]}
}

async function request(path,body,length){
  const response=await fetch('/neural/'+path,{method:'POST',headers:{'X-Studio':'publish'},
    body,redirect:'error',signal:AbortSignal.timeout(60000)})
  if(!response.ok)throw Error('Neural swap unavailable. Run setup-neural.bat and restart Facet.')
  const data=await response.arrayBuffer()
  if(data.byteLength!==length)throw Error('Unexpected neural output. Restart Facet.')
  return data
}

export async function generate(state,face,frame,live,duration){
  let vector=vectors.get(face)
  if(!vector){
    const source=crop(face.image,face.points,112)
    vector=new Float32Array(await request('encode',source.pixels.data,2048))
    vectors.set(face,vector)
  }
  const now=performance.now()
  if(state.target!==vector){
    state.from=state.current
    state.target=vector
    state.start=now
  }
  const t=duration&&state.from?Math.min(1,(now-state.start)/duration):1
  const mix=t*t*(3-2*t)
  state.current=t===1?vector:vector.map((x,i)=>state.from[i]*(1-mix)+x*mix)
  if(t===1)state.from=null
  const {pixels,uv,transform}=crop(frame,live,128)
  const body=new Uint8Array(128*128*4+2048)
  body.set(pixels.data)
  body.set(new Uint8Array(state.current.buffer),pixels.data.length)
  const data=new Uint8ClampedArray(await request('swap',body,pixels.data.length))
  // Fade the crop boundary before texture sampling on extreme head turns.
  for(let i=0;i<128*128;i++){
    const x=i%128,y=i>>7
    data[4*i+3]=Math.min(x,y,127-x,127-y)*32
  }
  const image=new OffscreenCanvas(128,128)
  image.getContext('2d').putImageData(new ImageData(data,128,128),0,0)
  return {image,points:uv,transform,portrait:face,tone:face.tone,shape:face.shape}
}
