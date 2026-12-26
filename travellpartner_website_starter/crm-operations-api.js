import {canOperationsView,granted} from "./employee-permissions.js";
// Operations is independent of booking acceptance, payment review and quote rendering.
const TASKS = [
  { key: "hotels", label: "Hotel confirmations", optional: true },
  { key: "transport", label: "Transport / DMC confirmations", optional: true },
  { key: "driver", label: "Driver and vehicle details", optional: true },
  { key: "vouchers", label: "Travel vouchers issued", optional: false },
  { key: "briefing", label: "Customer briefing", optional: false },
  { key: "departure", label: "Trip started", optional: false },
  { key: "completion", label: "Trip completed", optional: false },
  { key: "feedback", label: "Feedback requested", optional: true }
];
const PRE_TRIP = TASKS.slice(0, 5);
const STATUSES = ["pending", "in_progress", "done", "not_applicable"];
const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (message, status = 400) => reply({ success: false, message }, status);
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const isDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const isResolved = task => ["done", "not_applicable"].includes(task.status);
const blankTasks = () => Object.fromEntries(TASKS.map(({ key }) => [key, { status: "pending", notes: "" }]));
const scopeSQL = "c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL AND c.is_test=0 AND c.booking_code NOT LIKE 'TP-TEST-%' AND (?=1 OR l.assigned_employee_id=?)";
const fromSQL = " FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id JOIN crm_quotation_versions v ON v.id=c.quotation_version_id JOIN crm_quotations q ON q.id=v.quotation_id LEFT JOIN crm_booking_operations o ON o.case_id=c.id LEFT JOIN employee_accounts e ON e.id=l.assigned_employee_id";
const selectSQL = "SELECT c.id,c.lead_id,c.booking_code,c.confirmed_at,c.total_minor,c.advance_required_minor,l.customer_name,l.destination,l.travel_date,l.status AS lead_status,l.assigned_employee_id,e.name AS assigned_employee,q.title AS quotation_title,v.version,o.start_date,o.end_date,o.tasks_json,o.internal_notes,o.revision,o.updated_at,o.updated_by,COALESCE((SELECT SUM(p.amount_minor) FROM crm_booking_payments p WHERE p.case_id=c.id AND p.status='verified'),0) AS received_minor,COALESCE((SELECT SUM(p.amount_minor) FROM crm_booking_payments p WHERE p.case_id=c.id AND p.status='pending'),0) AS pending_minor";

