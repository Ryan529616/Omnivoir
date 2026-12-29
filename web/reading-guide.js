// Original, single-page, selectable teaching notes. Input comes only from the
// bundled English reading list. No paper PDFs, network calls or external fonts.
import { trail } from './discovery-model.js';

export function guideFile(p) {
  if (!trail.includes(p)) throw Error('Unknown guide.');
  const ink='0.08 0.16 0.27', blue='0.08 0.30 0.68', accent='0.18 0.31 0.60', dim='0.31 0.39 0.51';
  const index=trail.indexOf(p)+1;
  let content='';
  const box=(x,y,w,h,c)=>{content+=`${c} rg ${x} ${y} ${w} ${h} re f\n`;};
  function line(x,y,s,size=13,c=ink,bold=false) {
    content+=`BT /${bold?'B':'R'} ${size} Tf ${c} rg ${x} ${y} Td (${s.replace(/[()\\]/g,'\\$&')}) Tj ET\n`;
  }
  function wrap(text, y, count, size, step, bold=false) {
    let current='';
    for(const word of text.split(' ')) {
      if(current && current.length+word.length+1>count){line(49,y,current,size,ink,bold);y-=step;current='';}
      current+=(current?' ':'')+word;
    }
    line(49,y,current,size,ink,bold);
  }
  box(0,833,595,9,accent);
  line(49,782,'Omnivoir    /    ATTENTION SERIES',11,accent,true);
  line(483,782,`0${index}   /   06`,11,dim,true);
  line(48,704,p.title,33,ink,true);
  line(49,667,`Reading guide    /    ${p.year}    /    arXiv ${p.ref}`,13,dim);
  box(49,628,497,1,'0.80 0.85 0.90');
  line(49,592,'THE IDEA',11,blue,true);
  wrap(p.note,559,62,16,24);
  const blocks=p.diagram.split(' > ');
  box(49,388,497,90,'0.93 0.96 0.99');
  blocks.forEach((s,i)=>{
    const x=65+167*i;
    box(x,411,131,44,i===1?accent:blue);
    line(x+65-s.length*3.5,429,s,13,'1 1 1',true);
    if(i<2)line(x+141,427,'>',17,blue,true);
  });
  line(49,332,'QUESTION TO FOLLOW',11,accent,true);
  wrap(p.ask,298,48,18,25,true);
  line(49,200,'IN THE PAPER',11,blue,true);
  line(49,174,`arxiv.org/abs/${p.ref}     /     ${p.where.replace('·','-')}`,13,dim);
  box(49,130,497,1,'0.80 0.85 0.90');
  line(49,100,'Select a phrase with S, or drag a box with B. Choose Discover.',12,ink,true);
  line(49,76,'This is a short reading guide. Check the original paper before citing.',11,dim);
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /R 4 0 R /B 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`];
  let pdf='%PDF-1.4\n', xref='xref\n0 7\n0000000000 65535 f \n';
  objects.forEach((o,i)=>{xref+=String(pdf.length).padStart(10,'0')+' 00000 n \n';pdf+=`${i+1} 0 obj\n${o}\nendobj\n`;});
  pdf+=`${xref}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  return new File([pdf],`Reading guide - ${p.title}.pdf`,{type:'application/pdf'});
}
