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
// Shadow rejection follows anatomy, so dark skin and dark features aren't
// classified by an absolute brightness threshold.
const skinZone=new Float32Array(468).fill(1)
const brows=rings([...F.FACE_LANDMARKS_LEFT_EYEBROW,...F.FACE_LANDMARKS_RIGHT_EYEBROW])
for(const zone of [...eyes,lips,brows]){
  for(const i of zone[0])skinZone[i]=0
  for(const i of zone[1])skinZone[i]=Math.min(skinZone[i],.28)
}
for(const i of [1,2,4,5,19,45,48,64,94,97,98,115,220,275,278,294,326,327,344,440])skinZone[i]=0
const expression=new Float32Array(468)
export function expressionMask(p,w,h,neural=false){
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
    // The generated crop already follows the live pose. Keep more of its
    // lid shape when open while exposing the real lashes during blinks.
    fade(eyes[i],neural?[0,.86-.76*blink,1-.25*blink]:[0,.64-.62*blink,.96-.46*blink])
  })
  const speaking=limit(ratio(13,14,61,291)/.23)
  fade(lips,neural?[.91-.27*speaking,.98-.12*speaking,1]:[.62-.37*speaking,.88-.24*speaking,.99-.08*speaking])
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
          rise(10,168),Math.max(1,rise(168,152)-.8*gap),
          (distance(33,133)+distance(362,263))/2,
          distance(98,327),distance(168,2),distance(61,291),
          rise(0,13)+rise(14,17)].map(x=>x/scale)
}

