import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
globalThis.crypto ??= webcrypto;
import {hashEmployeePassword,verifyEmployeePassword} from "./employee-password.js";
import {hasEmployeePermission,validateEmployeeClaims} from "./employee-auth.js";
import {authorizeEmployeeRequest,requireAssignedPermission} from "./employee-authorization.js";
import {employeeAdminApi} from "./employee-admin-api.js";
test("password hashing, unique salts and verification",async()=>{
 const p="test-only-password-123";
 const a=await hashEmployeePassword(p),b=await hashEmployeePassword(p);
 assert.notEqual(a.password_salt,b.password_salt);
 assert.equal(await verifyEmployeePassword(p,a),true);
 assert.equal(await verifyEmployeePassword("wrong-password",a),false);
 await assert.rejects(hashEmployeePassword("short"));
});
test("employee authorization denies unlisted routes and foreign records",()=>{
 const identity={role:"employee",id:1,must_change_password:false,permissions:["leads.view_assigned"]};
 assert.equal(authorizeEmployeeRequest(identity,"GET","/api/admin/employees"),null);
 assert.equal(requireAssignedPermission(identity,"leads.view_assigned",{assigned_employee_id:2}),false);
 assert.equal(requireAssignedPermission(identity,"leads.view_assigned",{assigned_employee_id:1}),true);
 assert.equal(hasEmployeePermission({...identity,must_change_password:true},"leads.view_assigned"),false);
});
test("expired claims rejected without database access",async()=>{
 assert.equal(await validateEmployeeClaims(null,{role:"employee",employee_id:1,sub:"employee:1",exp:1}),null);
});
test("admin API rejects anonymous and employee identities",async()=>{
 for(const actor of [null,{sub:"employee:1",role:"employee"}]){
 const response=await employeeAdminApi(new Request("https://example.test/api/admin/employees"),{},async()=>actor);
 assert.equal(response.status,401);
 }
});
