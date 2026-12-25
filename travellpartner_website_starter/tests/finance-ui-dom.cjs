// Simulated authenticated UI with synthetic records only; no live network or real payments.
const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const html=fs.readFileSync(__dirname+"/../admin/accounts.html","utf8"),src=fs.readFileSync(__dirname+"/../admin/accounts.js","utf8");
class E{
 constructor(tag){this.tagName=tag;this.children=[];this.textContent="";this.value="";this.hidden=false;this.disabled=false;this.listeners={};this.style={};this.attributes={};this.open=false;this.checked=false;}
 append(...nodes){this.children.push(...nodes)} replaceChildren(...nodes){this.children=nodes}
 setAttribute(k,v){this.attributes[k]=v} addEventListener(k,v){this.listeners[k]=v}
 dispatch(k){return this.listeners[k]?.({preventDefault(){}})} showModal(){this.open=true} close(){this.open=false;this.listeners.close?.()}
 scrollIntoView(){}
}
const day=new Date(Date.now()+19800000).toISOString().slice(0,10);
function setup({empty=false,missing=false}={}){
 const elements=Object.fromEntries([...html.matchAll(/<([a-z\d]+)[^>]*\bid="([^"]+)"[^>]*>/gi)].map(m=>{const e=new E(m[1]);e.hidden=/\shidden(?:\s|>)/.test(m[0]);return [m[2],e]}));
 let booking={id:1,lead_id:2,booking_code:"TP-BK-1",confirmed_at:day,accepted_at:day,customer_name:"Synthetic guest",destination:"Goa",total_minor:10700000,gross_received_minor:5000000,pending_minor:0,refunded_minor:0,retained_minor:5000000,original_balance_minor:5700000,direct_expenses_minor:0,invoice_id:null,external_reference:null};
 let payments=[{id:1,amount_minor:5000000,mode:"upi",transaction_reference:"SYNTH-RECEIPT",paid_on:day,reviewed_at:day+" 06:00:00",refunded_minor:0,available_minor:5000000}],refunds=[],expenses=[],invoice=null,history=[],writes=0,prints=0,requests=0,status=200,conflict=false;
 const ok=data=>({ok:true,status:200,json:async()=>structuredClone({success:true,...data})});
 const failed=(s,message)=>({ok:false,status:s,json:async()=>({success:false,message})});
 async function fetch(url,opts){
  requests++;assert.equal(opts.headers.Authorization,"Bearer synthetic");
  if(status!==200)return failed(status,"Session unavailable");
  const u=new URL(url),path=u.pathname.replace("/api/admin/crm/accounts","");
  if(opts.method==="GET"){
   if(path===""){const total=expenses.filter(x=>!x.voided_at).reduce((n,x)=>n+x.amount_minor,0),rf=booking.refunded_minor;return ok({from:u.searchParams.get("from"),to:u.searchParams.get("to"),today:day,cash:{receipts_minor:empty?0:5000000,supplier_paid_minor:0,refunds_minor:rf,expenses_minor:total,net_movement_minor:(empty?0:5000000)-rf-total},current:{confirmed_cases:empty?0:1,gross_received_minor:empty?0:5000000,refunded_minor:rf,cases_with_refunds:rf?1:0,retained_minor:empty?0:booking.retained_minor,pending_minor:0,original_balance_minor:empty?0:5700000,invoice_not_prepared:empty||invoice?0:1,invoice_drafts:invoice&&!invoice.external_reference?1:0,registered_invoices:invoice?.external_reference?1:0},expense_categories:total?[{category:"Office",count:1,amount_minor:total}]:[]})}
   if(path==="/cases")return ok({items:empty?[]:[booking],next_after:null});
   if(path==="/cases/1")return ok({booking,payments,refunds,invoice,expenses:expenses.filter(x=>x.case_id===1),history});
   if(path==="/expenses")return ok({items:expenses,next_after:null});
  }
  const body=JSON.parse(opts.body);if(conflict){conflict=false;return failed(409,"Record changed. Refresh and check.");}writes++;
  if(path==="/cases/1/refunds"){
   assert.equal(body.already_refunded,true);assert.equal(body.payment_id,1);assert.equal(body.amount_minor,200000);
   refunds=[{id:1,...body,voided_at:null}];payments[0].refunded_minor=200000;payments[0].available_minor=4800000;booking.refunded_minor=200000;booking.retained_minor=4800000;history.unshift({entity_type:"refund",entity_id:1,action:"recorded",summary:"Recorded refund",actor:"admin",created_at:day});return ok({});
  }
  if(path==="/cases/1/invoice"){
   assert.equal(body.billing_name,"Synthetic guest");invoice={id:1,revision:1,billing_name:body.billing_name,billing_address:body.billing_address,prepared_on:day,external_reference:null,snapshot:{quote_version:1,company_name:"Travellpartner",company_address:"",company_email:"",company_phone:"",destination:"Goa",duration:"4N",net_minor:10000000,gst_minor:500000,tcs_minor:200000,total_minor:10700000}};booking.invoice_id=1;return ok({});
  }
  if(path==="/cases/1/invoice/register"){assert.equal(body.issued_externally,true);assert.equal(body.external_total_minor,10700000);invoice={...invoice,...body,revision:2};booking.external_reference=body.external_reference;return ok({});}
  if(path==="/expenses"){assert.equal(body.already_paid,true);assert.equal(body.not_supplier,true);assert.equal(body.amount_minor,250000);expenses=[{id:1,...body,voided_at:null}];return ok({});}
  if(path==="/expenses/1/void"){assert.equal(body.correction_confirmed,true);expenses[0].voided_at=day;expenses[0].void_reason=body.reason;return ok({});}
  throw Error("Unexpected request "+path+" "+opts.method);
 }
 const ctx=vm.createContext({document:{getElementById:id=>elements[id],createElement:tag=>new E(tag)},window:{print(){prints++}},location:{href:"https://fixture.invalid/admin/accounts.html"},sessionStorage:{getItem:()=>missing?null:"synthetic"},URL,URLSearchParams,Date,Intl,confirm:()=>true,fetch,console});
 const run=code=>vm.runInContext(code,ctx);run(src);
 return {run,$:id=>elements[id],requests:()=>requests,prints:()=>prints,writes:()=>writes,deny:()=>{status=401},conflict:()=>{conflict=true}};
}
const flush=()=>new Promise(r=>setImmediate(r)),txt=e=>[e.textContent,...e.children.map(txt)].join(" ");
async function submit(x){await x.run("submitEditor({preventDefault(){}})");}
(async()=>{
 const x=setup();await flush();assert.equal(x.$("workspace").hidden,false);assert.equal(x.$("cashMetrics").children.length,5);
 await x.run('showTab("cases")');await x.run("openCase(1)");assert.equal(x.$("detailContent").hidden,false);
 x.run("printReceipt(current.booking,current.payments[0])");assert.equal(x.$("printPreview").open,true);assert.match(txt(x.$("printSheet")),/PAYMENT ACKNOWLEDGEMENT/);x.$("printDocument").onclick();assert.equal(x.prints(),1);x.$("closePrint").onclick();assert.equal(x.$("printSheet").children.length,0);
 x.run("openRefund()");x.run('editing.controls.amount_minor.el.value="2000";editing.controls.reference.el.value="SYNTH-REF";editing.controls.reason.el.value="Actual synthetic refund";editing.controls.already_refunded.el.checked=true');
 x.conflict();await submit(x);assert.equal(x.$("editor").open,true);assert.match(x.$("editorMessage").textContent,/Record changed/);
 await submit(x);assert.equal(x.$("editor").open,false);assert.equal(x.run("current.booking.refunded_minor"),200000);assert.match(x.$("refundNotice").textContent,/contractual/);
 x.run("openInvoice(null)");await submit(x);assert.equal(x.run("current.invoice.id"),1);
 x.run("printInvoice(current.booking,current.invoice)");assert.match(txt(x.$("printSheet")),/NOT A TAX INVOICE/);assert.match(txt(x.$("printSheet")),/INVOICE PREPARATION DRAFT/);x.$("closePrint").onclick();
 x.run("openRegister(current.invoice)");x.run('editing.controls.external_reference.el.value="SYN-INV";editing.controls.issued_externally.el.checked=true');await submit(x);assert.equal(x.run("current.invoice.external_reference"),"SYN-INV");
 await x.run('showTab("expenses")');x.run("openExpense()");x.run('editing.controls.payee.el.value="Example";editing.controls.description.el.value="Office";editing.controls.amount_minor.el.value="2500";editing.controls.reference.el.value="SYN-EXP";editing.controls.already_paid.el.checked=true;editing.controls.not_supplier.el.checked=true');await submit(x);assert.equal(x.run("expenseRows.length"),1);
 x.run('openCorrection("expense",expenseRows[0])');x.run('editing.controls.reason.el.value="Duplicate";editing.controls.correction_confirmed.el.checked=true');await submit(x);assert.ok(x.run("expenseRows[0].voided_at"));
 assert.equal(x.writes(),5);assert.throws(()=>x.run('parseAmount("1.234")'),/amount/);assert.throws(()=>x.run('parseAmount("-1")'),/amount/);
 x.deny();await x.run("refresh()");assert.equal(x.$("workspace").hidden,true);assert.equal(x.$("caseTable").children.length,0);assert.equal(x.$("printSheet").children.length,0);assert.match(x.$("message").textContent,/Session expired/);
 const empty=setup({empty:true});await flush();await empty.run('showTab("cases")');assert.match(txt(empty.$("caseTable")),/No live booking cases/);
 const unauth=setup({missing:true});await flush();assert.equal(unauth.requests(),0);assert.equal(unauth.$("workspace").hidden,true);
 console.log("PASS: accounts overview, receipt document preview, refund, conflict retry, invoice draft, external registration, expense and correction, session protection, empty state.");
})().catch(e=>{console.error(e);process.exitCode=1});
