import {granted} from "./employee-permissions.js";
// Super Admin-only Accounts & Finance. No transfer/refund, cancellation, or tax-invoice issuance.
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail=(message,status=400)=>reply({success:false,message},status);
const MODES=["upi","bank_transfer","card","cash","other"];
const CATEGORIES=["Office","Marketing","Salaries","Software / subscriptions","Bank / payment fees","Local administration","Other non-supplier"];
const MAX=100000000000;
const live="c.is_test=0 AND (c.booking_code IS NULL OR c.booking_code NOT LIKE 'TP-TEST-%')";
const confirmed=live+" AND c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL";
const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const isDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const positive=v=>Number.isSafeInteger(v)&&v>0;
class Invalid extends Error{}
const amount=v=>{if(!positive(v)||v>MAX)throw new Invalid("Enter a positive INR amount within the allowed limit.");return v;};
function str(v,max,name,required=true){if(typeof v!=="string"||v.length>max||/\u0000/.test(v)||(required&&!v.trim()))throw new Invalid("Enter a valid "+name+" (max "+max+" characters).");return v.trim()}
function checkDate(v,label){if(!isDate(v)||v>today())throw new Invalid("Enter a valid "+label+" on or before today.");return v}
function choice(v,list,label){if(!list.includes(v))throw new Invalid("Select a valid "+label+".");return v}
function rev(v){if(!positive(v)||v>=100000000)throw new Invalid("Reload the invoice record.");return v}
function range(url){
 const d=today(),from=url.searchParams.get("from")??d.slice(0,7)+"-01",to=url.searchParams.get("to")??d;
 if(!isDate(from)||!isDate(to)||from>to||to>d||Date.parse(to)-Date.parse(from)>365*86400000)throw new Invalid("Choose a date range up to 366 days, ending today or earlier.");
 return [from,to];
}
function after(url){const raw=url.searchParams.get("after")??"0",v=Number(raw);if(!/^\d+$/.test(raw)||!Number.isSafeInteger(v)||v<0)throw new Invalid("Invalid page.");return v}
async function read(request){
 const reader=request.body?.getReader();if(!reader)throw new Invalid("Request body required.");
 const decoder=new TextDecoder();let raw="",bytes=0;
 while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>18000){await reader.cancel();throw new Invalid("Request is too large.");}raw+=decoder.decode(value,{stream:true});}
 raw+=decoder.decode();let b;try{b=JSON.parse(raw)}catch{throw new Invalid("Invalid request JSON.")}if(!b||typeof b!=="object"||Array.isArray(b))throw new Invalid("Invalid request.");return b;
}
async function all(db,q,...args){return (await db.prepare(q).bind(...args).all()).results}
const caseSelect=`SELECT c.id,c.lead_id,c.booking_code,c.confirmed_at,c.accepted_at,c.total_minor,c.quotation_version_id,
 l.customer_name,l.destination,
 COALESCE((SELECT SUM(p.amount_minor) FROM crm_booking_payments p WHERE p.case_id=c.id AND p.status='verified'),0) AS gross_received_minor,
 COALESCE((SELECT SUM(p.amount_minor) FROM crm_booking_payments p WHERE p.case_id=c.id AND p.status='pending'),0) AS pending_minor,
 COALESCE((SELECT SUM(r.amount_minor) FROM crm_finance_refunds r WHERE r.case_id=c.id AND r.voided_at IS NULL),0) AS refunded_minor,
 COALESCE((SELECT SUM(x.amount_minor) FROM crm_finance_expenses x WHERE x.case_id=c.id AND x.voided_at IS NULL),0) AS direct_expenses_minor,
 i.id AS invoice_id,i.external_reference,i.external_issued_on
 FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id LEFT JOIN crm_finance_invoices i ON i.case_id=c.id`;