// Existing bookings without an operations record appear automatically, without any DB writes.
function operation(row) {
  const tasks = row.tasks_json ? JSON.parse(row.tasks_json) : blankTasks();
  const done = PRE_TRIP.filter(t => isResolved(tasks[t.key])).length;
  const stage = tasks.completion.status === "done" ? "completed" :
    tasks.departure.status === "done" ? "travelling" :
    done === PRE_TRIP.length ? "ready" :
    TASKS.some(t => tasks[t.key].status !== "pending") ? "preparing" : "not_started";
  return {
    start_date: row.revision ? row.start_date : (isDate(row.travel_date) ? row.travel_date : ""),
    end_date: row.end_date || "", tasks, internal_notes: row.internal_notes || "",
    revision: row.revision || 0, updated_at: row.updated_at || null, updated_by: row.updated_by || null,
    stage, pretrip_done: done, pretrip_total: PRE_TRIP.length
  };
}
function summary(row) {
  const op = operation(row);
  return {
    id: row.id, lead_id: row.lead_id, booking_code: row.booking_code,
    customer_name: row.customer_name, destination: row.destination,
    travel_date: row.travel_date, lead_status: row.lead_status,
    assigned_employee_id: row.assigned_employee_id, assigned_employee: row.assigned_employee,
    confirmed_at: row.confirmed_at, quotation_title: row.quotation_title, version: row.version,
    total_minor: row.total_minor, received_minor: row.received_minor, pending_minor: row.pending_minor,
    balance_minor: Math.max(0, row.total_minor - row.received_minor),
    start_date: op.start_date, end_date: op.end_date, stage: op.stage,
    pretrip_done: op.pretrip_done, pretrip_total: op.pretrip_total,
    feedback_status: op.tasks.feedback.status, revision: op.revision, updated_at: op.updated_at
  };
}
function validate(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      !Number.isSafeInteger(body.revision) || body.revision < 0 || body.revision >= 1000000) {
    throw Error("Reload the booking before saving.");
  }
  const date = (v, label) => {
    if (v !== "" && !isDate(v)) throw Error("Enter a valid " + label + ".");
    return v;
  };
  const start_date = date(body.start_date, "departure date");
  const end_date = date(body.end_date, "return date");
  if (end_date && (!start_date || end_date < start_date)) throw Error("Return date must be on or after departure.");
  const notes = (v, max, label) => {
    if (typeof v !== "string" || v.length > max || /\u0000/.test(v)) throw Error(label + " must be at most " + max + " characters.");
    return v.trim();
  };
  if (!body.tasks || typeof body.tasks !== "object" || Array.isArray(body.tasks) ||
      Object.keys(body.tasks).length !== TASKS.length ||
      Object.keys(body.tasks).some(key => !TASKS.some(t => t.key === key))) {
    throw Error("Invalid checklist.");
  }
  const tasks = {};
  for (const t of TASKS) {
    const value = body.tasks[t.key];
    if (!value || typeof value !== "object" || !STATUSES.includes(value.status) ||
        (!t.optional && value.status === "not_applicable")) throw Error("Invalid status for " + t.label + ".");
    const taskNotes = notes(value.notes, 2000, t.label + " notes");
    if (value.status === "not_applicable" && !taskNotes) throw Error("Add a reason for " + t.label + " being not applicable.");
    if (value.status === "done" && ["hotels", "transport", "driver", "vouchers", "briefing"].includes(t.key) && !taskNotes) {
      throw Error("Add confirmation / handover details for " + t.label + ".");
    }
    tasks[t.key] = { status: value.status, notes: taskNotes };
  }
  if (tasks.departure.status === "done" && (!start_date || start_date > today())) throw Error("Enter a departure date on or before today before marking the trip started.");
  if (tasks.completion.status === "done" && (tasks.departure.status !== "done" || !end_date || end_date > today())) {
    throw Error("Mark the trip started and enter a return date on or before today before marking it completed.");
  }
  if (isResolved(tasks.feedback) && tasks.completion.status !== "done") throw Error("Mark the trip completed before closing its feedback task.");
  return { start_date, end_date, tasks, internal_notes: notes(body.internal_notes, 4000, "Internal notes"), revision: body.revision };
}
async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error("Missing request body.");
  let raw = "", size = 0;
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 100000) { await reader.cancel(); throw Error("Checklist is too large."); }
    raw += decoder.decode(value, { stream: true });
  }
  raw += decoder.decode();
  try { return JSON.parse(raw); } catch { throw Error("Invalid JSON."); }
}
function changeSummary(previous, next) {
  const changes = [];
  if (!previous.revision) changes.push("Operations record created");
  if (previous.start_date !== next.start_date) changes.push("Departure date updated");
  if (previous.end_date !== next.end_date) changes.push("Return date updated");
  for (const t of TASKS) {
    const a = previous.tasks[t.key], b = next.tasks[t.key];
    if (a.status !== b.status) changes.push(t.label + ": " + a.status.replaceAll("_", " ") + " → " + b.status.replaceAll("_", " "));
    else if (a.notes !== b.notes) changes.push(t.label + " details updated");
  }
  if (previous.internal_notes !== next.internal_notes) changes.push("Internal notes updated");
  return changes.join("; ");
}
// Limit the accepted quotation context to operational fields, not commercial details or payment settings.
function quoteContext(raw) {
  try {
    const p = JSON.parse(raw || "{}");
    const scalar = (value, max=20000) => typeof value === "string" ? value.slice(0,max) : "";
    const array = value => Array.isArray(value) ? value.slice(0,100) : [];
    return {
      duration: scalar(p.duration,100), travel_date: scalar(p.travel_date,40),
      hotels: scalar(p.hotels,10000), transfers: scalar(p.transfers,5000), itinerary: scalar(p.itinerary),
      accommodation: array(p.accommodation).map(h => ({
        city: scalar(h.city,200), hotel: scalar(h.hotel,254), check_in: scalar(h.check_in,40), check_out: scalar(h.check_out,40),
        rooms: array(h.rooms).map(r => ({ room_type:scalar(r.room_type,200), meal_plan:scalar(r.meal_plan,50), quantity: Number.isSafeInteger(r.quantity)?r.quantity:null })),
        notes:scalar(h.notes,2000)
      })),
      transportation: array(p.transportation).map(t => ({
        service:scalar(t.service,50), from:scalar(t.from,254), to:scalar(t.to,254), date:scalar(t.date,40),
        mode:scalar(t.mode,50), vehicle:scalar(t.vehicle,100), pickup_time:scalar(t.pickup_time,10), notes:scalar(t.notes,2000)
      })),
      itinerary_days: array(p.itinerary_days).map(d => ({ day:d.day, date:scalar(d.date,40), title:scalar(d.title,254), description:scalar(d.description,6000) }))
    };
  } catch { return null; }
}

