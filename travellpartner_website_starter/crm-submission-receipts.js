// Optional per-attempt random ID. Older clients without an ID retain their prior behavior.
// Scope prevents an employee from replaying another employee's request.
export function submissionKey(value){
 if(value==null)return null;
 if(typeof value!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw Error("Invalid submission reference");
 return value.toLowerCase();
}
export async function submissionReceipt(scope,key,values){
 if(!key)return null;
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(values)));
 return {scope,key,hash:Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("")};
}
export function receiptGuard(r){
 return r?{sql:"NOT EXISTS (SELECT 1 FROM tp_submission_receipts WHERE scope=? AND submission_key=?)",values:[r.scope,r.key]}:{sql:"1",values:[]};
}
// WITHOUT ROWID table preserves last_insert_rowid() of the record from the preceding insert.
// The previous write must be a conditional INSERT of exactly one related row, or a no-op.
export function recordReceipt(db,r){
 return db.prepare("INSERT INTO tp_submission_receipts(scope,submission_key,payload_hash,record_id) SELECT ?,?,?,last_insert_rowid() WHERE changes()=1").bind(r.scope,r.key,r.hash);
}
export async function readReceipt(db,r){
 if(!r)return null;
 const found=await db.prepare("SELECT payload_hash,record_id FROM tp_submission_receipts WHERE scope=? AND submission_key=?").bind(r.scope,r.key).first();
 return found?{conflict:found.payload_hash!==r.hash,id:found.record_id}:null;
}
