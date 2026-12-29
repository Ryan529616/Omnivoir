// No frames or templates leave this tab. Match against the original patch to avoid drift.
function sample(src,limit){
 const c=document.createElement('canvas'),k=Math.min(1,limit/Math.max(src.width,src.height))
 const w=c.width=Math.round(src.width*k),h=c.height=Math.round(src.height*k)
 const g=c.getContext('2d',{willReadFrequently:true})
 g.drawImage(src,0,0,w,h)
 const p=g.getImageData(0,0,w,h).data,Y=new Uint8Array(w*h)
 for(let i=0;i<Y.length;i++)Y[i]=(p[i*4]*3+p[i*4+1]*6+p[i*4+2])/10
 return {w,h,Y}
}
export function reference(src,x,y){
 const {w,h,Y}=sample(src,240),u=Math.round(w*x),v=Math.round(h*y)
 if(u<13||v<10||u+13>=w||v+10>=h)return null
 const patch=[]
 for(let j=-10;j<=10;j++)for(let i=-13;i<=13;i++)patch.push(Y[(v+j)*w+u+i])
 const mean=patch.reduce((a,b)=>a+b)/patch.length
 const norm=Math.sqrt(patch.reduce((a,b)=>a+(b-mean)**2,0))
 if(norm<10*Math.sqrt(patch.length))return null
 return {w,h,u,v,patch:Float32Array.from(patch,a=>(a-mean)/norm)}
}
export function locate(src,ref,wide=false){
 const {w,h,Y}=sample(src,240)
 if(!ref||ref.w!==w||ref.h!==h)return null
 const {patch,u,v}=ref,rad=wide?Math.max(w,h):21
 let best=-1,bx,by
 const candidates=[]
 for(let j=Math.max(10,v-rad);j<=Math.min(h-11,v+rad);j++){
  for(let i=Math.max(13,u-rad);i<=Math.min(w-14,u+rad);i++){
   let k=0,sum=0,sq=0,cross=0
   for(let y=j-10;y<=j+10;y++){
    let idx=w*y+i-13
    for(let x=0;x<27;x++){
     const value=Y[idx++];cross+=value*patch[k++];sum+=value;sq+=value*value
    }
   }
   const energy=sq-sum*sum/k
   if(energy<k*36)continue
   const s=cross/Math.sqrt(energy)
   if(s>.51)candidates.push([s,i,j])
   if(s>best){best=s;bx=i;by=j}
  }
 }
 if(best<(wide?.82:.68)||candidates.some(([s,i,j])=>s>best-.075&&Math.hypot(i-bx,j-by)>5))return null
 ref.u=bx;ref.v=by
 return {x:bx/w,y:by/h,confidence:best}
}
// Local layout hints, not OCR. Find the closest printed band, then expand only over nearby ink.
export function region(src,px,py,kind){
 const {w,h,Y}=sample(src,960)
 const cx=Math.round(px*w),cy=Math.round(py*h)
 const limits={equation:[.39,.085,5,19],figure:[.44,.29,11,22],part:[.095,.09,3,6],paragraph:[.36,.20,8,15]}
 const [rx,ry,gapY,gapX]=limits[kind]
 const x0=Math.max(0,cx-Math.ceil(rx*w)),x1=Math.min(w,cx+Math.ceil(rx*w))
 const y0=Math.max(0,cy-Math.ceil(ry*h)),y1=Math.min(h,cy+Math.ceil(ry*h))
 let sum=0,n=0
 for(let y=y0;y<y1;y+=3)for(let x=x0;x<x1;x+=3){sum+=Y[y*w+x];n++}
 const threshold=Math.min(210,sum/n-27)
 function band(a,b,c,gap,marked){
  const parts=[]
  for(let i=a;i<b;i++)if(marked(i)){
   if(!parts.length||i-parts.at(-1)[1]>gap+1)parts.push([i,i])
   else parts.at(-1)[1]=i
  }
  const dist=([l,r])=>Math.max(0,l-c,c-r)
  const pick=parts.sort((a,b)=>dist(a)-dist(b))[0]
  return pick&&dist(pick)<Math.max(10,(b-a)*.18)?pick:null
 }
 const row=(a,b)=>band(y0,y1,cy,gapY,y=>{
  let count=0
  for(let x=a;x<b;x++)if(Y[y*w+x]<threshold&&++count>=(kind==='figure'||kind==='part'?1:2))return true
 })
 const s=Math.max(24,Math.round(w*.085))
 const initial=row(Math.max(x0,cx-s),Math.min(x1,cx+s))
 if(!initial)return null
 // In printed equations a closing bracket may sit beyond a raised exponent.
 const wordGap=kind==='equation'?Math.max(gapX,Math.min(44,Math.round((initial[1]-initial[0]+1)*.85))):gapX
 const cols=band(x0,x1,cx,wordGap,x=>{
  for(let y=initial[0];y<=initial[1];y++)if(Y[y*w+x]<threshold)return true
 })
 if(!cols)return null
 const [a,b]=cols,[t,d]=row(a,b+1)||initial,pad=kind==='part'?7:10
 if(b-a<4||d-t<3)return null
 return {x:Math.max(0,Math.min(a,cx)-pad)/w,y:Math.max(0,Math.min(t,cy)-pad)/h,
   right:Math.min(w,Math.max(b,cx)+pad+1)/w,bottom:Math.min(h,Math.max(d,cy)+pad+1)/h}
}
