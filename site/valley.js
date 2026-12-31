// Both illustrations share the same camera. Trace the ridges in the original
// 1962 × 801 coordinate system so that the cabin and tree trunks stay rigid.
function ramp(a,b,t) {
  const f = Math.max(0, Math.min(1, (t-a)/(b-a)))
  return f*f*(3-2*f)
}

function ridge(points,x) {
  for (let i=2; i<points.length; i+=2) {
    if (x<=points[i]) return points[i-1] + (points[i+1]-points[i-1]) *
      (x-points[i-2])/(points[i]-points[i-2])
  }
  return points.at(-1)
}

const peaks = [0,170, 420,158, 610,180, 780,127, 857,178, 1020,212, 1340,221, 1962,166]
const forest = [0,163, 318,170, 610,220, 902,309, 1150,355, 1280,355, 1962,270]
const shore = [0,348, 433,378, 652,374, 924,522, 1040,520, 1190,399, 1332,355, 1962,317]
const hillside = [0,670, 450,750, 820,622, 955,607, 1140,524, 1280,455, 1550,420, 1962,415]
const boughs = [0,322, 190,260, 360,168, 450,75, 625,52, 718,-65, 1962,-65]

function relief(x,y) {
  // Relative inverse distance, from the sky (0) to the edge of the footpath (1).
  const mountain = ridge(peaks,x), trees = ridge(forest,x), lake = ridge(shore,x)
  let depth = .07*ramp(mountain-26,mountain+34,y) + .10*ramp(trees-15,trees+45,y)
  depth += .15*ramp(lake-44,lake+52,y)
  // The entire facade, gable, porch and chimney occupy one depth plane.
  const edge = 1440 - .52*Math.min(335,Math.max(0,y-127))
  const cabin = .61*ramp(edge-142,edge-8,x)
  const pines = .56*ramp(1250,1430,x)
  const base = ridge(hillside,x)
  const land = (.62+.38*ramp(515,803,y))*ramp(base-96,base+53,y)
  // Keep each lantern and its post at one distance from the viewer.
  const pathLamp = .94*ramp(125,56,Math.abs(x-1070))*ramp(528,610,y)
  const porchLamp = .72*ramp(80,35,Math.abs(x-1256))*ramp(436,510,y)
  const left = .95*Math.max(ramp(295,116,x),ramp(ridge(boughs,x)+70,ridge(boughs,x)-36,y))
  const right = .58+.4*ramp(1660,1930,x)
  return Math.max(depth, cabin, pines, land, pathLamp, porchLamp, left, right*ramp(1440,1650,x))
}

function mesh() {
  const cols=260, rows=108
  const vertices=new Float32Array((rows+1)*(cols+1)*3)
  const faces=new Uint16Array(rows*cols*6)
  for(let j=0,k=0; j<=rows; j++){
    for(let i=0; i<=cols; i++){
      const n=j*(cols+1)+i, u=i/cols, v=j/rows
      vertices[3*n]=u
      vertices[3*n+1]=v
      vertices[3*n+2]=1/(.25+relief(1962*u,801*v))
      if(i===cols||j===rows) continue
      const below=n+cols+1
      faces[k++]=n; faces[k++]=below; faces[k++]=n+1
      faces[k++]=n+1; faces[k++]=below; faces[k++]=below+1
    }
  }
  return {vertices,faces}
}

// Off-axis perspective, with the focus plane in the valley. World positions
// are unprojected from the original view before translating the eye.
const vertex = `#version 300 es
layout(location=0) in vec3 surface;
uniform vec4 frame;
uniform float eye;
uniform float cursor;
uniform float glow;
out vec2 uv;
out float golden;
float lamp(vec2 pos, float size){
  vec2 d = (uv*vec2(1962.,801.)-pos)/size;
  float h = (cursor-pos.x)/(size+115.);
  return max(0.,1.-h*h) * pow(max(0.,1.-dot(d,d)),3.);
}
void main(){
  uv=surface.xy;
  float z=surface.z;
  vec2 film=(uv*frame.xy+frame.zw-.5)*vec2(2.,-2.);
  // Anchor the outside edges of the illustration instead of zooming in.
  // Only the horizontal projection changes, at a constant focal length.
  float weight=smoothstep(0.,.12,min(uv.x,1.-uv.x));
  vec2 projected=film*z;
  projected.x+=eye*weight*(.63*z-1.);
  gl_Position=vec4(projected, .5*z-.85, z);
  golden=glow*(lamp(vec2(1084.,683.),84.)+lamp(vec2(1265.,570.),67.)+
    .65*lamp(vec2(1470.,326.),205.)+.75*lamp(vec2(1488.,437.),132.));
}`
const fragment = `#version 300 es
precision highp float;
uniform sampler2D day;
uniform sampler2D night;
uniform float dusk;
in vec2 uv;
in float golden;
out vec4 color;
void main(){
  vec3 sky=mix(texture(day,uv).rgb,texture(night,uv).rgb,dusk);
  color=vec4(sky + (1.-sky)*vec3(.48,.23,.055)*golden,1.);
}`

