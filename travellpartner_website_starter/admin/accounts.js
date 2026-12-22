"use strict";
const $=id=>document.getElementById(id),base="https://travellpartner-admin-api.kushalsin19.workers.dev/api/admin/crm/accounts";
const modes=[["upi","UPI"],["bank_transfer","Bank transfer"],["card","Card"],["cash","Cash"],["other","Other"]];
const categories=["Office","Marketing","Salaries","Software / subscriptions","Bank / payment fees","Local administration","Other non-supplier"];
const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const money=n=>n===null||n===undefined?"—":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100);
const human=v=>String(v??"—").replace(/_/g," ").replace(/^./,c=>c.toUpperCase());
const date=v=>v?new Date(v+"T00:00:00Z").toLocaleDateString("en-IN",{timeZone:"UTC",day:"numeric",month:"short",year:"numeric"}):"—";
const stamp=v=>{if(!v)return "—";const t=new Date(v.includes("T")?v:v.replace(" ","T")+"Z");return Number.isNaN(t.getTime())?"—":t.toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});};
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e;};
const btn=(label,fn,cls="secondary small-btn")=>{const e=node("button",label,cls);e.type="button";e.onclick=fn;return e;};
const badge=(text,cls="")=>node("span",text,"badge "+cls);
const amt=n=>Number.isSafeInteger(n)?(n/100).toFixed(2):"";
function parseAmount(v){const s=String(v).trim();if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(s))throw Error("Enter an INR amount with up to two decimal places.");const [a,b=""]=s.split("."),n=Number(a)*100+Number(b.padEnd(2,"0"));if(!Number.isSafeInteger(n)||n<=0||n>100000000000)throw Error("Enter a positive amount within the allowed limit.");return n;}
function message(e,text="",error=false){e.textContent=text;e.hidden=!text;e.className="notice"+(error?" error":"");}
function notice(text="",error=false){message($("message"),text,error);}
const tabs=[["overviewTab","overview"],["casesTab","cases"],["expensesTab","expenses"]];
let summary=null,period=null,tab="overview",current=null,detailSeq=0,caseSeq=0,expenseSeq=0,caseCursor=null,expenseCursor=null,caseRows=[],expenseRows=[],caseScope=null,loading=false,busy=false,editing=null,editorDirty=false,authorized=true;
function closePrint(){if($("printPreview").open)$("printPreview").close();$("printSheet").replaceChildren();}
function closeEditor(force=false){if(!force&&(busy||editorDirty&&!confirm("Discard unsaved changes?")))return;editing=null;editorDirty=false;$("editorFields").replaceChildren();message($("editorMessage"));if($("editor").open)$("editor").close();}
function clearDetail(){detailSeq++;current=null;$("caseDetail").hidden=true;$("detailContent").hidden=true;$("detailTitle").textContent="Booking ledger";$("detailSubtitle").textContent="";message($("detailMessage"));message($("refundNotice"));for(const id of ["detailMetrics","receiptTable","refundTable","invoiceBox","invoiceActions","linkedExpenseTable","contributionBox","auditTable"])$(id).replaceChildren();}
function clearSensitive(){authorized=false;summary=null;caseSeq++;expenseSeq++;caseRows=[];expenseRows=[];caseScope=null;clearDetail();closeEditor(true);closePrint();for(const id of ["cashMetrics","balanceMetrics","invoiceMetrics","categoryTable","caseTable","expenseTable"])$(id).replaceChildren();$("workspace").hidden=true;$("refresh").hidden=true;}
async function req(path="",method="GET",body){
 const token=sessionStorage.getItem("travellpartner_admin_token");
 if(!token){clearSensitive();const e=Error("Session expired or missing. Sign in through the Admin dashboard.");e.auth=true;throw e;}
 let r;try{r=await fetch(base+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},cache:"no-store",body:body===undefined?undefined:JSON.stringify(body)})}catch{throw Error("Unable to reach Accounts & Finance. Check your connection and retry.");}
 let d;try{d=await r.json()}catch{d={}}
 if(r.status===401||r.status===403){clearSensitive();const e=Error(r.status===401?"Session expired or missing. Sign in through the Admin dashboard.":"Super Admin access required.");e.auth=true;throw e;}
 if(!r.ok||!d.success)throw Error(d.message||"Request failed (HTTP "+r.status+").");if(!authorized){const e=Error("Session is unavailable. Sign in again.");e.auth=true;throw e;}return d;
}
function formField(key,label,value="",kind="text",opts={}){return {key,label,value,kind,...opts};}
function metrics(id,rows,cls="metric"){const p=$(id);p.replaceChildren();for(const [label,val,note] of rows){const d=node("div",undefined,cls);d.append(node("span",label),node("strong",val));if(note)d.append(node("span",note,"note"));p.append(d);}}
function table(id,headers,rows,empty="No records found."){
 const p=$(id),wrap=node("div",undefined,"table-wrap"),table=node("table"),head=node("thead"),tr=node("tr"),body=node("tbody");for(const h of headers){const th=node("th",h);th.scope="col";tr.append(th);}head.append(tr);table.append(head);
 if(!rows.length){const tr=node("tr"),td=node("td",empty,"empty");td.colSpan=headers.length;tr.append(td);body.append(tr);}
 else for(const row of rows){const tr=node("tr");for(const val of row){const td=node("td");if(val&&typeof val==="object"){if(Array.isArray(val)){const r=node("div",undefined,"row");r.append(...val);td.append(r);}else td.append(val);}else td.textContent=val===null||val===undefined||val===""?"—":String(val);tr.append(td);}body.append(tr);}
 table.append(body);wrap.append(table);p.replaceChildren(wrap);
}
function renderSummary(d){
 const f=d.cash,c=d.current;summary=d;period={from:d.from,to:d.to};
 $("periodCaption").textContent=date(d.from)+" – "+date(d.to)+" · current as at "+date(d.today);
 metrics("cashMetrics",[["Gross verified receipts",money(f.receipts_minor)],["Supplier payments",money(f.supplier_paid_minor)],["Customer refunds",money(f.refunds_minor)],["Non-supplier expenses",money(f.expenses_minor)],["Net recorded cash movement",money(f.net_movement_minor),"Not accounting profit"]]);
 metrics("balanceMetrics",[["Confirmed live bookings",c.confirmed_cases],["Gross verified receipts",money(c.gross_received_minor),"All live accepted cases"],["Refunds recorded",money(c.refunded_minor),c.cases_with_refunds+" cases"],["Net retained customer cash",money(c.retained_minor)],["Pending verification",money(c.pending_minor)],["Original booking balance",money(c.original_balance_minor),"Before refunds · confirmed only"]]);
 metrics("invoiceMetrics",[["Awaiting preparation",c.invoice_not_prepared],["Prepared drafts",c.invoice_drafts],["External invoices registered",c.registered_invoices]]);
 table("categoryTable",["Category","Records","Amount"],d.expense_categories.map(x=>[x.category,x.count,money(x.amount_minor)]),"No expenses recorded in this period.");
}
function setTab(next){tab=next;for(const [button,panel] of tabs){$(button).setAttribute("aria-selected",String(next===panel));$(panel).hidden=next!==panel;}}
async function showTab(next){if(busy||loading)return;setTab(next);if(next==="cases")await loadCases();else if(next==="expenses")await loadExpenses();}
function caseLabel(b){return b.booking_code||"Case #"+b.id+" · awaiting advance";}
function invoiceState(b){return b.external_reference?badge("External registered"):b.invoice_id?badge("Draft","draft"):b.confirmed_at?badge("Not prepared","warn"):badge("Unconfirmed","draft");}
function renderCases(){
 table("caseTable",["Booking / guest","Destination","Original value","Gross receipts","Refunded","Net retained","Invoice","Action"],caseRows.map(b=>[node("div",caseLabel(b)+" · "+b.customer_name),b.destination,money(b.total_minor),money(b.gross_received_minor),money(b.refunded_minor),money(b.retained_minor),invoiceState(b),btn("Open ledger",()=>openCase(b.id))]),"No live booking cases match the filters.");
 $("caseNext").hidden=caseCursor===null;$("caseMessage").textContent=caseRows.length+" case"+(caseRows.length===1?"":"s")+" loaded"+(caseCursor!==null?" · more available":"");
}
async function loadCases(append=false){
 const seq=++caseSeq;if(!append){caseScope={q:$("caseQuery").value.trim(),filter:$("caseFilter").value};caseRows=[];caseCursor=0;}const cursor=caseCursor;if(cursor===null)return;
 $("caseNext").disabled=true;$("caseMessage").textContent="Loading cases…";
 try{const d=await req("/cases?"+new URLSearchParams({...caseScope,after:String(cursor)}));if(seq!==caseSeq)return;if(!Array.isArray(d.items)||d.next_after!==null&&(!Number.isSafeInteger(d.next_after)||d.next_after<=cursor))throw Error("Invalid ledger page.");caseRows.push(...d.items);caseCursor=d.next_after;renderCases();}
 catch(e){if(seq!==caseSeq&&!e.auth)return;notice(e.message,true);$("caseMessage").textContent=e.auth?"":"Case list could not be refreshed.";if(!append)$("caseTable").replaceChildren();}finally{$("caseNext").disabled=false;}
}
function expenseCells(x,linked=false){return [date(x.paid_on),x.category,x.payee,x.description,...(linked?[]:[x.case_id?x.booking_code||"Case #"+x.case_id:"General expense"]),money(x.amount_minor),human(x.mode)+" · "+x.reference,x.voided_at?badge("Voided","void"):badge("Recorded"),x.voided_at?node("span",x.void_reason,"small muted"):btn("Correct entry",()=>openCorrection("expense",x))];}
function renderExpenses(){
 table("expenseTable",["Paid on","Category","Payee","Description","Booking","Amount","Mode / reference","Status","Correction"],expenseRows.map(r=>expenseCells(r)),"No expenses for this period.");
 $("expenseNext").hidden=expenseCursor===null;$("expenseMessage").textContent=expenseRows.length+" expense record"+(expenseRows.length===1?"":"s")+" loaded"+(expenseCursor!==null?" · more available":"");
}
async function loadExpenses(append=false){
 if(!period)return;const seq=++expenseSeq;if(!append){expenseRows=[];expenseCursor=0;}const cursor=expenseCursor;if(cursor===null)return;
 $("expenseNext").disabled=true;$("expenseMessage").textContent="Loading expenses…";
 try{const d=await req("/expenses?"+new URLSearchParams({...period,after:String(cursor)}));if(seq!==expenseSeq)return;if(!Array.isArray(d.items)||d.next_after!==null&&(!Number.isSafeInteger(d.next_after)||d.next_after<=cursor))throw Error("Invalid expense page.");expenseRows.push(...d.items);expenseCursor=d.next_after;renderExpenses();}
 catch(e){if(seq!==expenseSeq&&!e.auth)return;notice(e.message,true);$("expenseMessage").textContent=e.auth?"":"Expense list could not be refreshed.";if(!append)$("expenseTable").replaceChildren();}finally{$("expenseNext").disabled=false;}
}
function renderInvoice(d){
 const b=d.booking,i=d.invoice,p=$("invoiceBox"),actions=$("invoiceActions");p.replaceChildren();actions.replaceChildren();
 if(!b.confirmed_at||!b.booking_code){p.append(node("p","Invoice preparation is available once a live booking is confirmed.","muted"));return;}
 if(!i){p.append(node("p","No invoice preparation record yet. Use the accepted quotation to prepare a clearly marked internal draft.","muted"));actions.append(btn("Prepare draft",()=>openInvoice(null),"teal small-btn"));return;}
 p.append(badge(i.external_reference?"External invoice registered":"Preparation draft",i.external_reference?"":"draft"),node("p","Draft reference TP-DRAFT-"+i.id+" · Quote version "+i.snapshot.quote_version+" · Prepared "+date(i.prepared_on)),node("p","Billing: "+i.billing_name+(i.billing_address?" · "+i.billing_address:"")),node("p","Accepted quotation total: "+money(i.snapshot.total_minor)));
 if(i.snapshot.net_minor===null)p.append(node("p","Recorded tax breakdown is incomplete or inconsistent. Obtain the correct breakdown from your accountant before issuing an invoice.","notice"));
 else p.append(node("p","Recorded net value "+money(i.snapshot.net_minor)+" · GST "+money(i.snapshot.gst_minor)+" · TCS "+money(i.snapshot.tcs_minor),"muted small"));
 actions.append(btn("Print draft",()=>printInvoice(b,i)));
 if(i.external_reference){p.append(node("strong","External reference: "+i.external_reference),node("p","Issued "+date(i.external_issued_on)+" · Registered total "+money(i.external_total_minor)));if(i.external_total_minor!==i.snapshot.total_minor)p.append(node("p","External invoice total differs from accepted booking value. Reconcile with your accountant. Booking value was not changed.","notice"));actions.append(btn("Correct registration",()=>openCorrection("invoice",i)));}
 else actions.append(btn("Edit billing details",()=>openInvoice(i)),btn("Register issued invoice",()=>openRegister(i),"teal small-btn"));
 p.append(node("p","The printable document remains an internal draft, not an official invoice. Registration does not generate or cancel an external invoice.","footnote"));
}
function renderDetail(d){
 current=d;const b=d.booking;$("detailTitle").textContent=caseLabel(b);$("detailSubtitle").textContent=b.customer_name+" · "+(b.destination||"Not specified");
 $("bookingLink").href="bookings.html";metrics("detailMetrics",[["Original booking value",money(b.total_minor)],["Verified receipts",money(b.gross_received_minor)],["Recorded refunds",money(b.refunded_minor)],["Net retained",money(b.retained_minor)],["Original balance (pre-refund)",money(b.original_balance_minor)],["Pending verification",money(b.pending_minor)],["Linked non-supplier expenses",money(b.direct_expenses_minor)]],"");
 message($("refundNotice"),b.retained_minor>b.total_minor?"Net retained customer cash exceeds the original booking value. Reconcile with your accountant before further collection.":b.refunded_minor>0?"Refund recorded. The net cash retained is shown separately. The original contractual booking value and status are not automatically revised; confirm the actual balance before requesting other payments.":"");
 table("receiptTable",["Paid on","Verified amount","Mode / reference","Refunded","Refundable amount","Action"],d.payments.map(p=>[date(p.paid_on),money(p.amount_minor),human(p.mode)+" · "+p.transaction_reference,money(p.refunded_minor),money(p.available_minor),btn("Payment acknowledgement",()=>printReceipt(b,p))]),"No verified customer receipts.");
 const available=d.payments.filter(p=>p.available_minor>0);$("addRefund").disabled=!available.length;$("addRefund").onclick=()=>openRefund();
 table("refundTable",["Refund date","Payment","Amount","Mode / reference","Reason","Status","Correction"],d.refunds.map(r=>[date(r.refunded_on),"Receipt #"+r.payment_id,money(r.amount_minor),human(r.mode)+" · "+r.reference,r.reason,r.voided_at?badge("Voided","void"):badge("Recorded"),r.voided_at?node("span",r.void_reason,"small muted"):btn("Correct entry",()=>openCorrection("refund",r))]),"No refunds recorded.");
 renderInvoice(d);
 $("addLinkedExpense").disabled=!b.confirmed_at||!b.booking_code;$("addLinkedExpense").onclick=()=>openExpense(b);
 table("linkedExpenseTable",["Paid on","Category","Payee","Description","Amount","Mode / reference","Status","Correction"],d.expenses.map(x=>expenseCells(x,true)),"No booking-linked expenses.");
 const estimate=d.contribution,box=$("contributionBox");box.replaceChildren();
 if(estimate?.available){box.className="detail-grid";metrics("contributionBox",[["Recorded net sales",money(estimate.net_sales_minor)],["Reviewed supplier cost",money(estimate.supplier_cost_minor)],["Linked direct expenses",money(estimate.direct_expenses_minor)],["Estimated contribution",money(estimate.estimated_contribution_minor)]],"metric");box.append(node("p","Excludes general expenses, tax recoverability and other accounting adjustments. This is not accounting profit.","footnote"));}else{box.className="";box.append(node("p",estimate?.reason||"Contribution estimate unavailable.","muted"));}
 table("auditTable",["At (IST)","Record","Action","Summary","Actor"],d.history.map(x=>[stamp(x.created_at),human(x.entity_type)+" #"+x.entity_id,human(x.action),x.summary,x.actor]),"No accounts changes yet.");
 $("detailContent").hidden=false;$("caseDetail").hidden=false;
}
async function openCase(id,scroll=true){
 const seq=++detailSeq;current=null;$("caseDetail").hidden=false;$("detailContent").hidden=true;message($("detailMessage"),"Loading ledger…");
 try{const d=await req("/cases/"+id);if(seq!==detailSeq)return;renderDetail(d);message($("detailMessage"));if(scroll)$("caseDetail").scrollIntoView({behavior:"smooth",block:"start"});}
 catch(e){if(seq!==detailSeq&&!e.auth)return;if(e.auth)notice(e.message,true);else message($("detailMessage"),e.message,true);}
}
async function refresh(useInputs=false,loadView=true){
 if(loading)return false;loading=true;$("refresh").disabled=true;$("applyDates").disabled=true;
 const requested=useInputs||!period?{from:$("from").value,to:$("to").value}:period;
 try{const d=await req("?"+new URLSearchParams(requested));renderSummary(d);$("workspace").hidden=false;$("refresh").hidden=false;notice();if(loadView){if(tab==="cases")await loadCases();if(tab==="expenses")await loadExpenses();}return authorized;}
 catch(e){notice(e.message,true);if(!summary||e.auth)$("workspace").hidden=true;return false;}finally{loading=false;$("refresh").disabled=false;$("applyDates").disabled=false;}
}
function renderField(f){
 const l=node("label",f.label,f.wide?"wide":"");let e;
 if(f.kind==="checkbox"){l.className="check wide";l.textContent="";e=node("input");e.type="checkbox";e.checked=Boolean(f.value);l.append(e,node("span",f.label));}
 else if(f.kind==="select"){e=node("select");for(const item of f.options){const [v,label]=Array.isArray(item)?item:[item,item],o=node("option",label);o.value=String(v);e.append(o);}e.value=String(f.value??"");l.append(e);}
 else{e=node(f.kind==="textarea"?"textarea":"input");if(f.kind!=="textarea")e.type=f.kind==="amount"?"text":f.kind;e.value=f.value??"";if(f.kind==="amount")e.inputMode="decimal";if(f.kind==="date")e.max=today();if(f.max)e.maxLength=f.max;l.append(e);}
 e.id="field-"+f.key;e.required=Boolean(f.required);e.setAttribute("aria-label",f.label);if(f.help)l.append(node("span",f.help,"field-help"));$("editorFields").append(l);return e;
}
function editor(title,desc,fields,path,method,convert,saveLabel="Save record"){
 if(busy||editing)return;$("editorTitle").textContent=title;$("editorDescription").textContent=desc;$("editorFields").replaceChildren();message($("editorMessage"));$("saveEditor").textContent=saveLabel;editorDirty=false;
 const controls=Object.fromEntries(fields.map(f=>[f.key,{f,el:renderField(f)}]));editing={controls,path,method,convert,caseId:tab==="cases"?current?.booking.id||null:null};$("editor").showModal();
}
const f=formField;
function openRefund(){
 if(!current)return;const b=current.booking,available=current.payments.filter(p=>p.available_minor>0);if(!available.length)return;
 editor("Record completed refund","Only record a refund that has already reached the customer. This does not send money or cancel a booking.",[
  f("payment_id","Verified receipt",String(available[0].id),"select",{wide:true,options:available.map(p=>[p.id,"#"+p.id+" · "+date(p.paid_on)+" · "+money(p.available_minor)+" remaining"])}),
  f("amount_minor","Refund amount (INR)","","amount",{required:true}),f("refunded_on","Refund date",today(),"date",{required:true}),
  f("mode","Refund mode","bank_transfer","select",{options:modes}),f("reference","Refund transaction reference","","text",{required:true,max:150}),f("reason","Reason","","textarea",{required:true,max:2000,wide:true}),
  f("already_refunded","I confirm this refund has already been completed. No money will be transferred by CRM.",false,"checkbox",{required:true})
 ],"/cases/"+b.id+"/refunds","POST",v=>({...v,payment_id:Number(v.payment_id)}),"Record completed refund");
}
function openExpense(booking=null){
 editor("Record "+(booking?"booking-linked":"general")+" expense","Only record an actual non-supplier payment. Supplier costs and supplier payments belong in Supplier & DMC Management.",[
  f("category","Category","Office","select",{options:categories}),f("payee","Payee / vendor","","text",{required:true,max:200}),
  f("description","Expense description","","textarea",{wide:true,required:true,max:2000}),f("amount_minor","Paid amount (INR)","","amount",{required:true}),f("paid_on","Paid on",today(),"date",{required:true}),
  f("mode","Payment mode","bank_transfer","select",{options:modes}),f("reference","Payment reference","","text",{required:true,max:150}),
  f("already_paid","I confirm the expense has already been paid.",false,"checkbox",{required:true}),f("not_supplier","This payment is not already recorded in the supplier ledger.",false,"checkbox",{required:true})
 ],"/expenses","POST",v=>({...v,case_id:booking?.id??null}),"Record expense");
}
function openInvoice(i){
 const b=current.booking;editor(i?"Edit draft billing details":"Prepare invoice draft","The draft copies the accepted quotation value and recorded tax information. It is not an official invoice and cannot request payment.",[
 f("billing_name","Billing name",i?.billing_name||b.customer_name,"text",{required:true,max:200,wide:true}),f("billing_address","Billing address",i?.billing_address||"","textarea",{max:1200,wide:true})
 ],"/cases/"+b.id+"/invoice",i?"PUT":"POST",v=>({...v,...(i?{revision:i.revision}:{})}),i?"Save draft details":"Prepare draft");
}
function openRegister(i){
 const b=current.booking;editor("Register externally issued invoice","Enter the actual document reference issued outside this CRM. The reference does not create an official invoice or change the booking value.",[
 f("external_reference","External invoice reference","","text",{wide:true,required:true,max:150}),f("external_issued_on","Issue date",today(),"date",{required:true}),f("external_total_minor","Actual invoice total (INR)",amt(i.snapshot.total_minor),"amount",{required:true}),
 f("issued_externally","I confirm the official invoice has already been issued outside this CRM.",false,"checkbox",{required:true})
 ],"/cases/"+b.id+"/invoice/register","PUT",v=>({...v,revision:i.revision}),"Register issued invoice");
}
function openCorrection(kind,r){
 const desc=kind==="invoice"?"Remove an incorrect reference from CRM registration only. This does not cancel or void the actual invoice.":"Void an incorrect ledger entry only. This does not reverse money movement or create a refund.";
 const path=kind==="invoice"?"/cases/"+current.booking.id+"/invoice/clear-registration":kind==="refund"?"/cases/"+current.booking.id+"/refunds/"+r.id+"/void":"/expenses/"+r.id+"/void";
 editor("Correct "+(kind==="invoice"?"invoice registration":kind+" record"),desc,[f("reason","Correction reason","","textarea",{wide:true,required:true,max:2000}),f("correction_confirmed","I confirm this is correcting the CRM record only.",false,"checkbox",{required:true})],path,"PUT",v=>({...v,...(kind==="invoice"?{revision:r.revision}:{})}),"Save correction");
}
async function submitEditor(event){
 event.preventDefault();if(!editing||busy)return;const e=editing;message($("editorMessage"));
 try{
  const values={};for(const [key,{f,el}] of Object.entries(e.controls))values[key]=f.kind==="checkbox"?el.checked:f.kind==="amount"?parseAmount(el.value):el.value;
  const body=e.convert(values);busy=true;$("saveEditor").disabled=true;$("cancelEditor").disabled=true;
  await req(e.path,e.method,body);
  closeEditor(true);const ok=await refresh(false,true);if(e.caseId&&authorized)await openCase(e.caseId,false);if(ok&&authorized)notice("Record saved successfully.");else if(authorized)notice("Record saved. Refresh the dashboard to see the latest figures.",true);
 }catch(err){if(err.auth){notice(err.message,true);}else message($("editorMessage"),err.message,true);}
 finally{busy=false;$("saveEditor").disabled=false;$("cancelEditor").disabled=false;}
}
function paperHeader(title,ref,issuer="Travellpartner"){
 const p=$("printSheet");p.replaceChildren();const head=node("div",undefined,"paper-header"),left=node("div"),right=node("div");
 left.append(node("div",issuer,"paper-brand"),node("div","Travellpartner · Explore · Experience · Enjoy","paper-ref"));right.append(node("div",title,"paper-title"),node("div",ref,"paper-ref"));head.append(left,right);p.append(head);return p;
}
function paperRows(p,rows){
 const t=node("table"),body=node("tbody");for(const [label,v,important] of rows){const tr=node("tr"),a=node("td",label),b=node("td",v,important?"paper-total":"");tr.append(a,b);body.append(tr);}t.append(body);p.append(t);
}
function printReceipt(b,r){
 const p=paperHeader("PAYMENT ACKNOWLEDGEMENT","TP-RCPT-"+String(r.id).padStart(6,"0"));
 p.append(node("p","Customer: "+b.customer_name+" · "+caseLabel(b),"paper-detail"),node("p","Destination: "+(b.destination||"Not specified"),"paper-detail"));
 paperRows(p,[["Payment received on",date(r.paid_on)],["Payment mode",human(r.mode)],["Transaction reference",r.transaction_reference],["Verified on",stamp(r.reviewed_at)],["Gross verified receipt",money(r.amount_minor),true],["Recorded refunds against this receipt",money(r.refunded_minor)],["Net retained against this receipt",money(r.available_minor),true]]);
 p.append(node("p","Generated "+date(today())+" from verified CRM payment records. Not a tax invoice or evidence of a refund transfer. Refund totals reflect the current ledger at generation time.","paper-warning"));$("printPreview").showModal();
}
function printInvoice(b,i){
 const s=i.snapshot,p=paperHeader("INVOICE PREPARATION DRAFT","TP-DRAFT-"+i.id,s.company_name);
 p.append(node("p",[s.company_address,s.company_email,s.company_phone].filter(Boolean).join("\n"),"paper-meta"),node("h3","Bill to"),node("p",i.billing_name+(i.billing_address?"\n"+i.billing_address:""),"paper-detail"),node("p",caseLabel(b)+" · "+s.destination+" "+s.duration+" · Accepted quote V"+s.quote_version));
 const rows=[];if(s.net_minor!==null){rows.push(["Recorded value before GST/TCS",money(s.net_minor)],["Recorded GST",money(s.gst_minor)],["Recorded TCS",money(s.tcs_minor)]);}else p.append(node("p","Recorded tax breakdown unavailable; accountant review required.","paper-warning"));
 rows.push(["Accepted booking value",money(s.total_minor),true]);paperRows(p,rows);
 if(i.external_reference)p.append(node("p","External invoice registered: "+i.external_reference+" · "+date(i.external_issued_on)+". This draft is not a copy of that issued document.","paper-meta"));
 p.append(node("p","DRAFT ONLY · NOT A TAX INVOICE · NOT FOR COLLECTION. Based on accepted quotation records. Review issuer, billing and tax information with your accountant before issuing an official invoice.","paper-warning"));$("printPreview").showModal();
}
for(const [button,panel] of tabs)$(button).onclick=()=>showTab(panel);
$("showInvoices").onclick=()=>showTab("cases");$("showExpenses").onclick=()=>showTab("expenses");
$("dateForm").addEventListener("submit",e=>{e.preventDefault();refresh(true);});
$("month").onclick=()=>{$("from").value=today().slice(0,7)+"-01";$("to").value=today();refresh(true);};
$("refresh").onclick=async()=>{const id=current?.booking.id;await refresh(false);if(id&&authorized)await openCase(id,false);};
$("caseSearchForm").addEventListener("submit",e=>{e.preventDefault();clearDetail();loadCases();});$("caseNext").onclick=()=>loadCases(true);$("expenseNext").onclick=()=>loadExpenses(true);
$("closeDetail").onclick=clearDetail;$("addExpense").onclick=()=>openExpense();$("cancelEditor").onclick=()=>closeEditor();
$("editorForm").addEventListener("submit",submitEditor);$("editorForm").addEventListener("input",()=>{editorDirty=true;});
$("editor").addEventListener("cancel",e=>{e.preventDefault();closeEditor();});
$("printPreview").addEventListener("close",()=>{$("printSheet").replaceChildren();});$("closePrint").onclick=closePrint;$("printDocument").onclick=()=>{if($("printPreview").open)window.print();};
$("from").value=today().slice(0,7)+"-01";$("to").value=today();$("from").max=today();$("to").max=today();
refresh(true,false).then(async ok=>{const id=Number(new URL(location.href).searchParams.get("case"));if(ok&&Number.isSafeInteger(id)&&id>0){await showTab("cases");await openCase(id);}});
