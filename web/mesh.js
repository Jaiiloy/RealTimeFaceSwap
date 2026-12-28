import {FaceLandmarker as F} from '/vendor/vision_bundle.mjs'
const indices=new Uint16Array(F.FACE_LANDMARKS_TESSELATION.map(e=>e.start))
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

export function renderer(){
  const canvas=document.createElement('canvas')
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:false})
  if(!gl)throw Error('WebGL 2 is unavailable. Enable graphics acceleration in Edge or Chrome.')
  const program=gl.createProgram()
  function shader(type,code){
    const s=gl.createShader(type)
    gl.shaderSource(s,code);gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(program,s)
  }
  shader(gl.VERTEX_SHADER,`#version 300 es
    in vec2 pos,uv;
    in float mask,edge;
    uniform float softness;
    out vec2 v;
    out float a;
    void main(){
      gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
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
      vec3 c=photo.rgb;
      if(detail>0.){
        vec2 d=1.5/vec2(textureSize(face,0));
        vec2 x=vec2(d.x,0.), y=vec2(0.,d.y);
        vec3 avg=(texture(face,v+x).rgb+texture(face,v-x).rgb+
          texture(face,v+y).rgb+texture(face,v-y).rgb)*.25;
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
      color=vec4(clamp(c,0.,1.),smoothstep(0.,1.,a)*photo.a);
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
  const target=buffer('pos',2),source=buffer('uv',2)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  const detail=gl.getUniformLocation(program,'detail')
  const uniforms=Object.fromEntries(['correction','manual','contrast','saturation','softness','center','adaptive','cheekAxis'].map(k=>[k,gl.getUniformLocation(program,k)]))
  const sample=skinSampler()
  let lastSample=-Infinity,offset=new Float32Array(6)
  const coords=new Float32Array(936)
  function points(list){
    for(let i=0;i<468;i++){coords[2*i]=list[i].x;coords[2*i+1]=list[i].y}
    return coords
  }
  let current
  return {
    draw(ctx,face,live,blend,sharp,frame){
      if(gl.isContextLost())throw Error('Graphics context lost. Restart the camera.')
      if(current!==face){
        source(points(face.points))
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,face.image)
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
      target(points(live))
      setMask(expressionMask(live,canvas.width,canvas.height))
      gl.uniform1f(detail,sharp)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0)
      ctx.globalAlpha=blend;ctx.drawImage(canvas,0,0);ctx.globalAlpha=1
    },
    close(){current=null;gl.getExtension('WEBGL_lose_context')?.loseContext()}
  }
}