export async function crmOperationsApi(request, env, identity) {
  const url = new URL(request.url);
  const route = url.pathname.match(/^\/api\/(admin|employee)\/crm\/operations(?:\/(\d+))?$/);
  if (!route) return null;
  const admin = route[1] === "admin" && identity?.sub === "admin";
  const employee = route[1] === "employee" && identity?.role === "employee" &&
    Number.isSafeInteger(identity.id) && identity.id > 0 && identity.must_change_password === false &&
    (request.method==="GET"?canOperationsView(identity):granted(identity,"operations.manage_assigned"));
  if (!admin && !employee) return fail("Operations access unavailable.", 403);
  const db = env.DB, scope = [admin ? 1 : 0, admin ? null : identity.id];
  const actor = admin ? "admin" : "employee:" + identity.id;
  if (!route[2]) {
    if (request.method !== "GET") return fail("Method not allowed.", 405);
    const after = Number(url.searchParams.get("after") || 0);
    if (!Number.isSafeInteger(after) || after < 0) return fail("Invalid page.");
    const rows = (await db.prepare(selectSQL + fromSQL + " WHERE " + scopeSQL + " AND c.id>? ORDER BY c.id LIMIT 101").bind(...scope, after).all()).results;
    const bookings = rows.slice(0,100).map(summary);
    return reply({ success:true, bookings, next_after:rows.length > 100 ? bookings.at(-1).id : null });
  }
  const id = Number(route[2]);
  if (!Number.isSafeInteger(id) || id < 1) return fail("Invalid booking.");
  if (!["GET", "PUT"].includes(request.method)) return fail("Method not allowed.", 405);
  const row = await db.prepare(selectSQL + ",v.package_snapshot" + fromSQL + " WHERE " + scopeSQL + " AND c.id=?").bind(...scope,id).first();
  if (!row) return fail("Confirmed live booking not found.",404);
  const previous = operation(row);
  if (request.method === "GET") {
    const history = (await db.prepare("SELECT h.revision,h.actor,h.summary,h.created_at FROM crm_booking_operations_history h JOIN crm_booking_cases c ON c.id=h.case_id JOIN crm_leads l ON l.id=c.lead_id WHERE " + scopeSQL + " AND c.id=? ORDER BY h.revision DESC LIMIT 30").bind(...scope,id).all()).results;
    return reply({success:true,booking:summary(row),operation:previous,quotation:quoteContext(row.package_snapshot),history});
  }
  let next;
  try { next = validate(await readBody(request)); } catch(e) { return fail(e.message); }
  if (next.revision !== previous.revision) return fail("This booking was updated by another user. Refresh before saving again.",409);
  const changes = changeSummary(previous,next);
  if (!changes) return reply({success:true,revision:previous.revision,unchanged:true});
  const newRev = next.revision + 1;
  // Re-check eligibility and employee assignment atomically at write time, including for a new record.
  const eligible = "SELECT c.id FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id WHERE " + scopeSQL + " AND c.id=?";
  const save = next.revision === 0
    ? db.prepare("INSERT INTO crm_booking_operations(case_id,start_date,end_date,tasks_json,internal_notes,revision,updated_by) SELECT c.id,?,?,?,?,?,? FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id WHERE " + scopeSQL + " AND c.id=? ON CONFLICT(case_id) DO NOTHING").bind(next.start_date,next.end_date,JSON.stringify(next.tasks),next.internal_notes,newRev,actor,...scope,id)
    : db.prepare("UPDATE crm_booking_operations SET start_date=?,end_date=?,tasks_json=?,internal_notes=?,revision=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE revision=? AND case_id IN (" + eligible + ")").bind(next.start_date,next.end_date,JSON.stringify(next.tasks),next.internal_notes,newRev,actor,next.revision,...scope,id);
  const audit = db.prepare("INSERT INTO crm_booking_operations_history(case_id,revision,actor,summary) SELECT case_id,revision,updated_by,? FROM crm_booking_operations WHERE case_id=? AND revision=? AND changes()=1").bind(changes,id,newRev);
  const results = await db.batch([save,audit]);
  if (results[0].meta.changes !== 1) return fail("Booking access or revision changed. Refresh before saving again.",409);
  return reply({success:true,revision:newRev});
}

