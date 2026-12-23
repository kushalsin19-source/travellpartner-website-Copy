// Contact comparison only: never change stored contact values or merge records.
const separators=[" ","-","(",")",".","+","\t","\r","\n","\u00a0","\u202f","\u2013","\u2014"];
export function phoneDigits(value){let s=String(value??"");for(const c of separators)s=s.replaceAll(c,"");return /^\d+$/.test(s)?s:""}
export function phoneKey(value){
 const n=phoneDigits(value);
 if(n.length===15&&n.startsWith("00910"))return n.slice(5);
 if(n.length===14&&n.startsWith("0091"))return n.slice(4);
 if(n.length===13&&n.startsWith("910"))return n.slice(3);
 if(n.length===12&&n.startsWith("91"))return n.slice(2);
 if(n.length===11&&n.startsWith("0"))return n.slice(1);
 if(n.length>=12&&n.length<=17&&/^00[1-9]/.test(n))return n.slice(2);
 return n;
}
export function phoneVariants(value){
 const k=phoneKey(value);if(!k)return [];
 // Enumerate only equivalents of the same key, not suffix matches.
 return [...new Set([k,"0"+k,"91"+k,"0091"+k,"910"+k,"00910"+k,"00"+k])].filter(v=>phoneKey(v)===k);
}
export function emailKey(value){return String(value??"").replace(/^[ \t\r\n\u00a0\u202f]+|[ \t\r\n\u00a0\u202f]+$/g,"").replace(/[A-Z]/g,c=>c.toLowerCase())}
const sqlString=s=>"'"+s.replaceAll("'","''")+"'";
export const phoneExpression=separators.reduce((sql,c)=>"replace("+sql+","+(c.charCodeAt(0)<32||c.charCodeAt(0)>127?"char("+c.charCodeAt(0)+")":sqlString(c))+",'')","coalesce(phone,'')");
export const emailExpression="lower(trim(coalesce(email,''),char(32,9,13,10,160,8239)))";
export function contactPredicate(phone,email){
 const variants=phoneVariants(phone),e=emailKey(email),clauses=[],values=[];
 if(variants.length){clauses.push(phoneExpression+" IN ("+variants.map(()=>"?").join(",")+")");values.push(...variants)}
 if(e){clauses.push(emailExpression+"=?");values.push(e)}
 return {sql:clauses.length?"("+clauses.join(" OR ")+")":"0",values};
}
