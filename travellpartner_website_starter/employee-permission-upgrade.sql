-- Run exactly once during the controlled release, before the new Worker.
-- Preserves formerly implicit read/operation/document access; no new company-wide permissions.
INSERT OR IGNORE INTO employee_permissions(employee_id,permission)
 SELECT employee_id,'operations.manage_assigned' FROM employee_permissions WHERE permission='bookings.manage_assigned';
INSERT OR IGNORE INTO employee_permissions(employee_id,permission)
 SELECT employee_id,'documents.manage_assigned' FROM employee_permissions WHERE permission='bookings.manage_assigned';
INSERT OR IGNORE INTO employee_permissions(employee_id,permission)
 SELECT employee_id,'payments.view_assigned' FROM employee_permissions WHERE permission='bookings.manage_assigned';
-- Force reauthentication so fresh grants are visible.
UPDATE employee_accounts SET session_version=session_version+1 WHERE id IN (SELECT employee_id FROM employee_permissions WHERE permission='bookings.manage_assigned');
