// Internal staging service. Actor must originate from verified server authentication.
import {hashEmployeePassword} from "./employee-password.js";
function guard(actor){if(actor?.sub!=="admin")throw new Error("Forbidden");}
function employeeId(id){if(!Number.isSafeInteger(id)||id<1)throw new Error("Invalid employee ID");return id;}
export async function listEmployees(db,actor){
 guard(actor);
 return (await db.prepare("SELECT id,name,email,mobile,active,must_change_password,created_at,last_login_at FROM employee_accounts ORDER BY name,id").all()).results;
}
function profile(input){
 const name=String(input.name??"").trim(),email=String(input.email??"").trim().toLowerCase(),mobile=String(input.mobile??"").trim();
 if(!name||name.length>120||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||mobile.length>40)throw new Error("Invalid employee profile");
 return {name,email,mobile};
}
export async function createEmployee(db,actor,input,pepper){
 guard(actor);const p=profile(input);const h=await hashEmployeePassword(input.password,pepper);
 const [result]=await db.batch([db.prepare("INSERT INTO employee_accounts(name,email,mobile,password_hash,password_salt,password_iterations,active,must_change_password) VALUES(?,?,?,?,?,?,0,1)").bind(p.name,p.email,p.mobile,h.password_hash,h.password_salt,h.password_iterations),db.prepare("INSERT INTO employee_audit_log(employee_id,actor_role,action,resource_type,resource_id) SELECT id,'super_admin','account.create','employee',CAST(id AS TEXT) FROM employee_accounts WHERE email=?").bind(p.email)]);
 return {id:result.meta.last_row_id,active:false};
}
export async function updateEmployee(db,actor,id,input){
 guard(actor);employeeId(id);const p=profile(input);
 return db.batch([db.prepare("UPDATE employee_accounts SET name=?,email=?,mobile=?,session_version=session_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(p.name,p.email,p.mobile,id),db.prepare("INSERT INTO employee_audit_log(employee_id,actor_role,action,resource_type,resource_id) SELECT id,'super_admin','account.update','employee',CAST(id AS TEXT) FROM employee_accounts WHERE id=?").bind(id)]);
}
export const PERMISSIONS=Object.freeze(["leads.view_assigned","leads.create","leads.edit_assigned","followups.manage_assigned","packages.view","packages.edit","destinations.view","quotations.manage_assigned","bookings.manage_assigned","supplier_rates.view","payments.record_assigned","performance.view_own"]);
export async function replaceEmployeePermissions(db,actor,id,permissions){
 guard(actor);employeeId(id);
 if(!Array.isArray(permissions)||permissions.some(p=>!PERMISSIONS.includes(p)))throw new Error("Invalid permission");
 if(!await db.prepare("SELECT id FROM employee_accounts WHERE id=?").bind(id).first())throw new Error("Employee not found");
 return db.batch([db.prepare("DELETE FROM employee_permissions WHERE employee_id=?").bind(id),...Array.from(new Set(permissions),p=>db.prepare("INSERT INTO employee_permissions(employee_id,permission) VALUES(?,?)").bind(id,p)),db.prepare("UPDATE employee_accounts SET session_version=session_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id),db.prepare("INSERT INTO employee_audit_log(employee_id,actor_role,action,resource_type,resource_id) VALUES(?,'super_admin','permissions.replace','employee',?)").bind(id,String(id))]);
}
