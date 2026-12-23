import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {phoneKey,phoneVariants,emailKey,contactPredicate,phoneExpression,emailExpression} from "../crm-duplicate-contacts.js";
import {crmLeadsApi} from "../crm-leads-api.js";
import worker from "../worker.js";

const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const migration=read("crm-duplicate-phase2b.sql");
const uuid=()=>crypto.randomUUID();
const admin={sub:"admin"};
const employee=id=>({role:"employee",id,permissions:["leads.create","leads.view_assigned"]});
function fixture(migrate=true){
 const sql=new DatabaseSync(":memory:");
 sql.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE enquiries(id INTEGER PRIMARY KEY AUTOINCREMENT,customer_name TEXT NOT NULL,email TEXT,phone TEXT,destination TEXT,travel_date TEXT,travellers INTEGER,message TEXT,status TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE crm_leads(id INTEGER PRIMARY KEY AUTOINCREMENT,enquiry_id INTEGER UNIQUE REFERENCES enquiries(id),customer_name TEXT NOT NULL,email TEXT,phone TEXT,destination TEXT,travel_date TEXT,travellers INTEGER,message TEXT,source TEXT,status TEXT,assigned_employee_id INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TRIGGER crm_capture_enquiry AFTER INSERT ON enquiries BEGIN INSERT INTO crm_leads(enquiry_id,customer_name,email,phone,destination,travel_date,travellers,message,source,status) VALUES(NEW.id,NEW.customer_name,NEW.email,NEW.phone,NEW.destination,NEW.travel_date,NEW.travellers,NEW.message,'website','new'); END;
 CREATE TABLE crm_quotations(id INTEGER PRIMARY KEY,lead_id INTEGER REFERENCES crm_leads(id),title TEXT);
 CREATE TABLE crm_lead_activities(id INTEGER PRIMARY KEY,lead_id INTEGER REFERENCES crm_leads(id),notes TEXT);
 INSERT INTO crm_leads(customer_name,phone,email,destination,travel_date,source,status,assigned_employee_id) VALUES('Existing customer','+91 98765-43210','Customer@Example.invalid','Goa','2027-02-10','manual','quotation_shared',7);
 INSERT INTO crm_quotations VALUES(1,1,'Existing quotation'); INSERT INTO crm_lead_activities VALUES(1,1,'Existing history');`);
 sql.exec(read("crm-lead-guest-counts-schema.sql"));if(migrate){sql.exec(migration);sql.exec(migration)}
 class Statement{
  constructor(q,a=[]){this.q=q;this.a=a}
  bind(...a){assert.ok(a.length<=100);return new Statement(this.q,a)}
  get(){return sql.prepare(this.q)}
  async first(){return this.get().get(...this.a)||null}
  async all(){return {results:this.get().all(...this.a)}}
  execute(){const r=this.get().run(...this.a);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}
  async run(){return this.execute()}
 }
 const db={prepare:q=>new Statement(q),async batch(statements){sql.exec("BEGIN");try{const r=statements.map(s=>s.execute());sql.exec("COMMIT");return r}catch(e){sql.exec("ROLLBACK");throw e}}};
 const env={DB:db};
 const call=async(b,identity=admin,path=identity.role==="employee"?"employee":"admin")=>{
  const r=await crmLeadsApi(new Request("https://fixture.invalid/api/"+path+"/crm/leads",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}),env,identity);
  return {status:r.status,body:await r.json()};
 };
 const publicCall=async(b)=>{const r=await worker.fetch(new Request("https://fixture.invalid/api/public/enquiries",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}),env);return {status:r.status,body:await r.json()}};
 const count=t=>sql.prepare("SELECT count(*) AS n FROM "+t).get().n;
 return {sql,db,env,call,publicCall,count};
}
const lead={customer_name:"QA Customer",phone:"9876543210",destination:"Goa",travel_date:"2027-02-10"};
test("phone normalization and query keys support India, standard international prefixes, punctuation and blank values without fuzzy suffix matches",()=>{
 const variants=["9876543210","09876543210","+91 98765-43210","0091 (98765) 43210","+91 (0) 98765.43210","0091 (0) 98765–43210","98765\u00a043210"];
 for(const n of variants){assert.equal(phoneKey(n),"9876543210",n);assert.ok(phoneVariants(n).includes("919876543210"))}
 assert.equal(phoneKey("0044 7700 900001"),phoneKey("+44 7700 900001"));
 assert.notEqual(phoneKey("+44 98765 43210"),phoneKey("9876543210"));
 assert.equal(phoneKey("N/A"),"");assert.equal(phoneKey(""),"");assert.equal(emailKey(" \tUser@EXAMPLE.INVALID\n"),"user@example.invalid");
 assert.equal(phoneKey("0000000001"),"0000000001");
});
test("migration and 50,000 synthetic leads: both contact indexes used; existing rows untouched; new writes and edits are indexed",()=>{
 const {sql}=fixture(false);
 const before=sql.prepare("SELECT * FROM crm_leads").all();
 sql.exec("BEGIN");const insert=sql.prepare("INSERT INTO crm_leads(customer_name,phone,email) VALUES('Synthetic',?,?)");
 for(let n=0;n<50000;n++)insert.run(String(6000000000+n),"synthetic"+n+"@example.invalid");sql.exec("COMMIT");
 sql.exec(migration);sql.exec(migration);
 assert.deepEqual(sql.prepare("SELECT * FROM crm_leads WHERE id=1").all(),before);
 assert.equal(sql.prepare("SELECT count(*) n FROM crm_leads").get().n,50001);
 const c=contactPredicate("0091 98765-43210"," CUSTOMER@example.invalid ");
 const q="SELECT id FROM crm_leads WHERE "+c.sql;
 const plan=sql.prepare("EXPLAIN QUERY PLAN "+q).all(...c.values).map(x=>x.detail).join("\n");
 assert.match(plan,/SEARCH crm_leads USING INDEX tp_dup2b_phone/);assert.match(plan,/SEARCH crm_leads USING INDEX tp_dup2b_email/);assert.doesNotMatch(plan,/SCAN crm_leads/);
 assert.deepEqual(sql.prepare(q).all(...c.values).map(r=>r.id),[1]);
 const edit=sql.prepare("INSERT INTO crm_leads(customer_name,phone,email) VALUES('New',?,?)").run("+44 7700 900001","Other@example.invalid").lastInsertRowid;
 const uk=contactPredicate("00447700900001",null);
 assert.equal(sql.prepare("SELECT id FROM crm_leads WHERE "+uk.sql).get(...uk.values).id,edit);
 sql.prepare("UPDATE crm_leads SET phone=? WHERE id=?").run("9988776655",edit);
 assert.equal(sql.prepare("SELECT id FROM crm_leads WHERE "+uk.sql).get(...uk.values),undefined);
 const changed=contactPredicate("+91 9988776655",null);assert.equal(sql.prepare("SELECT id FROM crm_leads WHERE "+changed.sql).get(...changed.values).id,edit);
 assert.ok(migration.includes(phoneExpression));assert.ok(migration.includes(emailExpression));
});
test("duplicate warning, explicit separate new trip, existing customer history, no employee details leaked",async()=>{
 const f=fixture(),original=f.sql.prepare("SELECT * FROM crm_leads WHERE id=1").get();
 for(const b of [{...lead,phone:"00919876543210"},{...lead,phone:"",email:" customer@EXAMPLE.INVALID "}]){
  const r=await f.call(b,employee(8));assert.equal(r.status,409);assert.equal(r.body.code,"POSSIBLE_REPEAT");
  assert.deepEqual(Object.keys(r.body).sort(),["code","message","success"]);assert.doesNotMatch(JSON.stringify(r.body),/Goa|quotation_shared|Existing customer|Example.invalid|assigned_employee_id/i);
 }
 assert.equal(f.count("crm_leads"),1);
 const r=await f.call({...lead,destination:"Bali",travel_date:"2027-04-12",confirm_repeat:true,submission_id:uuid()},employee(8));
 assert.equal(r.status,201);assert.notEqual(r.body.id,1);
 const newLead=f.sql.prepare("SELECT * FROM crm_leads WHERE id=?").get(r.body.id);
 assert.equal(newLead.assigned_employee_id,8);assert.equal(newLead.status,"assigned");
 assert.deepEqual(f.sql.prepare("SELECT * FROM crm_leads WHERE id=1").get(),original);
 assert.equal(f.count("crm_quotations"),1);assert.equal(f.count("crm_lead_activities"),1);
});
test("atomic concurrent unconfirmed contact insert, explicit repeat retains independent record",async()=>{
 const f=fixture(),b={...lead,phone:"9123456780"};
 const replies=await Promise.all([f.call({...b,submission_id:uuid()}),f.call({...b,phone:"+91 91234-56780",submission_id:uuid()},employee(8))]);
 assert.deepEqual(replies.map(r=>r.status).sort(),[201,409]);assert.equal(f.count("crm_leads"),2);
 const confirmed=await f.call({...b,confirm_repeat:true,destination:"Kerala",submission_id:uuid()});
 assert.equal(confirmed.status,201);assert.equal(f.count("crm_leads"),3);
});
test("manual replay with guest counts and ages does not create or attach any extra records; conflict, authorization and legacy behavior",async()=>{
 const f=fixture(),b={...lead,confirm_repeat:true,submission_id:uuid(),adult_count:2,child_count:1,infant_count:1,child_ages:[7],infant_ages:[12],travellers:4};
 const results=await Promise.all([f.call(b),f.call(b)]);
 assert.ok(results.every(r=>r.status===201));assert.equal(results[0].body.id,results[1].body.id);
 assert.equal(results.filter(r=>r.body.replayed).length,1);assert.equal(f.count("crm_leads"),2);
 assert.equal(f.count("crm_lead_guest_counts"),1);assert.equal(f.count("crm_lead_guest_ages"),1);
 assert.equal(f.sql.prepare("SELECT lead_id FROM crm_lead_guest_counts").get().lead_id,results[0].body.id);
 assert.equal((await f.call({...b,child_ages:[8]})).body.code,"SUBMISSION_CONFLICT");
 assert.equal((await f.call({...b,submission_id:uuid(),confirm_repeat:false})).body.code,"POSSIBLE_REPEAT");
 assert.equal(f.count("crm_lead_guest_counts"),1);assert.equal(f.count("crm_lead_guest_ages"),1);
 assert.equal((await f.call({...b,submission_id:"bad"})).status,400);
 assert.equal((await f.call(b,{role:"employee",id:9,permissions:[]})).status,403);
 const other=await f.call(b,employee(9));assert.equal(other.status,201);assert.notEqual(other.body.id,results[0].body.id);
 const legacy=fixture(false);assert.equal((await legacy.call({...lead,phone:"9988776611"})).status,201);
 assert.equal((await legacy.call(lead)).status,409);
});
test("website enquiry retries create exactly one enquiry and one linked CRM lead; different submissions remain distinct",async()=>{
 const f=fixture(),b={name:"QA Site Guest",phone:"+91 99999 88888",destination:"Goa",month:"January",travellers:"Family with children",message:"Synthetic only",submission_id:uuid()};
 const responses=await Promise.all([f.publicCall(b),f.publicCall(b)]);
 assert.ok(responses.every(x=>x.status===201));assert.equal(responses[0].body.enquiryId,responses[1].body.enquiryId);assert.equal(responses.filter(x=>x.body.replayed).length,1);
 assert.equal(f.count("enquiries"),1);assert.equal(f.count("crm_leads"),2);
 const stored=f.sql.prepare("SELECT * FROM crm_leads WHERE enquiry_id=?").get(responses[0].body.enquiryId);assert.equal(stored.source,"website");assert.equal(stored.destination,"Goa");
 assert.equal((await f.publicCall({...b,destination:"Bali"})).body.code,"SUBMISSION_CONFLICT");
 assert.equal((await f.publicCall({...b,submission_id:"bad"})).status,400);
 assert.equal((await f.publicCall({...b,submission_id:uuid(),destination:"Bali"})).status,201);
 assert.equal((await f.publicCall({...b,submission_id:uuid()})).status,201);
 assert.equal((await f.publicCall({...b,submission_id:null})).status,201);
 assert.equal(f.count("enquiries"),4);assert.equal(f.count("crm_leads"),5);
});
test("actual admin contact map agrees with Worker keys and classifies warning without scanning each row",()=>{
 const html=read("admin/crm.html"),source=html.slice(html.indexOf("const separators="),html.indexOf("function createLeadSubmissionAttempt"));
 const rows=[{id:1,phone:"+91 98765-43210",email:"CUSTOMER@example.invalid",destination:"Goa",travel_date:"2027-02-10",status:"new"},{id:2,phone:"00919876543210",email:"",destination:"Bali",status:"assigned"},{id:3,phone:"1112223333",email:"",destination:"Japan",status:"new"}];
 const c=vm.createContext({rows});vm.runInContext(source+"\ncontactIndex=buildContactIndex(rows)",c);
 for(const row of rows){assert.equal(vm.runInContext("phoneKey("+JSON.stringify(row.phone)+")",c),phoneKey(row.phone));assert.equal(vm.runInContext("emailKey("+JSON.stringify(row.email)+")",c),emailKey(row.email))}
 assert.equal(vm.runInContext("hasDuplicateContact(rows[0])",c),true);assert.equal(vm.runInContext("hasDuplicateContact(rows[2])",c),false);
 assert.equal(vm.runInContext("duplicateMatches(rows[0]).length",c),2);
 assert.match(vm.runInContext("duplicatePrompt(rows[0],duplicateMatches(rows[0]))",c),/Possible duplicate trip/);
 assert.match(vm.runInContext("duplicatePrompt({...rows[0],destination:'Kerala'},duplicateMatches(rows[0]))",c),/returning customer/);
 assert.match(html,/contactIndex=buildContactIndex\(leads\)/);assert.match(html,/if\(hasDuplicateContact\(l\)\)/);
});
test("submission retries retain ID for identical form, changed form and new trip get new ID",()=>{
 for(const file of ["admin/crm.html","employee/crm.html","app-catalog-20261216.js","app.js","app-assistant.js"]){
  const s=read(file),start=s.indexOf("function createLeadSubmissionAttempt(){"),end=s.indexOf("\n}",start)+2;
  const c=vm.createContext({crypto});vm.runInContext(s.slice(start,end)+"\nconst attempt=createLeadSubmissionAttempt()",c);
  const key=vm.runInContext("attempt.keyFor({destination:'Goa'})",c);
  assert.equal(vm.runInContext("attempt.keyFor({destination:'Goa'})",c),key,file);
  assert.notEqual(vm.runInContext("attempt.keyFor({destination:'Bali'})",c),key,file);
  vm.runInContext("attempt.reset()",c);assert.notEqual(vm.runInContext("attempt.keyFor({destination:'Goa'})",c),key,file);
 }
 for(const file of ["lead-upgrade-assistant-raised.js","lead-upgrade-assistant.js","lead-upgrade-chat.js","lead-upgrade.js"])assert.match(read(file),/body:JSON.stringify\(enquiryAttempt\(/);
});
