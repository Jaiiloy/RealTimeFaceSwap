import {FaceLandmarker as F} from '/vendor/vision_bundle.mjs'
const indices=new Uint16Array(F.FACE_LANDMARKS_TESSELATION.map(e=>e.start))

// A profile can project the far cheek onto the nose. Reject reversed triangles
// and taper coverage near the silhouette using the surrounding surface areas.
export function profileMesh(){
  const visible=new Uint16Array(indices.length)
  const projected=new Float32Array(468),surface=new Float32Array(468)
  const sourceArea=new Float32Array(468),targetArea=new Float32Array(468)
  function ramp(x,lo,hi){
    const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)))
    return t*t*(3-2*t)
  }
  return (src,dst,mask,aspect)=>{
    projected.fill(0);surface.fill(0);sourceArea.fill(0);targetArea.fill(0)
    let count=0,totalSrc=0,totalDst=0
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i],b=indices[i+1],c=indices[i+2]
      const s=src[a],t=src[b],u=src[c]
      const ref=(t.x-s.x)*(u.y-s.y)-(u.x-s.x)*(t.y-s.y)
      const p=dst[a],q=dst[b],r=dst[c]
      // MediaPipe depth uses the same scale as normalized x.
      const x=q.x-p.x,y=(q.y-p.y)*aspect,z=q.z-p.z
      const X=r.x-p.x,Y=(r.y-p.y)*aspect,Z=r.z-p.z
      const nx=y*Z-z*Y,ny=z*X-x*Z,nz=x*Y-y*X
      const area=Math.sqrt(nx*nx+ny*ny+nz*nz)
      const front=ref*nz>0
      if(front){
        visible[count++]=a;visible[count++]=b;visible[count++]=c
      }
      totalSrc+=Math.abs(ref);totalDst+=Math.abs(nz)
      for(let k=i;k<i+3;k++){
        const j=indices[k]
        projected[j]+=front?Math.abs(nz):0
        surface[j]+=area
        sourceArea[j]+=Math.abs(ref)
        targetArea[j]+=Math.abs(nz)
      }
    }
    const scale=totalDst/Math.max(totalSrc,1e-8)
    for(let j=0;j<468;j++){
      const facing=projected[j]/Math.max(surface[j],1e-8)
      const stretch=targetArea[j]/Math.max(sourceArea[j]*scale,1e-8)
      // Naturally steep features (nostrils) need no fade if the photo and
      // camera still agree on the projected size of the surrounding patch.
      const compressed=ramp(projected[j]/Math.max(sourceArea[j]*scale,1e-8),.12,.78)
      mask[j]*=Math.max(compressed,ramp(facing,.06,.46))*(1-ramp(stretch,1.9,4))
    }
    return visible.subarray(0,count)
  }
}
const weights=new Float32Array(468).fill(1)
for(const ring of [F.FACE_LANDMARKS_FACE_OVAL,F.FACE_LANDMARKS_LEFT_EYE,F.FACE_LANDMARKS_RIGHT_EYE])
  for(const {start,end} of ring)weights[start]=weights[end]=0
for(const i of [78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95])weights[i]=0

// Feather along mesh edges so these zones follow head tilt and perspective.
function rings(contour){
  const seen=new Set(contour.flatMap(e=>[e.start,e.end]))
  const expand=()=>{
    const next=new Set()
    for(const {start,end} of F.FACE_LANDMARKS_TESSELATION){
      if(seen.has(start)&&!seen.has(end))next.add(end)
      if(seen.has(end)&&!seen.has(start))next.add(start)
    }
    for(const i of next)seen.add(i)
    return [...next]
  }
  return [[...seen],expand(),expand()]
}
const eyes=[rings(F.FACE_LANDMARKS_RIGHT_EYE),rings(F.FACE_LANDMARKS_LEFT_EYE)]
const lips=rings(F.FACE_LANDMARKS_LIPS)
const expression=new Float32Array(468)
export function expressionMask(p,w,h){
  expression.set(weights)
  const dist=(a,b)=>Math.hypot((p[a].x-p[b].x)*w,(p[a].y-p[b].y)*h)
  const ratio=(a,b,l,r)=>dist(a,b)/Math.max(1,dist(l,r))
  const limit=x=>Math.min(1,Math.max(0,x))
  function fade(zone,levels){
    zone.forEach((ring,j)=>{
      for(const i of ring)expression[i]=Math.min(expression[i],levels[j])
    })
  }
  // Each lid moves independently. Keep the lash line and closed lid from the camera.
  const openings=[ratio(159,145,33,133),ratio(386,374,362,263)]
  openings.forEach((gap,i)=>{
    const blink=limit((.27-gap)/.19)
    fade(eyes[i],[0,.4-.38*blink,.9-.4*blink])
  })
  const speaking=limit(ratio(13,14,61,291)/.23)
  fade(lips,[.25*(1-speaking),.66-.29*speaking,.97-.13*speaking])
  return expression
}

