import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {performance} from "node:perf_hooks";

const read=n=>readFileSync(new URL("../"+n,import.meta.url),"utf8");
// Same verified core schema as the Worker integration test, not production data.
const schema=read("tests/e2e-crm-local.test.mjs").match(/sql\.exec\(`([\s\S]+?)`\);/)[1];
const db=new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
db.exec(read("employee-schema.sql"));
db.exec(schema);
// Foreign keys still enforced. Use real synthetic employee accounts for scopes.
db.exec(`
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1000)
INSERT INTO employee_accounts(id,name,email,password_hash,password_salt,password_iterations)
SELECT i,'Synthetic Employee '||i,i||'@example.invalid','fixture','fixture',100000 FROM n;
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<100000)
INSERT INTO crm_leads(id,customer_name,assigned_employee_id,destination,status)
SELECT i,'Synthetic lead '||i,1+(i%1000),'Goa',CASE WHEN (i/1000)%2=0 THEN 'assigned' ELSE 'contacted' END FROM n;
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<200000)
INSERT INTO crm_lead_activities(id,lead_id,actor,activity_type,notes,created_at)
SELECT i,1+((i-1)%100000),'admin','note','Synthetic note',CASE WHEN i>100000 THEN '2026-12-01' ELSE '2026-12-02' END FROM n;
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<200000)
INSERT INTO crm_followups(id,lead_id,employee_id,due_at,status)
SELECT i,1+((i-1)%100000),1+((1+((i-1)%100000))%1000),'2027-01-01T12:00:00.000Z',
CASE WHEN i%100=0 THEN 'pending' ELSE 'completed' END FROM n;
INSERT INTO crm_quotations(id,lead_id,title,created_by)
SELECT id,id,'Synthetic quote','admin' FROM crm_leads;
`);
const checks=[
 ["Employee lead pagination","SELECT l.* FROM crm_leads l WHERE l.id>? AND l.assigned_employee_id=? ORDER BY l.id LIMIT 101",[0,501],"tp_perf1_leads_owner",100],
 ["Lead activity history","SELECT * FROM crm_lead_activities WHERE lead_id=? AND id>? AND EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND (?=1 OR assigned_employee_id=?)) ORDER BY id LIMIT 101",[98765,0,98765,1,null],"tp_perf1_activities_lead",2],
 ["Lead follow-up history","SELECT * FROM crm_followups WHERE lead_id=? AND id>? AND EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND (?=1 OR assigned_employee_id=?)) ORDER BY id LIMIT 101",[98765,0,98765,1,null],"tp_perf1_followups_lead",2],
 ["Quotation list","SELECT q.id,q.title,q.created_by,q.created_at FROM crm_quotations q WHERE q.lead_id=? AND q.id>? AND EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND (?=1 OR assigned_employee_id=?)) ORDER BY q.id LIMIT 101",[98765,0,98765,1,null],"crm_quotations_lead",1],
 ["Pending follow-up aggregate","SELECT COUNT(*) AS pending, COALESCE(SUM(julianday(f.due_at)<julianday(?)),0) AS overdue FROM crm_followups f JOIN crm_leads l ON l.id=f.lead_id WHERE f.status='pending'",["2027-01-02"],"tp_perf1_followups_pending",1]
];
const plan=(q,args)=>db.prepare("EXPLAIN QUERY PLAN "+q).all(...args).map(row=>row.detail).join(" | ");
const median=(q,args)=>{
 const stmt=db.prepare(q);for(let i=0;i<3;i++)stmt.all(...args);
 const times=[];for(let i=0;i<21;i++){const t=performance.now();stmt.all(...args);times.push(performance.now()-t);}
 return times.sort((a,b)=>a-b)[10];
};
const tables=["crm_leads","crm_lead_activities","crm_followups","crm_quotations"];
const counts=()=>tables.map(t=>db.prepare("SELECT COUNT(*) AS n FROM "+t).get().n);
const storage=()=>db.prepare("PRAGMA page_count").get().page_count*db.prepare("PRAGMA page_size").get().page_size;
test("Phase 1: query parity, indexed plans, idempotence and rollback at scale",()=>{
 const originalCounts=counts(),originalSize=storage();
 const baseline=checks.map(([label,q,args,,n])=>{
  const rows=db.prepare(q).all(...args);assert.equal(rows.length,n,label);
  return {rows,plan:plan(q,args),ms:median(q,args)};
 });
 db.exec(read("crm-performance-phase1.sql"));db.exec(read("crm-performance-phase1.sql"));
 db.exec("PRAGMA optimize");
 assert.deepEqual(counts(),originalCounts);
 assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
 assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
 for(const [i,[label,q,args,index]] of checks.entries()){
  const before=baseline[i],afterPlan=plan(q,args),ms=median(q,args);
  assert.deepEqual(db.prepare(q).all(...args),before.rows,label);
  // The live quotation index is intentionally retained as a control.
  if(index==="crm_quotations_lead")assert.ok(before.plan.includes(index));
  else assert.ok(!before.plan.includes(index));
  assert.ok(afterPlan.includes(index),afterPlan);
  if(index==="tp_perf1_leads_owner"||index==="tp_perf1_activities_lead")assert.ok(!afterPlan.includes("TEMP B-TREE"));
  console.log(label+": "+before.ms.toFixed(3)+" ms -> "+ms.toFixed(3)+" ms; "+before.plan+" -> "+afterPlan);
 }
 console.log("Synthetic indexed data size: "+originalSize+" -> "+storage()+" bytes");
 db.exec("SAVEPOINT writes");
 db.exec("UPDATE crm_leads SET assigned_employee_id=500 WHERE id=500; UPDATE crm_followups SET status='completed' WHERE id=100;");
 assert.equal(db.prepare(checks[0][1]).all(...checks[0][2]).length,99);
 assert.equal(db.prepare(checks[4][1]).get(...checks[4][2]).pending,1999);
 db.exec("ROLLBACK TO writes; RELEASE writes");
 db.exec(read("crm-performance-phase1-rollback.sql"));db.exec(read("crm-performance-phase1-rollback.sql"));
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND name GLOB 'tp_perf1_*'").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('crm_leads_owner_status','crm_activities_lead','crm_followups_due','crm_quotations_lead')").get().n,4);
 assert.deepEqual(counts(),originalCounts);
 for(const [i,[label,q,args]] of checks.entries())assert.deepEqual(db.prepare(q).all(...args),baseline[i].rows,label);
 assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
});
