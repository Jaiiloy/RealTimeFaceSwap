import {FaceLandmarker as F} from '/vendor/vision_bundle.mjs'
const indices=new Uint16Array(F.FACE_LANDMARKS_TESSELATION.map(e=>e.start))
const weights=new Float32Array(468).fill(1)
for(const ring of [F.FACE_LANDMARKS_FACE_OVAL,F.FACE_LANDMARKS_LEFT_EYE,F.FACE_LANDMARKS_RIGHT_EYE])
  for(const {start,end} of ring)weights[start]=weights[end]=0
for(const i of [78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95])weights[i]=0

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
    in float mask;
    out vec2 v;
    out float a;
    void main(){
      gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
      v=uv;a=mask;
    }`)
  shader(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    in vec2 v;
    in float a;
    uniform sampler2D face;
    uniform float detail;
    out vec4 color;
    void main(){
      vec3 c=texture(face,v).rgb;
      if(detail>0.){
        vec2 d=1.5/vec2(textureSize(face,0));
        vec2 x=vec2(d.x,0.), y=vec2(0.,d.y);
        vec3 avg=(texture(face,v+x).rgb+texture(face,v-x).rgb+
          texture(face,v+y).rgb+texture(face,v-y).rgb)*.25;
        c+=detail*(c-avg);
      }
      color=vec4(c,smoothstep(0.,1.,a));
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
  buffer('mask',1)(weights)
  const target=buffer('pos',2),source=buffer('uv',2)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
  const detail=gl.getUniformLocation(program,'detail')
  const coords=new Float32Array(936)
  function points(list){
    for(let i=0;i<468;i++){coords[2*i]=list[i].x;coords[2*i+1]=list[i].y}
    return coords
  }
  let current
  return {
    draw(ctx,face,live,blend,sharp){
      if(gl.isContextLost())throw Error('Graphics context lost. Restart the camera.')
      if(current!==face){
        source(points(face.points))
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,face.image)
        current=face
      }
      if(canvas.width!==ctx.canvas.width||canvas.height!==ctx.canvas.height){
        canvas.width=ctx.canvas.width;canvas.height=ctx.canvas.height
        gl.viewport(0,0,canvas.width,canvas.height)
      }
      target(points(live))
      gl.uniform1f(detail,sharp)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0)
      ctx.globalAlpha=blend;ctx.drawImage(canvas,0,0);ctx.globalAlpha=1
    },
    close(){current=null;gl.getExtension('WEBGL_lose_context')?.loseContext()}
  }
}
