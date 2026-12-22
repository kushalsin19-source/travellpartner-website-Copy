import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {crmFinanceApi} from "../crm-finance-api.js";
import {crmBookingsApi} from "../crm-bookings-api.js";
const admin={sub:"admin"},employee={role:"employee",id:1};
const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
const old=new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
const schema=name=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
function fixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE employee_accounts(id INTEGER PRIMARY KEY,name TEXT);
 CREATE TABLE crm_leads(id INTEGER PRIMARY KEY,customer_name TEXT,destination TEXT,travel_date TEXT,assigned_employee_id INTEGER,status TEXT,updated_at TEXT);
 CREATE TABLE crm_lead_status_history(id INTEGER PRIMARY KEY,lead_id INTEGER,old_status TEXT,new_status TEXT,actor TEXT);
 CREATE TABLE crm_quotations(id INTEGER PRIMARY KEY,lead_id INTEGER,title TEXT);
 CREATE TABLE crm_quotation_versions(id INTEGER PRIMARY KEY,quotation_id INTEGER,version INTEGER,package_snapshot TEXT,currency TEXT,selling_price_minor INTEGER);
 `);
 for(const f of ["crm-booking-schema.sql","crm-booking-test-mode.sql","crm-operations-schema.sql","crm-suppliers-schema.sql","crm-finance-schema.sql","crm-finance-schema.sql"])sql.exec(schema(f));
 const p={destination:"Goa",duration:"4N / 5D",pricing:{gst_minor:50000,tcs_minor:20000,subtotal_minor:1050000},company_information:{name:"Example travel",address:"Example",email:"contact@example.invalid"},payment:{account_number:"DO-NOT-EXPOSE"},destination_photos:["fake"]};
 function create(id,{test=false,confirmed=true,code=confirmed?(test?"TP-TEST-":"TP-BK-")+id:null,snapshot=p}={}){
  sql.prepare("INSERT INTO crm_leads(id,customer_name,destination,travel_date,assigned_employee_id,status) VALUES(?,?,?,?,?,?)").run(id,"Synthetic guest "+id,"Goa",today,1,confirmed?"confirmed":"quotation_shared");
  sql.prepare("INSERT INTO crm_quotations VALUES(?,?,?)").run(id,id,"Goa holiday");
  sql.prepare("INSERT INTO crm_quotation_versions VALUES(?,?,?,?,?,?)").run(id,id,1,JSON.stringify(snapshot),"INR",1070000);
  sql.prepare("INSERT INTO crm_booking_cases(id,lead_id,quotation_version_id,total_minor,advance_required_minor,accepted_by,acceptance_note,booking_code,confirmed_at,is_test) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,id,id,1070000,100000,"admin","synthetic",code,confirmed?today:null,test?1:0);
 }
 create(1);create(2,{test:true});create(3,{confirmed:false});create(4,{code:"TP-TEST-legacy"});create(5,{snapshot:{}});
 function pay(id,caseId,amt,status="verified"){sql.prepare("INSERT INTO crm_booking_payments(id,case_id,amount_minor,mode,transaction_reference,paid_on,submitted_by,status,reviewed_by,reviewed_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,caseId,amt,"upi","SYN-RECEIPT-"+id,old,"admin",status,status==="pending"?null:"admin",status==="pending"?null:today)}
 pay(1,1,500000);pay(2,1,200000,"pending");pay(3,2,800000);pay(4,3,50000);pay(5,4,600000);pay(6,5,400000);
 sql.exec("INSERT INTO crm_suppliers(id,name,supplier_type) VALUES(1,'Synthetic DMC','DMC'); INSERT INTO crm_supplier_services(id,case_id,supplier_id,service_type,description,cost_minor,status) VALUES(1,1,1,'DMC package','Synthetic',300000,'confirmed');");
 sql.prepare("INSERT INTO crm_supplier_installments(id,service_id,label,due_date,amount_minor) VALUES(?,?,?,?,?)").run(1,1,"Example",today,300000);
 sql.prepare("INSERT INTO crm_supplier_payments(installment_id,amount_minor,paid_on,mode,reference,created_by) VALUES(?,?,?,?,?,?)").run(1,200000,today,"bank_transfer","SYN-DMC","admin");
 class Stmt{
  constructor(q,args=[]){this.q=q;this.args=args}
  bind(...args){return new Stmt(this.q,args)}
  async first(){return sql.prepare(this.q).get(...this.args)||null}
  async all(){return {results:sql.prepare(this.q).all(...this.args)}}
  async run(){return {meta:{changes:Number(sql.prepare(this.q).run(...this.args).changes)}}}
 }
 const db={prepare:q=>new Stmt(q),async batch(stmts){if(db.beforeBatch){const h=db.beforeBatch;db.beforeBatch=null;h()}sql.exec("BEGIN");try{const result=[];for(const s of stmts)result.push(/^(SELECT|WITH)/.test(s.q.trim())?await s.all():await s.run());sql.exec("COMMIT");return result}catch(e){sql.exec("ROLLBACK");throw e}}};
 const call=async(path="",method="GET",body,identity=admin,role="admin")=>{const res=await crmFinanceApi(new Request("https://fixture.invalid/api/"+role+"/crm/accounts"+path,{method,body:body===undefined?undefined:JSON.stringify(body)}),{DB:db},identity);return {status:res.status,data:await res.json()}};
 const snapshot=()=>["crm_booking_cases","crm_booking_payments","crm_quotation_versions","crm_supplier_payments"].map(t=>sql.prepare("SELECT * FROM "+t).all());
 return {sql,db,call,snapshot,pay,create};
}
const refund={payment_id:1,amount_minor:80000,refunded_on:today,mode:"upi",reference:"SYN-REFUND-1",reason:"Actual example refund",already_refunded:true};
const expense={case_id:null,category:"Office",payee:"Synthetic vendor",description:"Example office cost",amount_minor:50000,paid_on:today,mode:"bank_transfer",reference:"SYN-EXP-1",already_paid:true,not_supplier:true};
const draft={billing_name:"Synthetic guest",billing_address:"Example address"};
test("admin-only access, known test exclusions, period summary and verified payment acknowledgement source",async()=>{
 const {call}=fixture();
 assert.equal((await call("", "GET",undefined,employee,"employee")).status,403);
 assert.equal((await call("", "GET",undefined,employee)).status,403);
 assert.equal((await call("", "GET",undefined,admin,"employee")).status,403);
 assert.equal((await call("/cases/2")).status,404);assert.equal((await call("/cases/4")).status,404);
 const {data:d}=await call("?from="+old+"&to="+today);assert.equal(d.cash.receipts_minor,950000);assert.equal(d.cash.supplier_paid_minor,200000);assert.equal(d.cash.net_movement_minor,750000);
 assert.equal(d.current.accepted_cases,3);assert.equal(d.current.confirmed_cases,2);assert.equal(d.current.original_balance_minor,1240000);assert.equal(d.current.pending_minor,200000);
 assert.deepEqual((await call("/cases")).data.items.map(r=>r.id),[1,3,5]);
 assert.deepEqual((await call("/cases?filter=unconfirmed")).data.items.map(r=>r.id),[3]);
 assert.deepEqual((await call("/cases?q=Synthetic%20guest%205")).data.items.map(r=>r.id),[5]);
 const b=(await call("/cases/1")).data;assert.equal(b.payments.length,1);assert.equal(b.payments[0].available_minor,500000);assert.equal(b.payments[0].transaction_reference,"SYN-RECEIPT-1");
 assert.equal((await call("?from=2026-02-30&to="+today)).status,400);
});
test("partial refunds bounded by verified payment; duplicate, pending, cross-case and date guards; correction audit",async()=>{
 const {call,snapshot}=fixture();const before=snapshot();
 assert.equal((await call("/cases/1/refunds","POST",{...refund,already_refunded:false})).status,400);
 assert.equal((await call("/cases/1/refunds","POST",{...refund,payment_id:2})).status,409);
 assert.equal((await call("/cases/3/refunds","POST",refund)).status,409);
 assert.equal((await call("/cases/2/refunds","POST",{...refund,payment_id:3})).status,409);
 assert.equal((await call("/cases/1/refunds","POST",{...refund,refunded_on:"2000-01-01"})).status,409);
 assert.equal((await call("/cases/1/refunds","POST",refund)).status,200);
 assert.equal((await call("/cases/1/refunds","POST",refund)).status,409);
 assert.equal((await call("/cases/1/refunds","POST",{...refund,reference:"NEXT",amount_minor:420001})).status,409);
 assert.equal((await call("/cases/1/refunds","POST",{...refund,reference:"NEXT",amount_minor:420000})).status,200);
 let d=(await call("/cases/1")).data;assert.equal(d.booking.gross_received_minor,500000);assert.equal(d.booking.refunded_minor,500000);assert.equal(d.booking.retained_minor,0);assert.equal(d.payments[0].available_minor,0);
 assert.equal((await call("/cases/1/refunds/1/void","PUT",{reason:"Wrong duplicated entry",correction_confirmed:false})).status,400);
 assert.equal((await call("/cases/1/refunds/1/void","PUT",{reason:"Wrong duplicated entry",correction_confirmed:true})).status,200);
 assert.equal((await call("/cases/1/refunds/1/void","PUT",{reason:"Again",correction_confirmed:true})).status,409);
 d=(await call("/cases/1")).data;assert.equal(d.booking.retained_minor,80000);assert.equal(d.history.length,3);assert.equal(d.refunds.find(r=>r.id===1).void_reason,"Wrong duplicated entry");
 assert.deepEqual(snapshot(),before);
});
test("non-supplier expense restrictions, period and booking scope, void correction",async()=>{
 const {call,snapshot}=fixture();const before=snapshot();
 assert.equal((await call("/expenses","POST",{...expense,not_supplier:false})).status,400);
 assert.equal((await call("/expenses","POST",{...expense,case_id:2})).status,409);
 assert.equal((await call("/expenses","POST",{...expense,case_id:3})).status,409);
 assert.equal((await call("/expenses","POST",expense)).status,200);
 assert.equal((await call("/expenses","POST",expense)).status,409);
 assert.equal((await call("/expenses","POST",{...expense,case_id:1,category:"Bank / payment fees",reference:"SYN-EXP-2",amount_minor:3000})).status,200);
 const d=(await call("?from="+old+"&to="+today)).data;assert.equal(d.cash.expenses_minor,53000);assert.equal(d.cash.general_expenses_minor,50000);assert.equal(d.cash.net_movement_minor,697000);
 assert.equal((await call("/cases/1")).data.booking.direct_expenses_minor,3000);
 assert.equal((await call("/expenses?from="+today+"&to="+today)).data.items.length,2);
 assert.equal((await call("/expenses/1/void","PUT",{reason:"Duplicate",correction_confirmed:true})).status,200);
 assert.equal((await call("?from="+old+"&to="+today)).data.cash.expenses_minor,3000);
 assert.deepEqual(snapshot(),before);
});
test("immutable invoice draft amounts, missing-tax warning, guarded external registration and correction",async()=>{
 const {call,snapshot}=fixture();const before=snapshot();
 assert.equal((await call("/cases/3/invoice","POST",draft)).status,404);
 assert.equal((await call("/cases/2/invoice","POST",draft)).status,404);
 assert.equal((await call("/cases/1/invoice","POST",draft)).status,200);
 assert.equal((await call("/cases/1/invoice","POST",draft)).status,409);
 let d=(await call("/cases/1")).data.invoice;assert.equal(d.snapshot.net_minor,1000000);assert.equal(d.snapshot.total_minor,1070000);assert.ok(!JSON.stringify(d).includes("DO-NOT-EXPOSE"));
 assert.equal((await call("/cases/1/invoice","PUT",{...draft,billing_name:"Revised",revision:1})).status,200);
 assert.equal((await call("/cases/1/invoice","PUT",{...draft,revision:1})).status,409);
 const reg={external_reference:"SYN-INV-1",external_issued_on:today,external_total_minor:1070000,revision:2,issued_externally:true};
 assert.equal((await call("/cases/1/invoice/register","PUT",{...reg,issued_externally:false})).status,400);
 assert.equal((await call("/cases/1/invoice/register","PUT",reg)).status,200);
 assert.equal((await call("/cases/1/invoice","PUT",{...draft,revision:3})).status,409);
 d=(await call("/cases/1")).data.invoice;assert.equal(d.external_reference,"SYN-INV-1");assert.equal(d.billing_name,"Revised");assert.equal(d.snapshot.total_minor,1070000);
 assert.equal((await call("/cases/1/invoice/clear-registration","PUT",{revision:3,reason:"Reference mistyped",correction_confirmed:true})).status,200);
 const detail=(await call("/cases/1")).data;assert.equal(detail.invoice.external_reference,null);assert.match(detail.history[0].summary,/SYN-INV-1/);
 assert.equal((await call("/cases/5/invoice","POST",draft)).status,200);assert.equal((await call("/cases/5")).data.invoice.snapshot.gst_minor,null);
 assert.deepEqual(snapshot(),before);
});
test("atomic race guard prevents additional refund, invoice or expense for a case reclassified before mutation",async()=>{
 const {call,db,sql}=fixture();
 db.beforeBatch=()=>sql.prepare("UPDATE crm_booking_cases SET is_test=1 WHERE id=1").run();
 assert.equal((await call("/cases/1/refunds","POST",refund)).status,409);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM crm_finance_refunds").get().n,0);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM crm_finance_audit").get().n,0);
 assert.equal((await call("/cases/1")).status,404);
});
test("booking payment verification uses net retained advance and still permits genuine receipts after partial refunds",async()=>{
 const {call,sql,db}=fixture();
 const r=await call("/cases/3/refunds","POST",{...refund,payment_id:4,amount_minor:50000,reference:"REF-ADV"});
 assert.equal(r.status,200);
 const booking=async(path,method="GET",body)=>{const res=await crmBookingsApi(new Request("https://fixture.invalid/api/admin/crm/"+path,{method,body:body===undefined?undefined:JSON.stringify(body)}),{DB:db},admin);return {status:res.status,data:await res.json()}};
 const add=async(amt,ref)=>booking("leads/3/booking/payments","POST",{amount_minor:amt,mode:"upi",transaction_reference:ref,paid_on:today});
 const review=async(ref)=>{const id=sql.prepare("SELECT id FROM crm_booking_payments WHERE transaction_reference=?").get(ref).id;return booking("leads/3/booking/payments/"+id+"/review","PUT",{status:"verified",note:"Actual synthetic verification",receipt_checked:true});};
 // Gross reaches 110,000, but only 60,000 is retained, below the 100,000 advance.
 assert.equal((await add(60000,"NEW-1")).status,201);
 assert.equal((await review("NEW-1")).data.booking_confirmed,false);
 let detail=(await booking("leads/3/booking")).data.booking;assert.equal(detail.booking_code,null);assert.equal(detail.refunded_minor,50000);assert.equal(detail.retained_minor,60000);
 // A further genuine receipt reaches the net required advance.
 assert.equal((await add(40000,"NEW-2")).status,201);
 const result=await review("NEW-2");assert.equal(result.status,200);assert.equal(result.data.booking_confirmed,true);
 detail=(await booking("leads/3/booking")).data.booking;assert.equal(detail.booking_code,"TP-BK-000003");assert.equal(detail.retained_minor,100000);
 const list=(await booking("bookings")).data.bookings;assert.equal(list.find(r=>r.id===3).status,"refund_recorded");
});
test("reviewed booking contribution deducts linked non-supplier expenses and suppresses estimate on refunded case",async()=>{
 const {call,sql}=fixture();
 assert.equal((await call("/cases/1")).data.contribution.available,false);
 sql.exec("INSERT INTO crm_supplier_costing_reviews(case_id,reviewed,reviewed_by) VALUES(1,1,'admin')");
 assert.equal((await call("/expenses","POST",{...expense,case_id:1,amount_minor:3000})).status,200);
 const x=(await call("/cases/1")).data.contribution;
 assert.equal(x.available,true);assert.equal(x.net_sales_minor,1000000);assert.equal(x.supplier_cost_minor,300000);assert.equal(x.estimated_contribution_minor,697000);
 assert.equal((await call("/cases/1/refunds","POST",refund)).status,200);
 const after=(await call("/cases/1")).data.contribution;assert.equal(after.available,false);assert.match(after.reason,/Refund recorded/);
});
