// Staging only. Actors must come from verified server authentication.
import {hashEmployeePassword,verifyEmployeePassword} from "./employee-password.js";
function guard(actor,id){if(actor?.sub!=="admin")throw new Error("Forbidden");if(!Number.isSafeInteger(id)||id<1)throw new Error("Invalid ID");}
function audit(db,id,action){return db.prepare("INSERT INTO employee_audit_log(employee_id,actor_role,action,resource_type,resource_id) SELECT id,'super_admin',?,'employee',CAST(id AS TEXT) FROM employee_accounts WHERE id=?").bind(action,id);}
export async function setEmployeeActive(db,actor,id,active){
 guard(actor,id);if(typeof active!=="boolean")throw new Error("Invalid status");
 return db.batch([db.prepare("UPDATE employee_accounts SET active=?,session_version=session_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(active?1:0,id),audit(db,id,active?"account.activate":"account.deactivate")]);
}
export async function resetEmployeePassword(db,actor,id,password,pepper){
 guard(actor,id);const h=await hashEmployeePassword(password,pepper);
 return db.batch([db.prepare("UPDATE employee_accounts SET password_hash=?,password_salt=?,password_iterations=?,must_change_password=1,session_version=session_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(h.password_hash,h.password_salt,h.password_iterations,id),audit(db,id,"password.reset")]);
}
export async function changeOwnEmployeePassword(db,identity,currentPassword,newPassword,pepper){
 if(identity?.role!=="employee"||!Number.isSafeInteger(identity.id)||identity.id<1)throw new Error("Forbidden");
 const row=await db.prepare("SELECT * FROM employee_accounts WHERE id=? AND active=1").bind(identity.id).first();
 if(!row||Number(row.session_version)!==identity.session_version||!await verifyEmployeePassword(currentPassword,row,pepper))throw new Error("Invalid credentials");
 if(currentPassword===newPassword)throw new Error("Choose a different password");
 const h=await hashEmployeePassword(newPassword,pepper);
 const result=await db.prepare("UPDATE employee_accounts SET password_hash=?,password_salt=?,password_iterations=?,must_change_password=0,session_version=session_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND active=1 AND session_version=?").bind(h.password_hash,h.password_salt,h.password_iterations,identity.id,row.session_version).run();
 if(result.meta.changes!==1)throw new Error("Account changed; sign in again");
 return {success:true,sign_in_again:true};
}