// Spread the transition inward from the oval without softening the eyes or lips.
const oval=new Set(F.FACE_LANDMARKS_FACE_OVAL.flatMap(e=>[e.start,e.end]))
const border=new Float32Array(468)
for(const {start,end} of F.FACE_LANDMARKS_TESSELATION){
  if(oval.has(start))border[end]=1
  if(oval.has(end))border[start]=1
}

// Sample small matching cheek patches, avoiding eyes, mouth and the jawline.
const cheeks=[117,118,101,205,206,50,346,347,330,425,426,280]
function skinSampler(){
  const strip=document.createElement('canvas')
  strip.width=cheeks.length*4;strip.height=4
  const g=strip.getContext('2d',{willReadFrequently:true})
  return (image,p)=>{
    const w=image.width,h=image.height
    const r=Math.max(1,.025*Math.hypot((p[454].x-p[234].x)*w,(p[454].y-p[234].y)*h))
    g.clearRect(0,0,strip.width,4)
    cheeks.forEach((index,i)=>{
      const {x,y}=p[index]
      g.drawImage(image,x*w-r,y*h-r,2*r,2*r,i*4,0,4,4)
    })
    const data=g.getImageData(0,0,strip.width,4).data
    const rgb=[[],[],[]],light=[],chroma=[],sides=[[],[]]
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<250)continue
      const red=data[i]/255,green=data[i+1]/255,blue=data[i+2]/255
      const y=.2126*red+.7152*green+.0722*blue
      if(y<.035||y>.97)continue
      for(let j=0;j<3;j++)rgb[j].push(data[i+j]/255)
      light.push(y)
      chroma.push(Math.hypot(red-y,blue-y))
      sides[Number((i/4)%strip.width>=strip.width/2)].push(y)
    }
    if(sides.some(side=>side.length<48))return null
    const median=values=>values.sort((a,b)=>a-b)[values.length>>1]
    light.sort((a,b)=>a-b)
    return {center:rgb.map(median),color:median(chroma),
      spread:light[Math.floor(light.length*.85)]-light[Math.floor(light.length*.15)],
      slope:median(sides[1])-median(sides[0])}
  }
}

// Measure in the head's coordinate system. Eye corners stay relatively stable
// during blinks. Subtract the lip opening so speech doesn't shorten the chin.
export function proportions(p,w,h){
  const distance=(a,b)=>Math.hypot((p[a].x-p[b].x)*w,(p[a].y-p[b].y)*h,(p[a].z-p[b].z)*w)
  const gap=distance(13,14)
  const scale=Math.max(1,distance(33,263))
  const rise=(a,b)=>Math.hypot((p[a].x-p[b].x)*w,(p[a].y-p[b].y)*h)
  return [distance(103,332),distance(234,454),distance(172,397),distance(150,379),
          rise(10,168),Math.max(1,rise(168,152)-.8*gap)].map(x=>x/scale)
}