// Express relief in an eye-aligned 3D frame, independent of image crop and yaw.
// MediaPipe estimates this depth even for a single front-facing portrait.
const profileAnchors=[10,1,0,152,172,397]
function headBasis(p,w,h){
  const delta=(a,b)=>[(p[a].x-p[b].x)*w,(p[a].y-p[b].y)*h,(p[a].z-p[b].z)*w]
  const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
  const unit=v=>{const n=Math.max(1e-6,Math.hypot(...v));return v.map(x=>x/n)}
  const across=delta(263,33),span=Math.max(1,Math.hypot(...across))
  const right=unit(across),back=unit(cross(right,delta(152,10))),down=cross(back,right)
  const dot=(v,u)=>v[0]*u[0]+v[1]*u[1]+v[2]*u[2]
  const depth=profileAnchors.map(i=>-dot(delta(i,33),back)/span)
  // Keep the two jaw corners symmetric, even when the reference is tilted.
  depth[4]=depth[5]=(depth[4]+depth[5])*.5
  return {span,depth,down,back,right}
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
    uniform vec4 eyeCenters,lowerCenters,features;
    uniform float lipHeight;
    uniform vec4 contour[6];
    uniform float turn;
    vec2 feature(vec2 point,vec2 anchor,vec2 radius,vec2 change){
      vec2 d=point-anchor;
      return d*change*(1.-smoothstep(.45,1.,length(d/radius)));
    }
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
      // Warp both layers together so the eye openings and moving lips stay aligned.
      vec2 eyes=extent.x*vec2(.41,.29);
      shift+=feature(local,eyeCenters.xy,eyes,vec2(features.x,features.x*.75));
      shift+=feature(local,eyeCenters.zw,eyes,vec2(features.x,features.x*.75));
      shift+=feature(local,lowerCenters.xy,extent.x*vec2(.42,.51),features.yz)*smoothstep(.10,.26,y);
      shift+=feature(local,lowerCenters.zw,extent.x*vec2(.67,.32),vec2(features.w,lipHeight));
      // At a turn the silhouette follows facial relief, not just frontal width.
      if(turn>.001){
        for(int i=0;i<6;i++){
          vec2 d=(local-contour[i].xy)/contour[i].w;
          float weight=1.-smoothstep(.12,1.,length(d));
          shift.x+=weight*contour[i].z;
        }
      }
      vec2 displacement=basis*shift;
      vec2 room=min(pos,size-pos);
      displacement*=smoothstep(vec2(0.),abs(displacement)*1.6+1.,room);
      pixel=texture(composite,(pos-displacement)/size);
    }`,pass)
  gl.linkProgram(pass)
  if(!gl.getProgramParameter(pass,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pass))
  const loc=name=>gl.getUniformLocation(pass,name)
  const contourLoc=loc('contour[0]'),turnLoc=loc('turn')
  const contour=new Float32Array(24),relief=new Float32Array(6)
  const radii=[.54,.32,.27,.43,.46,.46]
  const uniforms=Object.fromEntries(['origin','rightAxis','extent','widths','heights','composite','eyeCenters','lowerCenters','features','lipHeight'].map(k=>[k,loc(k)]))
  const texture=gl.createTexture()
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  gl.activeTexture(gl.TEXTURE0)
  let previous=null,last=0
  const bounds=[.17,.17,.19,.19,.13,.13,.17,.22,.17,.16,.18]
  const filtered=new Float32Array(bounds.length)
  return (ctx,face,p,strength,now)=>{
    if(!strength)return
    const {width:w,height:h}=ctx.canvas
    const {span,depth,down,back,right}=headBasis(p,w,h)
    const roll=Math.hypot(down[0],down[1])
    if(span<12||roll<.45)return
    const rx=down[1]/roll,ry=-down[0]/roll
    const yaw=-(back[0]*rx+back[1]*ry)
    const turn=Math.min(1,Math.max(0,(Math.abs(yaw)-.12)/.66))
    const midX=(p[234].x+p[454].x)*w/2,midY=(p[234].y+p[454].y)*h/2
    // Center vertical deformation at the eye line, even when the head rolls.
    const shift=-(p[168].x*w-midX)*ry+(p[168].y*h-midY)*rx
    const x=midX-ry*shift,y=midY+rx*shift
    const vertical=i=>(p[i].y*h-y)*rx-(p[i].x*w-x)*ry
    const projected=((p[454].x-p[234].x)*w*rx+(p[454].y-p[234].y)*h*ry)/2
    const half=Math.max(projected,span*.65)
    const top=-vertical(10),bottom=vertical(152)
    if(Math.min(half,top,bottom)<10)return
    face.proportions??=proportions(face.points,face.image.width,face.image.height)
    face.depth??=headBasis(face.points,face.image.width,face.image.height).depth
    const live=proportions(p,w,h)
    const ease=face===previous?1-Math.exp(-(now-last)/320):1
    previous=face;last=now
    const effect=strength
    for(let i=0;i<filtered.length;i++){
      const bound=bounds[i]
      const target=Math.max(-bound,Math.min(bound,1-live[i]/Math.max(.01,face.proportions[i])))
      filtered[i]+=(target-filtered[i])*ease
    }
    const anchor=(a,b)=>{
      const u=(p[a].x+p[b].x)*w*.5-x,v=(p[a].y+p[b].y)*h*.5-y
      return [u*rx+v*ry,v*rx-u*ry]
    }
    let reach=0
    profileAnchors.forEach((id,i)=>{
      const [u,v]=anchor(id,id)
      const limit=i===1?.085:.105
      const diff=Math.max(-limit,Math.min(limit,face.depth[i]-depth[i]))
      relief[i]+=(diff-relief[i])*ease
      const far=(i===4&&right[2]<0)||(i===5&&right[2]>0)
      const move=span*yaw*turn*strength*relief[i]*(far?1-turn:1)
      contour.set([u,v,move,span*radii[i]],i*4)
      reach=Math.max(reach,Math.abs(move))
    })
    if(reach<.25&&!filtered.some(v=>Math.abs(v)*effect>.004))return
    // Only shade a rectangle around the head, leaving distant pixels untouched.
    const rw=Math.ceil(Math.max(span*1.55,1.5*Math.hypot(half*rx,Math.max(top/.72,bottom/.88)*ry)))
    const rh=Math.ceil(Math.max(span*1.65,1.5*Math.hypot(half*ry,Math.max(top/.72,bottom/.88)*rx)))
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
    gl.uniform4fv(contourLoc,contour)
    gl.uniform1f(turnLoc,turn)
    gl.uniform4f(uniforms.widths,...filtered.subarray(0,4).map(v=>v*effect*(1-.68*turn)))
    gl.uniform2f(uniforms.heights,filtered[4]*effect,filtered[5]*effect)
    gl.uniform4f(uniforms.eyeCenters,...anchor(33,133),...anchor(362,263))
    gl.uniform4f(uniforms.lowerCenters,...anchor(168,2),...anchor(13,14))
    gl.uniform4f(uniforms.features,...filtered.subarray(6,10).map(v=>v*effect))
    gl.uniform1f(uniforms.lipHeight,filtered[10]*effect)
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
    in float mask,edge,skinWeight;
    uniform float softness;
    out vec2 v,screenUV;
    out float a,zone;
    void main(){
      gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,pos.z,1.);
      v=uv;screenUV=pos.xy;a=mask*(1.-.65*edge*softness);zone=skinWeight;
    }`)
  shader(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    in vec2 v,screenUV;
    in float a,zone;
    uniform sampler2D face;
    uniform sampler2D lighting;
    uniform sampler2D glasses;
    uniform vec4 eyeAxis;
    uniform vec2 frameSize;
    uniform float skinMatch,blurLevel;
    uniform bool neural;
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
      float mid=smoothstep(0.,.18,luma)*(1.-smoothstep(.82,1.,luma));
      c+=adjust*mid;
      float keep=1.;
      const vec3 Y=vec3(.2126,.7152,.0722);
      if(skinMatch>0.){
        // Match broad camera lighting while retaining fine source details.
        vec4 base=textureLod(face,v,blurLevel);
        vec3 source=base.rgb/max(base.a,.001);
        vec2 lightUV=neural?v:screenUV;
        vec3 camera=textureLod(lighting,lightUV,neural?4.0:2.5).rgb;
        vec3 residual=camera-(source+adjust*mid);
        float skin=1.-smoothstep(.16,.38,length(source-center));
        // Match color more strongly than luminance. The source's light and
        // shade carry the contours of the cheeks, nose and eye sockets.
        vec3 bounded=clamp(residual,vec3(-.16),vec3(.16));
        float lightDelta=dot(bounded,Y);
        c+=(bounded*.80-lightDelta*.49)*skinMatch*skin*mid*base.a;
        // Only reject extreme source shadows. Test the original texture too:
        // a large exposure correction must not punch holes in normal skin.
        vec3 local=textureLod(lighting,lightUV,0.).rgb;
        float liveY=dot(local,Y);
        float deficit=(liveY-dot(c,Y))/max(.18,liveY);
        float relative=luma/max(.08,dot(center,Y));
        float extreme=1.-smoothstep(.24,.62,relative);
        keep=1.-extreme*smoothstep(.34,.76,deficit)*smoothstep(.04,.82,zone)*skinMatch;
        if(neural){
          // Add only fine luminance detail from this frame. Suppress strong
          // edges so live brows, beard outlines and glasses don't double.
          float fine=liveY-dot(textureLod(lighting,v,1.6).rgb,Y);
          float textureWeight=smoothstep(.003,.015,abs(fine))*(1.-smoothstep(.055,.14,abs(fine)));
          c+=fine*textureWeight*zone*mid*skinMatch*.72;
        }
      }
      c+=manual*mid;
      c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,saturation);
      c=(c-.5)*contrast+.5;
      float alpha=smoothstep(0.,1.,a)*photo.a*keep;
      if(eyeAxis.z!=0. || eyeAxis.w!=0.){
        // Work in units of the distance between the outer eye corners.
        vec2 delta=(screenUV-eyeAxis.xy)*frameSize;
        vec2 q=vec2(dot(delta,eyeAxis.zw),dot(delta,vec2(-eyeAxis.w,eyeAxis.z)));
        vec2 uv=q/vec2(2.,1.)+.5;
        float band=1.-smoothstep(.22,.34,abs(q.y-.025));
        // Keep the swapped eyelids and brows. Reveal narrow dark rims,
        // clear plastic highlights and the bridge against nearby skin.
        float rim=smoothstep(.065,.15,length(vec2((abs(q.x)-.32)*.7,q.y)));
        float broad=dot(textureLod(glasses,uv,3.5).rgb,Y);
        float line=abs(dot(textureLod(glasses,uv,0.).rgb,Y)-broad);
        alpha*=1.-band*rim*mix(.22,1.,smoothstep(.018,.095,line));
      }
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
  buffer('skinWeight',1)(skinZone)
  const target=buffer('pos',3),source=buffer('uv',2)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices.byteLength,gl.DYNAMIC_DRAW)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  const detail=gl.getUniformLocation(program,'detail')
  const uniforms=Object.fromEntries(['correction','manual','contrast','saturation','softness','center','adaptive','cheekAxis'].map(k=>[k,gl.getUniformLocation(program,k)]))
  const sample=skinSampler()
  const light=document.createElement('canvas')
  const lightCtx=light.getContext('2d',{alpha:false})
  const lightStrength=gl.getUniformLocation(program,'skinMatch')
  const neuralMode=gl.getUniformLocation(program,'neural')
  const blur=gl.getUniformLocation(program,'blurLevel')
  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.uniform1i(gl.getUniformLocation(program,'lighting'),2)
  const crop=document.createElement('canvas')
  crop.width=384;crop.height=192
  const cropCtx=crop.getContext('2d',{alpha:false})
  const eyeAxis=gl.getUniformLocation(program,'eyeAxis')
  const frameSize=gl.getUniformLocation(program,'frameSize')
  gl.activeTexture(gl.TEXTURE3)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.uniform1i(gl.getUniformLocation(program,'glasses'),3)
  gl.activeTexture(gl.TEXTURE0)
  let lastSample=-Infinity,offset=new Float32Array(6)
  const coords=new Float32Array(468*3)
  function points(list,stride){
    for(let i=0;i<468;i++){
      coords[stride*i]=list[i].x;coords[stride*i+1]=list[i].y
      if(stride===3)coords[stride*i+2]=list[i].z
    }
    return coords.subarray(0,468*stride)
  }
  let current,skin,wasNeural
  const reshape=headPass(gl,shader)
  return {
    draw(ctx,face,live,blend,sharp,frame,glasses=false){
      if(gl.isContextLost())throw Error('Graphics context lost. Restart the camera.')
      gl.useProgram(program)
      if(glasses){
        const {width:w,height:h}=frame,l=live[33],r=live[263]
        const x=(l.x+r.x)/2,y=(l.y+r.y)/2,dx=(r.x-l.x)*w,dy=(r.y-l.y)*h
        const d2=Math.max(1,dx*dx+dy*dy)
        gl.uniform4f(eyeAxis,x,y,dx/d2,dy/d2)
        gl.uniform2f(frameSize,w,h)
        cropCtx.resetTransform()
        cropCtx.clearRect(0,0,384,192)
        cropCtx.translate(192,96)
        cropCtx.transform(dx,-dy,dy,dx,0,0)
        cropCtx.scale(192/d2,192/d2)
        cropCtx.drawImage(frame,-x*w,-y*h)
        gl.activeTexture(gl.TEXTURE3)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,crop)
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.activeTexture(gl.TEXTURE0)
      }else gl.uniform4f(eyeAxis,0,0,0,0)
      const neural=!!face.transform
      gl.uniform1i(neuralMode,neural?1:0)
      const identity=face.portrait??face
      const changed=current!==identity||wasNeural!==neural
      if(changed){
        current=identity
        wasNeural=neural
        lastSample=-Infinity;offset.fill(0)
        skin=null
      }
      if(neural||changed){
        source(points(face.points,2))
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,face.image)
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.uniform1f(blur,Math.max(0,Math.log2(Math.abs(face.points[454].x-face.points[234].x)*face.image.width/13)))
        // Project texture coordinates along the cheek line so shading follows rotation.
        const l=face.points[50],r=face.points[280]
        const dx=r.x-l.x,dy=r.y-l.y,scale=2/Math.max(.0001,dx*dx+dy*dy)
        gl.uniform4f(uniforms.cheekAxis,(l.x+r.x)/2,(l.y+r.y)/2,dx*scale,dy*scale)
      }
      const tone=face.tone,now=performance.now()
      if(!tone.match)lastSample=-Infinity
      if(tone.match&&now-lastSample>=160){
        skin=neural?(sample(face.image,face.points)??skin):(face.skin??=sample(face.image,face.points))
        const camera=sample(frame,live)
        if(camera&&skin){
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
      gl.uniform1f(lightStrength,strength)
      if(strength){
        const lh=neural?384:144,lw=neural?384:Math.round(lh*frame.width/frame.height)
        if(light.width!==lw||light.height!==lh){light.width=lw;light.height=lh}
        if(neural){
          // Same alignment as the generated crop, sampled at 3x resolution.
          lightCtx.resetTransform()
          lightCtx.clearRect(0,0,lw,lh)
          lightCtx.setTransform(...face.transform.map(x=>x*3))
          lightCtx.drawImage(frame,0,0)
        }else lightCtx.drawImage(frame,0,0,lw,lh)
        gl.activeTexture(gl.TEXTURE2)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,light)
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.activeTexture(gl.TEXTURE0)
      }
      gl.uniform3fv(uniforms.center,skin?.center??[0,0,0])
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
      const mask=expressionMask(live,canvas.width,canvas.height,neural)
      const triangles=profile(face.points,live,mask,canvas.height/canvas.width)
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER,0,triangles)
      setMask(mask)
      gl.uniform1f(detail,sharp)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.drawElements(gl.TRIANGLES,triangles.length,gl.UNSIGNED_SHORT,0)
      ctx.globalAlpha=blend;ctx.drawImage(canvas,0,0);ctx.globalAlpha=1
      reshape(ctx,face.portrait??face,live,face.shape*Math.min(1,blend*2),now)
    },
    close(){current=null;gl.getExtension('WEBGL_lose_context')?.loseContext()}
  }
}
