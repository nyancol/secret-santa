/* Event-page shared state + role selectors (imported by all event/ modules). */

export const state = {
  eventId: null,
  me: null,
  event: null, // detail payload incl. roster
  directory: [],
  wishlist: [],
  wishlistEditingId: null, // item.id with its inline edit form open (single-open)
  wishlistAdding: false, // true while the "new entry" draft row is open
  sponsoredPick: null, // live sponsored pick {id,label,url} or null
  receiptEditingMessage: false, // true while own appreciation message is in edit mode
  profilePrefilled: false,
  profileEditing: false,
  // Exclusion pairs, loaded from GET .../exclusions on every refresh.
  exclusions: [],
};

export function isOrganiser() {
  // List endpoint reports role; detail does not — fall back to organiserId.
  return (
    state.event?.role === "organiser" ||
    (state.me && state.event && state.event.organiserId === state.me.id)
  );
}

export function isDraft() {
  return state.event?.status === "draft";
}

export function rosterName(id) {
  const m = (state.event.roster || []).find((r) => r.id === id);
  return m?.displayName || id;
}
