// Require a meaningful destination, while allowing non-listed and multi-destination requests.
export function normalizeLeadDestination(value) {
  if (typeof value !== "string") return null;
  const destination = value.trim();
  const normalized = destination.toLowerCase().replace(/\s+/g, " ");
  const placeholders = ["other", "other destination", "other (enter destination)", "other destination (custom enquiry)", "__other_destination__", "anywhere", "all destinations", "any destination", "select destination", "choose destination", "not decided", "flexible"];
  return /\p{L}/u.test(destination) && !placeholders.includes(normalized) ? destination : null;
}