function normalize(row){return {...row,retained_minor:row.gross_received_minor-row.refunded_minor,original_balance_minor:Math.max(0,row.total_minor-row.gross_received_minor)}}
function paged(rows){return {items:rows.slice(0,100),next_after:rows.length>100?rows[99].id:null}}
const auditNew=(db,actor,table,type,caseId,action,summary)=>db.prepare("INSERT INTO crm_finance_audit(case_id,entity_type,entity_id,action,summary,actor) SELECT ?,?,id,?,?,? FROM "+table+" WHERE id=last_insert_rowid() AND changes()=1").bind(caseId,type,action,summary,actor);
const auditExisting=(db,actor,caseId,type,id,action,summary)=>db.prepare("INSERT INTO crm_finance_audit(case_id,entity_type,entity_id,action,summary,actor) SELECT ?,?,?,?,?,? WHERE changes()=1").bind(caseId,type,id,action,summary,actor);
async function write(db,statement,audit){
 const result=await db.batch([statement,audit]);
 if(result[0].meta.changes!==1)return fail("Record changed, is unavailable, or amount exceeds the available verified payment. Refresh and retry.",409);
 if(result[1].meta.changes!==1)throw Error("Audit write failed");
 return reply({success:true});
}
const refundGuard="EXISTS(SELECT 1 FROM crm_booking_cases c WHERE c.id=crm_finance_refunds.case_id AND "+live+")";
const expenseGuard="(case_id IS NULL OR EXISTS(SELECT 1 FROM crm_booking_cases c WHERE c.id=crm_finance_expenses.case_id AND "+confirmed+"))";
const invoiceGuard="EXISTS(SELECT 1 FROM crm_booking_cases c WHERE c.id=crm_finance_invoices.case_id AND "+confirmed+")";
async function summary(db,url){
 const [from,to]=range(url);
 const params=[from,to];
 const queries=[
  db.prepare(`SELECT COALESCE(SUM(p.amount_minor),0) AS receipts_minor FROM crm_booking_payments p JOIN crm_booking_cases c ON c.id=p.case_id WHERE ${live} AND p.status='verified' AND p.paid_on BETWEEN ? AND ?`).bind(...params),
  db.prepare(`SELECT COALESCE(SUM(p.amount_minor),0) AS supplier_paid_minor FROM crm_supplier_payments p JOIN crm_supplier_installments i ON i.id=p.installment_id JOIN crm_supplier_services s ON s.id=i.service_id JOIN crm_booking_cases c ON c.id=s.case_id WHERE ${confirmed} AND s.status!='voided' AND i.voided_at IS NULL AND p.voided_at IS NULL AND p.paid_on BETWEEN ? AND ?`).bind(...params),
  db.prepare(`SELECT COALESCE(SUM(r.amount_minor),0) AS refunds_minor FROM crm_finance_refunds r JOIN crm_booking_cases c ON c.id=r.case_id WHERE ${live} AND r.voided_at IS NULL AND r.refunded_on BETWEEN ? AND ?`).bind(...params),
  db.prepare(`SELECT COALESCE(SUM(x.amount_minor),0) AS expenses_minor,COALESCE(SUM(CASE WHEN x.case_id IS NULL THEN x.amount_minor ELSE 0 END),0) AS general_expenses_minor FROM crm_finance_expenses x LEFT JOIN crm_booking_cases c ON c.id=x.case_id WHERE (x.case_id IS NULL OR (${confirmed})) AND x.voided_at IS NULL AND x.paid_on BETWEEN ? AND ?`).bind(...params),
  db.prepare(`WITH records AS (${caseSelect} WHERE ${live}) SELECT COUNT(*) AS accepted_cases,
   COALESCE(SUM(booking_code IS NOT NULL AND confirmed_at IS NOT NULL),0) AS confirmed_cases,
   COALESCE(SUM(gross_received_minor),0) AS gross_received_minor,COALESCE(SUM(refunded_minor),0) AS refunded_minor,
   COALESCE(SUM(pending_minor),0) AS pending_minor,
   COALESCE(SUM(CASE WHEN booking_code IS NOT NULL AND confirmed_at IS NOT NULL THEN MAX(0,total_minor-gross_received_minor) ELSE 0 END),0) AS original_balance_minor,
   COALESCE(SUM(refunded_minor>0),0) AS cases_with_refunds,
   COALESCE(SUM(CASE WHEN booking_code IS NOT NULL AND confirmed_at IS NOT NULL AND invoice_id IS NULL THEN 1 ELSE 0 END),0) AS invoice_not_prepared,
   COALESCE(SUM(invoice_id IS NOT NULL AND external_reference IS NULL),0) AS invoice_drafts,
   COALESCE(SUM(external_reference IS NOT NULL),0) AS registered_invoices FROM records`),
  db.prepare(`SELECT x.category,COUNT(*) AS count,SUM(x.amount_minor) AS amount_minor FROM crm_finance_expenses x LEFT JOIN crm_booking_cases c ON c.id=x.case_id WHERE (x.case_id IS NULL OR (${confirmed})) AND x.voided_at IS NULL AND x.paid_on BETWEEN ? AND ? GROUP BY x.category ORDER BY amount_minor DESC`).bind(...params)
 ];
 const results=(await db.batch(queries)).map(x=>x.results);
 const cash=Object.assign({},...results.slice(0,4).map(x=>x[0]));
 cash.net_movement_minor=cash.receipts_minor-cash.supplier_paid_minor-cash.refunds_minor-cash.expenses_minor;
 const current=results[4][0];current.retained_minor=current.gross_received_minor-current.refunded_minor;
 return reply({success:true,from,to,today:today(),cash,current,expense_categories:results[5],categories:CATEGORIES,modes:MODES});
}
async function cases(db,url){
 const cursor=after(url),q=str(url.searchParams.get("q")??"",200,"search",false),filter=url.searchParams.get("filter")??"";
 if(!["","confirmed","unconfirmed","refund","invoice_missing","invoice_draft","registered"].includes(filter))throw new Invalid("Invalid booking filter.");
 const condition=({"confirmed":"c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL","unconfirmed":"c.booking_code IS NULL OR c.confirmed_at IS NULL","refund":"EXISTS(SELECT 1 FROM crm_finance_refunds r WHERE r.case_id=c.id AND r.voided_at IS NULL)","invoice_missing":"c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL AND i.id IS NULL","invoice_draft":"i.id IS NOT NULL AND i.external_reference IS NULL","registered":"i.external_reference IS NOT NULL"})[filter]||"1=1";
 const rows=await all(db,caseSelect+" WHERE "+live+" AND c.id>? AND ("+condition+") AND (?='' OR instr(lower(COALESCE(c.booking_code,'')),lower(?))>0 OR instr(lower(COALESCE(l.customer_name,'')),lower(?))>0 OR instr(lower(COALESCE(l.destination,'')),lower(?))>0 OR CAST(c.id AS TEXT)=?) ORDER BY c.id LIMIT 101",cursor,q,q,q,q,q);
 const p=paged(rows.map(normalize));return reply({success:true,...p});
}
const invoiceData=row=>row?{...row,snapshot:JSON.parse(row.snapshot_json),snapshot_json:undefined}:null;
async function caseDetail(db,id){
 const results=(await db.batch([
  db.prepare(caseSelect+" WHERE "+live+" AND c.id=?").bind(id),
  db.prepare(`SELECT p.id,p.amount_minor,p.mode,p.transaction_reference,p.paid_on,p.reviewed_at,
  COALESCE((SELECT SUM(r.amount_minor) FROM crm_finance_refunds r WHERE r.payment_id=p.id AND r.voided_at IS NULL),0) AS refunded_minor
  FROM crm_booking_payments p JOIN crm_booking_cases c ON c.id=p.case_id WHERE p.case_id=? AND p.status='verified' AND ${live} ORDER BY p.id DESC LIMIT 501`).bind(id),
  db.prepare("SELECT r.* FROM crm_finance_refunds r JOIN crm_booking_cases c ON c.id=r.case_id WHERE r.case_id=? AND "+live+" ORDER BY r.id DESC LIMIT 501").bind(id),
  db.prepare("SELECT i.* FROM crm_finance_invoices i JOIN crm_booking_cases c ON c.id=i.case_id WHERE i.case_id=? AND "+confirmed).bind(id),
  db.prepare("SELECT id,category,payee,description,amount_minor,paid_on,mode,reference,voided_at,void_reason FROM crm_finance_expenses WHERE case_id=? ORDER BY id DESC LIMIT 501").bind(id),
  db.prepare("SELECT entity_type,entity_id,action,summary,actor,created_at FROM crm_finance_audit WHERE case_id=? ORDER BY id DESC LIMIT 50").bind(id),
  db.prepare(`SELECT v.package_snapshot,v.currency,v.selling_price_minor,COALESCE(r.reviewed,0) AS reviewed,
  (SELECT COUNT(*) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status!='voided') AS service_count,
  (SELECT COUNT(*) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status='planned') AS planned_count,
  COALESCE((SELECT SUM(s.cost_minor) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status!='voided'),0) AS supplier_cost_minor
  FROM crm_booking_cases c JOIN crm_quotation_versions v ON v.id=c.quotation_version_id LEFT JOIN crm_supplier_costing_reviews r ON r.case_id=c.id WHERE c.id=? AND ${confirmed}`).bind(id)
 ])).map(r=>r.results);
 const b=results[0][0]?normalize(results[0][0]):null;if(!b)return fail("Live booking case not found.",404);
 if(results[1].length>500||results[2].length>500||results[4].length>500)return fail("Booking ledger exceeds the supported detail size. Contact support for an export.",422);
 return reply({success:true,booking:b,payments:results[1].map(p=>({...p,available_minor:p.amount_minor-p.refunded_minor})),refunds:results[2],invoice:invoiceData(results[3][0]),expenses:results[4],history:results[5],contribution:contribution(b,results[6][0])});
}
function contribution(b,r){
 const unavailable=reason=>({available:false,reason});
 if(!r)return unavailable("Only confirmed live bookings can have a contribution estimate.");
 if(b.refunded_minor>0)return unavailable("Refund recorded. Reconcile the revised contractual and tax amounts before estimating contribution.");
 if(!r.reviewed||r.service_count<1||r.planned_count>0)return unavailable("Complete and review supplier costing before estimating contribution.");
 let p;try{p=JSON.parse(r.package_snapshot)?.pricing}catch{}
 if(r.currency!=="INR"||r.selling_price_minor!==b.total_minor||!p||![p.gst_minor,p.tcs_minor,p.subtotal_minor].every(v=>Number.isSafeInteger(v)&&v>=0)||p.subtotal_minor<p.gst_minor||p.subtotal_minor+p.tcs_minor!==b.total_minor)return unavailable("Recorded quotation tax totals are incomplete or inconsistent.");
 const net=b.total_minor-p.gst_minor-p.tcs_minor,estimate=net-r.supplier_cost_minor-b.direct_expenses_minor;
 if(!Number.isSafeInteger(estimate))return unavailable("Amount exceeds the supported estimate range.");
 return {available:true,net_sales_minor:net,supplier_cost_minor:r.supplier_cost_minor,direct_expenses_minor:b.direct_expenses_minor,estimated_contribution_minor:estimate};
}
async function recordRefund(db,id,b,actor="admin"){
 if(b.already_refunded!==true)throw new Invalid("Confirm this refund has already been made. This action does not transfer money.");
 if(!positive(b.payment_id))throw new Invalid("Select a verified payment.");
 const amt=amount(b.amount_minor),date=checkDate(b.refunded_on,"refund date"),mode=choice(b.mode,MODES,"refund mode"),ref=str(b.reference,150,"refund reference"),reason=str(b.reason,2000,"reason");
 const stmt=db.prepare(`INSERT INTO crm_finance_refunds(case_id,payment_id,amount_minor,refunded_on,mode,reference,reason,recorded_by)
 SELECT c.id,p.id,?,?,?,?,?,? FROM crm_booking_cases c JOIN crm_booking_payments p ON p.case_id=c.id
 WHERE c.id=? AND ${live} AND p.id=? AND p.status='verified' AND p.paid_on<=?
 AND ?<=p.amount_minor-COALESCE((SELECT SUM(r.amount_minor) FROM crm_finance_refunds r WHERE r.payment_id=p.id AND r.voided_at IS NULL),0)`)
 .bind(amt,date,mode,ref,reason,actor,id,b.payment_id,date,amt);
 return write(db,stmt,auditNew(db,actor,"crm_finance_refunds","refund",id,"recorded","Recorded already-completed customer refund."));
}
async function voidRefund(db,id,rid,b,actor="admin"){
 if(b.correction_confirmed!==true)throw new Invalid("Confirm this is a ledger correction, not a reversal of a real transfer.");
 const reason=str(b.reason,2000,"correction reason");
 const stmt=db.prepare("UPDATE crm_finance_refunds SET voided_at=CURRENT_TIMESTAMP,voided_by=?,void_reason=? WHERE id=? AND case_id=? AND voided_at IS NULL AND "+refundGuard).bind(actor,reason,rid,id);
 return write(db,stmt,auditExisting(db,actor,id,"refund",rid,"voided",reason));
}
async function expenses(db,url){
 const [from,to]=range(url),cursor=after(url);
 const rows=await all(db,`SELECT x.*,c.booking_code,l.customer_name FROM crm_finance_expenses x LEFT JOIN crm_booking_cases c ON c.id=x.case_id LEFT JOIN crm_leads l ON l.id=c.lead_id WHERE (x.case_id IS NULL OR (${confirmed})) AND x.id>? AND x.paid_on BETWEEN ? AND ? ORDER BY x.id LIMIT 101`,cursor,from,to);
 return reply({success:true,...paged(rows)});
}
async function recordExpense(db,b,actor="admin"){
 if(b.already_paid!==true||b.not_supplier!==true)throw new Invalid("Confirm actual payment and that it is not already in the supplier ledger.");
 const id=b.case_id===null?null:b.case_id;if(id!==null&&!positive(id))throw new Invalid("Choose a confirmed live booking or general expense.");
 const category=choice(b.category,CATEGORIES,"expense category"),payee=str(b.payee,200,"payee"),description=str(b.description,2000,"description"),amt=amount(b.amount_minor),date=checkDate(b.paid_on,"payment date"),mode=choice(b.mode,MODES,"payment mode"),ref=str(b.reference,150,"payment reference");
 const stmt=db.prepare("INSERT INTO crm_finance_expenses(case_id,category,payee,description,amount_minor,paid_on,mode,reference,recorded_by) SELECT ?,?,?,?,?,?,?,?,? WHERE (? IS NULL OR EXISTS(SELECT 1 FROM crm_booking_cases c WHERE c.id=? AND "+confirmed+"))").bind(id,category,payee,description,amt,date,mode,ref,actor,id,id);
 return write(db,stmt,auditNew(db,actor,"crm_finance_expenses","expense",id,"recorded","Recorded already-paid non-supplier expense."));
}
async function voidExpense(db,id,b,actor="admin"){
 if(b.correction_confirmed!==true)throw new Invalid("Confirm this is a ledger correction, not a reversal of a real transfer.");
 const reason=str(b.reason,2000,"correction reason"),x=await db.prepare("SELECT case_id FROM crm_finance_expenses WHERE id=? AND "+expenseGuard).bind(id).first();
 if(!x)return fail("Expense not found.",404);
 return write(db,db.prepare("UPDATE crm_finance_expenses SET voided_at=CURRENT_TIMESTAMP,voided_by=?,void_reason=? WHERE id=? AND voided_at IS NULL AND "+expenseGuard).bind(actor,reason,id),auditExisting(db,actor,x.case_id,"expense",id,"voided",reason));
}
// Copy only quote-derived business amounts and sanitized issuer display fields, never bank/QR or photos.
function quoteSnapshot(row){
 if(row.currency!=="INR"||!positive(row.total_minor)||row.selling_price_minor!==row.total_minor)throw new Invalid("Accepted quotation total or currency does not match the booking. Review the source quotation.");
 let p;try{p=JSON.parse(row.package_snapshot)}catch{throw new Invalid("Unable to read accepted quotation.")}
 const x=p?.pricing??{},valid=[x.gst_minor,x.tcs_minor,x.subtotal_minor].every(v=>Number.isSafeInteger(v)&&v>=0)&&x.subtotal_minor>=x.gst_minor&&x.subtotal_minor+x.tcs_minor===row.total_minor;
 const company=p?.company_information??{},safe=(v,max)=>typeof v==="string"?v.replace(/\u0000/g,"").slice(0,max):"";
 return {currency:"INR",total_minor:row.total_minor,net_minor:valid?row.total_minor-x.gst_minor-x.tcs_minor:null,gst_minor:valid?x.gst_minor:null,tcs_minor:valid?x.tcs_minor:null,
  quote_version:row.version,quote_title:safe(row.title,254),destination:safe(p?.destination,200)||safe(row.destination,200),duration:safe(p?.duration,100),
  company_name:safe(company.name,150)||"Travellpartner",company_address:safe(company.address,1000),company_email:safe(company.email,254),company_phone:safe(company.phone,50)};
}
async function prepareInvoice(db,id,b,actor="admin"){
 const billName=str(b.billing_name,200,"billing name"),billAddress=str(b.billing_address,1200,"billing address",false);
 const row=await db.prepare("SELECT c.total_minor,c.quotation_version_id,v.version,v.package_snapshot,v.currency,v.selling_price_minor,q.title,l.destination FROM crm_booking_cases c JOIN crm_quotation_versions v ON v.id=c.quotation_version_id JOIN crm_quotations q ON q.id=v.quotation_id JOIN crm_leads l ON l.id=c.lead_id WHERE c.id=? AND "+confirmed).bind(id).first();
 if(!row)return fail("Only confirmed live bookings can have an invoice preparation record.",404);
 const snap=quoteSnapshot(row);
 const stmt=db.prepare("INSERT INTO crm_finance_invoices(case_id,quotation_version_id,snapshot_json,billing_name,billing_address,prepared_on,created_by) SELECT c.id,c.quotation_version_id,?,?,?,?,? FROM crm_booking_cases c WHERE c.id=? AND "+confirmed+" AND c.quotation_version_id=? AND c.total_minor=? AND NOT EXISTS(SELECT 1 FROM crm_finance_invoices i WHERE i.case_id=c.id)").bind(JSON.stringify(snap),billName,billAddress,today(),actor,id,row.quotation_version_id,row.total_minor);
 return write(db,stmt,auditNew(db,actor,"crm_finance_invoices","invoice",id,"prepared","Created internal invoice preparation draft."));
}
async function invoiceChange(db,id,action,b,actor="admin"){
 const invoice=await db.prepare("SELECT i.id,i.revision,i.external_reference,i.external_issued_on,i.external_total_minor FROM crm_finance_invoices i JOIN crm_booking_cases c ON c.id=i.case_id WHERE i.case_id=? AND "+confirmed).bind(id).first();
 if(!invoice)return fail("Invoice preparation record not found.",404);
 const revision=rev(b.revision);let sql,args,summary;
 if(action==="edit"){
  const name=str(b.billing_name,200,"billing name"),address=str(b.billing_address,1200,"billing address",false);
  sql="billing_name=?,billing_address=?";args=[name,address];summary="Updated draft billing fields.";
 }else if(action==="register"){
  if(b.issued_externally!==true)throw new Invalid("Confirm an official invoice has already been issued outside this CRM.");
  const ref=str(b.external_reference,150,"external invoice reference"),date=checkDate(b.external_issued_on,"invoice issue date"),amt=amount(b.external_total_minor);
  sql="external_reference=?,external_issued_on=?,external_total_minor=?";args=[ref,date,amt];summary="Registered external invoice "+ref+" dated "+date+" (minor units "+amt+").";
 }else{
  if(b.correction_confirmed!==true)throw new Invalid("Confirm correction to CRM registration only; this does not cancel an issued invoice.");
  const reason=str(b.reason,2000,"correction reason");
  sql="external_reference=NULL,external_issued_on=NULL,external_total_minor=NULL";args=[];summary="Removed incorrect CRM registration "+invoice.external_reference+" dated "+invoice.external_issued_on+" (minor units "+invoice.external_total_minor+"). Reason: "+reason;
 }
 const gate=action==="clear-registration"?"external_reference IS NOT NULL":"external_reference IS NULL";
 const stmt=db.prepare("UPDATE crm_finance_invoices SET "+sql+",revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? AND "+gate+" AND "+invoiceGuard).bind(...args,invoice.id,revision);
 return write(db,stmt,auditExisting(db,actor,id,"invoice",invoice.id,action,summary));
}

