// Staging only. Never substitute this module for existing admin authentication.
// No employee routes enabled until their handlers and response fields are reviewed.
import {hasEmployeePermission} from "./employee-auth.js";
const routes = Object.freeze([]);
export function authorizeEmployeeRequest(identity,method,pathname){
 if(identity?.role!=="employee"||identity.must_change_password!==false)return null;
 const route=routes.find(r=>r.method===method&&r.path===pathname);
 if(!route||!hasEmployeePermission(identity,route.permission))return null;
 return route;
}
// Use only with a server-fetched record and a verified employee identity.
// Missing ownership information always denies access.
export function ownsAssignedRecord(identity,record){
 return identity?.role==="employee"&&identity.must_change_password===false&&Number.isSafeInteger(identity.id)&&identity.id>0&&record!=null&&record.assigned_employee_id!=null&&Number(record.assigned_employee_id)===identity.id;
}
export function requireAssignedPermission(identity,permission,record){
 return hasEmployeePermission(identity,permission)&&ownsAssignedRecord(identity,record);
}
