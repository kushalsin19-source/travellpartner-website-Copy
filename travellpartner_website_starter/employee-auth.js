// Staging module only. Do not expose login routes before rate limiting,
// password-change enforcement and route authorization are integrated and tested.
import {verifyEmployeePassword} from "./employee-password.js";

export async function verifyEmployeeCredentials(db,email,password,pepper){
  if(typeof email!=="string"||email.length>254||typeof password!=="string"||new TextEncoder().encode(password).length>1024)return null;
  const account=await db.prepare("SELECT id, email, active, password_hash, password_salt, password_iterations, session_version, must_change_password FROM employee_accounts WHERE email = ? COLLATE NOCASE LIMIT 1").bind(email.trim()).first();
  if(!account||Number(account.active)!==1||!await verifyEmployeePassword(password,account,pepper))return null;
  return {sub:"employee:"+account.id,role:"employee",employee_id:Number(account.id),session_version:Number(account.session_version),must_change_password:Number(account.must_change_password)===1};
}

// Accept only claims already verified cryptographically by the caller.
export async function validateEmployeeClaims(db,claims){
  if(!claims||claims.role!=="employee"||!Number.isSafeInteger(claims.employee_id)||claims.employee_id<1||claims.sub!=="employee:"+claims.employee_id||!Number.isSafeInteger(claims.exp)||claims.exp<=Math.floor(Date.now()/1000))return null;
  const account=await db.prepare("SELECT id, name, email, active, session_version, must_change_password FROM employee_accounts WHERE id = ?").bind(claims.employee_id).first();
  if(!account||Number(account.active)!==1||Number(account.session_version)!==claims.session_version)return null;
  const result=await db.prepare("SELECT permission FROM employee_permissions WHERE employee_id = ?").bind(account.id).all();
  return {role:"employee",id:Number(account.id),name:account.name,email:account.email,session_version:Number(account.session_version),must_change_password:Number(account.must_change_password)===1,permissions:(result.results||[]).map(row=>row.permission)};
}
export function hasEmployeePermission(identity,permission){
  return identity?.role==="employee"&&identity.must_change_password===false&&Array.isArray(identity.permissions)&&identity.permissions.includes(permission);
}