// Warp the completed composite, including the actual silhouette. Moving only
// the face triangles would leave the original jaw visible under a smaller one.
function headPass(gl,compile){
  const pass=gl.createProgram()
  compile(gl.VERTEX_SHADER,`#version 300 es
    void main(){
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`,pass)
  compile(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    uniform sampler2D composite;
    uniform vec2 origin,rightAxis;
    uniform vec3 extent;
    uniform vec4 widths;
    uniform vec2 heights;
    out vec4 pixel;
    void main(){
      vec2 size=vec2(textureSize(composite,0));
      vec2 pos=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
      mat2 basis=mat2(rightAxis,vec2(-rightAxis.y,rightAxis.x));
      vec2 local=transpose(basis)*(pos-origin);
      float x=abs(local.x)/extent.x;
      float y=local.y/(local.y<0.?extent.y:extent.z);
      float width=mix(widths.x,widths.y,smoothstep(-.75,.2,y));
      width=mix(width,widths.z,smoothstep(.2,.69,y));
      width=mix(width,widths.w,smoothstep(.69,.95,y));
      // Hold the eye and mouth centers steady and let the jawline move.
      float radius=length(vec2(x,y<0.?y*.72:y*.88));
      float falloff=1.-smoothstep(1.02,1.48,radius);
      float sides=smoothstep(.38,.97,x+max(0.,y-.36)*.73);
      float vertical=y<0.?heights.x*smoothstep(.32,.98,-y):heights.y*smoothstep(.54,1.,y);
      vec2 shift=local*vec2(width*sides,vertical)*falloff;
      pixel=texture(composite,(pos-basis*shift)/size);
    }`,pass)
  gl.linkProgram(pass)
  if(!gl.getProgramParameter(pass,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pass))
  const loc=name=>gl.getUniformLocation(pass,name)
  const uniforms=Object.fromEntries(['origin','rightAxis','extent','widths','heights','composite'].map(k=>[k,loc(k)]))
  const texture=gl.createTexture()
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  gl.activeTexture(gl.TEXTURE0)
  let previous=null,last=0
  const filtered=new Float32Array(6)
  return (ctx,face,p,strength,now)=>{
    if(!strength)return
    const {width:w,height:h}=ctx.canvas
    const dx=(p[263].x-p[33].x)*w,dy=(p[263].y-p[33].y)*h
    const span=Math.hypot(dx,dy)
    if(span<12)return
    const rx=dx/span,ry=dy/span
    const yaw=Math.abs(p[263].z-p[33].z)*w/span
    const confidence=Math.max(0,Math.min(1,(1.3-yaw)/.85))
    if(!confidence)return
    const midX=(p[234].x+p[454].x)*w/2,midY=(p[234].y+p[454].y)*h/2
    // Center vertical deformation at the eye line, even when the head rolls.
    const shift=-(p[168].x*w-midX)*ry+(p[168].y*h-midY)*rx
    const x=midX-ry*shift,y=midY+rx*shift
    const vertical=i=>(p[i].y*h-y)*rx-(p[i].x*w-x)*ry
    const half=((p[454].x-p[234].x)*w*rx+(p[454].y-p[234].y)*h*ry)/2
    const top=-vertical(10),bottom=vertical(152)
    if(Math.min(half,top,bottom)<10)return
    face.proportions??=proportions(face.points,face.image.width,face.image.height)
    const live=proportions(p,w,h)
    const ease=face===previous?1-Math.exp(-(now-last)/320):1
    previous=face;last=now
    const effect=confidence*strength
    for(let i=0;i<6;i++){
      const bound=i>=4?.115:.16
      const target=Math.max(-bound,Math.min(bound,1-live[i]/Math.max(.01,face.proportions[i])))
      filtered[i]+=(target-filtered[i])*ease
    }
    if(!filtered.some(v=>Math.abs(v)*effect>.004))return
    // Only shade a rectangle around the head, leaving distant pixels untouched.
    const rw=Math.ceil(1.5*Math.hypot(half*rx,Math.max(top/.72,bottom/.88)*ry))
    const rh=Math.ceil(1.5*Math.hypot(half*ry,Math.max(top/.72,bottom/.88)*rx))
    const left=Math.max(0,Math.floor(x-rw)),upper=Math.max(0,Math.floor(y-rh))
    const width=Math.min(w,Math.ceil(x+rw))-left,height=Math.min(h,Math.ceil(y+rh))-upper
    if(width<=0||height<=0)return
    gl.activeTexture(gl.TEXTURE1)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,ctx.canvas)
    gl.activeTexture(gl.TEXTURE0)
    gl.useProgram(pass)
    gl.uniform1i(uniforms.composite,1)
    gl.uniform2f(uniforms.origin,x,y)
    gl.uniform2f(uniforms.rightAxis,rx,ry)
    gl.uniform3f(uniforms.extent,half,top,bottom)
    gl.uniform4f(uniforms.widths,...filtered.subarray(0,4).map(v=>v*effect))
    gl.uniform2f(uniforms.heights,filtered[4]*effect,filtered[5]*effect)
    gl.disable(gl.DEPTH_TEST)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(left,h-upper-height,width,height)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.disable(gl.SCISSOR_TEST)
    gl.enable(gl.DEPTH_TEST)
    ctx.drawImage(gl.canvas,left,upper,width,height,left,upper,width,height)
  }
}

export function renderer(){
  const canvas=document.createElement('canvas')
  const gl=canvas.getContext('webgl2',{alpha:true,depth:true,antialias:true,premultipliedAlpha:true})
  if(!gl)throw Error('WebGL 2 is unavailable. Enable graphics acceleration in Edge or Chrome.')
  gl.enable(gl.DEPTH_TEST)
  const profile=profileMesh()
  const program=gl.createProgram()
  function shader(type,code,destination=program){
    const s=gl.createShader(type)
    gl.shaderSource(s,code);gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(destination,s)
  }
  shader(gl.VERTEX_SHADER,`#version 300 es
    in vec3 pos;
    in vec2 uv;
    in float mask,edge;
    uniform float softness;
    out vec2 v;
    out float a;
    void main(){
      gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,pos.z,1.);
      v=uv;a=mask*(1.-.65*edge*softness);
    }`)
  shader(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    in vec2 v;
    in float a;
    uniform sampler2D face;
    uniform float detail;
    uniform vec3 correction,manual,center,adaptive;
    uniform vec4 cheekAxis;
    uniform float saturation,contrast;
    out vec4 color;
    void main(){
      vec4 photo=texture(face,v);
      vec3 c=photo.rgb/max(photo.a,.001);
      if(detail>0.){
        vec2 d=1.5/vec2(textureSize(face,0));
        vec2 x=vec2(d.x,0.), y=vec2(0.,d.y);
        vec4 taps=texture(face,v+x)+texture(face,v-x)+texture(face,v+y)+texture(face,v-y);
        vec3 avg=taps.rgb/max(taps.a,.001);
        c+=detail*(c-avg);
      }
      float luma=dot(clamp(c,0.,1.),vec3(.2126,.7152,.0722));
      // Adjust local contrast and chroma around the measured skin tone.
      vec3 diff=c-center;
      float dy=dot(diff,vec3(.2126,.7152,.0722));
      float side=clamp(dot(v-cheekAxis.xy,cheekAxis.zw),-1.,1.);
      vec3 adjust=correction+dy*adaptive.x+(diff-dy)*adaptive.y+side*adaptive.z;
      c+=(adjust+manual)*smoothstep(0.,.18,luma)*(1.-smoothstep(.82,1.,luma));
      c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,saturation);
      c=(c-.5)*contrast+.5;
      float alpha=smoothstep(0.,1.,a)*photo.a;
      color=vec4(clamp(c,0.,1.)*alpha,alpha);
    }`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  function buffer(name,n){
    const id=gl.createBuffer(),loc=gl.getAttribLocation(program,name)
    gl.bindBuffer(gl.ARRAY_BUFFER,id)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc,n,gl.FLOAT,false,0,0)
    return array=>{
      gl.bindBuffer(gl.ARRAY_BUFFER,id)
      gl.bufferData(gl.ARRAY_BUFFER,array,gl.DYNAMIC_DRAW)
    }
  }
  const setMask=buffer('mask',1)
  buffer('edge',1)(border)
  const target=buffer('pos',3),source=buffer('uv',2)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices.byteLength,gl.DYNAMIC_DRAW)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  const detail=gl.getUniformLocation(program,'detail')
  const uniforms=Object.fromEntries(['correction','manual','contrast','saturation','softness','center','adaptive','cheekAxis'].map(k=>[k,gl.getUniformLocation(program,k)]))
  const sample=skinSampler()
  let lastSample=-Infinity,offset=new Float32Array(6)
  const coords=new Float32Array(468*3)
  function points(list,stride){
    for(let i=0;i<468;i++){
      coords[stride*i]=list[i].x;coords[stride*i+1]=list[i].y
      if(stride===3)coords[stride*i+2]=list[i].z
    }
    return coords.subarray(0,468*stride)
  }
  let current
  const reshape=headPass(gl,shader)
  return {
    draw(ctx,face,live,blend,sharp,frame){
      if(gl.isContextLost())throw Error('Graphics context lost. Restart the camera.')
      gl.useProgram(program)
      if(current!==face){
        source(points(face.points,2))
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,face.image)
        gl.generateMipmap(gl.TEXTURE_2D)
        current=face
        lastSample=-Infinity;offset.fill(0)
        // Project texture coordinates along the cheek line so shading follows rotation.
        const l=face.points[50],r=face.points[280]
        const dx=r.x-l.x,dy=r.y-l.y,scale=2/Math.max(.0001,dx*dx+dy*dy)
        gl.uniform4f(uniforms.cheekAxis,(l.x+r.x)/2,(l.y+r.y)/2,dx*scale,dy*scale)
      }
      const tone=face.tone,now=performance.now()
      if(!tone.match)lastSample=-Infinity
      if(tone.match&&now-lastSample>=160){
        face.skin??=sample(face.image,face.points)
        const camera=sample(frame,live)
        if(camera&&face.skin){
          const skin=face.skin
          const clamp=(x,max)=>Math.min(max,Math.max(-max,x))
          const targets=camera.center.map((value,i)=>clamp(value-skin.center[i],.35))
          // Regularize ratios so a nearly flat or gray patch cannot amplify noise.
          const contrast=clamp((camera.spread-skin.spread)/(skin.spread+.10),.32)
          const saturation=clamp((camera.color-skin.color)/(skin.color+.08),.30)
          targets.push(contrast,saturation,clamp((camera.slope-skin.slope*(1+contrast))*.5,.11))
          const smoothing=1-Math.exp(-(now-lastSample)/360)
          targets.forEach((n,i)=>{offset[i]+=smoothing*(n-offset[i])})
          lastSample=now
        }
      }
      const strength=tone.match
      gl.uniform3fv(uniforms.center,face.skin?.center??[0,0,0])
      gl.uniform3f(uniforms.correction,offset[0]*strength,offset[1]*strength,offset[2]*strength)
      gl.uniform3f(uniforms.adaptive,offset[3]*strength,offset[4]*strength,offset[5]*strength)
      const b=tone.brightness*.3,w=tone.warmth*.16,t=tone.tint*.1
      gl.uniform3f(uniforms.manual,b+w+t,b-t,b-w+t)
      for(const k of ['contrast','saturation','softness'])gl.uniform1f(uniforms[k],tone[k])
      if(canvas.width!==ctx.canvas.width||canvas.height!==ctx.canvas.height){
        canvas.width=ctx.canvas.width;canvas.height=ctx.canvas.height
        gl.viewport(0,0,canvas.width,canvas.height)
      }
      target(points(live,3))
      const mask=expressionMask(live,canvas.width,canvas.height)
      const triangles=profile(face.points,live,mask,canvas.height/canvas.width)
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER,0,triangles)
      setMask(mask)
      gl.uniform1f(detail,sharp)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.drawElements(gl.TRIANGLES,triangles.length,gl.UNSIGNED_SHORT,0)
      ctx.globalAlpha=blend;ctx.drawImage(canvas,0,0);ctx.globalAlpha=1
      reshape(ctx,face,live,face.shape*Math.min(1,blend*2),now)
    },
    close(){current=null;gl.getExtension('WEBGL_lose_context')?.loseContext()}
  }
}
