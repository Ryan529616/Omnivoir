// ASCII PDF with stable page coordinates, usable as a calibration fixture in both readers.
export function example(){
 const pages=['The RC time constant','Cascaded stages'].map((title,i)=>{
 const line=(x,y,size,s,font='R',color='.10 .18 .21')=>`BT ${color} rg /${font} ${size} Tf ${x} ${y} Td (${s}) Tj ET\n`
 let s='0.986 0.977 0.941 rg 0 0 540 700 re f\n'
 const teal='.02 .40 .36'
 s+=line(52,646,11,'CIRCUIT NOTES      /      0'+(i+1),'B',teal)+line(52,586,34,title,'B')
 s+=line(52,550,15,i?'Each stage drives the input capacitance of the next gate.':'A capacitor charges through a resistor after a voltage step.')
 s+='1.6 w 0.08 0.29 0.3 RG 95 467 m 151 467 l 159 479 l 171 455 l 183 479 l 195 455 l 207 479 l 219 455 l 227 467 l 436 467 l S 328 467 m 328 432 l 302 432 m 354 432 l 302 425 m 354 425 l 328 425 m 328 401 l 310 401 m 346 401 l 317 396 m 339 396 l 324 391 m 332 391 l S\n'
 s+=line(60,463,13,'Vin')+line(444,463,13,'Vout')+line(184,491,14,'R','B',teal)+line(365,424,14,'C','B',teal)
 s+='.88 .93 .89 rg 51 295 438 71 re f\n'
 s+=line(i?133:160,322,23,i?'t_total = t_1 + t_2':'t_50 = 0.693 R C','B',teal)
 s+=line(52,245,15,i?'Add the two propagation delays for a first estimate.':'At half the final voltage, the exponential term equals 0.5.')
 s+=line(52,218,15,i?'The second stage can have a different load.':'Taking the natural logarithm gives a factor of ln 2.')
 s+=line(52,141,11,'CHECK YOUR UNDERSTANDING','B',teal)+line(52,111,15,i?'What changes if the load on stage two doubles?':'Why does doubling C double the time to reach 50%?')
 s+=line(52,43,10,'KG Reader     /     GLASSES STUDIO')+line(465,43,10,'0'+(i+1))
 return s})
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [5 0 R 7 0 R] /Count 2 >>',...['Times-Roman','Helvetica-Bold'].map(f=>'<< /Type /Font /Subtype /Type1 /BaseFont /'+f+' >>')]
 pages.forEach((s,i)=>objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 540 700] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents '+(6+i*2)+' 0 R >>','<< /Length '+s.length+' >>\nstream\n'+s+'endstream'))
 let pdf='%PDF-1.4\n',idx='xref\n0 9\n0000000000 65535 f \n'
 objs.forEach((o,i)=>{idx+=String(pdf.length).padStart(10,'0')+' 00000 n \n';pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n'})
 return new File([pdf+idx+'trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF'],'Circuit Notes.pdf',{type:'application/pdf'})
}
