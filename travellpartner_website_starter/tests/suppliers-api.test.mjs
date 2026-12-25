import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { crmSuppliersApi } from "../crm-suppliers-api.js";
const admin={sub:"admin"},employee={role:"employee",id:1,permissions:["supplier_rates.view","bookings.manage_assigned"],must_change_password:false};
const schema=name=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
const supplier={name:"Demo DMC",supplier_type:"DMC",destinations:["Bali","BALI","Thailand"],contact_person:"Test Contact",phone:"",email:"",notes:"",active:1};
const service={supplier_id:1,service_type:"DMC package",description:"Ground handling",confirmation_ref:"DMC-TEST",service_date:"",cost_minor:8000000,status:"confirmed",notes:""};
const schedule={label:"Advance",due_date:"2020-01-01",amount_minor:3000000};
const pay={amount_minor:2000000,paid_on:today,mode:"bank_transfer",reference:"TEST-ONLY-001",notes:"",already_paid:true};
function dbFixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec(`
 PRAGMA foreign_keys=ON;
 CREATE TABLE employee_accounts(id INTEGER PRIMARY KEY,name TEXT);
 CREATE TABLE crm_leads(id INTEGER PRIMARY KEY,customer_name TEXT,destination TEXT,travel_date TEXT,assigned_employee_id INTEGER,status TEXT);
 CREATE TABLE crm_quotations(id INTEGER PRIMARY KEY,lead_id INTEGER,title TEXT);
 CREATE TABLE crm_quotation_versions(id INTEGER PRIMARY KEY,quotation_id INTEGER,version INTEGER,package_snapshot TEXT);
 `);
 sql.exec(schema("crm-booking-schema.sql"));sql.exec(schema("crm-booking-test-mode.sql"));sql.exec(schema("crm-operations-schema.sql"));
 const create=(id,isTest,confirmed,snapshot={pricing:{gst_minor:500000,tcs_minor:200000,subtotal_minor:10500000}})=>{
  sql.prepare("INSERT INTO crm_leads VALUES(?,?,?,?,?,?)").run(id,"Demo customer "+id,"Bali",today,1,confirmed?"confirmed":"quotation_shared");
  sql.prepare("INSERT INTO crm_quotations VALUES(?,?,?)").run(id,id,"Example quote");
  sql.prepare("INSERT INTO crm_quotation_versions VALUES(?,?,?,?)").run(id,id,1,JSON.stringify(snapshot));
  sql.prepare("INSERT INTO crm_booking_cases(id,lead_id,quotation_version_id,total_minor,advance_required_minor,accepted_by,acceptance_note,booking_code,confirmed_at,is_test) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,id,id,10700000,1000000,"admin","Demo",confirmed?(isTest?"TP-TEST-":"TP-BK-")+id:null,confirmed?today:null,isTest);
 };
 create(1,0,true);create(2,1,true);create(3,0,false);create(4,0,true,{});
 const originals=["crm_booking_cases","crm_booking_payments","crm_leads","crm_quotation_versions","crm_booking_operations"];
 const snapshot=()=>originals.map(t=>sql.prepare("SELECT * FROM "+t).all());
 const before=snapshot();sql.exec(schema("crm-suppliers-schema.sql"));sql.exec(schema("crm-suppliers-schema.sql"));assert.deepEqual(snapshot(),before);
 class Statement{
  constructor(q,args=[]){this.q=q;this.args=args}
  bind(...args){return new Statement(this.q,args)}
  async first(){return sql.prepare(this.q).get(...this.args)||null}
  async all(){return {results:sql.prepare(this.q).all(...this.args)}}
  async run(){return {meta:{changes:Number(sql.prepare(this.q).run(...this.args).changes)}}}
 }
 const db={prepare:q=>new Statement(q),async batch(stmts){if(db.beforeBatch){const h=db.beforeBatch;db.beforeBatch=null;h()}sql.exec("BEGIN");try{const r=[];for(const s of stmts)r.push(await s.run());sql.exec("COMMIT");return r;}catch(e){sql.exec("ROLLBACK");throw e;}}};
 const call=async(path,method="GET",b,identity=admin,role=identity.sub==="admin"?"admin":"employee")=>{
  const res=await crmSuppliersApi(new Request("https://test.invalid/api/"+role+"/crm/"+path,{method,headers:{"Content-Type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)}),{DB:db},identity);
  return {status:res.status,data:await res.json()};
 };
 const setup=async()=>{assert.equal((await call("suppliers","POST",supplier)).status,200);assert.equal((await call("supplier-bookings/1/services","POST",service)).status,200);};
 const ledger=()=>call("supplier-bookings/1").then(x=>x.data);
 return {sql,db,call,setup,ledger,snapshot,before,create};
}
test("schema idempotent; admin only, confirmed live bookings, unknown tax fields not assumed",async()=>{
 const {call}=dbFixture();
 assert.equal((await call("suppliers","GET",undefined,employee)).status,403);
 assert.equal((await call("supplier-bookings","GET",undefined,employee,"admin")).status,403);
 assert.equal((await call("suppliers","GET",undefined,admin,"employee")).status,403);
 const {data}=await call("supplier-bookings");assert.deepEqual(data.bookings.map(b=>b.id),[1,4]);
 assert.equal(data.bookings[0].net_sales_minor,10000000);
 assert.equal(data.bookings[0].estimated_contribution_minor,null);
 assert.equal(data.bookings[1].net_sales_minor,null);
 for(const id of [2,3]){assert.equal((await call("supplier-bookings/"+id)).status,404);assert.equal((await call("supplier-bookings/"+id+"/services","POST",service)).status,404)}
});
test("supplier CRUD, destination deduplication, uniqueness, stale edit, inactive suppliers",async()=>{
 const {call}=dbFixture();
 assert.equal((await call("suppliers","POST",supplier)).status,200);
 let list=(await call("suppliers")).data.suppliers;assert.deepEqual(list[0].destinations,["BALI","Thailand"]);
 assert.equal((await call("suppliers","POST",{...supplier,name:"demo dmc"})).status,409);
 assert.equal((await call("suppliers/1","PUT",{...supplier,active:0,revision:1})).status,200);
 assert.equal((await call("suppliers/1","PUT",{...supplier,revision:1})).status,409);
 assert.equal((await call("supplier-bookings/1/services","POST",service)).status,409);
 assert.equal((await call("suppliers/1")).data.history.length,2);
});
test("costs, installments, partial payments, amounts, duplicate and estimated margin",async()=>{
 const {call,setup,ledger,snapshot,before}=dbFixture();await setup();
 let d=await ledger();assert.equal(d.booking.cost_minor,8000000);assert.equal(d.booking.estimated_contribution_minor,2000000);assert.equal(d.booking.estimated_margin_percent,20);
 assert.equal(d.booking.unallocated_minor,8000000);assert.equal(d.booking.costing_reviewed,0);
 assert.equal((await call("supplier-bookings/1/review","PUT",{reviewed:1,cost_version:d.booking.cost_version})).status,200);
 assert.equal((await ledger()).booking.costing_reviewed,1);
 assert.equal((await call("supplier-bookings/1/services/1/installments","POST",schedule)).status,200);
 assert.equal((await call("supplier-bookings/1/services/1/installments","POST",{...schedule,amount_minor:6000000})).status,409);
 assert.equal((await call("supplier-bookings/1/services/1/installments","POST",{label:"Balance",due_date:"2999-01-01",amount_minor:5000000})).status,200);
 assert.equal((await call("supplier-bookings/1/services/1/installments/1/payments","POST",{...pay,already_paid:false})).status,400);
 assert.equal((await call("supplier-bookings/1/services/1/installments/1/payments","POST",pay)).status,200);
 assert.equal((await call("supplier-bookings/1/services/1/installments/1/payments","POST",{...pay,amount_minor:1000000})).status,409);
 assert.equal((await call("supplier-bookings/1/services/1/installments/1/payments","POST",{...pay,amount_minor:1100000,reference:"OTHER"})).status,409);
 d=await ledger();assert.equal(d.booking.paid_minor,2000000);assert.equal(d.booking.outstanding_minor,6000000);assert.equal(d.booking.overdue_minor,1000000);assert.equal(d.booking.unallocated_minor,0);
 assert.equal(d.services[0].installments[0].balance_minor,1000000);
 const m=(await call("suppliers")).data.suppliers[0];assert.equal(m.committed_minor,8000000);assert.equal(m.paid_minor,2000000);
 assert.equal((await call("supplier-bookings/1/services/1","PUT",{...service,revision:1,cost_minor:7000000})).status,409);
 assert.equal((await call("supplier-bookings/1/services/1/installments/1","PUT",{...schedule,revision:1,amount_minor:1000000})).status,409);
 assert.equal((await call("supplier-bookings/1/services/1","PUT",{...service,revision:1,cost_minor:9000000})).status,200);
 assert.equal((await ledger()).booking.costing_reviewed,0);
 assert.deepEqual(snapshot(),before);
});
test("correction preserves audit, guards voids and cross-booking references",async()=>{
 const {call,setup,ledger,sql}=dbFixture();await setup();
 const path="supplier-bookings/1/services/1/installments";
 assert.equal((await call(path,"POST",schedule)).status,200);
 assert.equal((await call(path+"/1/payments","POST",pay)).status,200);
 assert.equal((await call(path+"/1/void","PUT",{revision:1,reason:"mistake"})).status,409);
 assert.equal((await call("supplier-bookings/4/services/1/installments/1/payments/1/void","PUT",{reason:"incorrect booking"})).status,409);
 assert.equal((await call("supplier-bookings/1/services/1/void","PUT",{revision:1,reason:"wrong supplier"})).status,409);
 assert.equal((await call(path+"/1/payments/1/void","PUT",{reason:"Ledger correction"})).status,200);
 assert.equal((await call(path+"/1/payments/1/void","PUT",{reason:"repeat"})).status,409);
 assert.equal((await call(path+"/1/void","PUT",{revision:1,reason:"Schedule correction"})).status,200);
 assert.equal((await call("supplier-bookings/1/services/1/void","PUT",{revision:1,reason:"Wrong supplier"})).status,200);
 const d=await ledger();assert.equal(d.booking.cost_minor,0);assert.equal(d.booking.paid_minor,0);assert.equal(d.services[0].status,"voided");
 assert.ok(d.services[0].installments[0].payments[0].voided_at);assert.equal(d.history.length,6);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM crm_supplier_payments").get().n,1);
});
test("review concurrency, planned costs not reviewed, and date/route/input validation",async()=>{
 const {call,setup,ledger,db,sql}=dbFixture();await setup();
 assert.equal((await call("supplier-bookings/1/services/1","PUT",{...service,revision:1,status:"planned",confirmation_ref:""})).status,200);
 assert.equal((await call("supplier-bookings/1/review","PUT",{reviewed:1,cost_version:2})).status,409);
 assert.equal((await call("supplier-bookings/1/services/1","PUT",{...service,revision:2})).status,200);
 assert.equal((await call("supplier-bookings/1/review","PUT",{reviewed:1,cost_version:2})).status,409);
 assert.equal((await call("supplier-bookings/1/review","PUT",{reviewed:1,cost_version:3})).status,200);
 assert.equal((await call("supplier-bookings/1/services","POST",{...service,confirmation_ref:""})).status,400);
 assert.equal((await call("supplier-bookings/1/services","POST",{...service,cost_minor:0})).status,400);
 assert.equal((await call("supplier-bookings/1/services/1/installments","POST",{...schedule,due_date:"2026-02-30"})).status,400);
 assert.equal((await call("supplier-bookings/1/services/1/installments/1/payments/invalid/void","PUT",{reason:"a"})).status,404);
 db.beforeBatch=()=>sql.exec("UPDATE crm_booking_cases SET is_test=1 WHERE id=1");
 assert.equal((await call("supplier-bookings/1/services/1/installments","POST",schedule)).status,409);
 assert.equal((await call("supplier-bookings/1")).status,404);
});
