import {granted,canSupplierView} from "./employee-permissions.js";
// Super Admin-only supplier master, cost commitments and manual payment ledger.
// All booking-scoped records are restricted to confirmed live cases.
const SUPPLIER_TYPES = ["DMC", "Hotel", "Transport", "Flight", "Ferry / Rail", "Activity", "Visa", "Insurance", "Other"];
const SERVICE_TYPES = ["DMC package", "Accommodation", "Transport", "Flights", "Ferry / Rail", "Sightseeing / Activity", "Visa", "Insurance", "Other"];
const MODES = ["upi", "bank_transfer", "card", "cash", "other"];
const MAX_MONEY = 100000000000;
class ValidationError extends Error {}
const reply = (data,status=200) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail = (message,status=400) => reply({success:false,message},status);
const indiaToday = () => new Date(Date.now()+19800000).toISOString().slice(0,10);
function daysAfter(n) { const d=new Date(indiaToday()+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10); }
const isDate = v => typeof v==="string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const isPositiveId = n => Number.isSafeInteger(n)&&n>0;
const eligible = "c.is_test=0 AND c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL AND c.booking_code NOT LIKE 'TP-TEST-%'";
const liveCase = "EXISTS(SELECT 1 FROM crm_booking_cases c WHERE c.id=? AND "+eligible+")";
const baseSelect = `SELECT c.id,c.booking_code,c.lead_id,c.total_minor,c.confirmed_at,l.customer_name,l.destination,l.travel_date,
COALESCE(NULLIF(o.start_date,''),l.travel_date,'') AS departure_date, v.package_snapshot,
COALESCE((SELECT SUM(s.cost_minor) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status!='voided'),0) AS cost_minor,
COALESCE((SELECT SUM(i.amount_minor) FROM crm_supplier_installments i JOIN crm_supplier_services s ON s.id=i.service_id WHERE s.case_id=c.id AND s.status!='voided' AND i.voided_at IS NULL),0) AS scheduled_minor,
COALESCE((SELECT SUM(p.amount_minor) FROM crm_supplier_payments p JOIN crm_supplier_installments i ON i.id=p.installment_id JOIN crm_supplier_services s ON s.id=i.service_id WHERE s.case_id=c.id AND s.status!='voided' AND i.voided_at IS NULL AND p.voided_at IS NULL),0) AS paid_minor,
COALESCE((SELECT SUM(i.amount_minor-COALESCE((SELECT SUM(p.amount_minor) FROM crm_supplier_payments p WHERE p.installment_id=i.id AND p.voided_at IS NULL),0)) FROM crm_supplier_installments i JOIN crm_supplier_services s ON s.id=i.service_id WHERE s.case_id=c.id AND s.status!='voided' AND i.voided_at IS NULL AND i.due_date<?),0) AS overdue_minor,
COALESCE((SELECT SUM(i.amount_minor-COALESCE((SELECT SUM(p.amount_minor) FROM crm_supplier_payments p WHERE p.installment_id=i.id AND p.voided_at IS NULL),0)) FROM crm_supplier_installments i JOIN crm_supplier_services s ON s.id=i.service_id WHERE s.case_id=c.id AND s.status!='voided' AND i.voided_at IS NULL AND i.due_date>=? AND i.due_date<=?),0) AS due_7_minor,
(SELECT COUNT(*) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status!='voided') AS service_count,
(SELECT COUNT(*) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status='planned') AS planned_count,
COALESCE((SELECT SUM(s.revision) FROM crm_supplier_services s WHERE s.case_id=c.id),0) AS cost_version,
COALESCE(r.reviewed,0) AS costing_reviewed
FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id
JOIN crm_quotation_versions v ON v.id=c.quotation_version_id
LEFT JOIN crm_booking_operations o ON o.case_id=c.id
LEFT JOIN crm_supplier_costing_reviews r ON r.case_id=c.id`;
function money(v,label) { if(!Number.isSafeInteger(v)||v<1||v>MAX_MONEY)throw new ValidationError("Enter a valid "+label+" amount.");return v; }
function string(v,max,label,required=false) {
 if(typeof v!=="string"||v.length>max||/\u0000/.test(v)||(required&&!v.trim()))throw new ValidationError("Enter a valid "+label+" (max "+max+" characters).");
 return v.trim();
}
function enumValue(v,valid,label) {if(!valid.includes(v))throw new ValidationError("Select a valid "+label+".");return v;}
function revision(v){if(!isPositiveId(v)||v>100000000)throw new ValidationError("Reload this record before editing.");return v;}
function date(v,label,required=false){if(v===""&&!required)return "";if(!isDate(v))throw new ValidationError("Enter a valid "+label+".");return v;}
async function body(request) {
 const reader=request.body?.getReader();if(!reader)throw new ValidationError("Request body required.");
 let raw="",bytes=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>50000){await reader.cancel();throw new ValidationError("Request exceeds size limit.");}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw);}catch{throw new ValidationError("Invalid request JSON.");}
 if(!b||typeof b!=="object"||Array.isArray(b))throw new ValidationError("Invalid request.");
 return b;
}
function masterInput(b) {
 if(!Array.isArray(b.destinations)||b.destinations.length>50)throw new ValidationError("Enter up to 50 destinations.");
 const d=[...new Map(b.destinations.map(v=>{const t=string(v,150,"destination",true);return [t.toLowerCase(),t]})).values()];
 if(![0,1].includes(b.active))throw new ValidationError("Select supplier status.");
 const email=string(b.email,254,"email");if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new ValidationError("Enter a valid email.");
 return {name:string(b.name,200,"supplier name",true),type:enumValue(b.supplier_type,SUPPLIER_TYPES,"supplier type"),destinations:JSON.stringify(d),
 contact:string(b.contact_person,150,"contact person"),phone:string(b.phone,80,"phone"),email,notes:string(b.notes,4000,"notes"),active:b.active};
}
function serviceInput(b){
 const status=enumValue(b.status,["planned","confirmed"],"service status");
 const ref=string(b.confirmation_ref,200,"supplier reference",status==="confirmed");
 return {serviceType:enumValue(b.service_type,SERVICE_TYPES,"service"),description:string(b.description,500,"service description",true),ref,serviceDate:date(b.service_date,"service date"),cost:money(b.cost_minor,"supplier cost"),status,notes:string(b.notes,4000,"notes")};
}
function scheduleInput(b){return {label:string(b.label,150,"installment label",true),date:date(b.due_date,"due date",true),amount:money(b.amount_minor,"installment")};}
function paymentInput(b){if(b.already_paid!==true)throw new ValidationError("Confirm that the supplier payment has already been made.");const paid=date(b.paid_on,"payment date",true);if(paid>indiaToday())throw new ValidationError("Payment date cannot be in the future.");return {amount:money(b.amount_minor,"payment"),date:paid,mode:enumValue(b.mode,MODES,"payment mode"),ref:string(b.reference,200,"transaction/receipt reference",true),notes:string(b.notes,2000,"payment notes")};}
function normalizeBooking(row){
 const {package_snapshot,...b}=row;
 let net=null;
 try{
  const p=JSON.parse(package_snapshot)?.pricing;
  if(p&&Number.isSafeInteger(p.gst_minor)&&p.gst_minor>=0&&Number.isSafeInteger(p.tcs_minor)&&p.tcs_minor>=0&&Number.isSafeInteger(p.subtotal_minor)&&p.subtotal_minor>=p.gst_minor&&p.subtotal_minor+p.tcs_minor===b.total_minor)net=b.total_minor-p.gst_minor-p.tcs_minor;
 }catch{}
 const contribution=net!==null&&b.service_count?net-b.cost_minor:null;
 return {...b,net_sales_minor:net,estimated_contribution_minor:contribution,estimated_margin_percent:contribution!==null&&net>0?Math.round(contribution/net*10000)/100:null,
  outstanding_minor:Math.max(0,b.cost_minor-b.paid_minor),unallocated_minor:Math.max(0,b.cost_minor-b.scheduled_minor)};
}
function supplierProjection(b,showProfit){if(showProfit)return b;const {total_minor,net_sales_minor,estimated_contribution_minor,estimated_margin_percent,...rest}=b;return {...rest,net_sales_minor:null,estimated_contribution_minor:null,estimated_margin_percent:null};}
const normalizeMaster=row=>{const {destinations_json,...rest}=row;return {...rest,destinations:JSON.parse(destinations_json),outstanding_minor:Math.max(0,(row.committed_minor||0)-(row.paid_minor||0))}};
function afterParam(url){const n=Number(url.searchParams.get("after")||0);return Number.isSafeInteger(n)&&n>=0?n:null;}
async function getBooking(db,caseId){
 const row=await db.prepare(baseSelect+" WHERE "+eligible+" AND c.id=?").bind(indiaToday(),indiaToday(),daysAfter(7),caseId).first();
 return row?normalizeBooking(row):null;
}
async function auditWrite(db,statement,audit,resetCase=null){
 const commands=[statement,audit];
 if(resetCase!==null)commands.push(db.prepare("UPDATE crm_supplier_costing_reviews SET reviewed=0,updated_at=CURRENT_TIMESTAMP WHERE case_id=? AND changes()=1").bind(resetCase));
 const result=await db.batch(commands);
 if(result[0].meta.changes!==1)return fail("Record changed, is unavailable, or the amount violates an existing commitment. Reload and check.",409);
 if(result[1].meta.changes!==1)throw Error("Supplier audit failed");
 return reply({success:true});
}
function auditNew(db,actor,table,entity,caseId,action,summary){
 // Table name is a fixed constant selected by the server.
 return db.prepare("INSERT INTO crm_supplier_audit(case_id,entity_type,entity_id,action,summary,actor) SELECT ?,?,id,?,?,? FROM "+table+" WHERE id=last_insert_rowid() AND changes()=1").bind(caseId,entity,action,summary,actor);
}
function auditExisting(db,actor,caseId,entity,id,action,summary){
 return db.prepare("INSERT INTO crm_supplier_audit(case_id,entity_type,entity_id,action,summary,actor) SELECT ?,?,?,?,?,? WHERE changes()=1").bind(caseId,entity,id,action,summary,actor);
}
async function masterRoute(request,db,url,id,actor){
 if(!id&&request.method==="GET"){
  const after=afterParam(url);if(after===null)return fail("Invalid page.");
  const rows=(await db.prepare("SELECT m.*,COALESCE((SELECT SUM(s.cost_minor) FROM crm_supplier_services s JOIN crm_booking_cases c ON c.id=s.case_id WHERE s.supplier_id=m.id AND s.status!='voided' AND "+eligible+"),0) AS committed_minor,COALESCE((SELECT SUM(p.amount_minor) FROM crm_supplier_payments p JOIN crm_supplier_installments i ON i.id=p.installment_id JOIN crm_supplier_services s ON s.id=i.service_id JOIN crm_booking_cases c ON c.id=s.case_id WHERE s.supplier_id=m.id AND p.voided_at IS NULL AND i.voided_at IS NULL AND s.status!='voided' AND "+eligible+"),0) AS paid_minor FROM crm_suppliers m WHERE m.id>? ORDER BY m.id LIMIT 101").bind(after).all()).results;
  const suppliers=rows.slice(0,100).map(normalizeMaster);return reply({success:true,suppliers,next_after:rows.length>100?suppliers.at(-1).id:null,types:SUPPLIER_TYPES});
 }
 if(id&&request.method==="GET"){
  const row=await db.prepare("SELECT * FROM crm_suppliers WHERE id=?").bind(id).first();if(!row)return fail("Supplier not found.",404);
  const history=(await db.prepare("SELECT action,summary,actor,created_at FROM crm_supplier_audit WHERE entity_type='supplier' AND entity_id=? ORDER BY id DESC LIMIT 30").bind(id).all()).results;
  return reply({success:true,supplier:normalizeMaster(row),history});
 }
 if((!id&&request.method!=="POST")||(id&&request.method!=="PUT"))return fail("Method not allowed.",405);
 let b,m;
 try{b=await body(request);m=masterInput(b);if(id)revision(b.revision);}catch(e){return fail(e.message);}
 const vals=[m.name,m.type,m.destinations,m.contact,m.phone,m.email,m.notes,m.active];
 if(!id){
  const stmt=db.prepare("INSERT INTO crm_suppliers(name,supplier_type,destinations_json,contact_person,phone,email,notes,active) VALUES(?,?,?,?,?,?,?,?)").bind(...vals);
  return auditWrite(db,stmt,auditNew(db,actor,"crm_suppliers","supplier",null,"created","Supplier master created"));
 }
 const stmt=db.prepare("UPDATE crm_suppliers SET name=?,supplier_type=?,destinations_json=?,contact_person=?,phone=?,email=?,notes=?,active=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?").bind(...vals,id,b.revision);
 return auditWrite(db,stmt,auditExisting(db,actor,null,"supplier",id,"updated","Supplier master updated; active="+m.active));
}
async function listBookings(db,url,showProfit=true){
 const after=afterParam(url);if(after===null)return fail("Invalid page.");
 const rows=(await db.prepare(baseSelect+" WHERE "+eligible+" AND c.id>? ORDER BY c.id LIMIT 101").bind(indiaToday(),indiaToday(),daysAfter(7),after).all()).results;
 const bookings=rows.slice(0,100).map(normalizeBooking).map(b=>supplierProjection(b,showProfit));return reply({success:true,bookings,next_after:rows.length>100?bookings.at(-1).id:null,service_types:SERVICE_TYPES});
}
async function bookingDetails(db,b,showProfit=true){
 const services=(await db.prepare("SELECT s.*,m.name AS supplier_name,m.supplier_type,m.active AS supplier_active FROM crm_supplier_services s JOIN crm_suppliers m ON m.id=s.supplier_id WHERE s.case_id=? ORDER BY s.id").bind(b.id).all()).results;
 const schedules=(await db.prepare("SELECT i.*,COALESCE((SELECT SUM(p.amount_minor) FROM crm_supplier_payments p WHERE p.installment_id=i.id AND p.voided_at IS NULL),0) AS paid_minor FROM crm_supplier_installments i JOIN crm_supplier_services s ON s.id=i.service_id WHERE s.case_id=? ORDER BY i.due_date,i.id").bind(b.id).all()).results;
 const payments=(await db.prepare("SELECT p.* FROM crm_supplier_payments p JOIN crm_supplier_installments i ON i.id=p.installment_id JOIN crm_supplier_services s ON s.id=i.service_id WHERE s.case_id=? ORDER BY p.paid_on,p.id").bind(b.id).all()).results;
 const history=(await db.prepare("SELECT entity_type,entity_id,action,summary,actor,created_at FROM crm_supplier_audit WHERE case_id=? ORDER BY id DESC LIMIT 50").bind(b.id).all()).results;
 const bySchedule=new Map();for(const p of payments){if(!bySchedule.has(p.installment_id))bySchedule.set(p.installment_id,[]);bySchedule.get(p.installment_id).push(p);}
 const byService=new Map();for(const i of schedules){if(!byService.has(i.service_id))byService.set(i.service_id,[]);byService.get(i.service_id).push({...i,balance_minor:i.voided_at?0:Math.max(0,i.amount_minor-i.paid_minor),payments:bySchedule.get(i.id)||[]});}
 return reply({success:true,booking:supplierProjection(b,showProfit),services:services.map(s=>({...s,installments:byService.get(s.id)||[]})),history,service_types:SERVICE_TYPES,payment_modes:MODES});
}
async function reviewCosting(db,caseId,b,actor){
 if(![0,1].includes(b.reviewed)||!Number.isSafeInteger(b.cost_version)||b.cost_version<0)return fail("Reload costing before reviewing.");
 // Only a current set of confirmed cost lines can be marked reviewed. Changes to
 // any cost line invalidate the review in the same transaction.
 const stmt=db.prepare("INSERT INTO crm_supplier_costing_reviews(case_id,reviewed,reviewed_by) SELECT c.id,?,? FROM crm_booking_cases c WHERE c.id=? AND "+eligible+" AND (SELECT COALESCE(SUM(revision),0) FROM crm_supplier_services WHERE case_id=c.id)=? AND (?=0 OR (EXISTS(SELECT 1 FROM crm_supplier_services WHERE case_id=c.id AND status='confirmed') AND NOT EXISTS(SELECT 1 FROM crm_supplier_services WHERE case_id=c.id AND status='planned'))) ON CONFLICT(case_id) DO UPDATE SET reviewed=excluded.reviewed,reviewed_by=excluded.reviewed_by,updated_at=CURRENT_TIMESTAMP").bind(b.reviewed,actor,caseId,b.cost_version,b.reviewed);
 return auditWrite(db,stmt,auditExisting(db,actor,caseId,"costing",caseId,b.reviewed?"reviewed":"reopened",b.reviewed?"Supplier costing reviewed":"Supplier costing reopened"));
}
async function serviceRoute(db,caseId,sid,action,b,actor){
 if(action==="void"){
  const rev=revision(b.revision),reason=string(b.reason,1000,"void reason",true);
  const stmt=db.prepare("UPDATE crm_supplier_services SET status='voided',void_reason=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND case_id=? AND revision=? AND status!='voided' AND NOT EXISTS(SELECT 1 FROM crm_supplier_installments WHERE service_id=crm_supplier_services.id AND voided_at IS NULL) AND "+liveCase).bind(reason,sid,caseId,rev,caseId);
  return auditWrite(db,stmt,auditExisting(db,actor,caseId,"service",sid,"voided","Supplier service voided: "+reason),caseId);
 }
 const x=serviceInput(b),values=[x.serviceType,x.description,x.ref,x.serviceDate,x.cost,x.status,x.notes];
 if(!sid){
  if(!isPositiveId(b.supplier_id))return fail("Select an active supplier.");
  const stmt=db.prepare("INSERT INTO crm_supplier_services(case_id,supplier_id,service_type,description,confirmation_ref,service_date,cost_minor,status,notes) SELECT ?,m.id,?,?,?,?,?,?,? FROM crm_suppliers m WHERE m.id=? AND m.active=1 AND "+liveCase).bind(caseId,...values,b.supplier_id,caseId);
  return auditWrite(db,stmt,auditNew(db,actor,"crm_supplier_services","service",caseId,"created","Supplier cost recorded: "+x.cost+" paise"),caseId);
 }
 const rev=revision(b.revision);
 const stmt=db.prepare("UPDATE crm_supplier_services SET service_type=?,description=?,confirmation_ref=?,service_date=?,cost_minor=?,status=?,notes=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND case_id=? AND revision=? AND status!='voided' AND ?>=COALESCE((SELECT SUM(i.amount_minor) FROM crm_supplier_installments i WHERE i.service_id=crm_supplier_services.id AND i.voided_at IS NULL),0) AND "+liveCase).bind(...values,sid,caseId,rev,x.cost,caseId);
 return auditWrite(db,stmt,auditExisting(db,actor,caseId,"service",sid,"updated","Supplier service updated; cost="+x.cost+" paise"),caseId);
}
const serviceScope="EXISTS(SELECT 1 FROM crm_supplier_services s WHERE s.id=? AND s.case_id=? AND s.status!='voided')";
async function scheduleRoute(db,caseId,sid,iid,action,b,actor){
 if(action==="void"){
  const rev=revision(b.revision),reason=string(b.reason,1000,"void reason",true);
  const stmt=db.prepare("UPDATE crm_supplier_installments SET voided_at=CURRENT_TIMESTAMP,void_reason=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND service_id=? AND revision=? AND voided_at IS NULL AND NOT EXISTS(SELECT 1 FROM crm_supplier_payments p WHERE p.installment_id=crm_supplier_installments.id AND p.voided_at IS NULL) AND "+serviceScope+" AND "+liveCase).bind(reason,iid,sid,rev,sid,caseId,caseId);
  return auditWrite(db,stmt,auditExisting(db,actor,caseId,"installment",iid,"voided","Installment voided: "+reason));
 }
 const x=scheduleInput(b);
 if(!iid){
  const stmt=db.prepare("INSERT INTO crm_supplier_installments(service_id,label,due_date,amount_minor) SELECT s.id,?,?,? FROM crm_supplier_services s WHERE s.id=? AND s.case_id=? AND s.status!='voided' AND ?<=s.cost_minor-COALESCE((SELECT SUM(i.amount_minor) FROM crm_supplier_installments i WHERE i.service_id=s.id AND i.voided_at IS NULL),0) AND "+liveCase).bind(x.label,x.date,x.amount,sid,caseId,x.amount,caseId);
  return auditWrite(db,stmt,auditNew(db,actor,"crm_supplier_installments","installment",caseId,"created","Payable scheduled: "+x.amount+" paise due "+x.date));
 }
 const rev=revision(b.revision);
 const stmt=db.prepare("UPDATE crm_supplier_installments SET label=?,due_date=?,amount_minor=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND service_id=? AND revision=? AND voided_at IS NULL AND ?>=COALESCE((SELECT SUM(p.amount_minor) FROM crm_supplier_payments p WHERE p.installment_id=crm_supplier_installments.id AND p.voided_at IS NULL),0) AND EXISTS(SELECT 1 FROM crm_supplier_services s WHERE s.id=crm_supplier_installments.service_id AND s.case_id=? AND s.status!='voided' AND ?<=s.cost_minor-COALESCE((SELECT SUM(i.amount_minor) FROM crm_supplier_installments i WHERE i.service_id=s.id AND i.voided_at IS NULL AND i.id!=crm_supplier_installments.id),0)) AND "+liveCase).bind(x.label,x.date,x.amount,iid,sid,rev,x.amount,caseId,x.amount,caseId);
 return auditWrite(db,stmt,auditExisting(db,actor,caseId,"installment",iid,"updated","Payable revised: "+x.amount+" paise due "+x.date));
}
async function paymentRoute(db,caseId,sid,iid,pid,b,actor){
 if(pid){
  const reason=string(b.reason,1000,"void reason",true);
  const stmt=db.prepare("UPDATE crm_supplier_payments SET voided_at=CURRENT_TIMESTAMP,voided_by=?,void_reason=? WHERE id=? AND installment_id=? AND voided_at IS NULL AND EXISTS(SELECT 1 FROM crm_supplier_installments i JOIN crm_supplier_services s ON s.id=i.service_id WHERE i.id=crm_supplier_payments.installment_id AND i.service_id=? AND i.voided_at IS NULL AND s.case_id=? AND s.status!='voided') AND "+liveCase).bind(actor,reason,pid,iid,sid,caseId,caseId);
  return auditWrite(db,stmt,auditExisting(db,actor,caseId,"payment",pid,"voided","Payment record voided (ledger correction only): "+reason));
 }
 const x=paymentInput(b);
 const stmt=db.prepare("INSERT INTO crm_supplier_payments(installment_id,amount_minor,paid_on,mode,reference,notes,created_by) SELECT i.id,?,?,?,?,?,? FROM crm_supplier_installments i JOIN crm_supplier_services s ON s.id=i.service_id WHERE i.id=? AND i.service_id=? AND i.voided_at IS NULL AND s.case_id=? AND s.status!='voided' AND ?<=i.amount_minor-COALESCE((SELECT SUM(p.amount_minor) FROM crm_supplier_payments p WHERE p.installment_id=i.id AND p.voided_at IS NULL),0) AND "+liveCase).bind(x.amount,x.date,x.mode,x.ref,x.notes,actor,iid,sid,caseId,x.amount,caseId);
 return auditWrite(db,stmt,auditNew(db,actor,"crm_supplier_payments","payment",caseId,"recorded","Supplier payment recorded: "+x.amount+" paise; "+x.mode));
}
export async function crmSuppliersApi(request,env,identity){
 const url=new URL(request.url),path=url.pathname;
 if(path==="/api/employee/crm/supplier-directory"){
  if(!granted(identity,"supplier_rates.view")&&!canSupplierView(identity))return fail("Supplier directory permission required.",403);
  if(request.method!=="GET")return fail("Method not allowed.",405);
  const after=afterParam(url);if(after===null)return fail("Invalid page.");
  const rows=(await env.DB.prepare("SELECT id,name,supplier_type,destinations_json,contact_person,phone,email,active FROM crm_suppliers WHERE id>? ORDER BY id LIMIT 101").bind(after).all()).results;
  const items=rows.slice(0,100).map(({destinations_json,...r})=>({...r,destinations:JSON.parse(destinations_json).join(", ")}));return reply({success:true,items,next_after:rows.length>100?items.at(-1).id:null});
 }
 const master=path.match(/^\/api\/(admin|employee)\/crm\/suppliers(?:\/(\d+))?$/);
 const match=path.match(/^\/api\/(admin|employee)\/crm\/supplier-bookings(?:\/(.*))?$/);
 if(!master&&!match)return null;
 const admin=(master||match)[1]==="admin"&&identity?.sub==="admin";
 const staff=(master||match)[1]==="employee"&&canSupplierView(identity);
 if(!admin&&!staff)return fail("Supplier access required.",403);
 const actor=admin?"admin":"employee:"+identity.id;
 if(!admin&&request.method!=="GET"){
  const payment=match&&/^\d+\/services\/\d+\/installments\/\d+\/payments(?:\/\d+\/void)?$/.test(match[2]||"");
  if(!granted(identity,payment?"suppliers.payments_company":"suppliers.manage_company"))return fail("Supplier write permission required.",403);
 }
 // Supplier access does not grant profitability; redact calculated margin and quote totals.
 const showProfit=admin||granted(identity,"finance.profitability_company");
 const db=env.DB;
 try{
  if(master){
   const id=master[2]?Number(master[2]):null;if(id!==null&&!isPositiveId(id))return fail("Invalid supplier.");
   return await masterRoute(request,db,url,id,actor);
  }
  const parts=match[2]===undefined?[]:match[2].split("/");
  if(!parts.length){if(request.method!=="GET")return fail("Method not allowed.",405);return await listBookings(db,url,showProfit);}
  const idAt=i=>/^\d+$/.test(parts[i]||"")?Number(parts[i]):null;
  const caseId=idAt(0);
  if(!isPositiveId(caseId))return fail("Invalid booking.");
  const booking=await getBooking(db,caseId);if(!booking)return fail("Confirmed live booking not found.",404);
  if(parts.length===1){if(request.method!=="GET")return fail("Method not allowed.",405);return await bookingDetails(db,booking,showProfit);}
  let handler,method;
  if(parts[1]==="review"&&parts.length===2){
   method="PUT";handler=b=>reviewCosting(db,caseId,b,actor);
  }else if(parts[1]==="services"){
   const sid=idAt(2),iid=idAt(4),pid=idAt(6);
   if(parts.length===2){method="POST";handler=b=>serviceRoute(db,caseId,null,null,b,actor);}
   else if(isPositiveId(sid)){
    if(parts.length===3){method="PUT";handler=b=>serviceRoute(db,caseId,sid,null,b,actor);}
    else if(parts.length===4&&parts[3]==="void"){method="PUT";handler=b=>serviceRoute(db,caseId,sid,"void",b,actor);}
    else if(parts[3]==="installments"){
     if(parts.length===4){method="POST";handler=b=>scheduleRoute(db,caseId,sid,null,null,b,actor);}
     else if(isPositiveId(iid)){
      if(parts.length===5){method="PUT";handler=b=>scheduleRoute(db,caseId,sid,iid,null,b,actor);}
      else if(parts.length===6&&parts[5]==="void"){method="PUT";handler=b=>scheduleRoute(db,caseId,sid,iid,"void",b,actor);}
      else if(parts.length===6&&parts[5]==="payments"){method="POST";handler=b=>paymentRoute(db,caseId,sid,iid,null,b,actor);}
      else if(parts.length===8&&parts[5]==="payments"&&isPositiveId(pid)&&parts[7]==="void"){method="PUT";handler=b=>paymentRoute(db,caseId,sid,iid,pid,b,actor);}
     }
    }
   }
  }
  if(!handler)return fail("Not found.",404);
  if(request.method!==method)return fail("Method not allowed.",405);
  return await handler(await body(request));
 }catch(e){
  if(e instanceof ValidationError)return fail(e.message);
  const msg=String(e?.message||"");
  if(/UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(msg))return fail("A matching supplier name or payment reference already exists.",409);
  if(/SQLITE_CONSTRAINT|CHECK constraint failed|FOREIGN KEY constraint failed/i.test(msg))return fail("The record violates an existing commitment. Reload and check.",409);
  console.error("Supplier module request failed", {path,kind:/no such (?:table|column)/i.test(msg)?"schema":"database_or_runtime"});
  return fail("Supplier management unavailable. Check database migration and retry.",503);
 }
}