export function valley(scene, redraw, fail) {
  const canvas=document.createElement('canvas')
  canvas.className='valley'
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'low-power'})
  if(!gl) return null
  canvas.addEventListener('webglcontextlost',fail,{once:true})
  const program=gl.createProgram()
  for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(kind)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('View unavailable')
  gl.useProgram(program)
  const {vertices,faces}=mesh()
  for(const [target,data] of [[gl.ARRAY_BUFFER,vertices],[gl.ELEMENT_ARRAY_BUFFER,faces]]){
    gl.bindBuffer(target,gl.createBuffer())
    gl.bufferData(target,data,gl.STATIC_DRAW)
  }
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0)
  gl.enable(gl.DEPTH_TEST)
  const uniform=name=>gl.getUniformLocation(program,name)
  const frame=uniform('frame'),eye=uniform('eye'),cursor=uniform('cursor')
  const glow=uniform('glow'),dusk=uniform('dusk')
  gl.uniform1i(uniform('day'),0)
  gl.uniform1i(uniform('night'),1)

  const textures=[]
  const loading=new Set()
  function load(dark) {
    const index=Number(dark)
    if(loading.has(index)) return
    loading.add(index)
    const img=new Image()
    img.src=dark?'/assets/moon.webp':'/assets/sunset.webp'
    img.decode().then(()=>{
      const texture=gl.createTexture()
      gl.activeTexture(gl.TEXTURE0+index)
      gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img)
      gl.generateMipmap(gl.TEXTURE_2D)
      if(gl.getError()!==gl.NO_ERROR) throw Error('Texture unavailable')
      textures[index]=texture
      if(!textures[1-index]){
        gl.activeTexture(gl.TEXTURE0+1-index)
        gl.bindTexture(gl.TEXTURE_2D,texture)
      }
      redraw()
    }).catch(fail)
  }

  canvas.hidden=true
  scene.append(canvas)
  let sx,ox
  function resize(){
    const style=getComputedStyle(scene.querySelector('.day'))
    const bounds=scene.getBoundingClientRect()
    const width=bounds.width
    const height=bounds.height*parseFloat(style.getPropertyValue('--art-height'))/100
    const density=Math.min(devicePixelRatio||1,2,Math.sqrt(2500000/(width*height)))
    canvas.width=Math.round(width*density)
    canvas.height=Math.round(height*density)
    gl.viewport(0,0,canvas.width,canvas.height)
    const scale=Math.max(width/1962,height/801)
    sx=1962*scale/width
    const sy=801*scale/height
    ox=(1-sx)*parseFloat(style.backgroundPositionX)/100
    const oy=(1-sy)*parseFloat(style.backgroundPositionY)/100
    gl.uniform4f(frame,sx,sy,ox,oy)
  }
  resize()
  function draw(x,amount,mix,travel) {
    if(!amount || (mix<1 && !textures[0]) || (mix>0 && !textures[1])){
      canvas.hidden=true
      return false
    }
    gl.uniform1f(eye,x*.033*travel)
    gl.uniform1f(glow,amount*.55)
    gl.uniform1f(cursor,1962*((x+1)/2-ox)/sx)
    gl.uniform1f(dusk,mix)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.drawElements(gl.TRIANGLES,faces.length,gl.UNSIGNED_SHORT,0)
    canvas.hidden=false
    return true
  }
  return {load,draw,resize,ready:dark=>!!textures[Number(dark)]}
}
