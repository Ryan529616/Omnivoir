// Geometry is in PDF points, y increasing upwards. Only repair PDFs whose
// content stream actually alternates two runs on each successive baseline.
// A single aligned row is not evidence that a table should be read by column.
const label=/^\s*(?:fig(?:ure)?\.?|tab(?:le)?\.?|圖|表)\s*(?:\d|[IVXL]+\b|[A-Z][.:\d])/i;
export function captionLabel(text){
  return label.test(text)||/^\s*T\s*A\s*B\s*L\s*E\s*\d/i.test(text);
}
export function columnOrder(content,view,rotation){
  if(rotation || content.items.length<3)return content;
  const [x0,,x1]=view,w=x1-x0,mid=x0+w/2;
  if(!content.items.some(i=>i.str?.length>=4&&i.transform[4]>=mid-w*.01&&i.transform[4]<=mid+w*.14))return content;
  // Marked-content boundaries and bidi/rotated text stay in the file's order.
  const rows=[];let start=0,last=-1,split=null;
  const items=content.items;
  for(let i=0;i<items.length;i++){
    const a=items[i];
    if(a.str===undefined)return content;
    if(!a.str.trim())continue;
    const [xx,xy,yx,yy,x,y]=a.transform;
    if(a.dir==='rtl'||xx<=0||Math.abs(xy)>.01||Math.abs(yx)>.01) {last=i;continue;}
    if(last>=0){
      const b=items[last],end=b.transform[4]+b.width,h=Math.max(a.height,b.height,Math.abs(yy));
      if(x>=mid-w*.01&&x<=mid+w*.14&&end<=mid+w*.01&&x-end>Math.max(1.1*h,w*.018)&&
        b.dir!=='rtl'&&Math.abs(y-b.transform[5])<.28*h){
        split={i,last,x,y,h};
      }
    }
    last=i;
    if(!split)continue;
    let first=split.last;
    while(first>start&&Math.abs(items[first-1].transform[5]-y)<.28*split.h&&!items[first-1].hasEOL)first--;
    let end=i;
    while(end+1<items.length&&!items[end].hasEOL&&items[end+1].str!==undefined&&
      Math.abs(items[end+1].transform[5]-y)<.28*split.h)end++;
    const left=items.slice(first,split.last+1),right=items.slice(i,end+1);
    const text=run=>run.map(item=>item.str).join('').trim();
    const aText=text(left),bText=text(right);
    const caps=captionLabel(aText)&&captionLabel(bText);
    const prose=run=>run.at(-1).transform[4]+run.at(-1).width-run[0].transform[4]>.19*w;
    if(caps||(left[0].transform[4]<x0+.24*w && prose(left)&&prose(right)&&
      aText.length>=12&&bText.length>=12&&!left.concat(right).some(t=>t.str===undefined||t.dir==='rtl'||Math.abs(t.transform[1])>.01))){
      rows.push({first,end,left,right,caps,x,y,h:split.h});
    }
    start=end+1;i=end;last=-1;split=null;
  }
  if(!rows.length)return content;
  const ordered=[];let cursor=0;
  const add=run=>{
    for(let j=0;j<run.length;j++)ordered.push(j===run.length-1?{...run[j],hasEOL:true}:run[j]);
  };
  for(let i=0;i<rows.length;){
    const a=rows[i];let end=i+1;
    while(!a.caps&&end<rows.length){
      const r=rows[end],prev=rows[end-1];
      if(r.caps||prev.y<=r.y||prev.y-r.y>2.4*a.h||Math.abs(r.x-a.x)>a.h||
        items.slice(prev.end+1,r.first).some(t=>t.str.trim()))break;
      end++;
    }
    if(a.caps||end-i>=3){
      for(;cursor<a.first;cursor++)ordered.push(items[cursor]);
      for(let j=i;j<end;j++)add(rows[j].left);
      for(let j=i;j<end;j++)add(rows[j].right);
      cursor=rows[end-1].end+1;
    }
    i=end;
  }
  if(!cursor)return content;
  for(;cursor<items.length;cursor++)ordered.push(items[cursor]);
  return {...content,items:ordered};
}

// A grid is offered only for unambiguous, aligned data. Keep merged headers,
// prose and irregular rows in plain text rather than guessing missing cells.
export function tableRows(t,rect){
  const ink=t.items.filter(({s,box:[x,y,r,b]})=>s.trim()&&x+r>=2*rect[0]&&x+r<=2*rect[2]&&y+b>=2*rect[1]&&y+b<=2*rect[3]);
  if(ink.length<4||ink.length>4000)return null;
  ink.sort((a,b)=>b.box[1]-a.box[1]);
  const rows=[];
  for(const it of ink){
    const h=it.box[3]-it.box[1],row=rows.at(-1);
    if(!row||Math.abs(row[0].box[1]-it.box[1])>h*.45)rows.push([it]);
    else row.push(it);
  }
  if(rows.length<2)return null;
  const grid=rows.map(row=>{
    const cells=[];
    for(const {s,box:[x,y,end,top]} of row.sort((a,b)=>a.box[0]-b.box[0])){
      const prev=cells.at(-1),h=top-y;
      if(!prev||x-prev.end>h*.95)cells.push({x,end,s:s.trim(),h});
      else {prev.s+=(x-prev.end>.1*h?' ':'')+s.trim();prev.end=end;}
    }
    return cells;
  });
  if(grid.length>2&&grid[0].length===1&&captionLabel(grid[0][0].s))grid.shift();
  const width=grid[0].length;
  if(width<2||width>40||grid.some(row=>row.length!==width))return null;
  if(width===2 && !grid.slice(1).every(row=>row.some(c=>/\d/.test(c.s))))return null;
  for(let i=0;i<width;i++){
    const column=grid.map(row=>row[i]),h=Math.max(...column.map(c=>c.h));
    if(i>0 && Math.min(...column.map(c=>c.x))<=Math.max(...grid.map(row=>row[i-1].end)))return null;
    const aligned=cells=>[c=>c.x,c=>c.end,c=>(c.x+c.end)/2].some(fn=>{
      const pos=cells.map(fn);return Math.max(...pos)-Math.min(...pos)<h*1.35;
    });
    if(aligned(column))continue;
    // A text heading can be left-aligned above right-aligned numbers.
    const [head,...data]=column;
    if(data.length<2||!data.every(c=>/\d/.test(c.s))||!aligned(data)||
      head.x>Math.max(...data.map(c=>c.end))+h||head.end<Math.min(...data.map(c=>c.x))-h)return null;
  }
  return grid.map(row=>row.map(c=>c.s.replace(/\s+/g,' ')));
}

export function tableTSV(grid,clipboard=false){
  const cell=s=>clipboard&&/^[=+\-@]/.test(s)&&!/^[-+]?\d+(?:\.\d+)?(?:e[+-]?\d+)?%?$/i.test(s)?"'"+s:s;
  return grid.map(row=>row.map(cell).join('\t')).join('\n');
}
