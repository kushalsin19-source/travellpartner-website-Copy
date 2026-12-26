"use strict";
// Small, dependency-free XLSX writer. All text is an inline string (never a formula).
// ZIP entries are stored, not compressed; XLSX readers support this standard format.
(function(){
 const encoder=new TextEncoder();
 const clean=v=>String(v??"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"").slice(0,32767);
 const xml=v=>clean(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
 const table=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
 const crc=bytes=>{let c=0xffffffff;for(const n of bytes)c=table[(c^n)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
 const header=(length,fields)=>{const a=new Uint8Array(length),v=new DataView(a.buffer);for(const [offset,size,value] of fields)size===2?v.setUint16(offset,value,true):v.setUint32(offset,value,true);return a;};
 function zip(files){
  const local=[],central=[];let offset=0,centralSize=0;
  for(const [name,content] of files){
   const filename=encoder.encode(name),data=encoder.encode(content),check=crc(data);
   const l=header(30,[[0,4,0x04034b50],[4,2,20],[6,2,0x0800],[12,2,33],[14,4,check],[18,4,data.length],[22,4,data.length],[26,2,filename.length]]);
   local.push(l,filename,data);
   const c=header(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[8,2,0x0800],[14,2,33],[16,4,check],[20,4,data.length],[24,4,data.length],[28,2,filename.length],[42,4,offset]]);
   central.push(c,filename);offset+=l.length+filename.length+data.length;centralSize+=c.length+filename.length;
  }
  const end=header(22,[[0,4,0x06054b50],[8,2,files.length],[10,2,files.length],[12,4,centralSize],[16,4,offset]]);
  const out=new Uint8Array(offset+centralSize+22);let pos=0;for(const chunk of [...local,...central,end]){out.set(chunk,pos);pos+=chunk.length}return out;
 }
 const col=n=>{let s="";for(n++;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
 const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
 const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 function worksheet(sheet){
  if(!sheet.headers.length||sheet.headers.length>100||sheet.rows.length>10000)throw Error("Excel report exceeds the supported size.");
  const rows=[sheet.headers,...sheet.rows],widths=sheet.headers.map((h,i)=>Math.max(12,Math.min(52,Math.max(String(h).length,...sheet.rows.map(r=>String(r[i]??"").length))+3)));
  const rowXML=rows.map((r,i)=>'<row r="'+(i+1)+'">'+sheet.headers.map((_,j)=>{
   const val=r[j],ref=col(j)+(i+1);if(val===null||val===undefined)return '<c r="'+ref+'"/>';
   if(typeof val==="number"&&Number.isFinite(val))return '<c r="'+ref+'" s="'+(sheet.moneyCols?.includes(j)?2:0)+'"><v>'+val+'</v></c>';
   return '<c r="'+ref+'" t="inlineStr" s="'+(i===0?1:0)+'"><is><t xml:space="preserve">'+xml(val)+'</t></is></c>';
  }).join("")+'</row>').join("");
  const range="A1:"+col(sheet.headers.length-1)+rows.length;
  return decl+'<worksheet xmlns="'+ns+'"><dimension ref="'+range+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="16"/><cols>'+widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("")+'</cols><sheetData>'+rowXML+'</sheetData>'+(sheet.filter===false?"":'<autoFilter ref="'+range+'"/>')+'</worksheet>';
 }
 function build(sheets){
  if(!Array.isArray(sheets)||!sheets.length||sheets.length>30)throw Error("No report sheets.");
  const names=new Set();
  for(const s of sheets){if(!s.name||s.name.length>31||/[\\\/\?\*\[\]:]/.test(s.name)||names.has(s.name.toLowerCase()))throw Error("Invalid sheet name.");names.add(s.name.toLowerCase());}
  const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const relNS="http://schemas.openxmlformats.org/package/2006/relationships";
  const ct="application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const files=[
   ["[Content_Types].xml",decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+ct+'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+ct+'styles+xml"/>'+sheets.map((s,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+ct+'worksheet+xml"/>').join("")+'</Types>'],
   ["_rels/.rels",decl+'<Relationships xmlns="'+relNS+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
   ["xl/workbook.xml",decl+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><bookViews><workbookView/></bookViews><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>'],
   ["xl/_rels/workbook.xml.rels",decl+'<Relationships xmlns="'+relNS+'">'+sheets.map((s,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+'<Relationship Id="rId'+(sheets.length+1)+'" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>'],
   ["xl/styles.xml",decl+'<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B2D5B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
   ...sheets.map((s,i)=>["xl/worksheets/sheet"+(i+1)+".xml",worksheet(s)])
  ];
  return zip(files);
 }
 function download(sheets,filename){
  const blob=new Blob([build(sheets)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 if(typeof module!=="undefined"&&module.exports)module.exports={build};else window.MISExcel={build,download};
})();