async function employeeFinance(request,env,identity,match){
 const module=match[1],tail=match[2]||"",method=request.method,db=env.DB,url=new URL(request.url);
 const key=module==="overview"?"finance.overview_company":null;
 if(key)return granted(identity,key)&&method==="GET"&&!tail?summary(db,url):fail("Financial overview access required.",403);
 const prefix="finance."+module,view=granted(identity,prefix+".view_company",prefix+".manage_company"),manage=granted(identity,prefix+".manage_company");
 if(!view||method!=="GET"&&!manage)return fail("Financial module permission required.",403);
 const actor="employee:"+identity.id,parts=tail?tail.split("/"):[],idAt=i=>/^\d+$/.test(parts[i]||"")&&positive(Number(parts[i]))?Number(parts[i]):null;
 if(module==="expenses"){
  if(!tail&&method==="GET")return expenses(db,url);
  if(!tail&&method==="POST")return recordExpense(db,await read(request),actor);
  if(parts.length===2&&idAt(0)&&parts[1]==="void"&&method==="PUT")return voidExpense(db,idAt(0),await read(request),actor);
  if(tail==="bookings"&&method==="GET"){
   const rows=await all(db,"SELECT c.id,c.booking_code,l.customer_name,l.destination FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id WHERE "+confirmed+" AND c.id>? ORDER BY c.id LIMIT 101",after(url));return reply({success:true,...paged(rows)});
  }
 }
 if(module==="refunds"){
  if(!tail&&method==="GET"){
   const rows=await all(db,"SELECT r.*,c.booking_code,l.customer_name,l.destination FROM crm_finance_refunds r JOIN crm_booking_cases c ON c.id=r.case_id JOIN crm_leads l ON l.id=c.lead_id WHERE "+live+" AND r.id>? ORDER BY r.id LIMIT 101",after(url));return reply({success:true,...paged(rows)});
  }
  if(tail==="receipts"&&method==="GET"){
   const rows=await all(db,"SELECT p.id,c.id AS case_id,c.booking_code,l.customer_name,p.mode,p.transaction_reference,p.amount_minor,p.paid_on,p.amount_minor-COALESCE((SELECT SUM(r.amount_minor) FROM crm_finance_refunds r WHERE r.payment_id=p.id AND r.voided_at IS NULL),0) AS available_minor FROM crm_booking_payments p JOIN crm_booking_cases c ON c.id=p.case_id JOIN crm_leads l ON l.id=c.lead_id WHERE "+live+" AND p.status='verified' AND p.id>? ORDER BY p.id LIMIT 101",after(url));return reply({success:true,...paged(rows)});
  }
  if(parts.length===1&&idAt(0)&&method==="POST")return recordRefund(db,idAt(0),await read(request),actor);
  if(parts.length===3&&idAt(0)&&idAt(1)&&parts[2]==="void"&&method==="PUT")return voidRefund(db,idAt(0),idAt(1),await read(request),actor);
 }
 if(module==="invoices"){
  if(!tail&&method==="GET"){
   const rows=await all(db,"SELECT c.id,c.booking_code,l.customer_name,l.destination,c.total_minor,i.id AS invoice_id,i.billing_name,i.billing_address,i.prepared_on,i.revision,i.external_reference,i.external_issued_on,i.external_total_minor FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id LEFT JOIN crm_finance_invoices i ON i.case_id=c.id WHERE "+confirmed+" AND c.id>? ORDER BY c.id LIMIT 101",after(url));return reply({success:true,...paged(rows)});
  }
  if(parts.length===1&&idAt(0)){
   if(method==="GET"){const row=await db.prepare("SELECT i.* FROM crm_finance_invoices i JOIN crm_booking_cases c ON c.id=i.case_id WHERE i.case_id=? AND "+confirmed).bind(idAt(0)).first();return row?reply({success:true,invoice:invoiceData(row)}):fail("Invoice record not found.",404);}
   if(method==="POST")return prepareInvoice(db,idAt(0),await read(request),actor);
   if(method==="PUT")return invoiceChange(db,idAt(0),"edit",await read(request),actor);
  }
  if(parts.length===2&&idAt(0)&&["register","clear-registration"].includes(parts[1])&&method==="PUT")return invoiceChange(db,idAt(0),parts[1],await read(request),actor);
 }
 return fail("Not found.",404);
}
export async function crmFinanceApi(request,env,identity){
 const url=new URL(request.url),match=url.pathname.match(/^\/api\/(admin|employee)\/crm\/accounts(?:\/(.*))?$/),
  staff=url.pathname.match(/^\/api\/employee\/crm\/finance\/(overview|expenses|refunds|invoices)(?:\/(.*))?$/);
 if(!match&&!staff)return null;
 if(match&&(match[1]!=="admin"||identity?.sub!=="admin"))return fail("Super Admin access required.",403);
 const parts=match?.[2]?match[2].split("/"):[],method=request.method,db=env.DB;
 const idAt=i=>/^\d+$/.test(parts[i]||"")&&positive(Number(parts[i]))?Number(parts[i]):null;
 try{
  if(staff)return await employeeFinance(request,env,identity,staff);
  if(parts.length===0)return method==="GET"?await summary(db,url):fail("Method not allowed.",405);
  if(parts[0]==="cases"){
   if(parts.length===1)return method==="GET"?await cases(db,url):fail("Method not allowed.",405);
   const id=idAt(1);if(!id)return fail("Invalid booking.",400);
   if(parts.length===2)return method==="GET"?await caseDetail(db,id):fail("Method not allowed.",405);
   if(parts[2]==="refunds"){
    if(parts.length===3)return method==="POST"?await recordRefund(db,id,await read(request)):fail("Method not allowed.",405);
    if(parts.length===5&&idAt(3)&&parts[4]==="void")return method==="PUT"?await voidRefund(db,id,idAt(3),await read(request)):fail("Method not allowed.",405);
   }
   if(parts[2]==="invoice"){
    if(parts.length===3){if(method==="POST")return await prepareInvoice(db,id,await read(request));if(method==="PUT")return await invoiceChange(db,id,"edit",await read(request));return fail("Method not allowed.",405)}
    if(parts.length===4&&["register","clear-registration"].includes(parts[3]))return method==="PUT"?await invoiceChange(db,id,parts[3],await read(request)):fail("Method not allowed.",405);
   }
  }
  if(parts[0]==="expenses"){
   if(parts.length===1){if(method==="GET")return await expenses(db,url);if(method==="POST")return await recordExpense(db,await read(request));return fail("Method not allowed.",405)}
   if(parts.length===3&&idAt(1)&&parts[2]==="void")return method==="PUT"?await voidExpense(db,idAt(1),await read(request)):fail("Method not allowed.",405);
  }
  return fail("Not found.",404);
 }catch(e){
  if(e instanceof Invalid)return fail(e.message);
  const msg=String(e?.message||"");
  if(/UNIQUE constraint|SQLITE_CONSTRAINT_UNIQUE/i.test(msg))return fail("A matching active reference or invoice record already exists.",409);
  if(/SQLITE_CONSTRAINT|CHECK constraint|FOREIGN KEY constraint/i.test(msg))return fail("Record violates an existing ledger constraint. Refresh and check.",409);
  console.error("Accounts ledger request failed",{kind:/no such (?:table|column)/i.test(msg)?"schema":"database_or_runtime"});
  return fail("Accounts & Finance unavailable. Check database migration and retry.",503);
 }
}

